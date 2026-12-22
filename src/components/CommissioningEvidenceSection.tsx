import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  PenLine,
  Trash2,
  X,
} from 'lucide-react';
import { Button, Chip } from '@heroui/react';
import { CommissioningEvidence, CommissioningEvidenceKind } from '../types/cad';
import {
  EVIDENCE_KIND_LABELS,
  MAX_EVIDENCE_ITEMS,
  addEvidenceItem,
  createEvidenceId,
  fileToEvidence,
  formatEvidenceTimestamp,
  needsCloseoutEvidence,
  removeEvidenceItem,
} from '../utils/evidence';

interface CommissioningEvidenceSectionProps {
  evidence: CommissioningEvidence[];
  status: string;
  capturedBy?: string;
  onChange: (evidence: CommissioningEvidence[]) => void;
  compact?: boolean;
  readOnly?: boolean;
}

export const CommissioningEvidenceSection: React.FC<CommissioningEvidenceSectionProps> = ({
  evidence,
  status,
  capturedBy,
  onChange,
  compact = false,
  readOnly = false,
}) => {
  const [busyKind, setBusyKind] = useState<CommissioningEvidenceKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CommissioningEvidence | null>(null);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [hasSignatureStroke, setHasSignatureStroke] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const signatureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const closeoutNeeded = needsCloseoutEvidence(status) && evidence.length === 0;
  const atLimit = evidence.length >= MAX_EVIDENCE_ITEMS;

  useEffect(() => {
    if (!signatureOpen) return;
    const canvas = signatureCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    setHasSignatureStroke(false);
  }, [signatureOpen]);

  const handleFile = async (file: File | null | undefined, kind: CommissioningEvidenceKind) => {
    if (!file) return;
    setError(null);
    if (atLimit) {
      setError(`Up to ${MAX_EVIDENCE_ITEMS} evidence items can be attached. Remove one first.`);
      return;
    }
    setBusyKind(kind);
    try {
      const item = await fileToEvidence(file, kind, capturedBy);
      onChange(addEvidenceItem(evidence, item));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach this image.');
    } finally {
      setBusyKind(null);
    }
  };

  const handlePaste = async (event: React.ClipboardEvent<HTMLDivElement>) => {
    const files = event.clipboardData?.files;
    if (files && files.length > 0) {
      const imageFile = Array.from(files).find((f) => f.type.startsWith('image/'));
      if (imageFile) {
        event.preventDefault();
        await handleFile(imageFile, 'screenshot');
      }
      return;
    }
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          await handleFile(file, 'screenshot');
          return;
        }
      }
    }
  };

  const handleClipboardButton = async () => {
    setError(null);
    try {
      const clipboard = navigator.clipboard as Clipboard & {
        read?: () => Promise<ClipboardItems>;
      };
      if (!clipboard?.read) {
        setError('Clipboard paste is not available here. Use the Screenshot button instead.');
        return;
      }
      const clipboardItems = await clipboard.read();
      for (const entry of clipboardItems) {
        const imageType = entry.types.find((type) => type.startsWith('image/'));
        if (!imageType) continue;
        const blob = await entry.getType(imageType);
        const file = new File([blob], `screenshot-${Date.now()}.png`, { type: imageType });
        await handleFile(file, 'screenshot');
        return;
      }
      setError('No image found on the clipboard. Copy a screenshot first.');
    } catch {
      setError('Clipboard access was blocked. Use the Screenshot button to choose an image file.');
    }
  };

  const getCanvasPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = signatureCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleSignatureDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const canvas = signatureCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture?.(event.pointerId);
    drawingRef.current = true;
    lastPointRef.current = getCanvasPoint(event);
    setHasSignatureStroke(true);
  };

  const handleSignatureMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    event.preventDefault();
    const canvas = signatureCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    const last = lastPointRef.current;
    if (!canvas || !ctx || !last) return;
    const point = getCanvasPoint(event);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPointRef.current = point;
  };

  const handleSignatureUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = false;
    lastPointRef.current = null;
    signatureCanvasRef.current?.releasePointerCapture?.(event.pointerId);
  };

  const handleClearSignature = () => {
    const canvas = signatureCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    setHasSignatureStroke(false);
  };

  const handleSaveSignature = () => {
    const canvas = signatureCanvasRef.current;
    if (!canvas || !hasSignatureStroke) return;
    if (atLimit) {
      setError(`Up to ${MAX_EVIDENCE_ITEMS} evidence items can be attached. Remove one first.`);
      return;
    }
    const item: CommissioningEvidence = {
      id: createEvidenceId(),
      kind: 'signature',
      dataUrl: canvas.toDataURL('image/png'),
      capturedAt: new Date().toISOString(),
      capturedBy: capturedBy?.trim() || undefined,
      caption: 'Field verification signature',
    };
    onChange(addEvidenceItem(evidence, item));
    setSignatureOpen(false);
    setError(null);
  };

  const handleRemove = (evidenceId: string) => {
    onChange(removeEvidenceItem(evidence, evidenceId) || []);
    if (preview?.id === evidenceId) setPreview(null);
  };

  return (
    <div
      data-testid="commissioning-evidence-section"
      tabIndex={0}
      onPaste={(event) => {
        if (!readOnly) void handlePaste(event);
      }}
      className="space-y-2.5 outline-none rounded-lg focus-visible:ring-1 focus-visible:ring-sky-500/60"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-muted flex items-center gap-1.5">
          <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
          Field Evidence ({evidence.length}/{MAX_EVIDENCE_ITEMS})
        </span>
        {evidence.length > 0 && (
          <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-emerald-300">
            <CheckCircle2 className="w-3 h-3 inline mr-1" />
            {evidence.length} attached
          </Chip>
        )}
      </div>

      {closeoutNeeded && !readOnly && (
        <p
          role="status"
          className={`text-[11px] leading-relaxed px-2.5 py-2 rounded-lg border ${
            status === 'fault'
              ? 'text-rose-200 border-rose-500/40 bg-rose-500/10'
              : 'text-amber-200 border-amber-500/40 bg-amber-500/10'
          }`}
        >
          {status === 'fault'
            ? 'Fault flagged: attach a photo, screenshot, or signature documenting the issue.'
            : 'Verified item: attach a photo, screenshot, or verification signature for closeout.'}
        </p>
      )}

      {evidence.length > 0 && (
        <div className={compact ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2'}>
          {evidence.map((item) => (
            <div
              key={item.id}
              className="relative rounded-lg overflow-hidden border border-border bg-background group"
            >
              <button
                type="button"
                onClick={() => setPreview(item)}
                className="block w-full cursor-pointer"
                aria-label={`Preview ${EVIDENCE_KIND_LABELS[item.kind]} evidence`}
              >
                <img
                  src={item.dataUrl}
                  alt={`${EVIDENCE_KIND_LABELS[item.kind]} evidence`}
                  className="w-full h-16 object-cover bg-white"
                />
                <span className="absolute left-1 top-1 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-mono text-white uppercase">
                  {EVIDENCE_KIND_LABELS[item.kind]}
                </span>
                <Maximize2 className="absolute right-1 top-1 w-3 h-3 text-white drop-shadow" />
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  aria-label={`Remove ${EVIDENCE_KIND_LABELS[item.kind]} evidence`}
                  className="absolute right-1 bottom-1 w-5 h-5 rounded bg-black/70 text-rose-300 hover:text-rose-100 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
              <div className="px-1.5 py-1 text-[9px] font-mono text-muted truncate">
                {formatEvidenceTimestamp(item.capturedAt)}
              </div>
            </div>
          ))}
        </div>
      )}

      {preview && (
        <div className="p-2.5 rounded-lg border border-border bg-background space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-foreground">
              {EVIDENCE_KIND_LABELS[preview.kind]} · {formatEvidenceTimestamp(preview.capturedAt)}
              {preview.capturedBy ? ` · ${preview.capturedBy}` : ''}
            </span>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              onPress={() => setPreview(null)}
              aria-label="Close evidence preview"
              className="h-6 w-6 min-w-6 text-muted"
            >
              <X className="w-3.5 h-3.5" />
            </Button>
          </div>
          <img
            src={preview.dataUrl}
            alt={`${EVIDENCE_KIND_LABELS[preview.kind]} evidence preview`}
            className="w-full max-h-64 object-contain rounded bg-white"
          />
          {preview.fileName && (
            <div className="text-[10px] text-muted font-mono truncate">{preview.fileName}</div>
          )}
        </div>
      )}

      {signatureOpen && !readOnly && (
        <div className="p-2.5 rounded-lg border border-sky-500/40 bg-background space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
              <PenLine className="w-3.5 h-3.5 text-sky-400" />
              Sign Below
            </span>
            <span className="text-[10px] text-muted">Use mouse, finger, or stylus</span>
          </div>
          <canvas
            ref={signatureCanvasRef}
            width={560}
            height={180}
            aria-label="Signature pad"
            onPointerDown={handleSignatureDown}
            onPointerMove={handleSignatureMove}
            onPointerUp={handleSignatureUp}
            onPointerLeave={handleSignatureUp}
            onPointerCancel={handleSignatureUp}
            className="w-full h-32 rounded-md bg-white touch-none cursor-crosshair border border-border"
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="secondary"
              onPress={handleClearSignature}
              className="h-7 px-2.5 text-[11px] rounded-md"
            >
              Clear
            </Button>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onPress={() => setSignatureOpen(false)}
                className="h-7 px-2.5 text-[11px] rounded-md"
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                isDisabled={!hasSignatureStroke || atLimit}
                onPress={handleSaveSignature}
                className="h-7 px-2.5 text-[11px] rounded-md"
              >
                Save Signature
              </Button>
            </div>
          </div>
        </div>
      )}

      {!readOnly && evidence.length === 0 && (
        <p className="text-[10px] text-muted">No evidence attached.</p>
      )}

      {!readOnly && (
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-label="Add photo evidence"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handleFile(file, 'photo');
          }}
        />
        <input
          ref={screenshotInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label="Add screenshot evidence"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handleFile(file, 'screenshot');
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          isDisabled={atLimit || busyKind !== null}
          onPress={() => photoInputRef.current?.click()}
          className="h-7 px-2 text-[11px] rounded-md border border-border gap-1.5"
          aria-label="Add photo evidence"
        >
          {busyKind === 'photo' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Camera className="w-3.5 h-3.5 text-sky-400" />
          )}
          <span>Photo</span>
        </Button>
        <Button
          size="sm"
          variant="secondary"
          isDisabled={atLimit || busyKind !== null}
          onPress={() => screenshotInputRef.current?.click()}
          className="h-7 px-2 text-[11px] rounded-md border border-border gap-1.5"
          aria-label="Add screenshot evidence"
        >
          {busyKind === 'screenshot' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImageIcon className="w-3.5 h-3.5 text-violet-400" />
          )}
          <span>Screenshot</span>
        </Button>
        <Button
          size="sm"
          variant="secondary"
          isDisabled={atLimit || busyKind !== null}
          onPress={() => void handleClipboardButton()}
          className="h-7 px-2 text-[11px] rounded-md border border-border gap-1.5"
          aria-label="Paste screenshot from clipboard"
        >
          <span>Paste</span>
        </Button>
        <Button
          size="sm"
          variant="secondary"
          isDisabled={atLimit || busyKind !== null}
          onPress={() => setSignatureOpen((prev) => !prev)}
          className="h-7 px-2 text-[11px] rounded-md border border-border gap-1.5"
          aria-label="Add signature evidence"
        >
          <PenLine className="w-3.5 h-3.5 text-emerald-400" />
          <span>Signature</span>
        </Button>
      </div>
      )}
      {error && !readOnly && (
        <p role="alert" className="text-[11px] text-amber-300">
          {error}
        </p>
      )}
      {!readOnly && (
        <p className="text-[10px] text-muted leading-relaxed">
          Evidence is compressed and saved offline with the project, then synced with team updates.
        </p>
      )}
    </div>
  );
};
