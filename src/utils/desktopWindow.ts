export interface TeamRelayStatus {
  ok: boolean;
  running: boolean;
  host?: string;
  port?: number;
  requestedPort?: number;
  usedFallbackPort?: boolean;
  localUrl?: string;
  primaryUrl?: string;
  shareUrls?: string[];
  keyRequired?: boolean;
  error?: string;
}

export interface TeamRelayStartOptions {
  port?: number;
  key?: string;
}

export interface DesktopWindowBridge {
  isElectron: boolean;
  platform?: string;
  minimizeWindow?: () => void;
  toggleMaximizeWindow?: () => void;
  closeWindow?: () => void;
  isWindowMaximized?: () => Promise<boolean>;
  draftFromSpec?: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onSpecCapture?: (callback: (captureUrl: string) => void) => () => void;
  consumePendingSpecCapture?: () => Promise<string>;
  getTeamRelayStatus?: () => Promise<TeamRelayStatus>;
  startTeamRelay?: (options?: TeamRelayStartOptions) => Promise<TeamRelayStatus>;
  stopTeamRelay?: () => Promise<TeamRelayStatus>;
  onMaximizedChange?: (callback: (isMaximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    desktopEnv?: DesktopWindowBridge;
  }
}

export type WindowCloseAction = 'confirm-unsaved' | 'close-native' | 'browser-close-notice';

export interface WindowLike {
  desktopEnv?: DesktopWindowBridge;
  close?: () => void;
}

export interface DocumentLike {
  fullscreenElement?: Element | null;
  documentElement?: {
    requestFullscreen?: () => Promise<void> | void;
  };
  exitFullscreen?: () => Promise<void> | void;
}

export function getDesktopBridge(win?: WindowLike): DesktopWindowBridge | undefined {
  const target = win ?? (typeof window !== 'undefined' ? window : undefined);
  return target?.desktopEnv;
}

export function isElectronDesktop(win?: WindowLike): boolean {
  return Boolean(getDesktopBridge(win)?.isElectron);
}

export function resolveWindowCloseAction(params: {
  isElectron: boolean;
  hasUnsavedChanges: boolean;
}): WindowCloseAction {
  if (params.hasUnsavedChanges) {
    return 'confirm-unsaved';
  }
  return params.isElectron ? 'close-native' : 'browser-close-notice';
}

export function requestMinimizeWindow(win?: WindowLike): boolean {
  const bridge = getDesktopBridge(win);
  if (bridge?.isElectron && typeof bridge.minimizeWindow === 'function') {
    bridge.minimizeWindow();
    return true;
  }
  return false;
}

export async function requestToggleMaximizeWindow(
  win?: WindowLike,
  doc?: DocumentLike
): Promise<'electron' | 'fullscreen' | 'none'> {
  const bridge = getDesktopBridge(win);
  if (bridge?.isElectron && typeof bridge.toggleMaximizeWindow === 'function') {
    bridge.toggleMaximizeWindow();
    return 'electron';
  }

  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined);
  if (!targetDoc) return 'none';

  try {
    if (targetDoc.fullscreenElement) {
      await targetDoc.exitFullscreen?.();
      return 'fullscreen';
    }
    if (targetDoc.documentElement?.requestFullscreen) {
      await targetDoc.documentElement.requestFullscreen();
      return 'fullscreen';
    }
  } catch {
    return 'none';
  }

  return 'none';
}

export function requestCloseWindow(win?: WindowLike): 'electron' | 'browser' {
  const target = win ?? (typeof window !== 'undefined' ? window : undefined);
  const bridge = getDesktopBridge(target);
  if (bridge?.isElectron && typeof bridge.closeWindow === 'function') {
    bridge.closeWindow();
    return 'electron';
  }

  try {
    target?.close?.();
  } catch {
    // Ignore browser restrictions on closing non-script-opened tabs.
  }

  return 'browser';
}
