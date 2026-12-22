import captureRuntimeSource from '../../browser-extension/capture-runtime.js?raw';
import {
  assembleBrowserCaptureBookmarklet,
  getBrowserCaptureTargetBase,
} from './specCapture';

export function getBrowserCaptureBookmarkletBase(): string {
  return getBrowserCaptureTargetBase();
}

export function buildBrowserCaptureBookmarklet(baseUrl: string): string {
  return assembleBrowserCaptureBookmarklet(baseUrl, captureRuntimeSource);
}
