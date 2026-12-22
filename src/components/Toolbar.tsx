import React, { useState, useEffect } from 'react';
import {
  MousePointer,
  GitCommit,
  Activity,
  MessageSquarePlus,
  Hand,
  CornerDownRight,
  Spline,
  Radio,
  Play,
  Square,
  Grid,
  LayoutGrid,
  Trash2,
  Eraser,
  Shapes,
  PencilRuler,
  ClipboardCheck,
  Lock,
  PanelLeft,
  PanelLeftClose,
  SlidersHorizontal,
  ChevronDown,
  Smartphone,
  BoxSelect,
  MapPin,
  Layers,
  Sparkles,
  Undo2,
  Redo2,
  Bookmark,
  Package,
  Loader2,
  Users,
  Highlighter,
  MessageSquare,
  CheckCircle2,
} from 'lucide-react';
import {
  Button,
  Popover,
  Separator,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { CABLE_COLOR_STANDARDS } from '../data/defaultComponents';
import { EuroblockDisplayMode, WorkspaceMode } from '../types/cad';
import { AppSelect } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';

export type ToolMode =
  | 'select'
  | 'wire'
  | 'symbol'
  | 'zone'
  | 'tracer'
  | 'annotate'
  | 'redline'
  | 'pan';

interface ToolbarProps {
  workspaceMode: WorkspaceMode;
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void;
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  currentTool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  routingStyle: 'orthogonal' | 'curved' | 'direct' | 'wireless';
  onChangeRoutingStyle: (style: 'orthogonal' | 'curved' | 'direct' | 'wireless') => void;
  euroblockMode: EuroblockDisplayMode;
  onChangeEuroblockMode: (mode: EuroblockDisplayMode) => void;
  selectedColorStandardId: string;
  onChangeColorStandard: (standardId: string) => void;
  isSimulatingSignal: boolean;
  onToggleSignalSimulation: () => void;
  snapToGrid: boolean;
  onToggleSnapToGrid: () => void;
  showLocationZones?: boolean;
  onToggleShowLocationZones?: () => void;
  onGenerateLocationZones?: () => void;
  onArrangeByLocation?: () => void;
  selectedElementCount: number;
  onDeleteSelected: () => void;
  onClearSheet: () => void;
  onAutoSpaceLayout?: () => void;
  onAutoCleanLayout?: () => void;
  layoutIssueCount?: number;
  onOpenFieldView?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenCheckpoints?: () => void;
  checkpointCount?: number;
  onOpenReview?: () => void;
  openReviewCount?: number;
  reviewApproved?: boolean;
  onBuildHandoverPackage?: () => void;
  isBuildingHandoverPackage?: boolean;
  onlineCount?: number;
  isViewerRole?: boolean;
  onOpenTeamWorkspace?: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  workspaceMode,
  onChangeWorkspaceMode,
  isSidebarOpen,
  onToggleSidebar,
  currentTool,
  onSelectTool,
  routingStyle,
  onChangeRoutingStyle,
  euroblockMode,
  onChangeEuroblockMode,
  selectedColorStandardId,
  onChangeColorStandard,
  isSimulatingSignal,
  onToggleSignalSimulation,
  snapToGrid,
  onToggleSnapToGrid,
  showLocationZones = true,
  onToggleShowLocationZones,
  onGenerateLocationZones,
  onArrangeByLocation,
  selectedElementCount,
  onDeleteSelected,
  onClearSheet,
  onAutoSpaceLayout,
  onAutoCleanLayout,
  layoutIssueCount = 0,
  onOpenFieldView,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onOpenCheckpoints,
  checkpointCount = 0,
  onOpenReview,
  openReviewCount = 0,
  reviewApproved = false,
  onBuildHandoverPackage,
  isBuildingHandoverPackage = false,
  onlineCount = 0,
  isViewerRole = false,
  onOpenTeamWorkspace,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const isCommissionMode = workspaceMode === 'commission';

  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    if (isCommissionMode && confirmClear) {
      setConfirmClear(false);
    }
  }, [isCommissionMode, confirmClear]);

  useEscapeDismiss(
    confirmClear,
    () => setConfirmClear(false),
    ESCAPE_PRIORITY.POPOVER_INLINE_CANCEL
  );

  const handleClearClick = () => {
    if (isCommissionMode) return;
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onClearSheet();
  };

  const colorStandardOptions = CABLE_COLOR_STANDARDS.map((std) => ({
    value: std.id,
    label: std.name,
  }));

  const flowAndDeleteControls = (
    <>
      {!isCommissionMode && selectedElementCount > 0 && (
        <Button
          size="sm"
          variant="danger-soft"
          onPress={onDeleteSelected}
          aria-label="Delete Selected Device or Cable"
          className="h-7 px-2 text-[11px] rounded-md border border-rose-500/30 gap-1 whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3 h-3 shrink-0" />
          <span>Delete</span>
        </Button>
      )}

      <ToggleButton
        size="sm"
        isSelected={isSimulatingSignal}
        onChange={onToggleSignalSimulation}
        aria-label="Simulate Real-Time Signal Flow Waves"
        className={`h-7 px-2.5 text-[11px] font-medium rounded-md border whitespace-nowrap gap-1.5 shrink-0 ${
          isSimulatingSignal
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
            : 'bg-background text-muted border-border hover:text-foreground'
        }`}
      >
        {isSimulatingSignal ? (
          <>
            <Square className="w-2.5 h-2.5 fill-emerald-400 text-emerald-400 shrink-0" />
            <span>Flow Active</span>
          </>
        ) : (
          <>
            <Play className="w-2.5 h-2.5 fill-current shrink-0" />
            <span>Flow</span>
          </>
        )}
      </ToggleButton>
    </>
  );

  return (
    <aside className="bg-surface/95 border-b border-border px-2.5 py-1.5 lg:py-0 lg:px-3 lg:h-10 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:flex-nowrap lg:gap-3 text-xs text-foreground z-20 shrink-0 select-none">
      {/* Row 1 Left (Desktop Col 1): Sidebar Toggle & Workspace Mode Switch */}
      <div className="order-1 flex items-center gap-1.5 sm:gap-2 min-w-0 lg:justify-self-start">
        {/* Collapsible Left Sidebar Toggle */}
        <Button
          size="sm"
          variant={isSidebarOpen ? 'secondary' : 'ghost'}
          onPress={onToggleSidebar}
          aria-label={
            isCommissionMode
              ? isSidebarOpen
                ? 'Collapse Commissioning Checklist'
                : 'Expand Commissioning Checklist'
              : isSidebarOpen
              ? 'Collapse Equipment Library'
              : 'Expand Equipment Library'
          }
          aria-pressed={isSidebarOpen}
          className={`h-7 px-2 text-[11px] font-medium rounded-md gap-1.5 whitespace-nowrap shrink-0 border ${
            isSidebarOpen
              ? 'bg-accent/15 border-accent/35 text-sky-300'
              : 'border-transparent text-muted hover:text-foreground hover:bg-default/60'
          }`}
        >
          {isSidebarOpen ? (
            <PanelLeftClose className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <PanelLeft className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="hidden sm:inline">
            {isCommissionMode ? 'Checklist' : 'Library'}
          </span>
        </Button>

        <Separator orientation="vertical" className="hidden sm:block h-4 shrink-0" />

        {/* Design / Commission Mode Switch */}
        <ToggleButtonGroup
          aria-label="Workspace Mode"
          selectionMode="single"
          disallowEmptySelection
          isDetached
          size="sm"
          selectedKeys={new Set([workspaceMode])}
          onSelectionChange={(keys) => {
            const first = Array.from(keys)[0];
            if (first === 'design' || first === 'commission') {
              onChangeWorkspaceMode(first);
            }
          }}
          className="bg-background p-0.5 sm:p-1 gap-0.5 sm:gap-1 rounded-lg border border-border shrink-0 [&_.toggle-button]:rounded-md [&_.toggle-button]:[--toggle-button-bg:transparent] [&_.toggle-button]:[--toggle-button-bg-hover:rgba(30,41,59,0.7)] [&_.toggle-button]:[--toggle-button-fg:var(--muted)]"
        >
          <ToggleButton
            id="design"
            aria-label="Design Mode"
            className="h-6.5 px-2 sm:px-2.5 text-[11px] font-medium gap-1 sm:gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(14,165,233,0.2)] [--toggle-button-bg-selected-hover:rgba(14,165,233,0.28)] [--toggle-button-fg-selected:#7dd3fc]"
          >
            <PencilRuler className="w-3 h-3 shrink-0" />
            <span>Design</span>
          </ToggleButton>
          <ToggleButton
            id="commission"
            aria-label="Commission Mode"
            className="h-6.5 px-2 sm:px-2.5 text-[11px] font-medium gap-1 sm:gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(16,185,129,0.2)] [--toggle-button-bg-selected-hover:rgba(16,185,129,0.28)] [--toggle-button-fg-selected:#6ee7b7]"
          >
            <ClipboardCheck className="w-3 h-3 shrink-0" />
            <span className="sm:hidden">Comm.</span>
            <span className="hidden sm:inline">Commission</span>
          </ToggleButton>
        </ToggleButtonGroup>
      </div>

      {/* Row 2 on Mobile (Desktop Col 2): Primary CAD / Inspection Tools (+ Flow/Delete on mobile) */}
      <div className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-between lg:justify-center gap-2 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:justify-self-center">
        <ToggleButtonGroup
          aria-label={isCommissionMode ? 'Commissioning Navigation Tool' : 'CAD Drawing Tool'}
          selectionMode="single"
          disallowEmptySelection
          isDetached
          size="sm"
          selectedKeys={new Set([currentTool])}
          onSelectionChange={(keys) => {
            const first = Array.from(keys)[0];
            if (first) onSelectTool(first as ToolMode);
          }}
          className="bg-background p-1 gap-1 rounded-lg border border-border shrink-0 [&_.toggle-button]:rounded-md [&_.toggle-button]:[--toggle-button-bg:transparent] [&_.toggle-button]:[--toggle-button-bg-hover:rgba(30,41,59,0.7)] [&_.toggle-button]:[--toggle-button-fg:var(--muted)]"
        >
          <ToggleButton
            id="select"
            aria-label={isCommissionMode ? 'Inspect Devices and Cables (V)' : 'Select and Move Devices (V)'}
            className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
          >
            <MousePointer className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">{isCommissionMode ? 'Inspect' : 'Select'}</span>
          </ToggleButton>

          {!isCommissionMode && (
            <ToggleButton
              id="wire"
              aria-label="Cable Wiring Tool (W)"
              className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              <GitCommit className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Wire</span>
            </ToggleButton>
          )}

          {!isCommissionMode && (
            <ToggleButton
              id="symbol"
              aria-label="Attach Text Box, AVIXA, or Page Reference Symbol to Cable (S)"
              className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              <Shapes className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Symbol</span>
            </ToggleButton>
          )}

          {!isCommissionMode && (
            <ToggleButton
              id="zone"
              aria-label="Draw AVIXA Location Boundary Zone (Z)"
              className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              <BoxSelect className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Zone</span>
            </ToggleButton>
          )}

          <ToggleButton
            id="tracer"
            aria-label="Live Signal Path Tracer (T)"
            className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(16,185,129,0.2)] [--toggle-button-bg-selected-hover:rgba(16,185,129,0.28)] [--toggle-button-fg-selected:#6ee7b7]"
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Trace</span>
          </ToggleButton>

          {!isCommissionMode && (
            <ToggleButton
              id="annotate"
              aria-label="Add Engineering Review Note (C)"
              isDisabled={isViewerRole}
              className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(245,158,11,0.2)] [--toggle-button-bg-selected-hover:rgba(245,158,11,0.28)] [--toggle-button-fg-selected:#fcd34d]"
            >
              <MessageSquarePlus className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Note</span>
            </ToggleButton>
          )}

          {!isCommissionMode && (
            <ToggleButton
              id="redline"
              aria-label="Draw Redline Markup (R)"
              isDisabled={isViewerRole}
              className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(244,63,94,0.2)] [--toggle-button-bg-selected-hover:rgba(244,63,94,0.3)] [--toggle-button-fg-selected:#fda4af]"
            >
              <Highlighter className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Redline</span>
            </ToggleButton>
          )}

          <ToggleButton
            id="pan"
            aria-label="Pan Viewport (H, Option + Drag, or Two-Finger Scroll)"
            className="h-6.5 px-2.5 text-[11px] gap-1.5 whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
          >
            <Hand className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Pan</span>
          </ToggleButton>
        </ToggleButtonGroup>

        {/* Mobile/Tablet Flow & Contextual Delete right beside tools on Row 2 */}
        <div className="flex lg:hidden items-center gap-1.5 shrink-0">
          {flowAndDeleteControls}
        </div>
      </div>

      {/* Row 1 Right (Desktop Col 3): Commission Lock Hint, Flow/Delete (desktop), Field View Switcher, & View Popover */}
      <div className="order-2 lg:order-3 flex items-center gap-1.5 lg:justify-self-end shrink-0">
        {isViewerRole && (
          <div
            data-testid="toolbar-viewer-readonly"
            className="hidden md:inline-flex items-center gap-1 text-[11px] text-amber-300 whitespace-nowrap mr-1"
            title="Viewer mode is read-only. Editing, undo, and pushing changes are locked."
          >
            <Lock className="w-3 h-3 shrink-0" />
            <span>Viewer · Read-only</span>
          </div>
        )}

        {isCommissionMode && (
          <div
            data-testid="commission-locked-banner"
            className="hidden xl:inline-flex items-center gap-1 text-[11px] text-emerald-400/90 whitespace-nowrap mr-1"
            title="Schematic edits are locked in Commission mode. Click any cable or device to log field status."
          >
            <Lock className="w-3 h-3 shrink-0" />
            <span>Read-only</span>
          </div>
        )}

        <div className="hidden lg:flex items-center gap-1.5 shrink-0">
          {flowAndDeleteControls}
        </div>

        {onUndo && onRedo && (
          <div className="flex items-center gap-0.5 shrink-0">
            <Button
              size="sm"
              variant="ghost"
              isDisabled={!canUndo}
              onPress={onUndo}
              aria-label="Undo Last Edit"
              className="h-7 w-7 min-w-7 px-0 text-muted hover:text-foreground rounded-md"
            >
              <Undo2 className="w-3.5 h-3.5 shrink-0" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              isDisabled={!canRedo}
              onPress={onRedo}
              aria-label="Redo Last Undone Edit"
              className="h-7 w-7 min-w-7 px-0 text-muted hover:text-foreground rounded-md"
            >
              <Redo2 className="w-3.5 h-3.5 shrink-0" />
            </Button>
          </div>
        )}

        {onBuildHandoverPackage && (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={isBuildingHandoverPackage}
            onPress={onBuildHandoverPackage}
            aria-label="Download One-Click Handover Package ZIP"
            className="h-7 px-2 text-[11px] font-medium rounded-md border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 gap-1.5 whitespace-nowrap shrink-0"
          >
            {isBuildingHandoverPackage ? (
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
            ) : (
              <Package className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden xl:inline">
              {isBuildingHandoverPackage ? 'Building ZIP...' : 'Handover ZIP'}
            </span>
          </Button>
        )}

        {onOpenReview && (
          <Button
            size="sm"
            variant="secondary"
            onPress={onOpenReview}
            aria-label="Open Design Review, Comments and Approvals"
            className="h-7 px-2 text-[11px] font-medium rounded-md border border-border bg-background hover:bg-surface-tertiary text-foreground/90 gap-1.5 whitespace-nowrap shrink-0"
          >
            {reviewApproved ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <MessageSquare className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            <span className="hidden xl:inline">Review</span>
            {reviewApproved ? (
              <span className="hidden xl:inline text-[10px] font-mono text-emerald-300">
                Approved
              </span>
            ) : openReviewCount > 0 ? (
              <span className="text-[10px] font-mono text-amber-300 tabular-nums">
                {openReviewCount}
              </span>
            ) : null}
          </Button>
        )}

        {onOpenCheckpoints && (
          <Button
            size="sm"
            variant="secondary"
            onPress={onOpenCheckpoints}
            aria-label="Named Checkpoints"
            className="h-7 px-2 text-[11px] font-medium rounded-md border border-border bg-background hover:bg-surface-tertiary text-foreground/90 gap-1.5 whitespace-nowrap shrink-0"
          >
            <Bookmark className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="hidden xl:inline">Checkpoints</span>
            {checkpointCount > 0 && (
              <span className="text-[10px] font-mono text-muted tabular-nums">{checkpointCount}</span>
            )}
          </Button>
        )}

        {onOpenTeamWorkspace && (
          <Button
            size="sm"
            variant="secondary"
            onPress={onOpenTeamWorkspace}
            aria-label="Open Team Workspace"
            className="h-7 px-2 text-[11px] font-medium rounded-md border border-border bg-background hover:bg-surface-tertiary text-foreground/90 gap-1 sm:gap-1.5 whitespace-nowrap shrink-0"
          >
            <Users
              className={`w-3.5 h-3.5 shrink-0 ${isViewerRole ? 'text-amber-300' : 'text-violet-400'}`}
            />
            <span className="hidden xl:inline">
              {isViewerRole ? 'Viewer' : onlineCount > 0 ? `Team (${onlineCount})` : 'Team'}
            </span>
          </Button>
        )}

        {onOpenFieldView && (
          <Button
            size="sm"
            variant="secondary"
            onPress={onOpenFieldView}
            aria-label="Switch to Mobile Field View"
            className="h-7 px-2 sm:px-2.5 text-[11px] font-medium rounded-md border border-border bg-background hover:bg-surface-tertiary text-foreground/90 gap-1 sm:gap-1.5 whitespace-nowrap shrink-0"
          >
            <Smartphone className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="md:hidden">Field</span>
            <span className="hidden md:inline">Field View</span>
          </Button>
        )}

        {/* Consolidated View & Canvas Settings Popover */}
        <Popover>
          <Button
            size="sm"
            variant="secondary"
            aria-label="View and Canvas Settings"
            className="h-7 px-2 sm:px-2.5 text-[11px] font-medium rounded-md border border-border bg-background hover:bg-surface-tertiary text-foreground/90 gap-1 sm:gap-1.5 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>View</span>
            <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
          </Button>

          <Popover.Content
            placement="bottom end"
            offset={6}
            className="w-72 bg-overlay border border-border rounded-xl shadow-2xl p-0 z-50"
          >
            <Popover.Dialog className="p-3.5 space-y-3.5 outline-none text-xs text-foreground">
              <div className="flex items-center justify-between border-b border-separator pb-2">
                <Popover.Heading className="text-xs font-semibold text-foreground">
                  Canvas &amp; Display Settings
                </Popover.Heading>
              </div>

              {/* Cable Routing Style (Design mode) */}
              {!isCommissionMode && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-muted">Cable Routing Style</div>
                  <ToggleButtonGroup
                    aria-label="Cable Routing Style"
                    selectionMode="single"
                    disallowEmptySelection
                    isDetached
                    size="sm"
                    selectedKeys={new Set([routingStyle])}
                    onSelectionChange={(keys) => {
                      const first = Array.from(keys)[0];
                      if (first) {
                        onChangeRoutingStyle(first as 'orthogonal' | 'curved' | 'direct' | 'wireless');
                      }
                    }}
                    className="w-full grid grid-cols-3 bg-background p-1 gap-1 rounded-lg border border-border [&_.toggle-button]:rounded-md [&_.toggle-button]:[--toggle-button-bg:transparent] [&_.toggle-button]:[--toggle-button-bg-hover:rgba(30,41,59,0.7)] [&_.toggle-button]:[--toggle-button-fg:var(--muted)]"
                  >
                    <ToggleButton
                      id="orthogonal"
                      aria-label="Manhattan Orthogonal (90-degree right angles)"
                      className="h-7 px-1.5 text-[11px] gap-1 justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:var(--surface-tertiary)] [--toggle-button-bg-selected-hover:var(--surface-tertiary)] [--toggle-button-fg-selected:#7dd3fc]"
                    >
                      <CornerDownRight className="w-3 h-3 shrink-0" />
                      <span>Ortho</span>
                    </ToggleButton>
                    <ToggleButton
                      id="curved"
                      aria-label="Curved Bezier Cables"
                      className="h-7 px-1.5 text-[11px] gap-1 justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:var(--surface-tertiary)] [--toggle-button-bg-selected-hover:var(--surface-tertiary)] [--toggle-button-fg-selected:#7dd3fc]"
                    >
                      <Spline className="w-3 h-3 shrink-0" />
                      <span>Curved</span>
                    </ToggleButton>
                    <ToggleButton
                      id="wireless"
                      aria-label="Wireless Signal Reference Arrow Tags"
                      className="h-7 px-1.5 text-[11px] gap-1 justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:var(--surface-tertiary)] [--toggle-button-bg-selected-hover:var(--surface-tertiary)] [--toggle-button-fg-selected:#7dd3fc]"
                    >
                      <Radio className="w-3 h-3 shrink-0" />
                      <span>Wireless</span>
                    </ToggleButton>
                  </ToggleButtonGroup>
                </div>
              )}

              {/* CS-X Euroblock Conductor Breakout Mode */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-muted">CS-X Euroblock Breakout</span>
                </div>
                <ToggleButtonGroup
                  aria-label="Euroblock CS-X Conductor Display Mode"
                  selectionMode="single"
                  disallowEmptySelection
                  isDetached
                  size="sm"
                  selectedKeys={new Set([euroblockMode])}
                  onSelectionChange={(keys) => {
                    const first = Array.from(keys)[0];
                    if (first) {
                      onChangeEuroblockMode(first as EuroblockDisplayMode);
                    }
                  }}
                  className="w-full grid grid-cols-3 bg-background p-1 gap-1 rounded-lg border border-border [&_.toggle-button]:rounded-md [&_.toggle-button]:[--toggle-button-bg:transparent] [&_.toggle-button]:[--toggle-button-bg-hover:rgba(30,41,59,0.7)] [&_.toggle-button]:[--toggle-button-fg:var(--muted)]"
                >
                  <ToggleButton
                    id="wired"
                    aria-label="Expand Wired CS-X Euroblocks Only"
                    className="h-7 px-1.5 text-[11px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
                  >
                    Auto
                  </ToggleButton>
                  <ToggleButton
                    id="expanded"
                    aria-label="Expand All CS-X Euroblocks"
                    className="h-7 px-1.5 text-[11px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
                  >
                    All
                  </ToggleButton>
                  <ToggleButton
                    id="collapsed"
                    aria-label="Compact All CS-X Euroblocks"
                    className="h-7 px-1.5 text-[11px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-bg-selected-hover:rgba(2,132,199,0.3)] [--toggle-button-fg-selected:#7dd3fc]"
                  >
                    Compact
                  </ToggleButton>
                </ToggleButtonGroup>
              </div>

              {/* Cable Color Standards Preset */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-muted">Cable Color Standard</div>
                <AppSelect
                  ariaLabel="Cable Color Standard"
                  value={selectedColorStandardId}
                  onChange={onChangeColorStandard}
                  options={colorStandardOptions}
                  size="sm"
                />
              </div>

              {/* Snap to Grid (Design mode) & Location Zone Visibility */}
              <div className="pt-2 border-t border-separator space-y-2">
                {!isCommissionMode && (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Grid className="w-3.5 h-3.5 text-muted shrink-0" />
                      <span className="text-xs text-foreground">Snap to Grid (20px)</span>
                    </div>
                    <Switch
                      isSelected={snapToGrid}
                      onChange={onToggleSnapToGrid}
                      aria-label="Toggle Grid Snapping (20px)"
                      size="sm"
                    >
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                    </Switch>
                  </div>
                )}

                {onToggleShowLocationZones && (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <BoxSelect className="w-3.5 h-3.5 text-muted shrink-0" />
                      <span className="text-xs text-foreground">Show Location Zones</span>
                    </div>
                    <Switch
                      isSelected={showLocationZones}
                      onChange={onToggleShowLocationZones}
                      aria-label="Toggle Location Boundary Zones Visibility"
                      size="sm"
                    >
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                    </Switch>
                  </div>
                )}
              </div>

              {/* Sheet Layout, Location Grouping & Reset Actions (Design mode) */}
              {!isCommissionMode && (
                <div className="pt-2.5 border-t border-separator space-y-1.5">
                  {onAutoCleanLayout && (
                    <Button
                      size="sm"
                      variant="primary"
                      fullWidth
                      onPress={onAutoCleanLayout}
                      aria-label="Auto-Clean Layout"
                      className="h-8 text-xs font-semibold rounded-lg bg-sky-600 hover:bg-sky-500 text-white justify-between px-2.5 gap-2"
                    >
                      <span className="flex items-center gap-2">
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>Auto-Clean Layout</span>
                      </span>
                      {layoutIssueCount > 0 && (
                        <span className="text-[10px] font-mono bg-white/20 px-1.5 py-0.5 rounded tabular-nums">
                          {layoutIssueCount}
                        </span>
                      )}
                    </Button>
                  )}

                  {onGenerateLocationZones && (
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={onGenerateLocationZones}
                      aria-label="Generate Location Zones from Device Locations"
                      className="h-8 text-xs font-medium rounded-lg border border-border bg-background hover:bg-surface-tertiary justify-start px-2.5 gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Generate Location Zones</span>
                    </Button>
                  )}

                  {onArrangeByLocation && (
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={onArrangeByLocation}
                      aria-label="Arrange Devices by Location preserving Signal Flow"
                      className="h-8 text-xs font-medium rounded-lg border border-border bg-background hover:bg-surface-tertiary justify-start px-2.5 gap-2"
                    >
                      <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Arrange by Location</span>
                    </Button>
                  )}

                  {onAutoSpaceLayout && (
                    <Button
                      size="sm"
                      variant="secondary"
                      fullWidth
                      onPress={onAutoSpaceLayout}
                      aria-label="Auto-Space Layout to CAD standards"
                      className="h-8 text-xs font-medium rounded-lg border border-border bg-background hover:bg-surface-tertiary justify-start px-2.5 gap-2"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      <span>Auto-Space Sheet Layout</span>
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant={confirmClear ? 'danger' : 'ghost'}
                    fullWidth
                    onPress={handleClearClick}
                    aria-label={confirmClear ? 'Confirm Clear Active Sheet' : 'Clear Active Sheet'}
                    className={`h-8 text-xs font-medium rounded-lg justify-start px-2.5 gap-2 ${
                      confirmClear
                        ? 'font-semibold'
                        : 'text-muted hover:text-rose-300 hover:bg-rose-500/10'
                    }`}
                  >
                    <Eraser className="w-3.5 h-3.5 shrink-0" />
                    <span>{confirmClear ? 'Click again to clear sheet' : 'Clear Active Sheet'}</span>
                  </Button>
                </div>
              )}
            </Popover.Dialog>
          </Popover.Content>
        </Popover>
      </div>
    </aside>
  );
};
