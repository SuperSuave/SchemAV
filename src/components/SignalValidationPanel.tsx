import React from 'react';
import { ValidationIssue } from '../types/cad';
import { LayoutCheckItem } from '../utils/layoutHealth';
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
}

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
          {layoutIssues.map((item) => (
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
              <div className="flex items-center gap-1.5 shrink-0 self-center">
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
          ))}
          {issues.map((issue) => {
            const isError = issue.severity === 'error';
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

                <div className="flex items-center gap-1.5 shrink-0 self-center">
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
