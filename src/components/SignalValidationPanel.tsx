import React from 'react';
import { ValidationIssue } from '../types/cad';
import {
  AlertTriangle,
  XCircle,
  CheckCircle2,
  ChevronDown,
  Info,
  ArrowRight,
  Target,
  Zap,
  Sparkles,
} from 'lucide-react';

interface SignalValidationPanelProps {
  isOpen: boolean;
  onClose: () => void;
  issues: ValidationIssue[];
  totalCablesCount: number;
  onSelectCable: (cableId: string) => void;
  onOpenSmartTap?: () => void;
  onAutoOptimizeZone?: (zoneId: string) => void;
}

export const SignalValidationPanel: React.FC<SignalValidationPanelProps> = ({
  isOpen,
  onClose,
  issues,
  totalCablesCount,
  onSelectCable,
  onOpenSmartTap,
  onAutoOptimizeZone,
}) => {
  if (!isOpen) return null;

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return (
    <section className="h-64 bg-slate-900 border-t border-slate-800 flex flex-col z-25 text-slate-200 shrink-0 select-none">
      {/* Panel Header */}
      <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            {errors.length > 0 ? (
              <XCircle className="w-4 h-4 text-rose-400" />
            ) : warnings.length > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            )}
            <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
              Automatic Signal Flow Validation Inspector
            </h3>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-400 pl-3 border-l border-slate-800">
            <span>
              <strong className="text-slate-200">{totalCablesCount}</strong> Cables Inspected
            </span>
            <span>·</span>
            <span className={errors.length > 0 ? 'text-rose-400 font-medium' : 'text-slate-400'}>
              {errors.length} Critical Errors
            </span>
            <span>·</span>
            <span className={warnings.length > 0 ? 'text-amber-400 font-medium' : 'text-slate-400'}>
              {warnings.length} Warnings
            </span>
          </div>
        </div>

        <button
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-200 rounded hover:bg-slate-800"
          title="Minimize Inspector"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      {/* Issues List Container */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {issues.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mb-2 opacity-80" />
            <h4 className="text-xs font-semibold text-slate-200">
              All Signal Paths Electrically &amp; Logically Valid
            </h4>
            <p className="text-[11px] text-slate-500 max-w-md mt-1">
              No output driver contention, level overloads, or unsupported protocol mismatches detected
              in the current schematic sheet.
            </p>
          </div>
        ) : (
          issues.map((issue) => {
            const isError = issue.severity === 'error';
            return (
              <div
                key={issue.id}
                className={`p-3 rounded border text-xs flex items-start justify-between gap-3 transition-colors ${
                  isError
                    ? 'bg-rose-950/20 border-rose-800/40 hover:border-rose-700/60'
                    : 'bg-amber-950/20 border-amber-800/40 hover:border-amber-700/60'
                }`}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {isError ? (
                      <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <h5
                      className={`font-semibold ${
                        isError ? 'text-rose-300' : 'text-amber-300'
                      }`}
                    >
                      {issue.title}
                    </h5>
                    <span className="font-mono text-[10px] text-slate-400">
                      [{issue.fromPortName} → {issue.toPortName}]
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {issue.message}
                  </p>

                  {issue.recommendation && (
                    <div className="flex items-center gap-1.5 text-[11px] text-sky-400 pt-0.5">
                      <Info className="w-3 h-3 shrink-0" />
                      <span>
                        <strong>Recommendation:</strong> {issue.recommendation}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {issue.zoneId && onAutoOptimizeZone && (
                    <button
                      onClick={() => onAutoOptimizeZone(issue.zoneId!)}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-semibold transition-colors flex items-center gap-1 shrink-0 shadow-xs cursor-pointer"
                      title="Auto-calculate and set all speakers on this line so load stays <= 80% safe capacity"
                    >
                      <Sparkles className="w-3 h-3 text-white" />
                      <span>Auto-Fix 80% Rule</span>
                    </button>
                  )}
                  {issue.zoneId && onOpenSmartTap && (
                    <button
                      onClick={onOpenSmartTap}
                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-[11px] font-medium transition-colors flex items-center gap-1 shrink-0 shadow-xs cursor-pointer"
                      title="Open 70V/100V Smart Tap Calculator to resolve headroom"
                    >
                      <Zap className="w-3 h-3 text-white" />
                      <span>Smart Taps</span>
                    </button>
                  )}
                  <button
                    onClick={() => onSelectCable(issue.cableId)}
                    className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px] font-medium transition-colors flex items-center gap-1 shrink-0 border border-slate-700 cursor-pointer"
                    title="Focus Cable on Canvas"
                  >
                    <Target className="w-3 h-3 text-sky-400" />
                    <span>Locate Wire</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
