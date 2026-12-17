import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Cable,
  Check,
  ChevronRight,
  RotateCcw,
  Search,
  Sun,
  Moon,
  Wrench,
  X,
} from 'lucide-react';
import { CableConnection, CanvasSheet } from '../types/cad';
import {
  COLLAR_COLOR_META,
  collectProjectTerminationUsage,
  TERMINATION_CATEGORIES,
  TERMINATION_DETAILS,
  TERMINATION_DETAIL_BY_ID,
  TerminationCategoryId,
  TerminationDetailSpec,
  WORKMANSHIP_LEGEND_RULES,
} from '../data/terminationDetails';
import { TerminationDetailSvg, TerminationLegendSvg } from './TerminationDetailSvg';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';

export interface TerminationContextCable {
  cable: CableConnection;
  direction: 'in' | 'out';
  deviceTag: string;
  portName: string;
  isExplicit?: boolean;
}

interface TerminationLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  initialDetailId?: string;
  contextCable?: TerminationContextCable | null;
  onAssignDetailToCableEnd?: (
    cableId: string,
    direction: 'in' | 'out',
    detailId: string | undefined
  ) => void;
}

type CategoryFilter = 'all' | 'project' | TerminationCategoryId;

function getPinColorSwatch(code: string): string {
  const c = code.trim().toUpperCase();
  if (c === 'RED') return '#ef4444';
  if (c === 'BLK') return '#334155';
  if (c === 'WHT') return '#e2e8f0';
  if (c === 'GRN') return '#22c55e';
  if (c === 'GRN/WHT') return '#86efac';
  if (c === 'BLU') return '#3b82f6';
  if (c === 'BLU/WHT') return '#93c5fd';
  if (c === 'ORG') return '#f97316';
  if (c === 'ORG/WHT') return '#fdba74';
  if (c === 'BRN') return '#92400e';
  if (c === 'BRN/WHT') return '#d97706';
  if (c === 'SH') return '#94a3b8';
  return '#64748b';
}

function formatShieldModeLabel(mode: TerminationDetailSpec['shieldMode']): string {
  switch (mode) {
    case 'tied':
      return 'Shield Tied';
    case 'lifted':
      return 'Shield Lifted';
    case 'drain-grounded':
      return 'Drain Grounded';
    default:
      return 'Unshielded / 2-Cond';
  }
}

