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
  LayoutTemplate,
} from 'lucide-react';
import { Button, Chip, Separator, Surface } from '@heroui/react';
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
  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warningCount = validationIssues.filter((i) => i.severity === 'warning').length;

  return (
    <header className="h-14 bg-surface border-b border-border px-3.5 flex items-center justify-between gap-2.5 select-none text-foreground z-30 shrink-0">
      {/* Zone 1: Brand Wordmark & Project Metadata Trigger */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg ring-1 ring-border overflow-hidden shrink-0">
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
          <span className="font-semibold text-sm tracking-tight text-foreground whitespace-nowrap">
            SchemAV
          </span>
        </div>

        <Separator orientation="vertical" className="hidden lg:block h-5" />

        <Button
          variant="ghost"
          size="sm"
          onPress={onOpenProjectMetadata}
          aria-label="Edit Project Information, Title Block and Revision History"
          className="hidden lg:inline-flex h-8 px-1.5 gap-1.5 text-xs text-muted hover:text-foreground rounded-lg group max-w-[190px] xl:max-w-[215px]"
        >
          <span className="truncate text-foreground/90 font-medium group-hover:text-sky-300 transition-colors">
            {metadata.name}
          </span>
          <Chip
            size="sm"
            color="warning"
            variant="soft"
            className="font-mono text-[10px] px-1.5 h-5 shrink-0"
          >
            {metadata.revision}
          </Chip>
          <Edit2 className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 text-sky-400 transition-opacity" />
        </Button>
      </div>

      {/* Zone 2: Sheet Tabs */}
      <Surface
        variant="secondary"
        className="flex items-center gap-1 overflow-x-auto flex-1 max-w-[500px] py-1 px-1.5 rounded-lg border border-border/80 bg-background/70 min-w-0"
      >
        <div className="flex items-center gap-1 text-muted px-1 shrink-0">
          <Layers className="w-3.5 h-3.5 text-sky-400" />
        </div>

        <div className="flex items-center gap-1 min-w-0 overflow-x-auto flex-1">
          {sheets.map((sheet) => {
            const isActive = sheet.id === activeSheetId;
            return (
              <Button
                key={sheet.id}
                size="sm"
                variant={isActive ? 'secondary' : 'ghost'}
                onPress={() => onSelectSheet(sheet.id)}
                aria-label={`${sheet.sheetNumber} ${sheet.name}`}
                className={`h-7 px-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 gap-1.5 ${
                  isActive
                    ? 'bg-accent/20 text-sky-300 border border-accent/40'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <span className="font-mono text-[11px] font-semibold">{sheet.sheetNumber}</span>
                {isActive && (
                  <span className="hidden 2xl:inline truncate max-w-[110px] text-[11px] opacity-85">
                    {sheet.name}
                  </span>
                )}
              </Button>
            );
          })}
        </div>

        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={onAddSheet}
          aria-label="Add New Sheet"
          className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </Button>

        <Button
          size="sm"
          variant="outline"
          onPress={onOpenSheetManager}
          aria-label="Manage and Edit Sheets"
          className="h-7 px-2 text-[11px] font-mono rounded-md border-border text-muted hover:text-sky-300 shrink-0 whitespace-nowrap gap-1"
        >
          <Edit2 className="w-3 h-3 text-sky-400" />
          <span className="hidden sm:inline">Sheets</span>
        </Button>
      </Surface>

      {/* Zone 3: Engineering Tool Modals & Primary Export */}
      <div className="flex items-center gap-1 shrink-0">
        {/* Real-time Signal Validation Indicator */}
        <Button
          size="sm"
          variant={errorCount > 0 ? 'danger-soft' : 'secondary'}
          onPress={onToggleValidationDrawer}
          aria-label="Toggle Signal Flow Validation Inspector"
          className={`h-8 px-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 gap-1 border ${
            errorCount > 0
              ? 'border-rose-500/40 text-rose-300'
              : warningCount > 0
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
          } ${isValidationDrawerOpen ? 'ring-1 ring-sky-400/60' : ''}`}
        >
          {errorCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
          <span className="font-mono text-[11px] tabular-nums">
            {errorCount > 0
              ? `${errorCount} Err`
              : warningCount > 0
              ? `${warningCount} Warn`
              : 'Valid'}
          </span>
        </Button>

        {/* Cable Run Schedule */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenCableSchedule}
          aria-label="Cable Schedule"
          className="h-8 px-2 text-xs rounded-lg border border-border/80 whitespace-nowrap shrink-0 gap-1"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="hidden sm:inline">Cables</span>
        </Button>

        {/* 70V / 100V Smart Tap Calculator */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenSmartTap}
          aria-label="70V/100V Smart Tap Calculator"
          className={`h-8 px-2 text-xs rounded-lg border whitespace-nowrap shrink-0 gap-1 ${
            has70vOverload
              ? 'bg-amber-500/20 text-amber-200 border-amber-500/50 hover:bg-amber-500/30 animate-pulse font-semibold'
              : 'text-amber-300 bg-amber-950/40 hover:bg-amber-900/50 border-amber-700/50'
          }`}
        >
          <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="hidden md:inline font-mono">70V/100V</span>
          {has70vOverload && (
            <Chip size="sm" color="warning" variant="primary" className="text-[9px] px-1 h-4 font-bold">
              &gt;80%
            </Chip>
          )}
        </Button>

        {/* Bill of Materials */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenBom}
          aria-label="Bill of Materials"
          className="h-8 px-2 text-xs rounded-lg border border-border/80 whitespace-nowrap shrink-0 gap-1"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden md:inline">BOM</span>
        </Button>

        {/* 19" Rack Elevation */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenRack}
          aria-label="19-Inch Rack Elevation"
          className="h-8 px-2 text-xs rounded-lg border border-border/80 whitespace-nowrap shrink-0 gap-1"
        >
          <Server className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="hidden lg:inline">Rack</span>
        </Button>

        {/* Project Info & Revisions */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenProjectMetadata}
          aria-label="Project Info and Revisions"
          className="h-8 px-2 text-xs rounded-lg border border-border/80 whitespace-nowrap shrink-0 gap-1"
        >
          <FolderGit2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          <span className="hidden xl:inline">Project</span>
        </Button>

        {/* Project Templates */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenTemplatesModal}
          aria-label="Project Templates"
          className="h-8 px-2 text-xs rounded-lg border border-border/80 whitespace-nowrap shrink-0 gap-1"
        >
          <LayoutTemplate className="w-3.5 h-3.5 text-muted shrink-0" />
          <span className="hidden sm:inline">Templates</span>
        </Button>

        {/* Collaboration & Project Share */}
        <Button
          size="sm"
          variant="secondary"
          onPress={onOpenCollab}
          aria-label="Collaboration and JSON Share"
          className="h-8 px-2 text-xs rounded-lg border border-border/80 whitespace-nowrap shrink-0 gap-1"
        >
          <Share2 className="w-3.5 h-3.5 text-teal-400 shrink-0" />
          <span className="hidden xl:inline">Collab</span>
        </Button>

        {/* Export to PDF */}
        <Button
          size="sm"
          variant="primary"
          onPress={onOpenPdfModal}
          className="h-8 px-2.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 gap-1.5 shadow-sm"
        >
          <FileDown className="w-3.5 h-3.5 shrink-0" />
          <span>Export PDF</span>
        </Button>
      </div>
    </header>
  );
};
