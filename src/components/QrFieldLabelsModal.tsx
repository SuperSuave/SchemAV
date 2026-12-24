import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  Loader2,
  Printer,
  QrCode,
  ScanLine,
  Search,
  Square,
  X,
} from 'lucide-react';
import { Button, Chip, Input, Label } from '@heroui/react';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import {
  FieldQrItem,
  FieldQrTarget,
  collectFieldQrItems,
  resolveFieldQrInput,
} from '../utils/fieldQr';
import { encodeQr, qrToSvgString } from '../utils/qrCode';
import {
  buildFieldQrLabelPdf,
  buildFieldQrPrintHtml,
  generateFieldQrLabelCsv,
} from '../utils/fieldQrPdf';
import { triggerBlobDownload } from '../utils/handoverPackage';

interface QrFieldLabelsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onNavigate: (target: FieldQrTarget) => void;
}

interface BarcodeResult {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<BarcodeResult[]>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

interface ActiveScanState {
  stream: MediaStream;
  timer: number;
}

const KIND_FILTER_OPTIONS = [
  { value: 'all', label: 'All Labels' },
  { value: 'cable', label: 'Cables' },
  { value: 'device', label: 'Devices' },
];

export const QrFieldLabelsModal: React.FC<QrFieldLabelsModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onNavigate,
}) => {
  const items = useMemo(() => collectFieldQrItems(sheets, metadata), [sheets, metadata]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanActive, setScanActive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportBusy, setExportBusy] = useState<'pdf' | 'print' | 'csv' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanRef = useRef<ActiveScanState | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.sheetName.toLowerCase().includes(q) ||
        item.sheetNumber.toLowerCase().includes(q)
      );
    });
  }, [items, kindFilter, searchQuery]);

  const selectedItems = useMemo(
    () => items.filter((item) => selectedKeys.has(item.key)),
    [items, selectedKeys]
  );

  const activeItem: FieldQrItem | null = useMemo(() => {
    if (activeKey) {
      const found = items.find((item) => item.key === activeKey);
      if (found) return found;
    }
    return selectedItems[0] || filteredItems[0] || null;
  }, [activeKey, items, selectedItems, filteredItems]);

  const previewQrSvg = useMemo(() => {
    if (!activeItem) return '';
    try {
      return qrToSvgString(encodeQr(activeItem.link), { size: 208, quietZone: 4 });
    } catch {
      return '';
    }
  }, [activeItem]);

  const stopScanner = () => {
    const scan = scanRef.current;
    if (scan) {
      window.clearInterval(scan.timer);
      scan.stream.getTracks().forEach((track) => track.stop());
      scanRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScanActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopScanner();
      return;
    }
    setSelectedKeys(new Set(items.map((item) => item.key)));
    setActiveKey(items[0]?.key || null);
    setKindFilter('all');
    setSearchQuery('');
    setManualInput('');
    setScanError(null);
    setActionError(null);
    setCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, []);

  const handleClose = () => {
    stopScanner();
    onClose();
  };

  const navigateToTarget = (target: FieldQrTarget) => {
    stopScanner();
    onNavigate(target);
    onClose();
  };

  const toggleItem = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setActiveKey(key);
  };

  const handleSelectAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      const allSelected = filteredItems.every((item) => next.has(item.key));
      for (const item of filteredItems) {
        if (allSelected) next.delete(item.key);
        else next.add(item.key);
      }
      return next;
    });
  };

  const handleManualOpen = () => {
    setScanError(null);
    const resolved = resolveFieldQrInput(manualInput, items);
    if (!resolved) {
      setScanError('Enter a SchemAV QR link, or type a cable ID / device tag from this project.');
      return;
    }
    if ('key' in resolved) {
      navigateToTarget(resolved.target);
    } else {
      navigateToTarget(resolved);
    }
  };

  const handleStartScanner = async () => {
    setScanError(null);
    if (scanActive) {
      stopScanner();
      return;
    }
    const detectorCtor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
      .BarcodeDetector;
    if (!detectorCtor) {
      setScanError(
        'Camera QR scanning is not supported in this browser. Use the phone camera on the printed link, or type the tag below.'
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError('Camera access is not available in this browser. Type the asset or cable tag below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => {});
      const detector = new detectorCtor({ formats: ['qr_code'] });
      setScanActive(true);
      const timer = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (!codes.length) return;
          const raw = codes[0].rawValue || '';
          const resolved = resolveFieldQrInput(raw, items);
          if (resolved) {
            if ('key' in resolved) navigateToTarget(resolved.target);
            else navigateToTarget(resolved);
          } else {
            setScanError('Scanned QR code is not a SchemAV field label for this project.');
          }
        } catch {
          // Ignore individual frame detection errors.
        }
      }, 450);
      scanRef.current = { stream, timer };
    } catch (error) {
      setScanError(
        error instanceof Error
          ? `Could not start camera: ${error.message}`
          : 'Could not start the camera.'
      );
    }
  };

  const handleCopyLink = async () => {
    if (!activeItem) return;
    try {
      await navigator.clipboard.writeText(activeItem.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionError('Could not copy the link. Select and copy it manually from the preview.');
    }
  };

  const handleDownloadPdf = async () => {
    if (selectedItems.length === 0) return;
    setExportBusy('pdf');
    setActionError(null);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 30));
      const doc = buildFieldQrLabelPdf(selectedItems, metadata.name);
      const blob = doc.output('blob');
      const safeName = metadata.name.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'Project';
      triggerBlobDownload(blob, `SchemAV_Field_QR_Labels_${safeName}.pdf`);
      setActionError(null);
    } catch (error) {
      setActionError(
        error instanceof Error ? `Could not build QR label PDF: ${error.message}` : 'Could not build QR label PDF.'
      );
    } finally {
      setExportBusy(null);
    }
  };

  const handleDownloadCsv = () => {
    if (selectedItems.length === 0) return;
    setActionError(null);
    try {
      const csv = generateFieldQrLabelCsv(selectedItems);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const safeName = metadata.name.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'Project';
      triggerBlobDownload(blob, `SchemAV_Field_QR_Data_${safeName}.csv`);
    } catch (error) {
      setActionError(
        error instanceof Error ? `Could not build QR label CSV: ${error.message}` : 'Could not build QR label CSV.'
      );
    }
  };

  const handlePrintLabels = async () => {
    if (selectedItems.length === 0) return;
    setExportBusy('print');
    setActionError(null);
    try {
      const html = buildFieldQrPrintHtml(selectedItems, metadata.name);
      const printWindow = window.open('', '_blank', 'width=900,height=1100');
      if (!printWindow) {
        setActionError('Popup blocked. Allow popups or download the QR label PDF instead.');
        return;
      }
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
    } catch (error) {
      setActionError(
        error instanceof Error ? `Could not open print sheet: ${error.message}` : 'Could not open print sheet.'
      );
    } finally {
      setExportBusy(null);
    }
  };

  const allVisibleSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedKeys.has(item.key));

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title="Field QR Labels & Scan-to-Open"
      subtitle="Print scannable labels and jump straight to a cable or device in the commissioning workspace"
      icon={<QrCode className="w-4 h-4" />}
      maxWidthClass="max-w-4xl"
      footer={
        <>
          <span className="hidden sm:inline text-[11px] text-muted font-mono">
            {selectedItems.length} of {items.length} label{items.length === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
            <Button size="sm" variant="secondary" onPress={handleClose}>
              Close
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={selectedItems.length === 0 || exportBusy !== null}
              onPress={handleDownloadCsv}
              className="gap-1.5"
              aria-label="Export QR label data CSV for DYMO or Brother label software"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Label CSV</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={selectedItems.length === 0 || exportBusy !== null}
              onPress={() => void handlePrintLabels()}
              className="gap-1.5"
            >
              {exportBusy === 'print' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              <span>Print Label Sheet</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              isDisabled={selectedItems.length === 0 || exportBusy !== null}
              onPress={() => void handleDownloadPdf()}
              className="gap-1.5"
            >
              {exportBusy === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>Download QR Label PDF</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Scan-to-open */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <ScanLine className="w-3.5 h-3.5 text-sky-400" />
              Scan a QR Label or Enter a Tag
            </h3>
            <span className="text-[10px] text-muted font-mono">
              Deep link: project → sheet → item
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={scanActive ? 'secondary' : 'primary'}
                  onPress={() => void handleStartScanner()}
                  className="gap-1.5"
                >
                  {scanActive ? (
                    <Square className="w-3.5 h-3.5" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>{scanActive ? 'Stop Camera' : 'Scan with Camera'}</span>
                </Button>
                <span className="text-[10px] text-muted">
                  Uses the device camera and built-in QR detection where supported.
                </span>
              </div>
              <div className="relative rounded-lg overflow-hidden border border-border bg-black/60 aspect-video max-h-40 flex items-center justify-center">
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${scanActive ? 'block' : 'hidden'}`}
                />
                {!scanActive && (
                  <div className="text-[11px] text-muted flex flex-col items-center gap-1.5 p-3 text-center">
                    <QrCode className="w-6 h-6 text-sky-400/70" />
                    <span>Camera preview appears here when scanning starts.</span>
                  </div>
                )}
                {scanActive && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-24 h-24 border-2 border-sky-400/80 rounded-lg shadow-[0_0_0_999px_rgba(0,0,0,0.25)]" />
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-[11px] text-muted">Paste scanned link or type a cable ID / device tag</Label>
              <div className="flex items-center gap-1.5">
                <Input
                  aria-label="QR link or asset tag"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleManualOpen();
                  }}
                  placeholder="AV-101-C01 or DSP-01 or QR link"
                  className="flex-1 font-mono"
                />
                <Button size="sm" variant="secondary" onPress={handleManualOpen} className="h-8 px-2.5 gap-1.5 shrink-0">
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open</span>
                </Button>
              </div>
              <p className="text-[11px] text-muted leading-relaxed">
                Scanning opens the project, switches to the right sheet, enters Commissioning mode, and
                selects the item so you can log status and attach evidence.
              </p>
              {scanError && (
                <p role="alert" className="text-[11px] text-amber-300 leading-relaxed">
                  {scanError}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Label builder */}
        <section className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-3">
          <div className="rounded-xl border border-border bg-background/60 overflow-hidden flex flex-col min-h-[300px]">
            <div className="p-3 border-b border-border space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    aria-label="Search QR label items"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search tag, route, or sheet..."
                    className="w-full pl-8"
                  />
                </div>
                <div className="w-32 shrink-0">
                  <AppSelect
                    ariaLabel="Label kind filter"
                    value={kindFilter}
                    onChange={setKindFilter}
                    options={KIND_FILTER_OPTIONS}
                    size="sm"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  disabled={filteredItems.length === 0}
                  className="text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer disabled:opacity-40"
                >
                  {allVisibleSelected ? 'Clear visible selection' : 'Select all visible'}
                </button>
                <span className="text-[10px] text-muted font-mono">
                  {filteredItems.length} shown · {items.length} total
                </span>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto max-h-72 divide-y divide-separator">
              {filteredItems.length === 0 ? (
                <div className="p-6 text-center text-muted text-[11px] space-y-1">
                  <p className="text-foreground font-medium">No field items found</p>
                  <p>
                    {items.length === 0
                      ? 'Add cables or devices to the schematic to generate scannable labels.'
                      : 'Try a different search or label type.'}
                  </p>
                </div>
              ) : (
                filteredItems.map((item) => {
                  const selected = selectedKeys.has(item.key);
                  const active = activeItem?.key === item.key;
                  return (
                    <div
                      key={item.key}
                      className={`flex items-center gap-2 px-3 py-2 transition-colors ${
                        active ? 'bg-accent/10' : 'hover:bg-surface-secondary/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleItem(item.key)}
                        aria-label={`Include ${item.label} in label sheet`}
                        className="accent-sky-500 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setActiveKey(item.key)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0 ${
                              item.kind === 'cable'
                                ? 'bg-sky-500/15 text-sky-300'
                                : 'bg-violet-500/15 text-violet-300'
                            }`}
                          >
                            {item.kind === 'cable' ? 'CABLE' : 'DEVICE'}
                          </span>
                          <span className="font-mono font-semibold text-foreground truncate">
                            {item.label}
                          </span>
                        </div>
                        <div className="text-[10px] text-muted truncate mt-0.5">
                          {item.sheetNumber} · {item.subtitle}
                        </div>
                      </button>
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        <span className="text-[9px] font-mono text-muted">{item.status}</span>
                        {item.evidenceCount > 0 && (
                          <span className="text-[9px] font-mono text-emerald-300">
                            {item.evidenceCount} evidence
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background/60 p-3.5 flex flex-col items-center text-center gap-2.5">
            {activeItem ? (
              <>
                <div className="flex items-center gap-2">
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-sky-300">
                    {activeItem.kind === 'cable' ? 'Cable Label' : 'Device Label'}
                  </Chip>
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono">
                    QR v{(() => { try { return encodeQr(activeItem.link).version; } catch { return '-'; } })()}
                  </Chip>
                </div>
                <div
                  className="w-44 h-44 rounded-lg overflow-hidden bg-white p-2 border border-border"
                  aria-label={`QR code for ${activeItem.label}`}
                  dangerouslySetInnerHTML={{
                    __html: previewQrSvg || '<div class="text-[10px] text-rose-500 p-4">QR content too long</div>',
                  }}
                />
                <div className="min-w-0 w-full">
                  <div className="font-mono font-semibold text-foreground truncate">{activeItem.label}</div>
                  <div className="text-[11px] text-muted truncate">{activeItem.subtitle}</div>
                  <div className="text-[10px] text-muted font-mono mt-0.5">
                    {activeItem.sheetNumber} · {activeItem.sheetName} · {activeItem.status}
                  </div>
                </div>
                <div className="w-full rounded-lg border border-border bg-surface-secondary/40 px-2 py-1.5 text-[9px] font-mono text-muted break-all max-h-16 overflow-y-auto text-left">
                  {activeItem.link}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => void handleCopyLink()}
                    className="h-7 px-2 text-[11px] rounded-md gap-1.5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy Link'}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => navigateToTarget(activeItem.target)}
                    className="h-7 px-2 text-[11px] rounded-md gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Target</span>
                  </Button>
                </div>
                {!selectedKeys.has(activeItem.key) && (
                  <p className="text-[10px] text-amber-300">
                    Not in the label sheet.{' '}
                    <button
                      type="button"
                      className="underline cursor-pointer"
                      onClick={() => toggleItem(activeItem.key)}
                    >
                      Add it
                    </button>
                  </p>
                )}
              </>
            ) : (
              <div className="py-10 text-muted text-[11px] space-y-1">
                <QrCode className="w-8 h-8 mx-auto text-muted/60" />
                <p>Select a cable or device to preview its QR label.</p>
              </div>
            )}
          </div>
        </section>

        {actionError && (
          <p role="alert" className="text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10">
            {actionError}
          </p>
        )}

        <p className="text-[10px] text-muted leading-relaxed">
          Labels encode a deep link with the project, sheet, and item ids. Phone cameras open the link
          directly in SchemAV, while the in-app scanner also accepts compact offline URIs. No internet
          connection is needed to print or scan labels. The label CSV includes each tag, sheet,
          details, and QR link for DYMO Connect, Brother P-Touch Editor, or other label software that
          imports CSV data.
        </p>
      </div>
    </AppModal>
  );
};