export const TerminationLibraryModal: React.FC<TerminationLibraryModalProps> = ({
  isOpen,
  onClose,
  sheets,
  initialDetailId,
  contextCable,
  onAssignDetailToCableEnd,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('project');
  const [selectedDetailId, setSelectedDetailId] = useState<string>(
    initialDetailId || TERMINATION_DETAILS[0].id
  );
  const [previewTheme, setPreviewTheme] = useState<'dark' | 'blueprint'>('blueprint');
  const [showLegend, setShowLegend] = useState(false);
  // On mobile (< lg), toggle between list view and detail inspector
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(Boolean(initialDetailId));

  // Close on Escape (participates in centralized LIFO escape stack)
  useEscapeDismiss(isOpen, onClose, ESCAPE_PRIORITY.MODAL);

  const projectUsages = useMemo(() => collectProjectTerminationUsage(sheets), [sheets]);

  const projectUsageById = useMemo(
    () => new Map(projectUsages.map((u) => [u.detail.id, u])),
    [projectUsages]
  );

  const projectUsageRef = useRef({ projectUsages, projectUsageById });
  projectUsageRef.current = { projectUsages, projectUsageById };

  // Reset view when modal opens with a new target detail or cable context
  useEffect(() => {
    if (!isOpen) return;
    const { projectUsages: usages, projectUsageById: usageMap } = projectUsageRef.current;
    if (initialDetailId && TERMINATION_DETAIL_BY_ID.has(initialDetailId)) {
      setSelectedDetailId(initialDetailId);
      setMobileShowDetail(true);
      setCategoryFilter(usageMap.has(initialDetailId) ? 'project' : 'all');
    } else {
      setMobileShowDetail(false);
      setCategoryFilter('project');
      if (usages.length > 0) {
        setSelectedDetailId(usages[0].detail.id);
      }
    }
    setSearchQuery('');
  }, [isOpen, initialDetailId, contextCable?.cable.id, contextCable?.direction]);

  // Live cable lookup from sheets so explicit assignment state stays reactive
  const liveContextCable = useMemo(() => {
    if (!contextCable) return null;
    for (const sh of sheets) {
      const found = sh.cables.find((c) => c.id === contextCable.cable.id);
      if (found) return { ...contextCable, cable: found };
    }
    return contextCable;
  }, [contextCable, sheets]);

  const explicitAssignedDetailId = liveContextCable
    ? liveContextCable.direction === 'out'
      ? liveContextCable.cable.fromTerminationDetailId
      : liveContextCable.cable.toTerminationDetailId
    : undefined;

  const filteredDetails = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TERMINATION_DETAILS.filter((d) => {
      if (categoryFilter === 'project' && !projectUsageById.has(d.id)) return false;
      if (
        categoryFilter !== 'all' &&
        categoryFilter !== 'project' &&
        d.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        d.code.toLowerCase().includes(q) ||
        d.title.toLowerCase().includes(q) ||
        d.shortTitle.toLowerCase().includes(q) ||
        d.sheetRef.toLowerCase().includes(q) ||
        d.recommendedFor.toLowerCase().includes(q) ||
        Boolean(d.searchAliases?.some((alias) => alias.toLowerCase().includes(q))) ||
        d.pins.some(
          (p) =>
            p.wireLabel.toLowerCase().includes(q) ||
            p.terminal.toLowerCase().includes(q)
        )
      );
    });
  }, [searchQuery, categoryFilter, projectUsageById]);

  const activeDetail: TerminationDetailSpec = useMemo(() => {
    return TERMINATION_DETAIL_BY_ID.get(selectedDetailId) || TERMINATION_DETAILS[0];
  }, [selectedDetailId]);

  const activeUsage = projectUsageById.get(activeDetail.id);
  const collarMeta = COLLAR_COLOR_META[activeDetail.collarColor];

  if (!isOpen) return null;

  const isCurrentlyAssignedHere =
    Boolean(liveContextCable) && explicitAssignedDetailId === activeDetail.id;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Termination Standards Library"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full h-dvh sm:h-[90vh] sm:max-w-6xl sm:rounded-2xl bg-background border border-border shadow-2xl flex flex-col overflow-hidden text-foreground">
        {/* Top Modal Header */}
        <header className="px-3.5 sm:px-5 py-3 bg-surface border-b border-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {mobileShowDetail && (
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                aria-label="Back to termination standards list"
                className="lg:hidden min-h-[44px] min-w-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-muted hover:text-foreground hover:bg-default/60 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="w-8 h-8 rounded-lg bg-accent/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-foreground truncate">
                Termination Standards Library
              </h2>
              <p className="text-[11px] text-muted font-mono truncate">
                C-01 Audio · C-02 Control · Details 101–132
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Workmanship Legend Toggle */}
            <button
              type="button"
              onClick={() => setShowLegend((prev) => !prev)}
              aria-pressed={showLegend}
              className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                showLegend
                  ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                  : 'bg-background border-border text-muted hover:text-foreground'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Legend</span>
            </button>

            {/* Blueprint vs Dark Diagram Theme Toggle */}
            <div
              role="group"
              aria-label="Diagram Theme"
              className="inline-flex items-center p-0.5 rounded-xl bg-background border border-border shrink-0"
            >
              <button
                type="button"
                onClick={() => setPreviewTheme('blueprint')}
                aria-pressed={previewTheme === 'blueprint'}
                title="CAD Blueprint Light View"
                className={`min-h-[36px] px-2 sm:px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  previewTheme === 'blueprint'
                    ? 'bg-accent/20 text-sky-300'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <Sun className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">CAD</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewTheme('dark')}
                aria-pressed={previewTheme === 'dark'}
                title="Dark Rack View"
                className={`min-h-[36px] px-2 sm:px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  previewTheme === 'dark'
                    ? 'bg-accent/20 text-sky-300'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <Moon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">Dark</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Termination Standards Library"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-muted hover:text-foreground hover:bg-default/60 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Collapsible Workmanship Legend Panel */}
        {showLegend && (
          <div className="px-3.5 sm:px-5 py-3.5 bg-surface-secondary/70 border-b border-border shrink-0 max-h-[42vh] overflow-y-auto">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,420px)_1fr] gap-4 items-center">
              <div className="rounded-xl overflow-hidden border border-border">
                <TerminationLegendSvg theme={previewTheme} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {WORKMANSHIP_LEGEND_RULES.map((rule) => (
                  <div
                    key={rule.title}
                    className="rounded-xl bg-surface border border-border p-3 space-y-1"
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0">
                        {rule.spec}
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        {rule.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted leading-relaxed">{rule.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Contextual Cable Assignment Strip (when opened from a port/cable) */}
        {liveContextCable && (
          <div className="px-3.5 sm:px-5 py-2.5 bg-sky-500/10 border-b border-sky-500/30 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="min-w-0 flex items-center gap-2 text-xs">
              <Cable className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <span className="font-mono font-bold text-foreground">
                  {liveContextCable.cable.cableIdTag}
                </span>
                <span className="text-muted mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-sky-300">{liveContextCable.deviceTag}</span>
                <span className="text-muted mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span className="text-foreground/90">{liveContextCable.portName}</span>
                <span className="text-muted mx-1.5" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-[11px] text-muted">
                  {liveContextCable.direction === 'out' ? 'Source End' : 'Dest End'}
                  {explicitAssignedDetailId
                    ? ` (Assigned #${explicitAssignedDetailId})`
                    : ' (Auto-Matched)'}
                </span>
              </div>
            </div>

            {onAssignDetailToCableEnd && (
              <div className="flex items-center gap-2 shrink-0">
                {explicitAssignedDetailId && (
                  <button
                    type="button"
                    onClick={() =>
                      onAssignDetailToCableEnd(
                        liveContextCable.cable.id,
                        liveContextCable.direction,
                        undefined
                      )
                    }
                    className="min-h-[36px] px-2.5 rounded-lg border border-border bg-surface hover:bg-surface-secondary text-xs font-medium text-muted hover:text-foreground inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Reset to Auto</span>
                  </button>
                )}

                {isCurrentlyAssignedHere ? (
                  <span className="min-h-[36px] px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>Assigned to Cable End</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onAssignDetailToCableEnd(
                        liveContextCable.cable.id,
                        liveContextCable.direction,
                        activeDetail.id
                      )
                    }
                    className="min-h-[36px] px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>Assign #{activeDetail.code} to End</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Main Master-Detail Body */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Column: Search + Category Filter + Standards List */}
          <aside
            className={`${
              mobileShowDetail ? 'hidden lg:flex' : 'flex'
            } w-full lg:w-[360px] xl:w-[390px] lg:border-r lg:border-border flex-col min-h-0 shrink-0 bg-surface/40`}
          >
            {/* Search & Filters */}
            <div className="p-3 space-y-2.5 border-b border-border shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search #101–132, Captive Screw, Phoenix, XLR, eBUS, RJ45..."
                  aria-label="Search termination standards"
                  className="w-full h-10 pl-9 pr-9 rounded-xl bg-field-background border border-field-border text-xs sm:text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="w-8 h-8 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-lg text-muted hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Scrollable Category Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: 'project', label: `In Project (${projectUsages.length})` },
                    { id: 'all', label: `All (${TERMINATION_DETAILS.length})` },
                    ...TERMINATION_CATEGORIES.map((c) => ({
                      id: c.id,
                      label: c.label,
                    })),
                  ] as { id: CategoryFilter; label: string }[]
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      categoryFilter === cat.id
                        ? 'bg-accent/20 border-sky-500/50 text-sky-300'
                        : 'bg-background border-border text-muted hover:text-foreground'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Standards Scroll List */}
            <div className="flex-1 overflow-y-auto divide-y divide-separator/70">
              {filteredDetails.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    No termination standards match
                  </p>
                  <p className="text-xs text-muted">
                    Try searching by detail number (e.g. 109, 128, 131) or connector type.
                  </p>
                </div>
              ) : (
                filteredDetails.map((detail) => {
                  const isSelected = detail.id === activeDetail.id;
                  const usage = projectUsageById.get(detail.id);
                  const col = COLLAR_COLOR_META[detail.collarColor];

                  return (
                    <button
                      key={detail.id}
                      type="button"
                      onClick={() => {
                        setSelectedDetailId(detail.id);
                        setMobileShowDetail(true);
                      }}
                      className={`w-full min-h-[60px] px-3.5 py-2.5 text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-accent/15'
                          : 'hover:bg-surface-secondary/70 active:bg-surface-secondary'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-bold text-sky-300 tabular-nums shrink-0 w-9">
                            #{detail.code}
                          </span>
                          <span className="text-xs font-semibold text-foreground truncate">
                            {detail.shortTitle}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted pl-11">
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0 border border-white/20"
                              style={{ backgroundColor: col.hex }}
                              aria-hidden="true"
                            />
                            <span>{col.shortLabel}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShieldModeLabel(detail.shieldMode)}</span>
                          {usage && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-sky-300/90 tabular-nums">
                                {usage.usageCount}{' '}
                                {usage.usageCount === 1 ? 'cable' : 'cables'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <ChevronRight className="w-4 h-4 text-muted shrink-0" />
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Column: Full CAD Termination Diagram & Field Workmanship Specs */}
          <section
            className={`${
              mobileShowDetail ? 'flex' : 'hidden lg:flex'
            } flex-1 flex-col min-w-0 min-h-0 overflow-y-auto bg-background`}
          >
            <div className="p-3.5 sm:p-5 space-y-4 max-w-4xl w-full mx-auto">
              {/* Mobile Quick Switcher to Browse All 32 Standards */}
              <div className="flex items-center justify-between gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileShowDetail(false)}
                  className="min-h-[38px] px-3 rounded-xl border border-border bg-surface text-xs font-medium text-sky-300 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Browse All {TERMINATION_DETAILS.length} Standards</span>
                </button>
                <span className="font-mono text-xs text-muted">
                  Sheet {activeDetail.sheetRef}
                </span>
              </div>

              {/* Active Detail Title & Metadata */}
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-mono text-base sm:text-lg font-bold text-sky-400 tabular-nums">
                    DETAIL #{activeDetail.code}
                  </span>
                  <h3 className="text-base sm:text-lg font-semibold text-foreground">
                    {activeDetail.title}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span className="font-mono">{activeDetail.sheetRef}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 text-foreground/90">
                    <span
                      className="w-2.5 h-2.5 rounded-xs border border-white/20 shrink-0"
                      style={{ backgroundColor: collarMeta.hex }}
                      aria-hidden="true"
                    />
                    <span>{collarMeta.label}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatShieldModeLabel(activeDetail.shieldMode)}</span>
                </div>
              </div>

              {/* High-Precision Vector CAD Diagram */}
              <div className="rounded-2xl border border-border overflow-hidden shadow-sm">
                <TerminationDetailSvg
                  detail={activeDetail}
                  cableIdTag={liveContextCable?.cable.cableIdTag}
                  theme={previewTheme}
                  showTitleBanner={true}
                />
              </div>

              {/* Strip & Collar Specification Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-surface border border-border px-3 py-2.5">
                  <div className="text-[11px] text-muted">
                    {activeDetail.stripSpecs.jacketStrip &&
                    activeDetail.stripSpecs.jacketStrip !== activeDetail.stripSpecs.bareConductor
                      ? 'Jacket / Bare Strip'
                      : activeDetail.stripSpecs.jacketStrip
                      ? 'Jacket Strip'
                      : 'Bare Conductor'}
                  </div>
                  <div className="font-mono text-sm font-bold text-foreground tabular-nums mt-0.5 truncate">
                    {activeDetail.stripSpecs.jacketStrip &&
                    activeDetail.stripSpecs.jacketStrip !== activeDetail.stripSpecs.bareConductor
                      ? `${activeDetail.stripSpecs.jacketStrip} · ${activeDetail.stripSpecs.bareConductor}`
                      : activeDetail.stripSpecs.jacketStrip || activeDetail.stripSpecs.bareConductor}
                  </div>
                </div>
                <div className="rounded-xl bg-surface border border-border px-3 py-2.5">
                  <div className="text-[11px] text-muted">Clear Shrink</div>
                  <div className="font-mono text-sm font-bold text-foreground tabular-nums mt-0.5">
                    {activeDetail.stripSpecs.clearShrink || 'N/A'}
                  </div>
                </div>
                <div className="rounded-xl bg-surface border border-border px-3 py-2.5">
                  <div className="text-[11px] text-muted">
                    {activeDetail.category === 'audio-xlr'
                      ? 'Collar Past Housing'
                      : activeDetail.geometry === 'rj45-plug'
                      ? 'Strain Relief'
                      : 'Collar Overhang'}
                  </div>
                  <div className="font-mono text-sm font-bold text-foreground tabular-nums mt-0.5 flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs border border-white/20 shrink-0"
                      style={{ backgroundColor: collarMeta.hex }}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {activeDetail.stripSpecs.collarLength}{' '}
                      {activeDetail.stripSpecs.collarLength === 'N/A' ? '' : collarMeta.shortLabel}
                    </span>
                  </div>
                </div>
                <div className="rounded-xl bg-surface border border-border px-3 py-2.5">
                  <div className="text-[11px] text-muted">Label Gap</div>
                  <div className="font-mono text-sm font-bold text-foreground tabular-nums mt-0.5">
                    {activeDetail.stripSpecs.labelOffset} · 8pt
                  </div>
                </div>
              </div>

              {/* Pinout & Conductor Table */}
              <div className="rounded-2xl bg-surface border border-border overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-border bg-surface-secondary/50 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-foreground">
                    Pin &amp; Conductor Landing Schedule
                  </h4>
                  <span className="font-mono text-[11px] text-muted tabular-nums">
                    {activeDetail.pins.length}{' '}
                    {activeDetail.pins.length === 1 ? 'terminal' : 'terminals'}
                  </span>
                </div>
                <div className="divide-y divide-separator/70">
                  {activeDetail.pins.map((pin, idx) => {
                    const swatch = getPinColorSwatch(pin.wireColor);
                    return (
                      <div
                        key={`${pin.terminal}-${idx}`}
                        className={`px-3.5 py-2 flex items-center justify-between gap-3 text-xs ${
                          pin.isNc ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {pin.groupLabel && (
                            <span className="font-mono text-[11px] font-bold text-muted w-4 shrink-0">
                              {pin.groupLabel}
                            </span>
                          )}
                          <span className="font-mono font-bold text-foreground min-w-[68px] shrink-0">
                            {pin.terminal}
                          </span>
                          <span className="inline-flex items-center gap-2 min-w-0">
                            {!pin.isNc && (
                              <span
                                className="w-2.5 h-2.5 rounded-xs border border-white/20 shrink-0"
                                style={{ backgroundColor: swatch }}
                                aria-hidden="true"
                              />
                            )}
                            <span className="font-mono text-foreground/90 truncate">
                              {pin.wireLabel}
                            </span>
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-muted shrink-0">
                          {pin.liftedShield
                            ? 'Lifted / Insulated'
                            : pin.jumperToIndex !== undefined
                            ? `Jumper → Pin ${pin.jumperToIndex + 1}`
                            : pin.isNc
                            ? 'No Connect'
                            : pin.isShield
                            ? 'Clear Heat Shrink'
                            : activeDetail.geometry.startsWith('rj45')
                            ? 'T568B Pair'
                            : `${activeDetail.stripSpecs.bareConductor} Bare`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Field Workmanship Notes & Application */}
              <div className="rounded-2xl bg-surface border border-border p-3.5 space-y-2.5">
                <h4 className="text-xs font-semibold text-foreground">
                  Field Workmanship &amp; Inspection Notes
                </h4>
                <div className="space-y-1.5">
                  {activeDetail.workmanshipNotes.map((note, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-xs text-foreground/90 leading-relaxed">
                      <span className="font-mono text-[11px] font-bold text-sky-400 tabular-nums shrink-0 mt-0.5">
                        {idx + 1}.
                      </span>
                      <span>{note}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-2 border-t border-separator text-[11px] text-muted">
                  <span className="font-medium text-foreground/85">Typical Application:</span>{' '}
                  {activeDetail.recommendedFor}
                </div>
              </div>

              {/* Active Project Cables Using This Detail */}
              {activeUsage && activeUsage.cableTags.length > 0 && (
                <div className="rounded-2xl bg-surface border border-border p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-foreground">
                      Project Cables Using Detail #{activeDetail.code}
                    </h4>
                    <span className="font-mono text-[11px] text-sky-300 tabular-nums">
                      {activeUsage.cableTags.length}{' '}
                      {activeUsage.cableTags.length === 1 ? 'run' : 'runs'}
                    </span>
                  </div>
                  <p className="font-mono text-xs text-muted leading-relaxed">
                    {activeUsage.cableTags.join(' · ')}
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
