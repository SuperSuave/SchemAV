import React from 'react';
import {
  FileDown,
  FilePlus2,
  FolderOpen,
  Save,
  SaveAll,
  Check,
  Layers,
  FolderGit2,
  SlidersHorizontal,
  FileSpreadsheet,
  Server,
  Share2,
  AlertTriangle,
  Zap,
  LayoutTemplate,
  ChevronDown,
  Tag,
  ClipboardCheck,
  ClipboardList,
  Wrench,
  Minus,
  Square,
  Copy,
  X,
  FolderArchive,
  Map as MapIcon,
  ShieldCheck,
  Bookmark,
  Package,
  Loader2,
  Users,
  Lock,
  QrCode,
  Sparkles,
  Camera,
  Search,
} from 'lucide-react';
import { Dropdown, Separator } from '@heroui/react';
import { ProjectMetadata } from '../types/cad';

interface HeaderProps {
  metadata: ProjectMetadata;
  hasUnsavedChanges: boolean;
  justSaved: boolean;
  savedProjectsCount: number;
  isElectron: boolean;
  isWindowMaximized: boolean;
  onMinimizeWindow: () => void;
  onToggleMaximizeWindow: () => void;
  onCloseApp: () => void;
  onNewProject: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  onSaveProjectAs: () => void;
  onOpenProjectMetadata: () => void;
  onOpenSheetManager: () => void;
  onOpenPdfModal: () => void;
  onOpenAsBuiltReport: () => void;
  onOpenFieldTestPlan: () => void;
  onOpenWireLabelStudio: () => void;
  onOpenTemplatesModal: () => void;
  onOpenCableSchedule: () => void;
  onOpenLocationMap: () => void;
  onOpenPreflightRules: () => void;
  onOpenCheckpoints: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBuildHandoverPackage: () => void;
  isBuildingHandoverPackage?: boolean;
  onOpenSmartTap: () => void;
  has70vOverload?: boolean;
  onOpenBom: () => void;
  onOpenRack: () => void;
  onOpenCollab: () => void;
  onOpenTerminationLibrary: () => void;
  onOpenVssxImport: () => void;
  onlineCount?: number;
  isViewerRole?: boolean;
  onOpenTeamWorkspace: () => void;
  onOpenQuickFind: () => void;
  onOpenQrLabels: () => void;
  onImportDevices: () => void;
  onExportDxf: () => void;
  onOpenSpecDraft: () => void;
  onOpenBrowserCapture: () => void;
}

const MENU_POPOVER_CLASS =
  'bg-overlay border border-border rounded-xl shadow-2xl p-1.5 min-w-[260px] z-50';

const MENU_ITEM_CLASS =
  'flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-xs text-foreground cursor-pointer outline-none transition-colors data-[hovered]:bg-default data-[focused]:bg-default';

