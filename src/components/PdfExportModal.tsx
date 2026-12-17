import React, { useState, useEffect, useMemo } from 'react';
import { CanvasSheet, EuroblockDisplayMode, ProjectMetadata } from '../types/cad';
import { exportProjectToPdf, PdfExportOptions } from '../utils/pdfExport';
import { collectProjectTerminationUsage } from '../data/terminationDetails';
import { computeTerminationDetailPageCount } from '../utils/terminationPdfExport';
import {
  DEFAULT_PDF_PAGE_CONFIG,
  MAX_CUSTOM_IN,
  MAX_CUSTOM_MM,
  MIN_CUSTOM_IN,
  MIN_CUSTOM_MM,
  PdfCustomUnit,
  PdfPageConfig,
  PdfPageOrientation,
  PdfPageSeries,
  PdfPageSizeId,
  formatInches,
  formatMm,
  getPagePreset,
  getPresetsBySeries,
  normalizePageSizeId,
  resolvePdfPageDimensions,
} from '../utils/pdfPageSizes';
import { ArrowLeftRight, FileDown } from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Separator,
  Surface,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { AppCheckbox, AppModal } from './ui/HeroHelpers';

interface PdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
  euroblockMode?: EuroblockDisplayMode;
}

const STORAGE_KEY = 'schemav_pdf_page_config_v1';

function loadSavedPageConfig(): PdfPageConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PDF_PAGE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<PdfPageConfig>;
    return {
      pageSize: normalizePageSizeId(parsed.pageSize),
      orientation: parsed.orientation === 'portrait' ? 'portrait' : 'landscape',
      customWidth: typeof parsed.customWidth === 'number' ? parsed.customWidth : 42,
      customHeight: typeof parsed.customHeight === 'number' ? parsed.customHeight : 30,
      customUnit: parsed.customUnit === 'mm' ? 'mm' : 'in',
    };
  } catch {
    return DEFAULT_PDF_PAGE_CONFIG;
  }
}

