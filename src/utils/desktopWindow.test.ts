import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isElectronDesktop,
  requestCloseWindow,
  requestMinimizeWindow,
  requestToggleMaximizeWindow,
  resolveWindowCloseAction,
} from './desktopWindow';

test('isElectronDesktop detects Electron preload bridge safely', () => {
  assert.equal(isElectronDesktop({}), false);
  assert.equal(isElectronDesktop({ desktopEnv: { isElectron: false } }), false);
  assert.equal(isElectronDesktop({ desktopEnv: { isElectron: true, platform: 'win32' } }), true);
});

test('resolveWindowCloseAction guards unsaved changes first, then branches by runtime', () => {
  assert.equal(
    resolveWindowCloseAction({ isElectron: true, hasUnsavedChanges: true }),
    'confirm-unsaved'
  );
  assert.equal(
    resolveWindowCloseAction({ isElectron: false, hasUnsavedChanges: true }),
    'confirm-unsaved'
  );
  assert.equal(
    resolveWindowCloseAction({ isElectron: true, hasUnsavedChanges: false }),
    'close-native'
  );
  assert.equal(
    resolveWindowCloseAction({ isElectron: false, hasUnsavedChanges: false }),
    'browser-close-notice'
  );
});

test('requestMinimizeWindow and requestCloseWindow delegate to Electron IPC when present', () => {
  let minimized = 0;
  let closed = 0;
  const mockElectronWin = {
    desktopEnv: {
      isElectron: true,
      minimizeWindow: () => {
        minimized += 1;
      },
      closeWindow: () => {
        closed += 1;
      },
    },
  };

  assert.equal(requestMinimizeWindow(mockElectronWin), true);
  assert.equal(minimized, 1);

  assert.equal(requestCloseWindow(mockElectronWin), 'electron');
  assert.equal(closed, 1);
});

test('requestMinimizeWindow and requestCloseWindow degrade safely in browser preview', () => {
  let browserCloseCalls = 0;
  const mockBrowserWin = {
    close: () => {
      browserCloseCalls += 1;
    },
  };

  assert.equal(requestMinimizeWindow(mockBrowserWin), false);
  assert.equal(requestCloseWindow(mockBrowserWin), 'browser');
  assert.equal(browserCloseCalls, 1);
});

test('requestToggleMaximizeWindow uses Electron IPC first and falls back to fullscreen API', async () => {
  let ipcToggles = 0;
  const electronRes = await requestToggleMaximizeWindow({
    desktopEnv: {
      isElectron: true,
      toggleMaximizeWindow: () => {
        ipcToggles += 1;
      },
    },
  });
  assert.equal(electronRes, 'electron');
  assert.equal(ipcToggles, 1);

  let enteredFs = 0;
  let exitedFs = 0;
  const webEnterRes = await requestToggleMaximizeWindow(
    {},
    {
      fullscreenElement: null,
      documentElement: {
        requestFullscreen: () => {
          enteredFs += 1;
        },
      },
    }
  );
  assert.equal(webEnterRes, 'fullscreen');
  assert.equal(enteredFs, 1);

  const webExitRes = await requestToggleMaximizeWindow(
    {},
    {
      fullscreenElement: {} as Element,
      exitFullscreen: () => {
        exitedFs += 1;
      },
    }
  );
  assert.equal(webExitRes, 'fullscreen');
  assert.equal(exitedFs, 1);
});
