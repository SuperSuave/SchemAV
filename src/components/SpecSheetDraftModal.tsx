import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Globe,
  Loader2,
  Pencil,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Button, Chip, Input, Label, TextArea } from '@heroui/react';
import { DeviceTemplate, EquipmentCategory } from '../types/cad';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import {
  extractDeviceTemplateFromSpecText,
  normalizeDraftTemplate,
  RawDraftTemplate,
  summarizePortDraft,
} from '../utils/deviceTemplateDraft';
import { extractLocalSpecMedia } from '../utils/localSpecMediaExtract';
import { SpecCapturePayload } from '../utils/specCapture';

interface SpecSheetDraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveTemplate: (template: DeviceTemplate) => void;
  onEditDraft: (template: DeviceTemplate) => void;
  initialCapture?: SpecCapturePayload | null;
  initialCaptureError?: string;
  onOpenBrowserCapture?: () => void;
}

type SourceMode = 'url' | 'text' | 'file';
type DraftMode = 'local' | 'ai';

const CATEGORY_OPTIONS: { value: EquipmentCategory; label: string }[] = [
  { value: 'video-switch', label: 'Video Switcher / Matrix / Extender' },
  { value: 'video-source', label: 'Video Source / Camera' },
  { value: 'dsp', label: 'Audio DSP / Mixer' },
  { value: 'audio-source', label: 'Microphone / Audio Source' },
  { value: 'amplifier', label: 'Power Amplifier' },
  { value: 'speaker', label: 'Loudspeaker' },
  { value: 'display', label: 'Display / Projector' },
  { value: 'network', label: 'Network Switch / IT' },
  { value: 'control', label: 'Control Automation' },
  { value: 'conferencing', label: 'Conferencing Codec' },
  { value: 'power', label: 'Power Distribution' },
];

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];

const SIGNAL_LABELS: Record<string, string> = {
  video: 'Video',
  'audio-line': 'Line Audio',
  'audio-mic': 'Mic Audio',
  'audio-speaker': 'Speaker',
  dante: 'Dante',
  network: 'Network',
  control: 'Control',
  usb: 'USB',
  power: 'Power',
};

async function parseJsonSafe(response: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

interface DraftServiceResult {
  status: number;
  ok: boolean;
  unavailable?: boolean;
  json: Record<string, unknown> | null;
}

async function requestDraftService(payload: Record<string, unknown>): Promise<DraftServiceResult> {
  const bridge = typeof window !== 'undefined' ? window.desktopEnv : undefined;
  if (bridge?.isElectron && typeof bridge.draftFromSpec === 'function') {
    const json = await bridge.draftFromSpec(payload);
    return {
      status: json?.ok === false ? 422 : 200,
      ok: json?.ok !== false,
      unavailable: json?.unavailable === true,
      json: json || null,
    };
  }
  const response = await fetch('/api/draft-device-template', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: response.status, ok: response.ok, json: await parseJsonSafe(response) };
}

function isNetworkErrorMessage(message: string): boolean {
  return /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message);
}