function getSeriesForPageSize(pageSize: PdfPageSizeId): PdfPageSeries {
  if (pageSize === 'custom') return 'custom';
  return getPagePreset(pageSize)?.series ?? 'arch';
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onUpdateMetadata,
  euroblockMode = 'wired',
}) => {
  const [selectedSheetIds, setSelectedSheetIds] = useState<string[]>(sheets.map((s) => s.id));
  const [includeCableSchedule, setIncludeCableSchedule] = useState(true);
  const [includeBom, setIncludeBom] = useState(true);
  const [includeTerminationDetails, setIncludeTerminationDetails] = useState(true);
  const [includeAsBuiltReport, setIncludeAsBuiltReport] = useState(false);

  const [pageConfig, setPageConfig] = useState<PdfPageConfig>(loadSavedPageConfig);
  const [activeSeries, setActiveSeries] = useState<PdfPageSeries>(() =>
    getSeriesForPageSize(loadSavedPageConfig().pageSize)
  );
  const [customWidthInput, setCustomWidthInput] = useState<string>(() =>
    String(loadSavedPageConfig().customWidth ?? 42)
  );
  const [customHeightInput, setCustomHeightInput] = useState<string>(() =>
    String(loadSavedPageConfig().customHeight ?? 30)
  );

  const [isExporting, setIsExporting] = useState(false);
  const [formMeta, setFormMeta] = useState<ProjectMetadata>(metadata);

  useEffect(() => {
    if (isOpen) {
      setSelectedSheetIds(sheets.map((s) => s.id));
      setFormMeta(metadata);
    }
  }, [isOpen, sheets, metadata]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pageConfig));
    } catch {
      // Ignore storage quota errors
    }
  }, [pageConfig]);

  const resolvedPage = useMemo(() => resolvePdfPageDimensions(pageConfig), [pageConfig]);

  const usedTerminationDetails = useMemo(
    () => collectProjectTerminationUsage(sheets, selectedSheetIds),
    [sheets, selectedSheetIds]
  );

  const visiblePresets = useMemo(
    () => (activeSeries === 'custom' ? [] : getPresetsBySeries(activeSeries)),
    [activeSeries]
  );

  const handleSeriesChange = (series: PdfPageSeries) => {
    setActiveSeries(series);
    if (series === 'custom') {
      const wVal =
        pageConfig.customUnit === 'mm'
          ? Math.round(resolvedPage.widthMm)
          : Math.round(resolvedPage.widthIn * 100) / 100;
      const hVal =
        pageConfig.customUnit === 'mm'
          ? Math.round(resolvedPage.heightMm)
          : Math.round(resolvedPage.heightIn * 100) / 100;
      setCustomWidthInput(String(wVal));
      setCustomHeightInput(String(hVal));
      setPageConfig((prev) => ({
        ...prev,
        pageSize: 'custom',
        customWidth: wVal,
        customHeight: hVal,
      }));
    } else {
      const seriesPresets = getPresetsBySeries(series);
      const alreadyInSeries = seriesPresets.some((p) => p.id === pageConfig.pageSize);
      if (!alreadyInSeries && seriesPresets.length > 0) {
        setPageConfig((prev) => ({
          ...prev,
          pageSize: seriesPresets[0].id,
        }));
      }
    }
  };

  const handleSelectPreset = (presetId: PdfPageSizeId) => {
    setPageConfig((prev) => ({
      ...prev,
      pageSize: presetId,
    }));
  };

  const handleOrientationChange = (nextOrientation: PdfPageOrientation) => {
    setPageConfig((prev) => {
      if (prev.pageSize === 'custom') {
        const w = Number(customWidthInput);
        const h = Number(customHeightInput);
        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
          const shouldSwap =
            (nextOrientation === 'landscape' && h > w) ||
            (nextOrientation === 'portrait' && w > h);
          if (shouldSwap) {
            setCustomWidthInput(String(h));
            setCustomHeightInput(String(w));
            return {
              ...prev,
              orientation: nextOrientation,
              customWidth: h,
              customHeight: w,
            };
          }
        }
      }
      return { ...prev, orientation: nextOrientation };
    });
  };

  const handleCustomUnitChange = (nextUnit: PdfCustomUnit) => {
    if (nextUnit === pageConfig.customUnit) return;
    const curW = Number(customWidthInput);
    const curH = Number(customHeightInput);
    let nextW = curW;
    let nextH = curH;
    if (Number.isFinite(curW) && curW > 0) {
      nextW = nextUnit === 'mm' ? Math.round(curW * 25.4) : Math.round((curW / 25.4) * 100) / 100;
    }
    if (Number.isFinite(curH) && curH > 0) {
      nextH = nextUnit === 'mm' ? Math.round(curH * 25.4) : Math.round((curH / 25.4) * 100) / 100;
    }
    setCustomWidthInput(Number.isFinite(nextW) ? String(nextW) : '');
    setCustomHeightInput(Number.isFinite(nextH) ? String(nextH) : '');
    setPageConfig((prev) => ({
      ...prev,
      pageSize: 'custom',
      customUnit: nextUnit,
      customWidth: nextW,
      customHeight: nextH,
    }));
  };

  const handleCustomDimensionChange = (field: 'width' | 'height', raw: string) => {
    if (field === 'width') setCustomWidthInput(raw);
    else setCustomHeightInput(raw);

    const parsed = Number(raw);
    setPageConfig((prev) => {
      const nextW = field === 'width' ? parsed : prev.customWidth;
      const nextH = field === 'height' ? parsed : prev.customHeight;
      const nextOrientation: PdfPageOrientation =
        typeof nextW === 'number' &&
        typeof nextH === 'number' &&
        Number.isFinite(nextW) &&
        Number.isFinite(nextH) &&
        nextH > nextW
          ? 'portrait'
          : 'landscape';
      return {
        ...prev,
        pageSize: 'custom',
        orientation: nextOrientation,
        customWidth: nextW,
        customHeight: nextH,
      };
    });
  };

  const handleSwapCustomDimensions = () => {
    const prevW = customWidthInput;
    const prevH = customHeightInput;
    setCustomWidthInput(prevH);
    setCustomHeightInput(prevW);
    const parsedW = Number(prevH);
    const parsedH = Number(prevW);
    setPageConfig((prev) => ({
      ...prev,
      pageSize: 'custom',
      customWidth: parsedW,
      customHeight: parsedH,
      orientation: parsedH > parsedW ? 'portrait' : 'landscape',
    }));
  };

  const toggleSheet = (id: string, checked: boolean) => {
    if (!checked) {
      if (selectedSheetIds.length > 1) {
        setSelectedSheetIds(selectedSheetIds.filter((s) => s !== id));
      }
    } else if (!selectedSheetIds.includes(id)) {
      setSelectedSheetIds([...selectedSheetIds, id]);
    }
  };

  const handleExport = () => {
    if (!resolvedPage.isValid || selectedSheetIds.length === 0) return;
    setIsExporting(true);
    onUpdateMetadata(formMeta);

    setTimeout(async () => {
      try {
        const options: PdfExportOptions = {
          sheetIds: selectedSheetIds,
          includeCableSchedule,
          includeBom,
          includeTerminationDetails,
          includeAsBuiltReport,
          pageSize: pageConfig.pageSize,
          orientation: resolvedPage.orientation,
          customWidth: pageConfig.customWidth,
          customHeight: pageConfig.customHeight,
          customUnit: pageConfig.customUnit,
          euroblockMode,
        };
        await exportProjectToPdf(sheets, formMeta, options);
        onClose();
      } catch (err) {
        console.error('PDF export failed', err);
      } finally {
        setIsExporting(false);
      }
    }, 150);
  };

  const terminationDetailPageCount = includeTerminationDetails
    ? computeTerminationDetailPageCount(
        usedTerminationDetails.length,
        resolvedPage.orientation === 'landscape'
      )
    : 0;

  const totalPages =
    selectedSheetIds.length +
    (includeCableSchedule ? 1 : 0) +
    (includeBom ? 1 : 0) +
    terminationDetailPageCount +
    (includeAsBuiltReport ? 4 : 0);

  // Proportional SVG preview dimensions (fit inside a 120 x 84 box)
  const previewGeom = useMemo(() => {
    const aspect =
      resolvedPage.widthMm > 0 && resolvedPage.heightMm > 0
        ? resolvedPage.widthMm / resolvedPage.heightMm
        : 42 / 30;
    const maxW = 116;
    const maxH = 78;
    let w = maxW;
    let h = w / aspect;
    if (h > maxH) {
      h = maxH;
      w = h * aspect;
    }
    return {
      w: Math.max(28, Math.round(w)),
      h: Math.max(24, Math.round(h)),
    };
  }, [resolvedPage.widthMm, resolvedPage.heightMm]);

  const activeOrientation =
    pageConfig.pageSize === 'custom' ? resolvedPage.orientation : pageConfig.orientation;

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Export Professional AV Documentation PDF"
      subtitle="Generate printable engineering drawings with AVIXA title blocks, cable schedules, and BOM"
      icon={<FileDown className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted font-mono tabular-nums">
            <span>Exporting {totalPages} Total Pages</span>
            <span aria-hidden="true">·</span>
            <span className="text-foreground">
              {resolvedPage.name} ({resolvedPage.primaryUnit === 'in'
                ? `${formatInches(resolvedPage.heightIn)}h × ${formatInches(resolvedPage.widthIn)}w`
                : `${formatMm(resolvedPage.widthMm)} × ${formatMm(resolvedPage.heightMm)} mm`})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={handleExport}
              isDisabled={isExporting || !resolvedPage.isValid || selectedSheetIds.length === 0}
              className="gap-1.5 whitespace-nowrap shrink-0"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{isExporting ? 'Generating PDF...' : 'Download PDF Package'}</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-5">
        {/* Section 1: Title Block Engineering Information */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold tracking-wide text-muted">
            Drawing Title Block Information
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted">Project Title</Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.name}
                onChange={(e) => setFormMeta({ ...formMeta, name: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-muted">Client</Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.client}
                onChange={(e) => setFormMeta({ ...formMeta, client: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-muted">Location / Room</Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.location}
                onChange={(e) => setFormMeta({ ...formMeta, location: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-muted">System Engineer</Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.engineer}
                onChange={(e) => setFormMeta({ ...formMeta, engineer: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-muted">Engineering Firm</Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.company}
                onChange={(e) => setFormMeta({ ...formMeta, company: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] text-muted">Revision</Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.revision}
                  onChange={(e) => setFormMeta({ ...formMeta, revision: e.target.value })}
                  className="h-8 px-2.5 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-muted">Date</Label>
                <Input
                  type="date"
                  fullWidth
                  value={formMeta.date}
                  onChange={(e) => setFormMeta({ ...formMeta, date: e.target.value })}
                  className="h-8 px-2 text-[11px] font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        <Separator />

        {/* Section 2: Drawing Page Size & Orientation */}
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold tracking-wide text-muted">
              Page Size &amp; Orientation
            </h4>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted">Orientation:</span>
              <ToggleButtonGroup
                aria-label="Page Orientation"
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([activeOrientation])}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as PdfPageOrientation | undefined;
                  if (first) handleOrientationChange(first);
                }}
                className="bg-background p-0.5 rounded-lg border border-border"
              >
                <ToggleButton
                  id="landscape"
                  className="h-7 px-2.5 text-xs rounded-md whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  Landscape
                </ToggleButton>
                <ToggleButton
                  id="portrait"
                  className="h-7 px-2.5 text-xs rounded-md whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  Portrait
                </ToggleButton>
              </ToggleButtonGroup>
            </div>
          </div>

          {/* Standard Series Filter */}
          <ToggleButtonGroup
            aria-label="Paper Standard Series"
            selectionMode="single"
            disallowEmptySelection
            size="sm"
            selectedKeys={new Set([activeSeries])}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0] as PdfPageSeries | undefined;
              if (first) handleSeriesChange(first);
            }}
            className="bg-background p-0.5 rounded-lg border border-border w-fit"
          >
            <ToggleButton
              id="arch"
              className="h-7 px-3 text-xs rounded-md whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
            >
              ARCH (US)
            </ToggleButton>
            <ToggleButton
              id="ansi"
              className="h-7 px-3 text-xs rounded-md whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
            >
              ANSI (US)
            </ToggleButton>
            <ToggleButton
              id="iso"
              className="h-7 px-3 text-xs rounded-md whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
            >
              ISO (Metric)
            </ToggleButton>
            <ToggleButton
              id="custom"
              className="h-7 px-3 text-xs rounded-md whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
            >
              Custom
            </ToggleButton>
          </ToggleButtonGroup>

          {/* Preset Grid / Custom Form + Live Aspect Preview */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch">
            <div className="flex-1 min-w-0">
              {activeSeries !== 'custom' ? (
                <div
                  role="radiogroup"
                  aria-label="Drawing Sheet Size Presets"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                >
                  {visiblePresets.map((preset) => {
                    const isSelected = pageConfig.pageSize === preset.id;
                    const displayWIn =
                      pageConfig.orientation === 'landscape' ? preset.widthIn : preset.heightIn;
                    const displayHIn =
                      pageConfig.orientation === 'landscape' ? preset.heightIn : preset.widthIn;
                    const displayWMm =
                      pageConfig.orientation === 'landscape' ? preset.widthMm : preset.heightMm;
                    const displayHMm =
                      pageConfig.orientation === 'landscape' ? preset.heightMm : preset.widthMm;

                    const primaryDimText =
                      preset.primaryUnit === 'in'
                        ? `${formatInches(displayHIn)}h × ${formatInches(displayWIn)}w`
                        : `${formatMm(displayWMm)} × ${formatMm(displayHMm)} mm`;
                    const secondaryDimText =
                      preset.primaryUnit === 'in'
                        ? `${formatMm(displayWMm)} × ${formatMm(displayHMm)} mm`
                        : `${formatInches(displayHIn)}h × ${formatInches(displayWIn)}w`;

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                          isSelected
                            ? 'bg-accent/15 border-sky-400/70 text-foreground'
                            : 'bg-background/80 border-border text-foreground/90 hover:border-slate-500 hover:bg-surface-secondary/70'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-xs whitespace-nowrap">
                            {preset.name}
                          </span>
                          <span
                            className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                              isSelected ? 'text-sky-300' : 'text-muted'
                            }`}
                          >
                            {primaryDimText}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1 text-[11px] text-muted">
                          <span className="truncate">{preset.typicalUse}</span>
                          <span className="font-mono text-[10px] tabular-nums shrink-0 opacity-80">
                            {secondaryDimText}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Surface
                  variant="secondary"
                  className="p-3.5 rounded-lg bg-background/80 border border-border space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground">
                      Custom Sheet Dimensions
                    </span>
                    <ToggleButtonGroup
                      aria-label="Custom Dimension Units"
                      selectionMode="single"
                      disallowEmptySelection
                      size="sm"
                      selectedKeys={new Set([pageConfig.customUnit || 'in'])}
                      onSelectionChange={(keys) => {
                        const first = Array.from(keys)[0] as PdfCustomUnit | undefined;
                        if (first) handleCustomUnitChange(first);
                      }}
                      className="bg-surface p-0.5 rounded-md border border-border"
                    >
                      <ToggleButton
                        id="in"
                        className="h-6 px-2.5 text-[11px] font-mono rounded data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                      >
                        Inches (in)
                      </ToggleButton>
                      <ToggleButton
                        id="mm"
                        className="h-6 px-2.5 text-[11px] font-mono rounded data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                      >
                        Millimeters (mm)
                      </ToggleButton>
                    </ToggleButtonGroup>
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label htmlFor="pdf-custom-height" className="text-[11px] text-muted">
                        Height ({pageConfig.customUnit || 'in'})
                      </Label>
                      <Input
                        id="pdf-custom-height"
                        aria-label="Custom Page Height"
                        type="number"
                        step={pageConfig.customUnit === 'mm' ? 1 : 0.5}
                        min={pageConfig.customUnit === 'mm' ? Math.ceil(MIN_CUSTOM_MM) : MIN_CUSTOM_IN}
                        max={pageConfig.customUnit === 'mm' ? MAX_CUSTOM_MM : MAX_CUSTOM_IN}
                        fullWidth
                        value={customHeightInput}
                        onChange={(e) => handleCustomDimensionChange('height', e.target.value)}
                        className="h-8 px-2.5 text-xs font-mono tabular-nums"
                      />
                    </div>

                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      onPress={handleSwapCustomDimensions}
                      aria-label="Swap Custom Width and Height"
                      className="h-8 w-8 min-w-8 shrink-0 border border-border rounded-lg text-muted hover:text-foreground"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                    </Button>

                    <div className="flex-1 space-y-1">
                      <Label htmlFor="pdf-custom-width" className="text-[11px] text-muted">
                        Width ({pageConfig.customUnit || 'in'})
                      </Label>
                      <Input
                        id="pdf-custom-width"
                        aria-label="Custom Page Width"
                        type="number"
                        step={pageConfig.customUnit === 'mm' ? 1 : 0.5}
                        min={pageConfig.customUnit === 'mm' ? Math.ceil(MIN_CUSTOM_MM) : MIN_CUSTOM_IN}
                        max={pageConfig.customUnit === 'mm' ? MAX_CUSTOM_MM : MAX_CUSTOM_IN}
                        fullWidth
                        value={customWidthInput}
                        onChange={(e) => handleCustomDimensionChange('width', e.target.value)}
                        className="h-8 px-2.5 text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  {!resolvedPage.isValid && resolvedPage.error ? (
                    <p role="alert" className="text-[11px] text-rose-400">
                      {resolvedPage.error}
                    </p>
                  ) : (
                    <p className="text-[11px] text-muted font-mono tabular-nums">
                      Output size: {resolvedPage.dimensionsSummary}
                    </p>
                  )}
                </Surface>
              )}
            </div>

            {/* Live Proportional Sheet Preview */}
            <Surface
              variant="secondary"
              className="sm:w-44 shrink-0 p-3 rounded-lg bg-background/80 border border-border flex flex-col items-center justify-between gap-2"
            >
              <div className="w-full flex items-center justify-between text-[10px] text-muted">
                <span>Sheet Preview</span>
                <span className="font-mono capitalize">{activeOrientation}</span>
              </div>

              <div className="flex-1 flex items-center justify-center py-1 min-h-[82px]">
                <svg
                  width={previewGeom.w}
                  height={previewGeom.h}
                  viewBox={`0 0 ${previewGeom.w} ${previewGeom.h}`}
                  role="img"
                  aria-label={`Preview of ${resolvedPage.name} sheet in ${activeOrientation} orientation`}
                  className="overflow-visible"
                >
                  <rect
                    x={0.5}
                    y={0.5}
                    width={previewGeom.w - 1}
                    height={previewGeom.h - 1}
                    rx={2}
                    fill="#f8fafc"
                    stroke="#38bdf8"
                    strokeWidth={1}
                  />
                  {/* Inner CAD border */}
                  <rect
                    x={4}
                    y={4}
                    width={previewGeom.w - 8}
                    height={previewGeom.h - 8}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth={0.75}
                  />
                  {/* Schematic viewport hint */}
                  <rect
                    x={8}
                    y={8}
                    width={Math.max(8, previewGeom.w - 16)}
                    height={Math.max(8, previewGeom.h - 24)}
                    fill="#e2e8f0"
                    fillOpacity={0.65}
                    rx={1}
                  />
                  {/* Corner AVIXA Title Block */}
                  <rect
                    x={previewGeom.w - 4 - Math.round((previewGeom.w - 8) * 0.36)}
                    y={previewGeom.h - 4 - Math.max(7, Math.round((previewGeom.h - 8) * 0.19))}
                    width={Math.round((previewGeom.w - 8) * 0.36)}
                    height={Math.max(7, Math.round((previewGeom.h - 8) * 0.19))}
                    fill="#0284c7"
                    fillOpacity={0.28}
                    stroke="#0284c7"
                    strokeWidth={0.75}
                  />
                </svg>
              </div>

              <div className="w-full text-center border-t border-border/70 pt-2">
                <div className="text-xs font-semibold text-foreground truncate">
                  {resolvedPage.name}
                </div>
                <div
                  data-testid="pdf-preview-dimensions"
                  className="text-[10px] font-mono tabular-nums text-sky-300 mt-0.5"
                >
                  {formatInches(resolvedPage.heightIn)}h × {formatInches(resolvedPage.widthIn)}w
                </div>
                <div className="text-[10px] font-mono tabular-nums text-muted">
                  {formatMm(resolvedPage.widthMm)} × {formatMm(resolvedPage.heightMm)} mm
                </div>
              </div>
            </Surface>
          </div>

          {/* Concise AVIXA Standards Context */}
          <p className="text-[11px] leading-relaxed text-muted bg-background/50 border border-border/70 rounded-lg px-3 py-2">
            <span className="font-medium text-foreground/90">AVIXA Sheet Sizing Note:</span>{' '}
            ANSI/AVIXA D401.01 and F502.01 standardize AV deliverables and drawing symbols rather
            than mandating one paper size. AV sets follow ANSI/ASME Y14.1 (ARCH / ANSI) or ISO 216
            matched to the architectural set—typically ARCH E1 (30&quot;h × 42&quot;w) or ARCH D
            (24&quot;h × 36&quot;w) for full-size plots, and ANSI B (11&quot;h × 17&quot;w) for
            half-size field schematics.
          </p>
        </div>

        <Separator />

        {/* Section 3: Sheets & Appendices Selection */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <h4 className="text-xs font-semibold tracking-wide text-muted">
              Drawing Sheets to Include
            </h4>

            <Surface
              variant="secondary"
              className="space-y-2 max-h-36 overflow-y-auto bg-background/80 p-3 rounded-lg border border-border"
            >
              {sheets.map((sheet) => {
                const isChecked = selectedSheetIds.includes(sheet.id);
                return (
                  <AppCheckbox
                    key={sheet.id}
                    isSelected={isChecked}
                    onChange={(checked) => toggleSheet(sheet.id, checked)}
                    label={
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] text-sky-400 shrink-0">
                          {sheet.sheetNumber}
                        </span>
                        <span className="text-foreground font-medium truncate">{sheet.name}</span>
                        <span className="text-[10px] text-muted font-mono tabular-nums shrink-0">
                          ({sheet.devices.length} dev · {sheet.cables.length} cab)
                        </span>
                      </span>
                    }
                  />
                );
              })}
            </Surface>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold tracking-wide text-muted">
              Engineering Schedules
            </h4>

            <div className="space-y-2">
              <Surface
                variant="secondary"
                className="p-3 rounded-lg bg-background/80 border border-border"
              >
                <AppCheckbox
                  isSelected={includeCableSchedule}
                  onChange={setIncludeCableSchedule}
                  label="Include Cable Schedule Sheet"
                  description="Wire run list with tags & distances"
                />
              </Surface>

              <Surface
                variant="secondary"
                className="p-3 rounded-lg bg-background/80 border border-border"
              >
                <AppCheckbox
                  isSelected={includeBom}
                  onChange={setIncludeBom}
                  label="Include Equipment BOM Sheet"
                  description="Hardware schedule & power loads"
                />
              </Surface>

              <Surface
                variant="secondary"
                className="p-3 rounded-lg bg-background/80 border border-border"
              >
                <AppCheckbox
                  isSelected={includeTerminationDetails}
                  onChange={setIncludeTerminationDetails}
                  label="Include Termination Details Sheet (TD-01)"
                  description={
                    usedTerminationDetails.length > 0
                      ? `Vector pinout details & legend for ${usedTerminationDetails.length} ${
                          usedTerminationDetails.length === 1 ? 'standard' : 'standards'
                        } used in project`
                      : 'No matched terminated cable ends on selected sheets'
                  }
                />
              </Surface>

              <Surface
                variant="secondary"
                className="p-3 rounded-lg bg-background/80 border border-border"
              >
                <AppCheckbox
                  isSelected={includeAsBuiltReport}
                  onChange={setIncludeAsBuiltReport}
                  label="Include As-Built Commissioning Report"
                  description="Sign-off summary, length variance, asset register & punch-list"
                />
              </Surface>
            </div>
          </div>
        </div>
      </div>
    </AppModal>
  );
};
