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
  CheckCircle2,
  Plus,
  Zap,
  Edit2,
} from 'lucide-react';
import { CanvasSheet, ProjectMetadata, ValidationIssue } from '../types/cad';

interface HeaderProps {
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onSelectSheet: (sheetId: string) => void;
  onAddSheet: () => void;
  onOpenSheetManager: () => void;
  onOpenProjectMetadata: () => void;
  validationIssues: ValidationIssue[];
  onOpenPdfModal: () => void;
  onOpenTemplatesModal: () => void;
  onOpenCableSchedule: () => void;
  onOpenSmartTap: () => void;
  has70vOverload?: boolean;
  onOpenBom: () => void;
  onOpenRack: () => void;
  onOpenCollab: () => void;
  onToggleValidationDrawer: () => void;
  isValidationDrawerOpen: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  metadata,
  sheets,
  activeSheetId,
  onSelectSheet,
  onAddSheet,
  onOpenSheetManager,
  onOpenProjectMetadata,
  validationIssues,
  onOpenPdfModal,
  onOpenTemplatesModal,
  onOpenCableSchedule,
  onOpenSmartTap,
  has70vOverload = false,
  onOpenBom,
  onOpenRack,
  onOpenCollab,
  onToggleValidationDrawer,
  isValidationDrawerOpen,
}) => {
  const currentSheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];
  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warningCount = validationIssues.filter((i) => i.severity === 'warning').length;

  return (
    <header className="h-14 bg-slate-900 border-b border-slate-800 px-4 flex items-center justify-between select-none text-slate-100 z-30 shrink-0">
      {/* Zone 1: Single text element wordmark & project info */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[7px] ring-1 ring-slate-700/80 overflow-hidden shrink-0">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 32 32"
              width="32"
              height="32"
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
          <span className="font-semibold text-sm tracking-tight text-slate-100">
            SchemAV
          </span>
        </div>

        {/* Project & Revs interactive badge */}
        <button
          type="button"
          onClick={onOpenProjectMetadata}
          className="hidden lg:flex items-center text-xs text-slate-400 pl-3 border-l border-slate-800 hover:text-slate-200 transition-colors group cursor-pointer text-left"
          title="Edit Project Information, Title Block & Revision History"
        >
          <span className="truncate max-w-[200px] text-slate-300 font-medium group-hover:text-sky-300 transition-colors">
            {metadata.name}
          </span>
          <span className="mx-2 text-slate-600">/</span>
          <span className="text-amber-400 font-mono font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 group-hover:bg-amber-500/20">
            {metadata.revision}
          </span>
          <Edit2 className="w-3 h-3 ml-1.5 opacity-0 group-hover:opacity-100 text-sky-400 transition-opacity" />
        </button>
      </div>

      {/* Zone 2: Navigation Links / Sheet Tabs */}
      <nav className="flex items-center gap-1.5 overflow-x-auto max-w-xl py-1 px-2 bg-slate-950/60 rounded-lg border border-slate-800/80">
        <div className="flex items-center gap-1 text-xs text-slate-400 mr-1 shrink-0">
          <Layers className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-mono text-[11px] text-slate-400">SHEETS:</span>
        </div>

        {sheets.map((sheet) => {
          const isActive = sheet.id === activeSheetId;
          return (
            <div key={sheet.id} className="flex items-center">
              <button
                onClick={() => onSelectSheet(sheet.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 shadow-xs'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                <span className="font-mono text-[10px] text-slate-400">{sheet.sheetNumber}</span>
                <span className="truncate max-w-[120px]">{sheet.name}</span>
                {isActive && (
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenSheetManager();
                    }}
                    title="Edit Sheet Details"
                    className="p-0.5 hover:bg-sky-500/30 rounded text-sky-300 ml-0.5 cursor-pointer"
                  >
                    <Edit2 className="w-2.5 h-2.5" />
                  </span>
                )}
              </button>
            </div>
          );
        })}

        <button
          onClick={onAddSheet}
          title="Add New Sheet"
          className="p-1 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onOpenSheetManager}
          title="Manage & Edit Sheets (Reorder, Rename, Duplicate, Delete)"
          className="px-2 py-1 text-slate-400 hover:text-sky-300 hover:bg-slate-800 rounded transition-colors flex items-center gap-1 text-[11px] font-mono border border-slate-800"
        >
          <Edit2 className="w-3 h-3 text-sky-400" />
          <span className="hidden sm:inline">Edit Sheets</span>
        </button>
      </nav>

      {/* Zone 3: Primary Actions */}
      <div className="flex items-center gap-2">
        {/* Real-time Signal Validation Indicator */}
        <button
          onClick={onToggleValidationDrawer}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors border ${
            errorCount > 0
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
              : warningCount > 0
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
          }`}
          title="Toggle Signal Flow Validation Inspector"
        >
          {errorCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          )}
          <span className="font-mono text-[11px] tabular-nums">
            {errorCount > 0
              ? `${errorCount} Err`
              : warningCount > 0
              ? `${warningCount} Warn`
              : 'Valid'}
          </span>
        </button>

        {/* Cable Run Schedule */}
        <button
          onClick={onOpenCableSchedule}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded border border-slate-700/80 transition-colors flex items-center gap-1.5"
          title="View Cable Schedule & Wire Run List"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden sm:inline">Cables</span>
        </button>

        {/* 70V / 100V Smart Tap Calculator */}
        <button
          onClick={onOpenSmartTap}
          className={`px-2.5 py-1.5 text-xs rounded border transition-colors flex items-center gap-1.5 cursor-pointer ${
            has70vOverload
              ? 'bg-amber-500/20 text-amber-200 border-amber-500/50 hover:bg-amber-500/30 animate-pulse font-semibold'
              : 'text-amber-300 hover:text-amber-100 bg-amber-950/40 hover:bg-amber-900/50 border-amber-800/60'
          }`}
          title="70V/100V Smart Tap Calculator & Load Balancer (80% Capacity Rule)"
        >
          <Zap className="w-3.5 h-3.5 text-amber-400" />
          <span className="hidden md:inline font-mono">70V/100V</span>
          {has70vOverload && (
            <span className="text-[9px] px-1 py-0.2 bg-amber-500 text-slate-950 font-bold rounded">
              &gt;80%
            </span>
          )}
        </button>

        {/* Bill of Materials */}
        <button
          onClick={onOpenBom}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded border border-slate-700/80 transition-colors flex items-center gap-1.5"
          title="Bill of Materials (BOM) Equipment Inventory"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
          <span className="hidden md:inline">BOM</span>
        </button>

        {/* 19" Rack Elevation */}
        <button
          onClick={onOpenRack}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded border border-slate-700/80 transition-colors flex items-center gap-1.5"
          title="19-Inch Equipment Rack Elevation"
        >
          <Server className="w-3.5 h-3.5 text-violet-400" />
          <span className="hidden lg:inline">Rack</span>
        </button>

        {/* Project Info & Revisions */}
        <button
          onClick={onOpenProjectMetadata}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded border border-slate-700/80 transition-colors flex items-center gap-1.5"
          title="Project Title Block Information & Revision History"
        >
          <FolderGit2 className="w-3.5 h-3.5 text-sky-400" />
          <span className="hidden sm:inline">Project &amp; Revs</span>
        </button>

        {/* Project Templates */}
        <button
          onClick={onOpenTemplatesModal}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded border border-slate-700/80 transition-colors flex items-center gap-1.5"
          title="Load Pre-Built Project Templates"
        >
          <FolderGit2 className="w-3.5 h-3.5 text-slate-400" />
          <span className="hidden sm:inline">Templates</span>
        </button>

        {/* Collaboration & Project Share */}
        <button
          onClick={onOpenCollab}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded border border-slate-700/80 transition-colors flex items-center gap-1.5"
          title="Share, Import/Export Project JSON, Review Comments"
        >
          <Share2 className="w-3.5 h-3.5 text-teal-400" />
          <span className="hidden xl:inline">Collab</span>
        </button>

        {/* Export to PDF */}
        <button
          onClick={onOpenPdfModal}
          className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-500 rounded transition-colors flex items-center gap-1.5 shadow-sm"
        >
          <FileDown className="w-3.5 h-3.5" />
          <span>Export PDF</span>
        </button>
      </div>
    </header>
  );
};
