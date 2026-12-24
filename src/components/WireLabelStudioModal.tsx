import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileDown,
  Printer,
  Tag,
} from 'lucide-react';
import {
  Button,
  SearchField,
  Separator,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import {
  CableCommissioningStatus,
  CanvasSheet,
  ProjectMetadata,
} from '../types/cad';
import {
  DEFAULT_WIRE_LABEL_CONFIG,
  WIRE_LABEL_FONT_SIZES,
  WIRE_LABEL_REPEAT_OPTIONS,
  WireLabelConfig,
  WireLabelCopiesPerCable,
  WireLabelFontSizePt,
  WireLabelPrinterProfile,
  WireLabelRepeatLines,
  auditWireLabels,
  createLs8eqReferencePdf,
  createWireLabelSheetPdf,
  filterCablesForWireLabels,
  generatePrinterCsvForConfig,
  getPresetById,
  getPresetsForProfile,
  getTiaSignalAccentHex,
  resolveEffectiveRepeatLines,
} from '../utils/wireLabels';
import { CABLE_STATUS_META, getCableCommissioningStatus, getUniqueProjectCables } from '../utils/commissioning';
import { AppCheckbox, AppModal, AppSelect } from './ui/HeroHelpers';

interface WireLabelStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  metadata: ProjectMetadata;
  initialFocusCableId?: string | null;
}

const SIGNAL_OPTIONS = [
  { value: 'all', label: 'All Signals' },
  { value: 'video', label: 'Video' },
  { value: 'network', label: 'Network' },
  { value: 'audio-line', label: 'Line Audio' },
  { value: 'audio-mic', label: 'Microphone' },
  { value: 'audio-speaker', label: 'Speaker' },
  { value: 'dante', label: 'Dante' },
  { value: 'control', label: 'Control' },
  { value: 'usb', label: 'USB' },
  { value: 'power', label: 'Power' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'unpulled', label: 'Unpulled Only' },
  { value: 'pulled', label: 'Pulled' },
  { value: 'terminated', label: 'Terminated' },
  { value: 'tested', label: 'Continuity Tested' },
  { value: 'verified', label: 'Signal Verified' },
  { value: 'fault', label: 'Fault / Re-Term' },
];

const PROFILE_META: Record<
  WireLabelPrinterProfile,
  {
    label: string;
    shortLabel: string;
    setupTitle: string;
    setupSteps: (part: string, pt: number, repeatMode: WireLabelRepeatLines, effectiveLines: number) => string;
  }
> = {
  'panduit-ls8eq': {
    label: 'Panduit PanTher LS8EQ',
    shortLabel: 'Panduit LS8EQ',
    setupTitle: 'PanTher LS8EQ · Auto-Repeat & Easy-Mark Plus™',
    setupSteps: (part, pt, repeatMode, effectiveLines) =>
      repeatMode === 'auto'
        ? `Load P1™ cassette ${part} at ${pt} pt. Type or import a single Cable_ID line — LS8EQ Cable Wrap automatically repeats it until the print window is full (${effectiveLines} lines at ${pt} pt). Use Easy-Mark Plus™ USB CSV import or print the QWERTY Field Reference sheet.`
        : `Load P1™ cassette ${part}. In Easy-Mark Plus™, open File → Import External Data, select the exported CSV, map Line_1–Line_${effectiveLines} inside the white print zone at ${pt} pt bold monospace, and transfer via USB.`,
  },
  'pdf-sheet': {
    label: 'PDF Wrap-Around Sheet',
    shortLabel: 'PDF Sheet',
    setupTitle: 'Vector PDF Print Calibration',
    setupSteps: (part, pt, repeatMode, effectiveLines) =>
      `Print at 100% Actual Size (disable "Fit to Page") on self-laminating sheets (${part}). Typography renders strictly at ${pt} pt (${repeatMode === 'auto' ? `Auto-fill ${effectiveLines}×` : `${effectiveLines}×`} stacked Cable ID) with crop marks and laminate fold guides.`,
  },
  brady: {
    label: 'Brady Workstation',
    shortLabel: 'Brady B-427',
    setupTitle: 'Brady Workstation · B-427 Self-Laminating Import',
    setupSteps: (part, pt, repeatMode, effectiveLines) =>
      repeatMode === 'auto'
        ? `Select media ${part} in Brady Workstation (WireMark). Import the single-line CableID CSV with Repeat-to-Fill enabled at ${pt} pt (${effectiveLines} lines inside the white print zone).`
        : `Select media ${part} in Brady Workstation (Text Labels or WireMark). Use Excel/CSV Import, bind WireID_Line1–WireID_Line${effectiveLines} inside the white print window at ${pt} pt bold monospace.`,
  },
  'brother-ptouch': {
    label: 'Brother P-Touch Editor',
    shortLabel: 'Brother P-Touch',
    setupTitle: 'Brother P-Touch Editor · TZe Flexible ID CSV',
    setupSteps: (part, pt, repeatMode, effectiveLines) =>
      repeatMode === 'auto'
        ? `Load ${part} tape in Cable Wrap mode. Connect the UTF-8 BOM CSV and bind the single CableID column at ${pt} pt — Cable Wrap auto-repeats it across ${effectiveLines} lines.`
        : `Load ${part} tape and switch to Cable Wrap mode. Choose File → Database → Connect (UTF-8 BOM CSV pre-encoded), map Line1–Line${effectiveLines} at ${pt} pt bold monospace.`,
  },
  dymo: {
    label: 'DYMO Rhino / LabelWriter',
    shortLabel: 'DYMO Rhino',
    setupTitle: 'DYMO Connect / DYMO ID · Rhino Tape CSV',
    setupSteps: (part, pt, repeatMode, effectiveLines) =>
      repeatMode === 'auto'
        ? `Load ${part} tape. In DYMO Connect or DYMO ID, import the UTF-8 BOM CSV as label data, map the Label column to the label text at ${pt} pt bold, and print one label per row (${effectiveLines}× repeat fits the print window).`
        : `Load ${part} tape. Import the UTF-8 BOM CSV as label data, map Line 1–Line ${effectiveLines} to stacked text lines at ${pt} pt bold, and print one label per row.`,
  },
};

