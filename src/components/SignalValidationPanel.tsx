import React from 'react';
import { ValidationIssue } from '../types/cad';
import { LayoutCheckItem } from '../utils/layoutHealth';
import type { IssueFixPlan, ValidationFixAction } from '../utils/validationFixes';
import {
  AlertTriangle,
  XCircle,
  CheckCircle2,
  ChevronDown,
  Info,
  Target,
  Zap,
  Sparkles,
  ShieldCheck,
  Wrench,
  Cable,
} from 'lucide-react';
import { Alert, Button, Chip, Separator, Surface } from '@heroui/react';

interface SignalValidationPanelProps {
  isOpen: boolean;
  onClose: () => void;
  issues: ValidationIssue[];
  totalCablesCount: number;
  onSelectCable: (cableId: string) => void;
  onSelectDevice?: (deviceId: string) => void;
  onOpenSmartTap?: () => void;
  onAutoOptimizeZone?: (zoneId: string) => void;
  layoutIssues?: LayoutCheckItem[];
  crossingCount?: number;
  onAutoCleanLayout?: () => void;
  onManagePreflightRules?: () => void;
  issueFixPlans?: ReadonlyMap<string, IssueFixPlan>;
  layoutFixPlans?: ReadonlyMap<string, ValidationFixAction>;
  onApplyValidationFix?: (fix: ValidationFixAction) => void;
  onAutoWireChain?: () => void;
  autoWireCount?: number;
  autoWireHasSelection?: boolean;
}

const FixActionButton: React.FC<{
  fix: ValidationFixAction;
  onPress: (fix: ValidationFixAction) => void;
  tone?: 'primary' | 'secondary';
}> = ({ fix, onPress, tone = 'primary' }) => (
  <span title={fix.summary} className="inline-flex">
    <Button
      size="sm"
      variant={tone === 'primary' ? 'primary' : 'secondary'}
      onPress={() => onPress(fix)}
      className={
        tone === 'primary'
          ? 'h-7 px-2.5 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md gap-1 whitespace-nowrap'
          : 'h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap'
      }
    >
      <Wrench className={tone === 'primary' ? 'w-3 h-3' : 'w-3 h-3 text-sky-400'} />
      <span>{fix.label}</span>
    </Button>
  </span>
);

