import React from 'react';
import {
  FileDown,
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
  Wrench,
} from 'lucide-react';
import { Dropdown, Separator } from '@heroui/react';
import { ProjectMetadata } from '../types/cad';

interface HeaderProps {
  metadata: ProjectMetadata;
  onOpenProjectMetadata: () => void;
  onOpenSheetManager: () => void;
  onOpenPdfModal: () => void;
  onOpenAsBuiltReport: () => void;
  onOpenWireLabelStudio: () => void;
  onOpenTemplatesModal: () => void;
  onOpenCableSchedule: () => void;
  onOpenSmartTap: () => void;
  has70vOverload?: boolean;
  onOpenBom: () => void;
  onOpenRack: () => void;
  onOpenCollab: () => void;
  onOpenTerminationLibrary: () => void;
}

const MENU_POPOVER_CLASS =
  'bg-overlay border border-border rounded-xl shadow-2xl p-1.5 min-w-[240px] z-50';

const MENU_ITEM_CLASS =
  'flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-xs text-foreground cursor-pointer outline-none transition-colors data-[hovered]:bg-default data-[focused]:bg-default';

export const Header: React.FC<HeaderProps> = ({
  metadata,
  onOpenProjectMetadata,
  onOpenSheetManager,
  onOpenPdfModal,
  onOpenAsBuiltReport,
  onOpenWireLabelStudio,
  onOpenTemplatesModal,
  onOpenCableSchedule,
  onOpenSmartTap,
  has70vOverload = false,
  onOpenBom,
  onOpenRack,
  onOpenCollab,
  onOpenTerminationLibrary,
}) => {
  const handleProjectAction = (key: React.Key) => {
    switch (String(key)) {
      case 'project-info':
        onOpenProjectMetadata();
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
    }
  };

  const handleEngineeringAction = (key: React.Key) => {
    switch (String(key)) {
      case 'cables':
        onOpenCableSchedule();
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
    }
  };

  return (
    <header className="h-11 sm:h-12 bg-surface border-b border-border px-2.5 sm:px-4 flex items-center justify-between gap-2 md:grid md:grid-cols-[1fr_auto_1fr] md:gap-4 select-none text-foreground z-30 shrink-0 overflow-hidden">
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

        <nav aria-label="Workspace Menus" className="flex items-center gap-0.5 sm:gap-2 shrink-0">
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

      {/* Center: Project Title & Quiet Revision */}
      <div className="flex items-center justify-end md:justify-center min-w-0 flex-1 md:flex-initial md:justify-self-center">
        <button
          type="button"
          onClick={onOpenProjectMetadata}
          aria-label="Edit Project Information, Title Block and Revision History"
          className="inline-flex items-center gap-1.5 min-w-0 max-w-full md:max-w-[360px] lg:max-w-[440px] text-xs text-muted hover:text-foreground transition-colors rounded-md px-1.5 sm:px-2 py-1 hover:bg-default/50 focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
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
        </button>
      </div>

      {/* Right: Balanced Spacer (desktop 3-column grid only) */}
      <div aria-hidden="true" className="hidden md:block justify-self-end" />
    </header>
  );
};