export const WireLabelStudioModal: React.FC<WireLabelStudioModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  metadata,
  initialFocusCableId,
}) => {
  const [config, setConfig] = useState<WireLabelConfig>(DEFAULT_WIRE_LABEL_CONFIG);
  const [sheetScope, setSheetScope] = useState<'all' | 'current'>('all');
  const [signalFilter, setSignalFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CableCommissioningStatus>('all');
  const [search, setSearch] = useState('');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [previewCableId, setPreviewCableId] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);

  const allProjectEntries = useMemo(() => getUniqueProjectCables(sheets), [sheets]);

  const filteredEntries = useMemo(
    () =>
      filterCablesForWireLabels(sheets, {
        sheetScope,
        activeSheetId,
        signalFilter,
        statusFilter,
        search,
      }),
    [sheets, sheetScope, activeSheetId, signalFilter, statusFilter, search]
  );

  useEffect(() => {
    if (!isOpen) return;
    setExcludedIds(new Set());
    setExportFeedback(null);
    if (initialFocusCableId) {
      setPreviewCableId(initialFocusCableId);
    } else if (allProjectEntries.length > 0) {
      setPreviewCableId(allProjectEntries[0].cable.id);
    }
  }, [isOpen, initialFocusCableId, allProjectEntries]);

  const selectedEntries = useMemo(
    () => filteredEntries.filter((e) => !excludedIds.has(e.cable.id)),
    [filteredEntries, excludedIds]
  );

  const activePreset = useMemo(() => getPresetById(config.presetId), [config.presetId]);
  const profilePresets = useMemo(
    () => getPresetsForProfile(config.printerProfile),
    [config.printerProfile]
  );

  const audit = useMemo(
    () =>
      auditWireLabels(
        selectedEntries,
        allProjectEntries,
        activePreset,
        config.fontSizePt,
        config.repeatLines
      ),
    [selectedEntries, allProjectEntries, activePreset, config.fontSizePt, config.repeatLines]
  );

  const previewEntry = useMemo(() => {
    const match =
      selectedEntries.find((e) => e.cable.id === previewCableId) ||
      filteredEntries.find((e) => e.cable.id === previewCableId);
    return match || selectedEntries[0] || filteredEntries[0] || null;
  }, [selectedEntries, filteredEntries, previewCableId]);

  const handleProfileChange = (nextProfile: WireLabelPrinterProfile) => {
    const presets = getPresetsForProfile(nextProfile);
    const first = presets[0];
    setConfig((prev) => ({
      ...prev,
      printerProfile: nextProfile,
      presetId: first ? first.id : prev.presetId,
      includeColorBar: nextProfile === 'pdf-sheet' ? prev.includeColorBar : false,
    }));
  };

  const handleToggleCable = (cableId: string, checked: boolean) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.delete(cableId);
      else next.add(cableId);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      filteredEntries.forEach((e) => next.delete(e.cable.id));
      return next;
    });
  };

  const handleClearFiltered = () => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      filteredEntries.forEach((e) => next.add(e.cable.id));
      return next;
    });
  };

  const showToast = (msg: string) => {
    setExportFeedback(msg);
    window.setTimeout(() => setExportFeedback(null), 3500);
  };

  const handleDownloadPdfSheet = () => {
    if (selectedEntries.length === 0) return;
    const pdfConfig: WireLabelConfig =
      config.printerProfile === 'pdf-sheet'
        ? config
        : {
            ...config,
            presetId: activePreset.totalHeightIn >= 2.0 ? 'pdf-letter-1x225' : 'pdf-letter-1x150',
          };
    const doc = createWireLabelSheetPdf(selectedEntries, metadata, pdfConfig);
    const slug = (metadata.name || 'SchemAV').replace(/[^a-zA-Z0-9_-]/g, '_');
    doc.save(`${slug}_WireLabels_${config.fontSizePt}pt.pdf`);
    showToast(`Downloaded PDF sheet (${selectedEntries.length * config.copiesPerCable} labels)`);
  };

  const handleDownloadCsv = () => {
    if (selectedEntries.length === 0) return;
    const { content, filename, mimeType } = generatePrinterCsvForConfig(selectedEntries, config);
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloaded ${filename}`);
  };

  const handleDownloadLs8eqRefPdf = () => {
    if (selectedEntries.length === 0) return;
    const doc = createLs8eqReferencePdf(selectedEntries, metadata, config);
    const slug = (metadata.name || 'SchemAV').replace(/[^a-zA-Z0-9_-]/g, '_');
    doc.save(`${slug}_Panduit_LS8EQ_Field_Reference.pdf`);
    showToast(`Downloaded LS8EQ Handheld Reference PDF (${selectedEntries.length} cables)`);
  };

  const totalLabelsToPrint = selectedEntries.length * config.copiesPerCable;
  const effectiveRepeatLines = resolveEffectiveRepeatLines(
    activePreset,
    config.fontSizePt,
    config.repeatLines
  );

  // True-to-scale SVG geometry (scaled at 1.5x physical scale = 144 px/in for crisp inspection)
  const previewScalePxPerIn = 144;
  const svgLabelW = Math.round(activePreset.widthIn * previewScalePxPerIn);
  const svgLabelH = Math.round(activePreset.totalHeightIn * previewScalePxPerIn);
  const svgPrintH = Math.round(activePreset.printZoneHeightIn * previewScalePxPerIn);
  const padSvg = 26;
  const svgCanvasW = svgLabelW + padSvg * 2;
  const svgCanvasH = svgLabelH + padSvg * 2;
  const fontPxScaled = Number(((config.fontSizePt / 72) * previewScalePxPerIn).toFixed(1));
  const svgPrintPadY = 3;
  const svgUsablePrintH = Math.max(12, svgPrintH - svgPrintPadY * 2);
  const svgLineSlotH = svgUsablePrintH / effectiveRepeatLines;
  const svgRenderFontPx = Number(Math.min(fontPxScaled, svgLineSlotH * 0.88).toFixed(1));

  const previewCableTag = previewEntry?.cable.cableIdTag || 'V1001';
  const previewIsOverflow =
    previewEntry !== null && audit.overflowCableIds.includes(previewEntry.cable.id);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Printable Wire-Label Studio (AVIXA F501.01 / ANSI/TIA-606-C)"
      subtitle="Strict Cable-ID-only wrap-around markers · Panduit PanTher LS8EQ, Vector PDF Sheets, Brady, Brother P-Touch & DYMO"
      icon={<Tag className="w-4 h-4 text-sky-400" />}
      maxWidthClass="max-w-6xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      footer={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-muted">
            <span data-testid="wire-label-summary-count">
              <strong className="text-foreground">{selectedEntries.length}</strong> cables ·{' '}
              <strong className="text-sky-300">{totalLabelsToPrint}</strong> labels (
              {config.copiesPerCable}× {config.copiesPerCable === 2 ? 'both ends' : 'single end'})
            </span>
            <span aria-hidden="true">·</span>
            <span>{activePreset.partNumber}</span>
            <span aria-hidden="true">·</span>
            <span data-testid="wire-label-repeat-summary">
              {config.fontSizePt} pt ·{' '}
              {config.repeatLines === 'auto'
                ? `Auto (${effectiveRepeatLines}×)`
                : `${effectiveRepeatLines}× repeat`}
            </span>
            {exportFeedback && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-400 font-sans font-medium">{exportFeedback}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {config.printerProfile === 'panduit-ls8eq' && (
              <Button
                size="sm"
                variant="secondary"
                onPress={handleDownloadLs8eqRefPdf}
                isDisabled={selectedEntries.length === 0}
                className="h-8 px-3 text-xs rounded-lg border border-border gap-1.5 whitespace-nowrap"
              >
                <ClipboardList className="w-3.5 h-3.5 text-amber-400" />
                <span>LS8EQ Quick-Entry PDF</span>
              </Button>
            )}

            {config.printerProfile !== 'pdf-sheet' && (
              <Button
                size="sm"
                variant="primary"
                onPress={handleDownloadCsv}
                isDisabled={selectedEntries.length === 0}
                className="h-8 px-3 text-xs rounded-lg gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {config.printerProfile === 'panduit-ls8eq'
                    ? 'Export Easy-Mark Plus™ CSV'
                    : config.printerProfile === 'brady'
                    ? 'Export Brady CSV'
                    : config.printerProfile === 'dymo'
                    ? 'Export DYMO CSV'
                    : 'Export P-Touch CSV'}
                </span>
              </Button>
            )}

            <Button
              size="sm"
              variant={config.printerProfile === 'pdf-sheet' ? 'primary' : 'secondary'}
              onPress={handleDownloadPdfSheet}
              isDisabled={selectedEntries.length === 0}
              className="h-8 px-3 text-xs rounded-lg border border-border gap-1.5 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Download PDF Label Sheet</span>
            </Button>

            <Button size="sm" variant="ghost" onPress={onClose} className="h-8 px-2.5 text-xs">
              Close
            </Button>
          </div>
        </>
      }
    >
      <div className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Printer Profile, Cassette, Typography & Scope Filters */}
        <div className="w-full lg:w-[440px] border-b lg:border-b-0 lg:border-r border-border flex flex-col overflow-hidden shrink-0 bg-background/40">
          <div className="p-4 space-y-4 overflow-y-auto flex-1 text-xs">
            {/* Printer Profile Switcher */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5 text-sky-400" />
                  <span>Target Printer Profile</span>
                </span>
                <span className="text-[10px] font-mono text-muted">
                  AVIXA F501.01
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Wire Label Printer Profile">
                {(['panduit-ls8eq', 'pdf-sheet', 'brady', 'brother-ptouch', 'dymo'] as WireLabelPrinterProfile[]).map(
                  (prof) => {
                    const isSelected = config.printerProfile === prof;
                    return (
                      <button
                        key={prof}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleProfileChange(prof)}
                        className={`h-8 px-2.5 rounded-lg border text-left text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                          isSelected
                            ? 'bg-accent/15 border-sky-400/70 text-sky-200 font-semibold'
                            : 'bg-background border-border text-muted hover:text-foreground hover:border-slate-500'
                        }`}
                      >
                        {PROFILE_META[prof].label}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Cassette / Media Preset */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-muted block">
                Cassette / Media Preset
              </span>
              <div className="space-y-1.5" role="radiogroup" aria-label="Cassette Media Preset">
                {profilePresets.map((preset) => {
                  const isSelected = config.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setConfig((prev) => ({ ...prev, presetId: preset.id }))}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-accent/15 border-sky-400/70 text-foreground'
                          : 'bg-background/80 border-border text-foreground/90 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-foreground">
                          {preset.partNumber}
                        </span>
                        <span className="font-mono text-[10px] text-sky-300 tabular-nums shrink-0">
                          {preset.widthIn.toFixed(2)}&quot; × {preset.totalHeightIn.toFixed(2)}&quot;
                        </span>
                      </div>
                      <p className="text-[10.5px] text-muted mt-0.5 truncate">{preset.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <Separator />

            {/* Formatting Controls: Font Size (8 pt default), Repeat Lines (Auto default), Copies (2× default) */}
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted">Font Size (pt)</span>
                  <span className="font-mono text-[10px] text-muted tabular-nums">
                    Fits ≤ {audit.maxChars} chars · Default 8 pt (LS8EQ)
                  </span>
                </div>
                <ToggleButtonGroup
                  aria-label="Wire Label Font Size"
                  selectionMode="single"
                  disallowEmptySelection
                  size="sm"
                  selectedKeys={new Set([String(config.fontSizePt)])}
                  onSelectionChange={(keys) => {
                    const first = Array.from(keys)[0];
                    if (first) {
                      setConfig((prev) => ({
                        ...prev,
                        fontSizePt: Number(first) as WireLabelFontSizePt,
                      }));
                    }
                  }}
                  className="w-full !grid grid-cols-6 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
                >
                  {WIRE_LABEL_FONT_SIZES.map((pt) => (
                    <ToggleButton
                      key={pt}
                      id={String(pt)}
                      className="w-full h-7 px-1 text-[11px] font-mono tabular-nums rounded-md justify-center whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                    >
                      {pt}pt
                    </ToggleButton>
                  ))}
                </ToggleButtonGroup>
              </div>

              <div className="grid grid-cols-[1.45fr_1fr] gap-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-muted">
                      Vertical Repeat
                    </span>
                    <span className="font-mono text-[10px] text-sky-300 tabular-nums">
                      {config.repeatLines === 'auto'
                        ? `Auto · ${effectiveRepeatLines}×`
                        : `${effectiveRepeatLines}× fixed`}
                    </span>
                  </div>
                  <ToggleButtonGroup
                    aria-label="Vertical Cable ID Repeat Lines"
                    selectionMode="single"
                    disallowEmptySelection
                    size="sm"
                    selectedKeys={new Set([String(config.repeatLines)])}
                    onSelectionChange={(keys) => {
                      const first = Array.from(keys)[0];
                      if (first) {
                        setConfig((prev) => ({
                          ...prev,
                          repeatLines:
                            first === 'auto'
                              ? 'auto'
                              : (Number(first) as WireLabelRepeatLines),
                        }));
                      }
                    }}
                    className="w-full !grid grid-cols-5 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
                  >
                    {WIRE_LABEL_REPEAT_OPTIONS.map((rep) => (
                      <ToggleButton
                        key={String(rep)}
                        id={String(rep)}
                        className="w-full h-7 px-0.5 text-[10.5px] font-mono rounded-md justify-center whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                      >
                        {rep === 'auto' ? 'Auto' : `${rep}×`}
                      </ToggleButton>
                    ))}
                  </ToggleButtonGroup>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-muted block">
                    Copies per Cable
                  </span>
                  <ToggleButtonGroup
                    aria-label="Label Copies Per Cable"
                    selectionMode="single"
                    disallowEmptySelection
                    size="sm"
                    selectedKeys={new Set([String(config.copiesPerCable)])}
                    onSelectionChange={(keys) => {
                      const first = Array.from(keys)[0];
                      if (first) {
                        setConfig((prev) => ({
                          ...prev,
                          copiesPerCable: Number(first) as WireLabelCopiesPerCable,
                        }));
                      }
                    }}
                    className="w-full !grid grid-cols-2 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
                  >
                    <ToggleButton
                      id="2"
                      className="w-full h-7 px-1 text-[10.5px] font-mono rounded-md justify-center whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                    >
                      2× Ends
                    </ToggleButton>
                    <ToggleButton
                      id="1"
                      className="w-full h-7 px-1 text-[10.5px] font-mono rounded-md justify-center whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                    >
                      1× Single
                    </ToggleButton>
                  </ToggleButtonGroup>
                </div>
              </div>

              {config.repeatLines === 'auto' && (
                <p className="text-[10.5px] text-muted leading-snug">
                  {config.printerProfile === 'panduit-ls8eq'
                    ? `Enter one line only — PanTher LS8EQ auto-repeats the Cable ID until the print window is full (${effectiveRepeatLines} lines at ${config.fontSizePt} pt).`
                    : config.printerProfile === 'dymo'
                      ? `Auto prints one Cable ID line per copy. Pick 1×–5× to print stacked Line 1–Line ${effectiveRepeatLines} text at ${config.fontSizePt} pt.`
                      : `Enter one line only — the Cable ID is repeated ${effectiveRepeatLines}× per copy to fill the print window at ${config.fontSizePt} pt.`}
                </p>
              )}

              {config.printerProfile === 'pdf-sheet' && (
                <div className="pt-1">
                  <AppCheckbox
                    isSelected={config.includeColorBar}
                    onChange={(checked) =>
                      setConfig((prev) => ({ ...prev, includeColorBar: checked }))
                    }
                    label="Include Optional TIA-606 Signal Color Bar"
                    description="Adds a subtle 0.06 in. left accent strip by signal category (PDF sheets only; off by default)"
                  />
                </div>
              )}
            </div>

            <Separator />

            {/* Inline Printer Workflow Guide */}
            <div className="p-3 rounded-lg bg-surface border border-border space-y-1">
              <div className="text-[11px] font-semibold text-foreground">
                {PROFILE_META[config.printerProfile].setupTitle}
              </div>
              <p className="text-[11px] text-muted leading-relaxed">
                {PROFILE_META[config.printerProfile].setupSteps(
                  activePreset.partNumber,
                  config.fontSizePt,
                  config.repeatLines,
                  effectiveRepeatLines
                )}
              </p>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Live True-to-Scale SVG Wrap Preview + Validation + Cable Scope Table */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-surface">
          {/* Top Half: True-to-Scale SVG Wrap Preview + AVIXA Validation Banner */}
          <div className="p-4 border-b border-border bg-background/50 flex flex-col md:flex-row items-center gap-5 shrink-0">
            {/* True-to-Scale SVG Canvas */}
            <div className="flex flex-col items-center gap-1.5 shrink-0">
              <div className="rounded-lg bg-[#0b1120] border border-border p-3 flex items-center justify-center min-w-[200px]">
                <svg
                  width={svgCanvasW}
                  height={svgCanvasH}
                  viewBox={`0 0 ${svgCanvasW} ${svgCanvasH}`}
                  role="img"
                  aria-label={`True-to-scale wrap-around label preview for ${previewCableTag}`}
                  data-testid="wire-label-svg-preview"
                >
                  {/* Dimension callouts */}
                  <text
                    x={svgCanvasW / 2}
                    y={14}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {activePreset.widthIn.toFixed(2)}&quot; width
                  </text>

                  {/* Cut crop marks */}
                  {[
                    [padSvg - 10, padSvg, padSvg - 3, padSvg],
                    [padSvg, padSvg - 10, padSvg, padSvg - 3],
                    [padSvg + svgLabelW + 3, padSvg, padSvg + svgLabelW + 10, padSvg],
                    [padSvg + svgLabelW, padSvg - 10, padSvg + svgLabelW, padSvg - 3],
                    [padSvg - 10, padSvg + svgLabelH, padSvg - 3, padSvg + svgLabelH],
                    [padSvg, padSvg + svgLabelH + 3, padSvg, padSvg + svgLabelH + 10],
                    [padSvg + svgLabelW + 3, padSvg + svgLabelH, padSvg + svgLabelW + 10, padSvg + svgLabelH],
                    [padSvg + svgLabelW, padSvg + svgLabelH + 3, padSvg + svgLabelW, padSvg + svgLabelH + 10],
                  ].map(([x1, y1, x2, y2], idx) => (
                    <line
                      key={idx}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#64748b"
                      strokeWidth="1"
                    />
                  ))}

                  {/* Clear Overlaminate Wrap Tail */}
                  {!activePreset.isHeatShrink && svgLabelH > svgPrintH && (
                    <>
                      <rect
                        x={padSvg}
                        y={padSvg + svgPrintH}
                        width={svgLabelW}
                        height={svgLabelH - svgPrintH}
                        fill="#334155"
                        fillOpacity="0.28"
                        stroke="#475569"
                        strokeWidth="1"
                      />
                      <text
                        x={padSvg + svgLabelW / 2}
                        y={padSvg + svgPrintH + (svgLabelH - svgPrintH) / 2 + 3}
                        textAnchor="middle"
                        fill="#64748b"
                        fontSize="8.5"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        CLEAR OVERLAMINATE TAIL
                      </text>
                    </>
                  )}

                  {/* White Printable Zone */}
                  <rect
                    x={padSvg}
                    y={padSvg}
                    width={svgLabelW}
                    height={svgPrintH}
                    fill="#ffffff"
                    stroke={previewIsOverflow ? '#ef4444' : '#94a3b8'}
                    strokeWidth="1.2"
                  />

                  {/* Optional TIA-606 Signal Color Bar (PDF sheets only) */}
                  {config.printerProfile === 'pdf-sheet' && config.includeColorBar && previewEntry && (
                    <rect
                      x={padSvg}
                      y={padSvg}
                      width={8}
                      height={svgPrintH}
                      fill={getTiaSignalAccentHex(
                        previewEntry.cable.signalCategory,
                        previewEntry.cable.color
                      )}
                    />
                  )}

                  {/* Laminate Boundary Guide */}
                  {!activePreset.isHeatShrink && svgLabelH > svgPrintH && (
                    <line
                      x1={padSvg}
                      y1={padSvg + svgPrintH}
                      x2={padSvg + svgLabelW}
                      y2={padSvg + svgPrintH}
                      stroke="#38bdf8"
                      strokeWidth="1.2"
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* Strict Cable-ID-Only Vertical Repeat Lines */}
                  {Array.from({ length: effectiveRepeatLines }, (_, idx) => {
                    const centerY = padSvg + svgPrintPadY + svgLineSlotH * (idx + 0.5);
                    const ly = centerY + svgRenderFontPx * 0.35;
                    const cx =
                      config.printerProfile === 'pdf-sheet' && config.includeColorBar
                        ? padSvg + 8 + (svgLabelW - 8) / 2
                        : padSvg + svgLabelW / 2;
                    return (
                      <text
                        key={idx}
                        data-testid="wire-label-preview-line"
                        x={cx}
                        y={ly}
                        textAnchor="middle"
                        fill="#0f172a"
                        fontSize={svgRenderFontPx}
                        fontWeight="700"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {previewCableTag}
                      </text>
                    );
                  })}

                  {/* Print Window Height Annotation */}
                  <text
                    x={svgCanvasW / 2}
                    y={svgCanvasH - 7}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {activePreset.printZoneHeightIn.toFixed(2)}&quot; print ·{' '}
                    {activePreset.totalHeightIn.toFixed(2)}&quot; wrap
                  </text>
                </svg>
              </div>
              <span className="text-[10.5px] font-mono text-muted">
                Previewing <strong className="text-foreground">{previewCableTag}</strong> (1.5× scale)
              </span>
            </div>

            {/* AVIXA Standards & Live Audit Panel */}
            <div className="flex-1 min-w-0 space-y-3 text-xs self-stretch flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    AVIXA F501.01 / TIA-606-C Compliance Check
                  </span>
                  {audit.issues.length === 0 ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>All Clear</span>
                    </span>
                  ) : (
                    <span
                      data-testid="wire-label-audit-warning-count"
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300 font-semibold"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{audit.issues.length} Warning{audit.issues.length === 1 ? '' : 's'}</span>
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-muted leading-relaxed">
                  Wrap-around markers print <strong className="text-foreground">Cable ID only</strong>{' '}
                  matching the Cable Schedule character-for-character (no From/To ports, signal text,
                  or QR clutter). Apply within 2–6 in. of both terminations.
                </p>
              </div>

              {audit.issues.length === 0 ? (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    All {selectedEntries.length} selected Cable IDs are unique across sheets and fit
                    cleanly inside {activePreset.partNumber} at {config.fontSizePt} pt (
                    {config.repeatLines === 'auto'
                      ? `Auto-fill ${effectiveRepeatLines}×`
                      : `${effectiveRepeatLines}× repeat`}
                    ).
                  </span>
                </div>
              ) : (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/40 space-y-1 max-h-28 overflow-y-auto">
                  {audit.issues.slice(0, 6).map((issue, idx) => (
                    <div
                      key={`${issue.cableId}-${issue.kind}-${idx}`}
                      className="text-[11px] text-amber-200 flex items-start gap-1.5"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{issue.message}</span>
                    </div>
                  ))}
                  {audit.issues.length > 6 && (
                    <div className="text-[10.5px] font-mono text-amber-300 pl-5">
                      +{audit.issues.length - 6} additional warnings
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-muted tabular-nums">
                <span>Max Chars ({config.fontSizePt}pt): <strong className="text-foreground">{audit.maxChars}</strong></span>
                <span aria-hidden="true">·</span>
                <span>Max Repeat Lines: <strong className="text-foreground">{audit.maxLines}×</strong></span>
                <span aria-hidden="true">·</span>
                <span>DPI: <strong className="text-foreground">{activePreset.dpi}</strong></span>
              </div>
            </div>
          </div>

          {/* Scope Filters Toolbar */}
          <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-surface-secondary/40 text-xs shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ToggleButtonGroup
                aria-label="Label Sheet Scope"
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([sheetScope])}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as 'all' | 'current' | undefined;
                  if (first) setSheetScope(first);
                }}
                className="bg-background p-0.5 rounded-lg border border-border"
              >
                <ToggleButton
                  id="all"
                  className="h-7 px-2 text-[11px] rounded-md whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
                >
                  All Sheets ({sheets.length})
                </ToggleButton>
                <ToggleButton
                  id="current"
                  className="h-7 px-2 text-[11px] rounded-md whitespace-nowrap data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
                >
                  Current Sheet
                </ToggleButton>
              </ToggleButtonGroup>

              <div className="w-32">
                <AppSelect
                  ariaLabel="Filter labels by signal category"
                  value={signalFilter}
                  onChange={setSignalFilter}
                  options={SIGNAL_OPTIONS}
                  size="xs"
                />
              </div>

              <div className="w-36">
                <AppSelect
                  ariaLabel="Filter labels by commissioning status"
                  value={statusFilter}
                  onChange={(val) => setStatusFilter(val as 'all' | CableCommissioningStatus)}
                  options={STATUS_OPTIONS}
                  size="xs"
                />
              </div>

              <SearchField
                aria-label="Search cables for labels"
                value={search}
                onChange={setSearch}
                className="w-44"
              >
                <SearchField.Group className="h-7 bg-field-background border border-field-border rounded-md px-2 gap-1">
                  <SearchField.SearchIcon className="w-3 h-3 text-muted shrink-0" />
                  <SearchField.Input
                    placeholder="Search Cable ID..."
                    className="text-[11px] bg-transparent text-foreground placeholder:text-field-placeholder"
                  />
                  <SearchField.ClearButton className="w-3.5 h-3.5" />
                </SearchField.Group>
              </SearchField>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                size="sm"
                variant="ghost"
                onPress={handleSelectAllFiltered}
                className="h-6 px-2 text-[11px] text-sky-300"
              >
                Select All
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onPress={handleClearFiltered}
                className="h-6 px-2 text-[11px] text-muted"
              >
                Clear
              </Button>
            </div>
          </div>

          {/* Per-Cable Checkbox Selection List */}
          <div className="flex-1 overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-background sticky top-0 border-b border-border text-[10.5px] text-muted font-semibold z-10">
                <tr>
                  <th className="py-2 pl-4 pr-2 w-10">Print</th>
                  <th className="py-2 px-2">Exact Cable ID</th>
                  <th className="py-2 px-2">From → To (Reference Only)</th>
                  <th className="py-2 px-2">Stage</th>
                  <th className="py-2 pr-4 pl-2 text-right">Fit Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator/70">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted text-xs">
                      No cables match the active filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => {
                    const checked = !excludedIds.has(entry.cable.id);
                    const status = getCableCommissioningStatus(entry.cable);
                    const statusMeta = CABLE_STATUS_META[status];
                    const isDup = audit.duplicateTags.includes(
                      entry.cable.cableIdTag.trim().toUpperCase()
                    );
                    const isOverflow = entry.cable.cableIdTag.trim().length > audit.maxChars;
                    const isPreviewed = previewEntry?.cable.id === entry.cable.id;
                    const fromTag =
                      entry.fromDevice?.deviceTag || entry.fromDevice?.model || 'Src';
                    const toTag = entry.toDevice?.deviceTag || entry.toDevice?.model || 'Dst';

                    return (
                      <tr
                        key={entry.cable.id}
                        onClick={() => setPreviewCableId(entry.cable.id)}
                        className={`cursor-pointer transition-colors ${
                          isPreviewed
                            ? 'bg-accent/12'
                            : 'hover:bg-surface-secondary/60'
                        }`}
                      >
                        <td
                          className="py-2 pl-4 pr-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Include ${entry.cable.cableIdTag} in label batch`}
                            checked={checked}
                            onChange={(e) => handleToggleCable(entry.cable.id, e.target.checked)}
                            className="h-3.5 w-3.5 accent-sky-500 cursor-pointer rounded"
                          />
                        </td>
                        <td className="py-2 px-2 font-mono font-semibold text-foreground whitespace-nowrap">
                          {entry.cable.cableIdTag}
                        </td>
                        <td className="py-2 px-2 font-mono text-[10.5px] text-muted truncate max-w-[240px]">
                          {fromTag}:{entry.fromPortName} → {toTag}:{entry.toPortName}
                        </td>
                        <td className={`py-2 px-2 font-mono text-[10.5px] whitespace-nowrap ${statusMeta.textClass}`}>
                          {statusMeta.shortLabel}
                        </td>
                        <td className="py-2 pr-4 pl-2 text-right font-mono text-[10.5px] whitespace-nowrap">
                          {isDup ? (
                            <span className="text-rose-400 font-semibold">Duplicate ID</span>
                          ) : isOverflow ? (
                            <span className="text-amber-300 font-semibold">
                              Overflow ({entry.cable.cableIdTag.trim().length}/{audit.maxChars})
                            </span>
                          ) : (
                            <span className="text-emerald-400">Fits OK</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppModal>
  );
};
