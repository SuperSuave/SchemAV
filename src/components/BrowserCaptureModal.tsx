import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@heroui/react';
import JSZip from 'jszip';
import { AppModal } from './ui/HeroHelpers';
import {
  buildBrowserCaptureBookmarklet,
  getBrowserCaptureBookmarkletBase,
} from '../utils/specCaptureBookmarklet';
import manifestSource from '../../browser-extension/manifest.json?raw';
import popupHtmlSource from '../../browser-extension/popup.html?raw';
import popupCssSource from '../../browser-extension/popup.css?raw';
import popupJsSource from '../../browser-extension/popup.js?raw';
import captureRuntimeSource from '../../browser-extension/capture-runtime.js?raw';
import icon16Url from '../../browser-extension/icons/icon16.png?inline';
import icon32Url from '../../browser-extension/icons/icon32.png?inline';
import icon48Url from '../../browser-extension/icons/icon48.png?inline';
import icon128Url from '../../browser-extension/icons/icon128.png?inline';

interface BrowserCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type CopyTarget = 'bookmarklet' | null;

function extensionDefaultTarget(): string {
  const base = getBrowserCaptureBookmarkletBase();
  return /^https?:\/\//i.test(base) ? base : 'http://localhost:3000';
}

async function fetchAssetBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load extension asset (${response.status}).`);
  return response.arrayBuffer();
}

async function buildExtensionZipBlob(): Promise<Blob> {
  const zip = new JSZip();
  const folder = zip.folder('schemav-browser-capture');
  if (!folder) throw new Error('Could not create the extension archive.');
  const defaultTarget = extensionDefaultTarget();
  folder.file('manifest.json', manifestSource);
  folder.file('popup.html', popupHtmlSource);
  folder.file('popup.css', popupCssSource);
  folder.file('capture-runtime.js', captureRuntimeSource);
  folder.file(
    'popup.js',
    popupJsSource.replace('__SCHEMAV_DEFAULT_URL__', () => defaultTarget)
  );
  const icons = zip.folder('schemav-browser-capture/icons');
  if (!icons) throw new Error('Could not create the extension icons folder.');
  const iconEntries: [string, string][] = [
    ['icon16.png', icon16Url],
    ['icon32.png', icon32Url],
    ['icon48.png', icon48Url],
    ['icon128.png', icon128Url],
  ];
  const iconBytes = await Promise.all(iconEntries.map(([, url]) => fetchAssetBytes(url)));
  iconEntries.forEach(([name], index) => icons.file(name, iconBytes[index]));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy copy path.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

export const BrowserCaptureModal: React.FC<BrowserCaptureModalProps> = ({ isOpen, onClose }) => {
  const [bookmarkletBase, setBookmarkletBase] = useState('http://localhost:3000');
  const bookmarkletLinkRef = useRef<HTMLAnchorElement | null>(null);
  const [copied, setCopied] = useState<CopyTarget>(null);
  const [zipState, setZipState] = useState<'idle' | 'building' | 'error'>('idle');
  const [notice, setNotice] = useState('');
  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopEnv?.isElectron);

  useEffect(() => {
    if (!isOpen) return;
    setBookmarkletBase(getBrowserCaptureBookmarkletBase());
    setCopied(null);
    setZipState('idle');
    setNotice('');
  }, [isOpen]);

  const bookmarkletHref = useMemo(
    () => (isOpen ? buildBrowserCaptureBookmarklet(bookmarkletBase) : '#'),
    [bookmarkletBase, isOpen]
  );

  // React 19 blocks javascript: URLs in the href prop. Set the bookmarklet URL
  // directly on the anchor so users can drag it to their bookmarks bar.
  useEffect(() => {
    if (!isOpen) return;
    const link = bookmarkletLinkRef.current;
    if (link) link.setAttribute('href', bookmarkletHref);
  }, [bookmarkletHref, isOpen]);

  const bookmarkletTargetLabel = bookmarkletBase.startsWith('schemav:')
    ? 'SchemAV Desktop (schemav://capture)'
    : bookmarkletBase;

  const handleCopyBookmarklet = async () => {
    const ok = await copyTextToClipboard(bookmarkletHref);
    if (ok) {
      setCopied('bookmarklet');
      setNotice('');
      window.setTimeout(() => setCopied((prev) => (prev === 'bookmarklet' ? null : prev)), 2200);
    } else {
      setNotice('Could not copy the bookmarklet code. Drag the button to your bookmarks bar instead.');
    }
  };

  const handleDownloadExtension = async () => {
    setZipState('building');
    setNotice('');
    try {
      const blob = await buildExtensionZipBlob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'schemav-browser-capture.zip';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setZipState('idle');
      setNotice('Extension download started. Unzip it, then load the folder in your browser.');
    } catch (error) {
      setZipState('error');
      setNotice(error instanceof Error ? error.message : 'Could not build the extension download.');
    }
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Capture from Browser"
      subtitle="Send an open product page to SchemAV in one click"
      icon={<Camera className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="hidden sm:inline text-[10px] text-muted">
            Captures use page text only. No passwords or cookies are sent.
          </span>
          <Button size="sm" variant="secondary" onPress={onClose} className="ml-auto">
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-xs" data-testid="browser-capture-modal">
        <section className="flex items-start gap-2.5 rounded-xl border border-sky-500/25 bg-sky-500/10 px-3.5 py-3 text-[11px] text-sky-100/90 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <div>
            Your browser reads the open page, then sends only the product text and page address to SchemAV. The
            SchemAV server does not fetch the vendor page. This works on product pages that block server fetch, such as
            Sweetwater, B&amp;H, CDW, and Atlona, when the specs are visible on the page.
          </div>
        </section>

        <section className="rounded-xl border border-border bg-background/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-mono flex items-center justify-center">
                A
              </span>
              Bookmarklet — no install
            </h3>
            <span className="text-[10px] text-muted font-mono truncate max-w-full">
              Opens {bookmarkletTargetLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              ref={bookmarkletLinkRef}
              draggable
              onClick={(event) => event.preventDefault()}
              title="Drag this button to your bookmarks bar"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-gradient-to-br from-sky-600 to-sky-500 hover:from-sky-500 hover:to-sky-400 text-white text-xs font-semibold shadow-lg shadow-sky-950/30 border border-sky-400/30 cursor-grab active:cursor-grabbing select-none"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Capture to SchemAV</span>
            </a>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void handleCopyBookmarklet()}
              className="gap-1.5"
            >
              {copied === 'bookmarklet' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied === 'bookmarklet' ? 'Copied bookmarklet' : 'Copy bookmarklet code'}</span>
            </Button>
          </div>

          <ol className="list-decimal list-inside space-y-1 text-[11px] text-muted leading-relaxed">
            <li>
              Drag the <strong className="text-foreground/90">Capture to SchemAV</strong> button onto your browser
              bookmarks bar. On a touch device, copy the bookmarklet code and add it as a bookmark URL.
            </li>
            <li>
              Open any product page, expand the specs section (for example, click <strong className="text-foreground/90">View All</strong>),
              wait for the specs to load, then click the bookmark. SchemAV opens with the captured text and a local draft
              ready to review.
            </li>
          </ol>
          <p className="text-[10px] text-muted leading-relaxed">
            {isDesktop
              ? 'This bookmarklet targets SchemAV Desktop with schemav://capture. Allow the browser to open SchemAV the first time.'
              : 'This bookmarklet targets the SchemAV address shown above. If the app address changes, open this window again and replace the bookmark.'}
          </p>
        </section>

        <section className="rounded-xl border border-border bg-background/60 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 text-[10px] font-mono flex items-center justify-center">
                B
              </span>
              Chrome, Edge, or Brave extension
            </h3>
            <Button
              size="sm"
              variant="primary"
              onPress={() => void handleDownloadExtension()}
              isDisabled={zipState === 'building'}
              className="gap-1.5"
              aria-label="Download browser capture extension"
            >
              {zipState === 'building' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{zipState === 'building' ? 'Building ZIP...' : 'Download extension (.zip)'}</span>
            </Button>
          </div>

          <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-muted leading-relaxed">
            <li>
              Download and unzip <span className="font-mono text-foreground/85">schemav-browser-capture.zip</span>.
            </li>
            <li>
              Open{' '}
              <span className="font-mono text-foreground/85">chrome://extensions</span> (or{' '}
              <span className="font-mono text-foreground/85">edge://extensions</span>) and turn on{' '}
              <strong className="text-foreground/90">Developer mode</strong>.
            </li>
            <li>
              Click <strong className="text-foreground/90">Load unpacked</strong> and select the{' '}
              <span className="font-mono text-foreground/85">schemav-browser-capture</span> folder.
            </li>
            <li>
              Pin the extension, open its popup, and confirm the SchemAV address (prefilled as{' '}
              <span className="font-mono text-foreground/85 break-all">{extensionDefaultTarget()}</span>).
            </li>
            <li>
              On a product page, expand the specs section, click the SchemAV extension, then click{' '}
              <strong className="text-foreground/90">Capture this page</strong>. SchemAV opens with the local draft ready
              to review.
            </li>
          </ol>
          <p className="text-[10px] text-muted leading-relaxed">
            The extension asks for active-tab access only when you click Capture. It cannot read other tabs, browsing
            history, or data on pages you do not capture. For SchemAV Desktop, use the bookmarklet above.
          </p>
          <p className="text-[10px] text-muted leading-relaxed">
            The extension popup also has an{' '}
            <a
              href={extensionDefaultTarget()}
              target="_blank"
              rel="noreferrer"
              className="text-sky-300 hover:text-sky-200 underline underline-offset-2 inline-flex items-center gap-0.5"
            >
              Open SchemAV <ExternalLink className="w-2.5 h-2.5" />
            </a>{' '}
            link. You can also edit the captured text in the Draft Device window before saving.
          </p>
        </section>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2 text-[11px] text-sky-200/90 px-3 py-2 rounded-lg border border-sky-500/25 bg-sky-500/10"
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        <p className="text-[10px] text-muted leading-relaxed px-1">
          If a site hides its specs behind a login or inside an image, log in first or use the PDF / image upload in
          Draft Device from Spec Sheet. Browser Capture never bypasses site protection or sign-in.
        </p>
      </div>
    </AppModal>
  );
};