export const SpecSheetDraftModal: React.FC<SpecSheetDraftModalProps> = ({
  isOpen,
  onClose,
  onSaveTemplate,
  onEditDraft,
  initialCapture = null,
  initialCaptureError = '',
  onOpenBrowserCapture,
}) => {
  const [sourceMode, setSourceMode] = useState<SourceMode>('text');
  const [pageUrl, setPageUrl] = useState('');
  const [specText, setSpecText] = useState('');
  const [captureMeta, setCaptureMeta] = useState<
    (Pick<SpecCapturePayload, 'url' | 'title' | 'source' | 'capturedAt'> & { charCount: number }) | null
  >(null);
  const [fileName, setFileName] = useState('');
  const [fileMimeType, setFileMimeType] = useState('');
  const [fileBase64, setFileBase64] = useState('');
  const [loadingMode, setLoadingMode] = useState<DraftMode | null>(null);
  const loading = loadingMode !== null;
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [aiUsed, setAiUsed] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<DeviceTemplate | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    requestSeqRef.current += 1;
    if (!isOpen) return;
    setPageUrl('');
    setFileName('');
    setFileMimeType('');
    setFileBase64('');
    setLoadingMode(null);
    setAiUsed(null);
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (initialCapture) {
      setSourceMode('text');
      setSpecText(initialCapture.text);
      setCaptureMeta({
        url: initialCapture.url,
        title: initialCapture.title,
        source: initialCapture.source,
        capturedAt: initialCapture.capturedAt,
        charCount: initialCapture.text.length,
      });
      if (initialCapture.text.trim().length >= 12) {
        const local = extractDeviceTemplateFromSpecText(initialCapture.text, {
          url: initialCapture.url || undefined,
          fileName: initialCapture.title ? `${initialCapture.title} (browser capture)` : undefined,
        });
        setDraft(local);
        setAiUsed(false);
        setWarning('');
        setError('');
      } else {
        setDraft(null);
        setWarning('');
        setError(
          'The captured page did not contain enough readable product text. Wait for the specs to load, then capture again or paste the text.'
        );
      }
      return;
    }

    setSourceMode('text');
    setSpecText('');
    setCaptureMeta(null);
    setWarning('');
    setDraft(null);
    setError(initialCaptureError || '');
  }, [isOpen, initialCapture, initialCaptureError]);

  const canRun = useMemo(() => {
    if (loading) return false;
    if (sourceMode === 'url') return /^https?:\/\/\S+/i.test(pageUrl.trim());
    if (sourceMode === 'file') return fileBase64.length > 0;
    return specText.trim().length >= 12;
  }, [loading, sourceMode, pageUrl, specText, fileBase64]);

  const sourceNote = (): string => {
    if (sourceMode === 'url') return `Drafted from ${pageUrl.trim()}`;
    if (sourceMode === 'file') return `Drafted from ${fileName || 'uploaded spec sheet'}`;
    if (captureMeta) {
      const label = captureMeta.title || 'captured page';
      return captureMeta.url
        ? `Browser capture from ${label} (${captureMeta.url})`
        : `Browser capture from ${label}`;
    }
    return 'Drafted from pasted spec text';
  };

  const applyLocalDraft = (text: string, warningText = '') => {
    const captured = sourceMode === 'text' ? captureMeta : null;
    const local = extractDeviceTemplateFromSpecText(text, {
      url: sourceMode === 'url' ? pageUrl.trim() : captured?.url || undefined,
      fileName:
        sourceMode === 'file'
          ? fileName
          : captured?.title
          ? `${captured.title} (browser capture)`
          : undefined,
    });
    setDraft(local);
    setAiUsed(false);
    setWarning(warningText);
    setError('');
  };

  const handleFileChosen = (file: File | undefined) => {
    setError('');
    setWarning('');
    setDraft(null);
    setAiUsed(null);
    if (!file) {
      setFileName('');
      setFileMimeType('');
      setFileBase64('');
      return;
    }
    const mime = (file.type || '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.includes(mime)) {
      setError('Upload a PDF, PNG, JPG, or WebP spec sheet. For other formats, paste the spec text.');
      setFileName('');
      setFileMimeType('');
      setFileBase64('');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The selected file is larger than 8 MB. Choose a smaller file or paste the spec text.');
      setFileName('');
      setFileMimeType('');
      setFileBase64('');
      return;
    }
    setFileName(file.name);
    setFileMimeType(mime);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFileBase64(reader.result);
      } else {
        setError('Could not read the selected file.');
      }
    };
    reader.onerror = () => setError('Could not read the selected file.');
    reader.readAsDataURL(file);
  };

  /** Local parsing is the default path: it never calls Gemini. */
  const runLocalDraft = async () => {
    if (!canRun) return;
    const requestId = ++requestSeqRef.current;
    setError('');
    setWarning('');
    setAiUsed(null);
    setDraft(null);
    if (sourceMode === 'text') {
      applyLocalDraft(specText.trim());
      return;
    }
    setLoadingMode('local');
    try {
      const payload =
        sourceMode === 'file'
          ? { fileName, mimeType: fileMimeType, dataBase64: fileBase64, useAi: false }
          : { url: pageUrl.trim(), useAi: false };

      const runFileFallback = async () => {
        const localText = await extractLocalSpecMedia({
          fileName,
          mimeType: fileMimeType,
          dataBase64: fileBase64,
        });
        if (requestId !== requestSeqRef.current) return;
        applyLocalDraft(localText);
      };

      let serviceResult: DraftServiceResult;
      try {
        serviceResult = await requestDraftService(payload);
      } catch (requestError) {
        if (sourceMode === 'file') {
          await runFileFallback();
          return;
        }
        throw requestError;
      }
      if (requestId !== requestSeqRef.current) return;

      const missingApiRoute =
        serviceResult.status === 404 || serviceResult.status === 405 || serviceResult.status === 501;
      if (
        sourceMode === 'file' &&
        (serviceResult.unavailable || (serviceResult.ok && !serviceResult.json) || (!serviceResult.ok && missingApiRoute))
      ) {
        await runFileFallback();
        return;
      }
      if (!serviceResult.ok) {
        if (missingApiRoute) {
          throw new Error('Page fetching is not available in this build. Paste the spec text to parse it locally.');
        }
        throw new Error(
          serviceResult.json && typeof serviceResult.json.error === 'string' && serviceResult.json.error
            ? serviceResult.json.error
            : `Local parsing failed (HTTP ${serviceResult.status}).`
        );
      }
      if (!serviceResult.json || serviceResult.json.ok === false) {
        throw new Error(String(serviceResult.json?.error || 'Local parsing failed.'));
      }
      const returnedSourceText =
        typeof serviceResult.json.sourceText === 'string' ? serviceResult.json.sourceText : '';
      if (returnedSourceText.trim().length < 12) {
        throw new Error(
          sourceMode === 'file'
            ? 'The file did not contain enough readable product text. Try a clearer image, another PDF, or paste the spec text.'
            : 'The page did not contain enough readable product text. Try pasting the spec text instead.'
        );
      }
      applyLocalDraft(returnedSourceText);
    } catch (requestError) {
      if (requestId !== requestSeqRef.current) return;
      const rawMessage = requestError instanceof Error ? requestError.message : '';
      setError(
        rawMessage && !isNetworkErrorMessage(rawMessage)
          ? rawMessage
          : sourceMode === 'file'
          ? 'Could not read the file. Check your connection, paste the spec text instead, or use Gemini AI.'
          : 'Could not read the product page. Check your connection, or paste the spec text instead.'
      );
    } finally {
      if (requestId === requestSeqRef.current) setLoadingMode(null);
    }
  };

  /** Optional Gemini path. Falls back to local parsing when page text is available. */
  const runAiDraft = async () => {
    if (!canRun) return;
    const requestId = ++requestSeqRef.current;
    setLoadingMode('ai');
    setError('');
    setWarning('');
    setAiUsed(null);
    setDraft(null);

    const payload: Record<string, string | boolean> = {
      ...(sourceMode === 'url'
        ? { url: pageUrl.trim() }
        : sourceMode === 'file'
        ? { fileName, mimeType: fileMimeType, dataBase64: fileBase64 }
        : { text: specText.trim() }),
      useAi: true,
    };

    try {
      const serviceResult = await requestDraftService(payload);
      if (requestId !== requestSeqRef.current) return;
      if (!serviceResult.ok) {
        if (serviceResult.status === 404 || serviceResult.status === 405) {
          throw new Error(
            'The Gemini drafting service is not available in this build. Use Parse Locally instead.'
          );
        }
        throw new Error(
          serviceResult.json && typeof serviceResult.json.error === 'string' && serviceResult.json.error
            ? serviceResult.json.error
            : `Spec drafting failed (HTTP ${serviceResult.status}).`
        );
      }
      const json = serviceResult.json;
      if (!json || json.ok === false) {
        throw new Error(String(json?.error || 'Spec drafting failed.'));
      }
      const returnedSourceText = typeof json.sourceText === 'string' ? json.sourceText : '';
      if (json.draft && typeof json.draft === 'object' && !Array.isArray(json.draft)) {
        const template = normalizeDraftTemplate(json.draft as RawDraftTemplate, {
          sourceNote: sourceNote(),
        });
        setDraft(template);
        setAiUsed(Boolean(json.aiUsed));
        setWarning(typeof json.warning === 'string' ? json.warning : '');
        return;
      }
      const fallbackText = returnedSourceText || (sourceMode === 'text' ? specText : '');
      if (fallbackText.trim().length >= 12) {
        const baseWarning =
          typeof json.warning === 'string' && json.warning
            ? json.warning
            : 'Gemini drafting was not available.';
        applyLocalDraft(
          fallbackText,
          /rule-based|local parser/i.test(baseWarning)
            ? baseWarning
            : `${baseWarning} A local rule-based draft was used instead.`
        );
        return;
      }
      throw new Error(
        typeof json.warning === 'string' && json.warning
          ? `${json.warning} Paste the spec text, upload a clearer file for local OCR, or use Gemini AI.`
          : 'No device draft could be produced from this source.'
      );
    } catch (requestError) {
      if (requestId !== requestSeqRef.current) return;
      const message =
        requestError instanceof Error ? requestError.message : 'Spec drafting failed.';
      // If the endpoint itself is unreachable in a static build, pasted text still works locally.
      if (
        sourceMode === 'text' &&
        specText.trim().length >= 12 &&
        /service is not available|Failed to fetch|NetworkError|load failed/i.test(message)
      ) {
        applyLocalDraft(specText);
      } else {
        setError(message);
      }
    } finally {
      if (requestId === requestSeqRef.current) setLoadingMode(null);
    }
  };

  const updateDraft = (patch: Partial<DeviceTemplate>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const draftSummary = draft
    ? `${draft.manufacturer} ${draft.model} · ${summarizePortDraft(draft)}`
    : 'No draft yet';

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Draft Device from Spec Sheet"
      subtitle="Parse product pages, PDFs, and images locally; Gemini AI is optional"
      icon={<Sparkles className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="hidden sm:inline text-[11px] text-muted font-mono truncate max-w-[40%]">{draftSummary}</span>
          <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
            <Button size="sm" variant="secondary" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={!draft}
              onPress={() => {
                if (!draft) return;
                onEditDraft(draft);
              }}
              className="gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Full Template</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              isDisabled={!draft}
              onPress={() => {
                if (!draft) return;
                onSaveTemplate(draft);
                onClose();
              }}
              className="gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save to Custom Library</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4 text-xs" data-testid="spec-draft-modal">
        {/* Source selector */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <FileText className="w-3.5 h-3.5 text-sky-400" />
              Specification Source
            </h3>
            <div className="inline-flex rounded-lg border border-border bg-surface-secondary/50 p-0.5">
              {(
                [
                  { mode: 'text' as SourceMode, label: 'Paste Text', icon: ClipboardPaste },
                  { mode: 'url' as SourceMode, label: 'Product Page URL', icon: Globe },
                  { mode: 'file' as SourceMode, label: 'PDF / Image', icon: Upload },
                ]
              ).map(({ mode, label, icon: Icon }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    requestSeqRef.current += 1;
                    setLoadingMode(null);
                    setSourceMode(mode);
                    setError('');
                    setWarning('');
                    setDraft(null);
                    setAiUsed(null);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                    sourceMode === mode
                      ? 'bg-accent/20 text-sky-300'
                      : 'text-muted hover:text-foreground'
                  }`}
                  aria-pressed={sourceMode === mode}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {sourceMode === 'text' && (
            <div className="space-y-1.5">
              {captureMeta && (
                <div
                  data-testid="spec-capture-banner"
                  className="flex items-start gap-2.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-2.5 text-[11px] text-sky-100/90"
                >
                  <Camera className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-sky-100 truncate">
                      Captured from your browser{captureMeta.title ? `: ${captureMeta.title}` : ''}
                    </div>
                    {captureMeta.url && (
                      <div className="text-[10px] text-sky-200/70 break-all leading-relaxed">{captureMeta.url}</div>
                    )}
                    <div className="text-[10px] text-muted leading-relaxed">
                      Your browser read this page locally, so blocked server fetch is not an issue. A local draft is ready
                      below. Review or edit the text, then save it to the Custom Library.
                    </div>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-[11px] text-muted">
                  {captureMeta ? 'Captured page text (editable)' : 'Paste spec sheet text or product description'}
                </Label>
                {onOpenBrowserCapture && (
                  <button
                    type="button"
                    onClick={onOpenBrowserCapture}
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:text-sky-200 cursor-pointer"
                    aria-label="Open Browser Capture"
                  >
                    <Camera className="w-3 h-3" />
                    <span>{captureMeta ? 'Capture another page' : 'Capture from browser'}</span>
                  </button>
                )}
              </div>
              <TextArea
                aria-label="Spec sheet text"
                fullWidth
                value={specText}
                onChange={(e) => setSpecText(e.target.value)}
                placeholder={'Example:\nAVCorp DSP-X Audio Processor\nModel: DSP-X\n1U rack processor with 8 mic/line inputs, 8 outputs, Dante, and 2 HDMI inputs...'}
                rows={7}
                maxLength={30000}
                className="p-2.5 text-xs font-mono"
              />
              <p className="text-[10px] text-muted">
                {captureMeta
                  ? 'Captured text is local and editable. Parse Locally reads it offline and needs no API key. Gemini AI is optional.'
                  : 'Local parsing works offline and needs no API key. Gemini AI is optional if you want AI extraction. For sites that block server fetch, use Capture from browser.'}
              </p>
            </div>
          )}

          {sourceMode === 'url' && (
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Public manufacturer product page URL</Label>
              <Input
                aria-label="Product page URL"
                type="url"
                value={pageUrl}
                onChange={(e) => setPageUrl(e.target.value)}
                placeholder="https://www.manufacturer.com/products/dsp-x"
                className="w-full"
              />
              <p className="text-[10px] text-muted leading-relaxed">
                The server fetches the public page, removes site menus, and reads product data blocks, tables, and
                embedded PDF text locally. Gemini AI is optional. Private network addresses are blocked. Scanned PDFs
                use local OCR for their first pages; Gemini AI is optional for hard scans. If a site blocks server fetch,
                use{' '}
                {onOpenBrowserCapture ? (
                  <button
                    type="button"
                    onClick={onOpenBrowserCapture}
                    className="text-sky-300 hover:text-sky-200 underline underline-offset-2 cursor-pointer"
                  >
                    Browser Capture
                  </button>
                ) : (
                  'Browser Capture'
                )}{' '}
                instead; your browser reads the open page.
              </p>
            </div>
          )}

          {sourceMode === 'file' && (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                className="hidden"
                aria-label="Choose spec sheet PDF or image"
                onChange={(e) => {
                  handleFileChosen(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => fileInputRef.current?.click()}
                  className="gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Choose PDF or Image</span>
                </Button>
                <span className="text-[11px] text-muted font-mono truncate max-w-[260px]">
                  {fileName || 'PDF, PNG, JPG, or WebP up to 8 MB'}
                </span>
                {fileBase64 && (
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-emerald-300">
                    Ready
                  </Chip>
                )}
              </div>
              <p className="text-[10px] text-muted leading-relaxed">
                Parse Locally reads embedded text from PDFs, runs offline English OCR on scanned PDF pages and PNG, JPG,
                and WebP images, and needs no API key. It works in the desktop app and static builds too. Gemini AI is
                optional for complex layouts or tough scans.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button
              size="sm"
              variant="primary"
              isDisabled={!canRun}
              onPress={() => void runLocalDraft()}
              className="gap-1.5"
              aria-label="Parse specification locally"
            >
              {loadingMode === 'local' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ClipboardPaste className="w-3.5 h-3.5" />
              )}
              <span>{loadingMode === 'local' ? 'Parsing Locally...' : 'Parse Locally'}</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={!canRun}
              onPress={() => void runAiDraft()}
              className="gap-1.5"
              aria-label="Draft with Gemini AI"
            >
              {loadingMode === 'ai' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>
                {loadingMode === 'ai'
                  ? 'Drafting with Gemini...'
                  : sourceMode === 'file'
                  ? 'Read PDF / Image with Gemini'
                  : 'Use Gemini AI (Optional)'}
              </span>
            </Button>
            {sourceMode !== 'text' && (
              <span className="text-[10px] text-muted">No API key is needed for Parse Locally.</span>
            )}
          </div>
        </section>

        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-start gap-2 text-[11px] text-amber-200 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {warning && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2 text-[11px] text-sky-200/90 px-3 py-2 rounded-lg border border-sky-500/25 bg-sky-500/10"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{warning}</span>
          </div>
        )}

        {draft && (
          <section className="rounded-xl border border-border bg-background/60 overflow-hidden">
            <div className="px-3 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Draft Template Preview
              </span>
              <Chip
                size="sm"
                variant="soft"
                className={`h-5 px-2 text-[10px] font-mono ${
                  aiUsed ? 'text-violet-300' : 'text-sky-300'
                }`}
              >
                {aiUsed ? 'Gemini AI draft' : 'Local rule-based draft'}
              </Chip>
            </div>

            <div className="p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted">Manufacturer</Label>
                  <Input
                    aria-label="Draft manufacturer"
                    value={draft.manufacturer}
                    onChange={(e) => updateDraft({ manufacturer: e.target.value })}
                    maxLength={60}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted">Model</Label>
                  <Input
                    aria-label="Draft model"
                    value={draft.model}
                    onChange={(e) => updateDraft({ model: e.target.value })}
                    maxLength={60}
                    className="w-full"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted">Product Name</Label>
                  <Input
                    aria-label="Draft product name"
                    value={draft.productName || ''}
                    onChange={(e) => updateDraft({ productName: e.target.value || undefined })}
                    maxLength={90}
                    placeholder="Optional descriptive name"
                    className="w-full"
                  />
                </div>
                <div className="grid grid-cols-[1fr_92px] gap-2">
                  <div className="space-y-1 min-w-0">
                    <Label className="text-[11px] text-muted">Category</Label>
                    <AppSelect
                      ariaLabel="Draft equipment category"
                      value={draft.category}
                      onChange={(value) => updateDraft({ category: value as EquipmentCategory })}
                      options={CATEGORY_OPTIONS}
                      size="sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted">Rack U</Label>
                    <Input
                      aria-label="Draft rack units"
                      type="number"
                      min={0}
                      max={12}
                      step={1}
                      value={draft.rackUnits ?? 0}
                      onChange={(e) => {
                        const parsed = Number.parseInt(e.target.value, 10);
                        if (Number.isFinite(parsed)) {
                          updateDraft({ rackUnits: Math.min(12, Math.max(0, parsed)) });
                        }
                      }}
                      className="w-full"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-foreground/80">
                  {draft.inputs.length} IN / {draft.outputs.length} OUT
                </Chip>
                {draft.rackUnits !== undefined && (
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-foreground/80">
                    {draft.rackUnits === 0 ? 'Surface mount' : `${draft.rackUnits}U rack`}
                  </Chip>
                )}
                {draft.powerConsumptionWatts !== undefined && (
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-foreground/80">
                    {draft.powerConsumptionWatts} W power
                  </Chip>
                )}
                {draft.poeBudgetWatts !== undefined && (
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-foreground/80">
                    {draft.poeBudgetWatts} W PoE budget
                  </Chip>
                )}
                {draft.amplifierChannelWatts !== undefined && (
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-foreground/80">
                    {draft.amplifierChannelWatts} W / channel
                  </Chip>
                )}
                {draft.modelNumber && (
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-foreground/80">
                    SKU {draft.modelNumber}
                  </Chip>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    { key: 'inputs' as const, title: 'Inputs', ports: draft.inputs, accent: 'text-sky-300' },
                    { key: 'outputs' as const, title: 'Outputs', ports: draft.outputs, accent: 'text-emerald-300' },
                  ]
                ).map(({ key, title, ports, accent }) => (
                  <div key={key} className="rounded-lg border border-border overflow-hidden">
                    <div className="px-2.5 py-1.5 bg-surface-secondary/60 text-[11px] font-semibold flex items-center justify-between">
                      <span>{title}</span>
                      <span className="font-mono text-[10px] text-muted">{ports.length}</span>
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-separator">
                      {ports.length === 0 && (
                        <div className="px-2.5 py-2 text-[11px] text-muted">
                          No {title.toLowerCase()} detected. Use Edit Full Template to add ports.
                        </div>
                      )}
                      {ports.map((port) => (
                        <div
                          key={`${key}-${port.id}`}
                          className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="truncate text-foreground/90">{port.name}</span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] text-muted truncate max-w-[90px]">
                              {SIGNAL_LABELS[port.signalCategory] || port.signalCategory}
                            </span>
                            <Chip size="sm" variant="soft" className={`h-4 px-1.5 text-[9px] font-mono ${accent}`}>
                              {port.connectorType}
                            </Chip>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {draft.notes && (
                <p className="text-[10px] text-muted leading-relaxed border-t border-separator pt-2 break-words">
                  {draft.notes}
                </p>
              )}
              <p className="text-[10px] text-muted leading-relaxed">
                Review the draft before saving. Save to Custom Library adds it directly; Edit Full Template opens the
                device editor to fine-tune port names, connectors, dimensions, and pinouts.
              </p>
            </div>
          </section>
        )}

        {!draft && !loading && (
          <div className="text-[11px] text-muted leading-relaxed px-1">
            <strong className="text-foreground/90">How it works:</strong> local parsing needs no AI and no external
            account. Product pages are cleaned to remove menus, then product data blocks, tables, and description text
            fill the manufacturer, model, category, power data, and ports. PDF text, scanned PDF pages, and image OCR
            also run locally. For sites that block server fetch, Browser Capture reads the open page in your browser and
            opens a local draft here. Gemini AI is optional for complex layouts or hard-to-read scans. Nothing is added
            to your schematic until you save it to the Custom Library.
          </div>
        )}
      </div>
    </AppModal>
  );
};