export const Header: React.FC<HeaderProps> = ({
  metadata,
  hasUnsavedChanges,
  justSaved,
  savedProjectsCount,
  isElectron,
  isWindowMaximized,
  onMinimizeWindow,
  onToggleMaximizeWindow,
  onCloseApp,
  onNewProject,
  onOpenProject,
  onSaveProject,
  onSaveProjectAs,
  onOpenProjectMetadata,
  onOpenSheetManager,
  onOpenPdfModal,
  onOpenAsBuiltReport,
  onOpenFieldTestPlan,
  onOpenWireLabelStudio,
  onOpenTemplatesModal,
  onOpenCableSchedule,
  onOpenLocationMap,
  onOpenPreflightRules,
  onOpenCheckpoints,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onBuildHandoverPackage,
  isBuildingHandoverPackage = false,
  onOpenSmartTap,
  has70vOverload = false,
  onOpenBom,
  onOpenRack,
  onOpenCollab,
  onOpenTerminationLibrary,
  onOpenVssxImport,
  onlineCount = 0,
  isViewerRole = false,
  onOpenTeamWorkspace,
  onOpenQuickFind,
  onOpenQrLabels,
  onImportDevices,
  onExportDxf,
  onOpenSpecDraft,
  onOpenBrowserCapture,
}) => {
  const handleProjectAction = (key: React.Key) => {
    switch (String(key)) {
      case 'new-project':
        onNewProject();
        break;
      case 'open-project':
        onOpenProject();
        break;
      case 'save-project':
        onSaveProject();
        break;
      case 'save-project-as':
        onSaveProjectAs();
        break;
      case 'project-info':
        onOpenProjectMetadata();
        break;
      case 'checkpoints':
        onOpenCheckpoints();
        break;
      case 'handover-package':
        onBuildHandoverPackage();
        break;
      case 'templates':
        onOpenTemplatesModal();
        break;
      case 'sheets':
        onOpenSheetManager();
        break;
      case 'collab':
        onOpenCollab();
        break;
      case 'export-pdf':
        onOpenPdfModal();
        break;
      case 'export-as-built':
        onOpenAsBuiltReport();
        break;
      case 'export-wire-labels':
        onOpenWireLabelStudio();
        break;
      case 'import-vssx':
        onOpenVssxImport();
        break;
      case 'import-devices':
        onImportDevices();
        break;
      case 'export-dxf':
        onExportDxf();
        break;
      case 'spec-draft':
        onOpenSpecDraft();
        break;
      case 'browser-capture':
        onOpenBrowserCapture();
        break;
      case 'team-workspace':
        onOpenTeamWorkspace();
        break;
    }
  };

  const handleEngineeringAction = (key: React.Key) => {
    switch (String(key)) {
      case 'cables':
        onOpenCableSchedule();
        break;
      case 'location-map':
        onOpenLocationMap();
        break;
      case 'preflight-rules':
        onOpenPreflightRules();
        break;
      case 'smart-tap':
        onOpenSmartTap();
        break;
      case 'bom':
        onOpenBom();
        break;
      case 'rack':
        onOpenRack();
        break;
      case 'wire-labels':
        onOpenWireLabelStudio();
        break;
      case 'terminations':
        onOpenTerminationLibrary();
        break;
      case 'field-qr':
        onOpenQrLabels();
        break;
      case 'field-test-plan':
        onOpenFieldTestPlan();
        break;
    }
  };

  return (
    <header className="app-drag-region h-11 sm:h-12 bg-surface border-b border-border pl-2.5 sm:pl-4 pr-0 flex items-center justify-between gap-2 md:grid md:grid-cols-[1fr_auto_1fr] md:gap-3 select-none text-foreground z-30 shrink-0 overflow-hidden">
      {/* Left: Brand Wordmark + Project & Engineering Menus */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 md:min-w-0 md:justify-self-start">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-md ring-1 ring-border overflow-hidden shrink-0">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 32 32"
              width="28"
              height="28"
              fill="none"
              aria-label="SchemAV Logo"
            >
              <rect width="32" height="32" rx="7" fill="#0F172A" />
              <path
                d="M 21 8 H 11 L 9 10 V 14 L 11 16 H 21 L 23 18 V 22 L 21 24 H 11"
                stroke="#0284C7"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="23" cy="8" r="2" fill="#0F172A" stroke="#00E5FF" strokeWidth="2" />
              <circle cx="9" cy="24" r="2" fill="#0F172A" stroke="#00E5FF" strokeWidth="2" />
            </svg>
          </div>
          <span className="hidden sm:inline font-semibold text-sm tracking-tight text-foreground whitespace-nowrap shrink-0">
            SchemAV
          </span>
        </div>

        <Separator orientation="vertical" className="hidden sm:block h-4 mx-1.5 shrink-0" />

        <nav aria-label="Workspace Menus" className="app-no-drag flex items-center gap-0.5 sm:gap-2 shrink-0">
          {/* Project Menu (includes Export actions) */}
          <Dropdown>
            <Dropdown.Trigger
              aria-label="Project Menu"
              className="inline-flex items-center gap-1 h-8 px-1.5 sm:px-2.5 rounded-md text-xs font-medium text-muted hover:text-foreground hover:bg-default/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <span>Project</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
            </Dropdown.Trigger>
            <Dropdown.Popover placement="bottom start" offset={6} className={MENU_POPOVER_CLASS}>
              <Dropdown.Menu
                aria-label="Project Actions"
                onAction={handleProjectAction}
                className="outline-none flex flex-col gap-0.5"
              >
                <Dropdown.Item
                  id="new-project"
                  textValue="New Project"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FilePlus2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">New Project...</div>
                      <div className="text-[10px] text-muted truncate">Blank schematic or AV template</div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-muted shrink-0">Alt+N</span>
                </Dropdown.Item>
                <Dropdown.Item
                  id="open-project"
                  textValue="Open Project"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        Open Project...{savedProjectsCount > 0 ? ` (${savedProjectsCount})` : ''}
                      </div>
                      <div className="text-[10px] text-muted truncate">Saved library or .schemav.json file</div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-muted shrink-0">Ctrl+O</span>
                </Dropdown.Item>
                <Dropdown.Item
                  id="save-project"
                  textValue="Save Project"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Save className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Save Project</div>
                      <div className="text-[10px] text-muted truncate">
                        {hasUnsavedChanges ? 'Save latest edits to library' : 'All changes saved'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-muted shrink-0">Ctrl+S</span>
                </Dropdown.Item>
                <Dropdown.Item
                  id="save-project-as"
                  textValue="Save Project As or Download File"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SaveAll className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Save As / Download File...</div>
                      <div className="text-[10px] text-muted truncate">Save named copy or export .schemav.json</div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-muted shrink-0">⇧Ctrl+S</span>
                </Dropdown.Item>

                <Separator className="my-1" />

                <Dropdown.Item
                  id="checkpoints"
                  textValue="Named Checkpoints"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Bookmark className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Named Checkpoints...</div>
                      <div className="text-[10px] text-muted truncate">Save or restore a project snapshot</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="project-info"
                  textValue="Project Info and Revisions"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FolderGit2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Project Info &amp; Revisions</div>
                      <div className="text-[10px] text-muted truncate">Title block, engineer, revision log</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="templates"
                  textValue="Project Templates"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <LayoutTemplate className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Project Templates</div>
                      <div className="text-[10px] text-muted truncate">Start from AV system presets</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="sheets"
                  textValue="Manage Drawing Sheets"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Manage Drawing Sheets</div>
                      <div className="text-[10px] text-muted truncate">Rename, reorder, or delete sheets</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="import-vssx"
                  textValue="Import Visio Stencil (.vssx)"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FolderArchive className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Import Visio Stencil (.vssx)...</div>
                      <div className="text-[10px] text-muted truncate">Add manufacturer gear to Custom Library</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="team-workspace"
                  textValue="Team Workspace"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Users className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Team Workspace...</div>
                      <div className="text-[10px] text-muted truncate">
                        Local database, presence, roles &amp; relay sync
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-muted shrink-0">
                    {isViewerRole ? 'Viewer' : onlineCount > 0 ? `${onlineCount} online` : 'Local'}
                  </span>
                </Dropdown.Item>
                <Dropdown.Item
                  id="import-devices"
                  textValue="Import Devices from CSV, XLSX, or DXF"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Import Devices (CSV / XLSX / DXF)...</div>
                      <div className="text-[10px] text-muted truncate">
                        Equipment list or CAD drawing labels
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="spec-draft"
                  textValue="Draft Device from Spec Sheet"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Draft Device from Spec Sheet...</div>
                      <div className="text-[10px] text-muted truncate">
                        Product page, pasted spec, or PDF to Custom Library
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="browser-capture"
                  textValue="Capture from Browser"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Camera className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Capture from Browser...</div>
                      <div className="text-[10px] text-muted truncate">
                        Bookmarklet or extension for blocked product pages
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="collab"
                  textValue="Collaboration and JSON Share"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Share2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Collaboration &amp; JSON Share</div>
                      <div className="text-[10px] text-muted truncate">Export, smart merge, and review notes</div>
                    </div>
                  </div>
                </Dropdown.Item>

                <Separator className="my-1" />

                <Dropdown.Item
                  id="handover-package"
                  textValue="One-Click Handover Package ZIP"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isBuildingHandoverPackage ? (
                      <Loader2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 animate-spin" />
                    ) : (
                      <Package className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium truncate">
                        {isBuildingHandoverPackage ? 'Building Handover ZIP...' : 'One-Click Handover Package (ZIP)'}
                      </div>
                      <div className="text-[10px] text-muted truncate">
                        Drawings, schedules, labels, reports, project &amp; manifest
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="export-pdf"
                  textValue="Export Schematic PDF"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Export Schematic PDF</div>
                      <div className="text-[10px] text-muted truncate">Title block, sheets, &amp; vector wires</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="export-dxf"
                  textValue="Export DXF Drawing"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileDown className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Export DXF Drawing</div>
                      <div className="text-[10px] text-muted truncate">
                        Layered CAD exchange for AutoCAD &amp; Visio
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="export-as-built"
                  textValue="Export As-Built Sign-Off Report"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Export As-Built Report</div>
                      <div className="text-[10px] text-muted truncate">Field commissioning sign-off PDF</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="export-wire-labels"
                  textValue="Export Printable Wire Labels"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Tag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Export Wire Labels</div>
                      <div className="text-[10px] text-muted truncate">Printable wrap-around cable sleeves</div>
                    </div>
                  </div>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>

          {/* Engineering Menu */}
          <Dropdown>
            <Dropdown.Trigger
              aria-label="Engineering Tools Menu"
              className="inline-flex items-center gap-1 h-8 px-1.5 sm:px-2.5 rounded-md text-xs font-medium text-muted hover:text-foreground hover:bg-default/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <span>Engineering</span>
              {has70vOverload && (
                <span
                  title="70V/100V zone exceeds 80% load"
                  className="inline-flex items-center gap-0.5 text-[10px] font-mono text-amber-400"
                >
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span className="hidden md:inline">70V</span>
                </span>
              )}
              <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
            </Dropdown.Trigger>
            <Dropdown.Popover placement="bottom start" offset={6} className={MENU_POPOVER_CLASS}>
              <Dropdown.Menu
                aria-label="Engineering Tools"
                onAction={handleEngineeringAction}
                className="outline-none flex flex-col gap-0.5"
              >
                <Dropdown.Item
                  id="cables"
                  textValue="Cable Schedule"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Cable Schedule</div>
                      <div className="text-[10px] text-muted truncate">Pull list, lengths, and terminations</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="location-map"
                  textValue="Location Map and Route Lengths"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MapIcon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Location Map &amp; Lengths</div>
                      <div className="text-[10px] text-muted truncate">Physical routes &amp; cable estimates</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="preflight-rules"
                  textValue="Preflight Checks and Rule Exceptions"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Preflight Rules</div>
                      <div className="text-[10px] text-muted truncate">
                        Addressing, PoE, video &amp; power checks
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="field-test-plan"
                  textValue="Field Test Plan and Punch List"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ClipboardList className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Field Tests &amp; Punch List</div>
                      <div className="text-[10px] text-muted truncate">
                        Planned tests, pass/fail results, photos &amp; open issues
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="smart-tap"
                  textValue="70V/100V Smart Tap Calculator"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center justify-between gap-2 w-full min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium truncate">70V / 100V Smart Tap</div>
                        <div className="text-[10px] text-muted truncate">Constant-voltage load &amp; headroom</div>
                      </div>
                    </div>
                    {has70vOverload && (
                      <span className="text-[10px] font-mono font-semibold text-amber-400 shrink-0">
                        &gt;80%
                      </span>
                    )}
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="bom"
                  textValue="Bill of Materials"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Bill of Materials (BOM)</div>
                      <div className="text-[10px] text-muted truncate">Equipment counts &amp; hardware specs</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="rack"
                  textValue="19-Inch Rack Elevation"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Server className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">19&quot; Rack Elevation</div>
                      <div className="text-[10px] text-muted truncate">RU layout &amp; thermal planning</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="wire-labels"
                  textValue="Wire-Label Studio"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Tag className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Wire-Label Studio</div>
                      <div className="text-[10px] text-muted truncate">AVIXA F501.01 / TIA-606-C sleeves</div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="field-qr"
                  textValue="Field QR Labels and Scan-to-Open"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <QrCode className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Field QR Labels &amp; Scan-to-Open...</div>
                      <div className="text-[10px] text-muted truncate">
                        Print scannable labels or scan to jump to an item
                      </div>
                    </div>
                  </div>
                </Dropdown.Item>
                <Dropdown.Item
                  id="terminations"
                  textValue="Termination Details Library"
                  className={MENU_ITEM_CLASS}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Wrench className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium truncate">Termination Details (101–132)</div>
                      <div className="text-[10px] text-muted truncate">C-01 Audio &amp; C-02 Control standards</div>
                    </div>
                  </div>
                </Dropdown.Item>
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        </nav>
      </div>

      {/* Center: Project Title, Quiet Revision & Save State */}
      <div className="flex items-center justify-center gap-1 min-w-0 flex-1 md:flex-initial md:justify-self-center">
        <div className="app-no-drag hidden sm:flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-muted hover:text-foreground hover:bg-default/60 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            className="inline-flex items-center justify-center w-7 h-7 rounded-md text-muted hover:text-foreground hover:bg-default/60 disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
          >
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 14 5-5-5-5" />
              <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
            </svg>
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenProjectMetadata}
          aria-label="Edit Project Information, Title Block and Revision History"
          className="app-no-drag inline-flex items-center gap-1.5 min-w-0 max-w-full md:max-w-[300px] lg:max-w-[420px] xl:max-w-[520px] text-xs text-muted hover:text-foreground transition-colors rounded-md px-1.5 sm:px-2 py-1 hover:bg-default/50 focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
        >
          <span className="truncate font-medium text-foreground/95">
            {metadata.name}
          </span>
          {metadata.revision && (
            <>
              <span aria-hidden="true" className="hidden sm:inline text-muted/60 shrink-0">
                ·
              </span>
              <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-muted shrink-0">
                {metadata.revision}
              </span>
            </>
          )}
          {justSaved ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 shrink-0 ml-1">
              <Check className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Saved</span>
            </span>
          ) : (
            hasUnsavedChanges && (
              <span
                title="Unsaved changes (save via Project → Save Project or Ctrl+S)"
                aria-label="Unsaved changes"
                className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0 ml-0.5"
              />
            )
          )}
        </button>
      </div>

      {/* Right: PC Desktop Window Controls (Minimize / Maximize / Close) */}
      <div
        role="group"
        aria-label="Window Controls"
        className="app-no-drag flex items-stretch h-full shrink-0 md:justify-self-end"
      >
        <button
          type="button"
          onClick={onOpenQuickFind}
          aria-label="Quick Find sheets, devices, and ports"
          title="Quick Find: jump to sheets, device tags, and ports (Ctrl/⌘ K or /)"
          className="hidden sm:inline-flex items-center gap-1.5 h-7 my-auto mr-1.5 px-2 rounded-md border border-border bg-background/70 text-[11px] font-medium text-foreground/90 hover:bg-default/60 hover:border-sky-500/40 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Search className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden lg:inline">Find</span>
          <kbd className="hidden xl:inline font-mono text-[9px] leading-none px-1 py-0.5 rounded border border-border/80 bg-surface-secondary text-muted">
            Ctrl/⌘ K
          </kbd>
        </button>

        <button
          type="button"
          onClick={onOpenTeamWorkspace}
          aria-label="Open Team Workspace"
          title="Team Workspace: presence, roles, local storage and relay sync"
          className={`hidden sm:inline-flex items-center gap-1.5 h-7 my-auto mr-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus ${
            isViewerRole
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
              : 'border-border bg-background/70 text-foreground/90 hover:bg-default/60'
          }`}
        >
          {isViewerRole ? (
            <Lock className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          )}
          <span className="hidden lg:inline">{isViewerRole ? 'Viewer' : 'Team'}</span>
          {isViewerRole ? (
            <span className="lg:hidden">View</span>
          ) : onlineCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
              {onlineCount}
            </span>
          ) : null}
        </button>

        {isElectron && (
          <button
            type="button"
            onClick={onMinimizeWindow}
            aria-label="Minimize Window"
            title="Minimize"
            className="inline-flex items-center justify-center w-10 sm:w-11 h-full text-muted hover:text-foreground hover:bg-default/70 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onToggleMaximizeWindow}
          aria-label={isWindowMaximized ? 'Restore Window' : 'Maximize Window'}
          title={
            isElectron
              ? isWindowMaximized
                ? 'Restore Down'
                : 'Maximize'
              : isWindowMaximized
              ? 'Exit Fullscreen'
              : 'Fullscreen'
          }
          className="hidden sm:inline-flex items-center justify-center w-10 sm:w-11 h-full text-muted hover:text-foreground hover:bg-default/70 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
        >
          {isWindowMaximized ? (
            <Copy className="w-3 h-3" />
          ) : (
            <Square className="w-3 h-3" />
          )}
        </button>

        <button
          type="button"
          onClick={onCloseApp}
          aria-label="Close Application"
          title="Close SchemAV"
          className="inline-flex items-center justify-center w-11 sm:w-12 h-full text-muted hover:text-white hover:bg-red-600 active:bg-red-700 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
