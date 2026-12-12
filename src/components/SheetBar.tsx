import React from 'react';
import { Layers, Plus, Edit2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from '@heroui/react';
import { CanvasSheet, ValidationIssue } from '../types/cad';

interface SheetBarProps {
  sheets: CanvasSheet[];
  activeSheetId: string;
  onSelectSheet: (sheetId: string) => void;
  onAddSheet: () => void;
  onOpenSheetManager: () => void;
  activeDeviceCount: number;
  activeCableCount: number;
  validationIssues: ValidationIssue[];
  onToggleValidationDrawer: () => void;
  isValidationDrawerOpen: boolean;
}

export const SheetBar: React.FC<SheetBarProps> = ({
  sheets,
  activeSheetId,
  onSelectSheet,
  onAddSheet,
  onOpenSheetManager,
  activeDeviceCount,
  activeCableCount,
  validationIssues,
  onToggleValidationDrawer,
  isValidationDrawerOpen,
}) => {
  const errorCount = validationIssues.filter((i) => i.severity === 'error').length;
  const warningCount = validationIssues.filter((i) => i.severity === 'warning').length;

  return (
    <footer
      aria-label="Drawing Sheets and Validation Status"
      className="h-9 bg-surface border-t border-border px-3 flex items-center justify-between gap-4 select-none text-foreground z-20 shrink-0"
    >
      {/* Left: Multi-Sheet CAD Tabs & Sheet Actions */}
      <div className="flex items-center gap-1 min-w-0 flex-1 h-full">
        <div className="flex items-center pr-1.5 text-muted shrink-0" aria-hidden="true">
          <Layers className="w-3.5 h-3.5 text-sky-400/80" />
        </div>

        <div
          role="tablist"
          aria-label="Schematic Sheets"
          className="flex items-center gap-0.5 min-w-0 overflow-x-auto h-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sheets.map((sheet) => {
            const isActive = sheet.id === activeSheetId;
            return (
              <button
                key={sheet.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectSheet(sheet.id)}
                className={`h-full px-2.5 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus ${
                  isActive
                    ? 'border-sky-400 bg-background/60 text-foreground font-medium'
                    : 'border-transparent text-muted hover:text-foreground hover:bg-default/40'
                }`}
              >
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isActive ? 'text-sky-300 font-semibold' : 'text-muted'
                  }`}
                >
                  {sheet.sheetNumber}
                </span>
                <span className="truncate max-w-[150px] text-[11px]">{sheet.name}</span>
              </button>
            );
          })}
        </div>

        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          onPress={onAddSheet}
          aria-label="Add New Sheet"
          className="h-6 w-6 min-w-6 rounded-md text-muted hover:text-foreground shrink-0 ml-0.5"
        >
          <Plus className="w-3.5 h-3.5" />
        </Button>

        <Button
          size="sm"
          variant="ghost"
          onPress={onOpenSheetManager}
          aria-label="Manage and Edit Sheets"
          className="h-6 px-2 text-[11px] text-muted hover:text-sky-300 rounded-md whitespace-nowrap shrink-0 gap-1"
        >
          <Edit2 className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">Manage Sheets</span>
        </Button>
      </div>

      {/* Right: Quiet Active Sheet Summary & Far-Right Validation Status */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="hidden md:flex items-center gap-2 text-[11px] font-mono tabular-nums text-muted whitespace-nowrap">
          <span>
            {activeDeviceCount} {activeDeviceCount === 1 ? 'Device' : 'Devices'}
          </span>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <span>
            {activeCableCount} {activeCableCount === 1 ? 'Cable' : 'Cables'}
          </span>
        </div>

        <div aria-hidden="true" className="hidden md:block w-px h-3.5 bg-border shrink-0" />

        <button
          type="button"
          onClick={onToggleValidationDrawer}
          aria-label="Toggle Signal Flow Validation Inspector"
          aria-expanded={isValidationDrawerOpen}
          className={`inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-focus ${
            errorCount > 0
              ? 'text-rose-400 hover:bg-rose-500/10'
              : warningCount > 0
              ? 'text-amber-400 hover:bg-amber-500/10'
              : 'text-emerald-400 hover:bg-emerald-500/10'
          } ${isValidationDrawerOpen ? 'bg-default/80' : ''}`}
        >
          {errorCount > 0 || warningCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="font-mono text-[11px] tabular-nums">
            {errorCount > 0
              ? `${errorCount} Err`
              : warningCount > 0
              ? `${warningCount} Warn`
              : 'Valid'}
          </span>
        </button>
      </div>
    </footer>
  );
};