export const SignalValidationPanel: React.FC<SignalValidationPanelProps> = ({
  isOpen,
  onClose,
  issues,
  totalCablesCount,
  onSelectCable,
  onSelectDevice,
  onOpenSmartTap,
  onAutoOptimizeZone,
  layoutIssues = [],
  crossingCount,
  onAutoCleanLayout,
  onManagePreflightRules,
  issueFixPlans,
  layoutFixPlans,
  onApplyValidationFix,
  onAutoWireChain,
  autoWireCount,
  autoWireHasSelection,
}) => {
  if (!isOpen) return null;

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const preflightIssues = issues.filter((i) => i.category === 'preflight');
  const hasAnyIssues = issues.length > 0 || layoutIssues.length > 0;

  return (
    <Surface
      variant="default"
      className="h-64 bg-surface border-t border-border flex flex-col z-25 text-foreground shrink-0 select-none rounded-none"
    >
      {/* Panel Header */}
      <div className="px-4 py-2 border-b border-border flex items-center justify-between bg-surface-secondary/70">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            {errors.length > 0 ? (
              <XCircle className="w-4 h-4 text-rose-400" />
            ) : warnings.length > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            )}
            <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Signal Flow Validation Inspector
            </h3>
          </div>

          <Separator orientation="vertical" className="h-4" />

          <div className="flex items-center gap-2 text-[11px] text-muted tabular-nums">
            <span>
              <strong className="text-foreground">{totalCablesCount}</strong> Cables Inspected
            </span>
            <Chip
              size="sm"
              color={errors.length > 0 ? 'danger' : 'default'}
              variant="soft"
              className="text-[10px] h-5 px-1.5 font-mono"
            >
              {errors.length} Errors
            </Chip>
            <Chip
              size="sm"
              color={warnings.length > 0 ? 'warning' : 'default'}
              variant="soft"
              className="text-[10px] h-5 px-1.5 font-mono"
            >
              {warnings.length} Warnings
            </Chip>
            <Chip
              size="sm"
              color={layoutIssues.length > 0 ? 'warning' : 'default'}
              variant="soft"
              className="text-[10px] h-5 px-1.5 font-mono"
            >
              {layoutIssues.length} Layout {layoutIssues.length === 1 ? 'Issue' : 'Issues'}
            </Chip>
            {preflightIssues.length > 0 && (
              <Chip
                size="sm"
                color="warning"
                variant="soft"
                className="text-[10px] h-5 px-1.5 font-mono"
              >
                {preflightIssues.length} Preflight
              </Chip>
            )}
            {typeof crossingCount === 'number' && (
              <span className="font-mono text-[10px]">
                {crossingCount} {crossingCount === 1 ? 'crossing' : 'crossings'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onAutoWireChain && (
            <span
              title={
                typeof autoWireCount === 'number' && autoWireCount > 0
                  ? `Auto-wire ${autoWireCount} compatible open connection${autoWireCount === 1 ? '' : 's'} between selected devices`
                  : autoWireHasSelection
                    ? 'The selected devices have no compatible open output/input port pairs'
                    : 'Select two or more devices on this sheet to auto-wire compatible open ports'
              }
              className="inline-flex"
            >
              <Button
                size="sm"
                variant="secondary"
                onPress={onAutoWireChain}
                aria-label="Auto-Wire Chain"
                className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
              >
                <Cable className="w-3 h-3 text-emerald-400" />
                <span className="hidden xl:inline">
                  Auto-Wire{typeof autoWireCount === 'number' && autoWireCount > 0 ? ` (${autoWireCount})` : ''}
                </span>
              </Button>
            </span>
          )}
          {onManagePreflightRules && (
            <Button
              size="sm"
              variant="secondary"
              onPress={onManagePreflightRules}
              className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
            >
              <ShieldCheck className="w-3 h-3 text-sky-400" />
              <span>Preflight Rules</span>
            </Button>
          )}
          {onAutoCleanLayout && (
            <Button
              size="sm"
              variant="secondary"
              onPress={onAutoCleanLayout}
              className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3 text-sky-400" />
              <span>Auto-Clean Layout</span>
            </Button>
          )}
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onClose}
            aria-label="Minimize Inspector"
            className="h-7 w-7 min-w-7 text-muted hover:text-foreground rounded-md"
          >
            <ChevronDown className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Issues List Container */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {!hasAnyIssues ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-muted">
            <CheckCircle2 className="w-8 h-8 text-emerald-400 mb-2 opacity-80" />
            <h4 className="text-xs font-semibold text-foreground">
              All Signal Paths, Preflight &amp; Layout Checks Passed
            </h4>
            <p className="text-[11px] text-muted max-w-md mt-1">
              No electrical, addressing, PoE, video, power, margin, zone overlap, or cable
              overlap issues were detected.
            </p>
          </div>
        ) : (
          <>
          {layoutIssues.map((item) => {
            const layoutFix = layoutFixPlans?.get(item.id);
            return (
            <Alert
              key={item.id}
              status={item.severity === 'error' ? 'danger' : 'warning'}
              className="p-3 rounded-lg border text-xs items-start justify-between gap-3"
            >
              <Alert.Indicator className="mt-0.5 shrink-0" />
              <Alert.Content className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center flex-wrap gap-2">
                  <Alert.Title className="text-xs font-semibold">
                    {item.title}
                  </Alert.Title>
                  <Chip size="sm" variant="soft" className="font-mono text-[10px] h-5 px-1.5">
                    Layout Check
                  </Chip>
                </div>
                <Alert.Description className="text-[11px] text-foreground/85 leading-relaxed block">
                  {item.detail}
                </Alert.Description>
              </Alert.Content>
              <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 self-center">
                {layoutFix && onApplyValidationFix && (
                  <FixActionButton fix={layoutFix} onPress={onApplyValidationFix} />
                )}
                {item.cableId ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => onSelectCable(item.cableId!)}
                    className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
                  >
                    <Target className="w-3 h-3 text-sky-400" />
                    <span>Locate Wire</span>
                  </Button>
                ) : item.deviceId && onSelectDevice ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => onSelectDevice(item.deviceId!)}
                    className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
                  >
                    <Target className="w-3 h-3 text-sky-400" />
                    <span>Locate Device</span>
                  </Button>
                ) : null}
              </div>
            </Alert>
            );
          })}
          {issues.map((issue) => {
            const isError = issue.severity === 'error';
            const fixPlan = issueFixPlans?.get(issue.id);
            return (
              <Alert
                key={issue.id}
                status={isError ? 'danger' : 'warning'}
                className="p-3 rounded-lg border text-xs items-start justify-between gap-3"
              >
                <Alert.Indicator className="mt-0.5 shrink-0" />
                <Alert.Content className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <Alert.Title className="text-xs font-semibold">
                      {issue.title}
                    </Alert.Title>
                    {issue.category === 'preflight' && (
                      <Chip
                        size="sm"
                        variant="soft"
                        className="font-mono text-[10px] h-5 px-1.5 text-sky-300"
                      >
                        Preflight
                      </Chip>
                    )}
                    {(issue.fromPortName || issue.toPortName) && (
                      <Chip size="sm" variant="soft" className="font-mono text-[10px] h-5 px-1.5">
                        {issue.fromPortName} → {issue.toPortName}
                      </Chip>
                    )}
                  </div>

                  <Alert.Description className="text-[11px] text-foreground/85 leading-relaxed block">
                    {issue.message}
                  </Alert.Description>

                  {issue.recommendation && (
                    <div className="flex items-center gap-1.5 text-[11px] text-sky-400 pt-0.5">
                      <Info className="w-3 h-3 shrink-0" />
                      <span>
                        <strong>Recommendation:</strong> {issue.recommendation}
                      </span>
                    </div>
                  )}
                </Alert.Content>

                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 self-center">
                  {fixPlan && onApplyValidationFix && (
                    <FixActionButton fix={fixPlan.primary} onPress={onApplyValidationFix} />
                  )}
                  {fixPlan?.similar && onApplyValidationFix && (
                    <FixActionButton
                      fix={fixPlan.similar}
                      onPress={onApplyValidationFix}
                      tone="secondary"
                    />
                  )}
                  {issue.zoneId && onAutoOptimizeZone && (
                    <Button
                      size="sm"
                      variant="primary"
                      onPress={() => onAutoOptimizeZone(issue.zoneId!)}
                      className="h-7 px-2.5 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-md gap-1 whitespace-nowrap"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Auto-Fix 80%</span>
                    </Button>
                  )}
                  {issue.zoneId && onOpenSmartTap && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={onOpenSmartTap}
                      className="h-7 px-2.5 text-[11px] font-medium bg-amber-600/20 text-amber-300 border border-amber-500/40 rounded-md gap-1 whitespace-nowrap"
                    >
                      <Zap className="w-3 h-3" />
                      <span>Smart Taps</span>
                    </Button>
                  )}
                  {issue.cableId ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => onSelectCable(issue.cableId)}
                      className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
                    >
                      <Target className="w-3 h-3 text-sky-400" />
                      <span>Locate Wire</span>
                    </Button>
                  ) : issue.fromDeviceId && onSelectDevice ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => onSelectDevice(issue.fromDeviceId)}
                      className="h-7 px-2.5 text-[11px] font-medium rounded-md border border-border gap-1 whitespace-nowrap"
                    >
                      <Target className="w-3 h-3 text-sky-400" />
                      <span>Locate Device</span>
                    </Button>
                  ) : null}
                </div>
              </Alert>
            );
          })}
          </>
        )}
      </div>
    </Surface>
  );
};
