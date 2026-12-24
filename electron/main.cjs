const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { findSpecCaptureUrl, createPendingSpecCapture } = require('./spec-capture-protocol.cjs');
const {
  DEFAULT_RELAY_PORT,
  startTeamSyncRelay,
} = require('./team-sync-relay.cjs');

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

let mainWindow = null;
let teamRelay = null;
let teamRelayClosing = Promise.resolve();
let teamRelayStart = null;
const pendingSpecCapture = createPendingSpecCapture();

function deliverSpecCaptureUrl(url) {
  if (!findSpecCaptureUrl([url])) return;
  pendingSpecCapture.set(url);
  if (!app.isReady()) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (!mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('spec:capture-received', url);
  }
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  deliverSpecCaptureUrl(url);
});

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function configureApplicationMenu() {
  // Hide the native Electron menu bar on Windows/Linux PC builds.
  // Keep a minimal system menu only on macOS so standard OS clipboard shortcuts work.
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    return;
  }

  Menu.setApplicationMenu(null);
}

function emitWindowMaximizedState(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('window:maximized-changed', win.isMaximized());
}

function registerWindowControlIpc() {
  ipcMain.on('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.minimize();
    }
  });

  ipcMain.on('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed()) return;
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.on('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) {
      win.close();
    }
  });

  ipcMain.handle('window:is-maximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return Boolean(win && !win.isDestroyed() && win.isMaximized());
  });
}

async function loadSpecDraftService() {
  const devService = path.join(__dirname, '..', 'scripts', 'device-draft-service.mjs');
  const packagedService = path.join(process.resourcesPath, 'spec-runtime', 'scripts', 'device-draft-service.mjs');
  const servicePath = app.isPackaged && fs.existsSync(packagedService) ? packagedService : devService;
  return import(pathToFileURL(servicePath).href);
}

function registerSpecDraftIpc() {
  ipcMain.handle('spec:consume-pending-capture', () => pendingSpecCapture.take());

  ipcMain.handle('spec:draft-from-source', async (_event, payload) => {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'Invalid spec sheet request.' };
    }
    try {
      const { draftDeviceFromSpec } = await loadSpecDraftService();
      const result = await draftDeviceFromSpec(payload);
      if (!result || typeof result !== 'object') {
        return { ok: false, error: 'Spec sheet parsing failed.' };
      }
      return result;
    } catch (error) {
      return {
        ok: false,
        unavailable: true,
        error: error instanceof Error ? error.message : 'Spec sheet parsing failed.',
      };
    }
  });
}

function getTeamRelayStatus() {
  if (!teamRelay) return { ok: true, running: false };
  return {
    ok: true,
    running: true,
    host: teamRelay.host,
    port: teamRelay.port,
    requestedPort: teamRelay.requestedPort,
    usedFallbackPort: teamRelay.usedFallbackPort,
    localUrl: teamRelay.localUrl,
    primaryUrl: teamRelay.primaryUrl,
    shareUrls: teamRelay.shareUrls,
    keyRequired: teamRelay.keyRequired,
  };
}

async function startTeamRelay(payload) {
  // Serialize concurrent start requests so only one relay can bind and be tracked.
  if (teamRelayStart) return teamRelayStart;
  teamRelayStart = (async () => {
    await teamRelayClosing;
    if (teamRelay) return getTeamRelayStatus();

    const requestedPort =
      payload && payload.port !== undefined && payload.port !== null && payload.port !== ''
        ? Number(payload.port)
        : DEFAULT_RELAY_PORT;
    if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
      return { ok: false, running: false, error: 'Relay port must be a whole number from 0 to 65535.' };
    }
    const key = payload && typeof payload.key === 'string' ? payload.key.trim().slice(0, 128) : '';

    try {
      const relay = await startTeamSyncRelay({
        port: requestedPort,
        host: '0.0.0.0',
        key,
        allowedOrigin: '*',
        portAttempts: 10,
        // Keep room snapshots on this computer so rooms survive app restarts.
        dataDir: path.join(app.getPath('userData'), 'team-relay-data'),
      });
      teamRelay = relay;
      return getTeamRelayStatus();
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Could not start the built-in relay.';
      return { ok: false, running: false, error: detail };
    }
  })();
  try {
    return await teamRelayStart;
  } finally {
    teamRelayStart = null;
  }
}

async function stopTeamRelay() {
  if (teamRelayStart) {
    await teamRelayStart.catch(() => {});
  }
  const active = teamRelay;
  if (!active) return { ok: true, running: false };
  teamRelay = null;
  teamRelayClosing = active
    .stop()
    .catch(() => {})
    .then(() => {});
  await teamRelayClosing;
  return { ok: true, running: false };
}

function registerTeamRelayIpc() {
  ipcMain.handle('team-relay:status', () => getTeamRelayStatus());
  ipcMain.handle('team-relay:start', (_event, payload) =>
    startTeamRelay(payload && typeof payload === 'object' ? payload : {})
  );
  ipcMain.handle('team-relay:stop', () => stopTeamRelay());
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'SchemAV',
    backgroundColor: '#0B1120',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    show: false,
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      emitWindowMaximizedState(mainWindow);
    }
  });

  mainWindow.on('maximize', () => emitWindowMaximizedState(mainWindow));
  mainWindow.on('unmaximize', () => emitWindowMaximizedState(mainWindow));

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;

    if (input.key === 'F11') {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      }
      return;
    }

    if (
      isDev &&
      (input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))
    ) {
      event.preventDefault();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.toggleDevTools();
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isLocalFile = url.startsWith('file://');
    const isLocalDev = isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL);
    if (!isLocalFile && !isLocalDev) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        shell.openExternal(url);
      }
    }
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const initialSpecCaptureUrl = findSpecCaptureUrl(process.argv);
if (initialSpecCaptureUrl) pendingSpecCapture.set(initialSpecCaptureUrl);

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const captureUrl = findSpecCaptureUrl(argv);
    if (captureUrl) deliverSpecCaptureUrl(captureUrl);
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (app.isPackaged) {
      app.setAsDefaultProtocolClient('schemav');
    } else if (process.defaultApp && process.argv[1]) {
      app.setAsDefaultProtocolClient('schemav', process.execPath, [path.resolve(process.argv[1])]);
    }
    configureApplicationMenu();
    registerWindowControlIpc();
    registerSpecDraftIpc();
    registerTeamRelayIpc();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    void stopTeamRelay();
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    if (teamRelay) {
      const active = teamRelay;
      teamRelay = null;
      void active.stop().catch(() => {});
    }
  });
}
