import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { Button, Chip, Input, Label } from '@heroui/react';
import {
  PreflightRuleException,
  PreflightRuleId,
  ValidationIssue,
} from '../types/cad';
import { PREFLIGHT_RULES } from '../utils/preflight';
import { AppModal } from './ui/HeroHelpers';

interface PreflightRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** All preflight issues, including those hidden by disabled rules. */
  issues: ValidationIssue[];
  disabledRules?: Partial<Record<PreflightRuleId, PreflightRuleException>>;
  onDisableRule: (ruleId: PreflightRuleId, reason: string) => void;
  onEnableRule: (ruleId: PreflightRuleId) => void;
}

export const PreflightRulesModal: React.FC<PreflightRulesModalProps> = ({
  isOpen,
  onClose,
  issues,
  disabledRules,
  onDisableRule,
  onEnableRule,
}) => {
  const [disablingRuleId, setDisablingRuleId] = useState<PreflightRuleId | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  const resetDraft = () => {
    setDisablingRuleId(null);
    setReason('');
    setReasonError(null);
  };

  const handleClose = () => {
    resetDraft();
    onClose();
  };

  const issueCountByRule = new Map<PreflightRuleId, number>();
  for (const issue of issues) {
    if (!issue.ruleId) continue;
    issueCountByRule.set(issue.ruleId, (issueCountByRule.get(issue.ruleId) || 0) + 1);
  }

  const disabledCount = PREFLIGHT_RULES.filter((rule) => {
    const exception = disabledRules?.[rule.id];
    return Boolean(exception && exception.reason.trim());
  }).length;

  const confirmDisable = (ruleId: PreflightRuleId) => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('Enter a written reason before disabling this rule.');
      return;
    }
    onDisableRule(ruleId, trimmed);
    resetDraft();
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title="Preflight Checks & Rule Exceptions"
      subtitle="Project-wide checks for addressing, PoE, video, and power. Disable a rule only with a written reason."
      icon={<ShieldCheck className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      bodyClassName="p-4"
      footer={
        <>
          <span className="text-[11px] text-muted">
            {disabledCount === 0
              ? 'All preflight rules are active for this project.'
              : `${disabledCount} rule${disabledCount === 1 ? '' : 's'} disabled for this project.`}{' '}
            Exceptions are saved with the project.
          </span>
          <Button size="sm" variant="ghost" onPress={handleClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-2.5" data-testid="preflight-rules-list">
        {PREFLIGHT_RULES.map((rule) => {
          const exception = disabledRules?.[rule.id];
          const isDisabled = Boolean(exception && exception.reason.trim());
          const issueCount = issueCountByRule.get(rule.id) || 0;
          const isEditing = disablingRuleId === rule.id;

          return (
            <div
              key={rule.id}
              data-testid={`preflight-rule-${rule.id}`}
              className={`rounded-xl border p-3 space-y-2.5 ${
                isDisabled
                  ? 'border-slate-600/60 bg-slate-900/40'
                  : 'border-border bg-background/60'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-xs font-semibold text-foreground">{rule.label}</span>
                    <Chip
                      size="sm"
                      variant="soft"
                      className={`font-mono text-[10px] h-5 px-1.5 ${
                        rule.defaultSeverity === 'error'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {rule.defaultSeverity === 'error' ? 'Error' : 'Warning'}
                    </Chip>
                    {isDisabled ? (
                      <Chip
                        size="sm"
                        variant="soft"
                        className="font-mono text-[10px] h-5 px-1.5 text-slate-300 gap-1"
                      >
                        <ShieldOff className="w-3 h-3" />
                        Disabled
                      </Chip>
                    ) : issueCount > 0 ? (
                      <Chip
                        size="sm"
                        variant="soft"
                        className="font-mono text-[10px] h-5 px-1.5 text-rose-300 gap-1"
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {issueCount} issue{issueCount === 1 ? '' : 's'}
                      </Chip>
                    ) : (
                      <Chip
                        size="sm"
                        variant="soft"
                        className="font-mono text-[10px] h-5 px-1.5 text-emerald-300 gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Passed
                      </Chip>
                    )}
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">{rule.description}</p>
                </div>

                {!isDisabled && !isEditing && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setDisablingRuleId(rule.id);
                      setReason('');
                      setReasonError(null);
                    }}
                    className="h-7 px-2.5 text-[11px] text-muted hover:text-rose-300 shrink-0"
                  >
                    Disable Rule…
                  </Button>
                )}
              </div>

              {isDisabled && exception && (
                <div className="flex items-start justify-between gap-3 rounded-lg border border-border/80 bg-background/60 px-2.5 py-2">
                  <div className="min-w-0 text-[11px]">
                    <div className="text-[10px] uppercase tracking-wider text-muted">
                      Written reason
                    </div>
                    <div className="text-foreground/90 mt-0.5 break-words">{exception.reason}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => onEnableRule(rule.id)}
                    className="h-7 px-2.5 text-[11px] shrink-0"
                  >
                    Enable Rule
                  </Button>
                </div>
              )}

              {isEditing && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 space-y-2">
                  <Label htmlFor={`rule-reason-${rule.id}`} className="text-[11px] text-muted">
                    Reason for disabling “{rule.label}”
                  </Label>
                  <Input
                    id={`rule-reason-${rule.id}`}
                    aria-label={`Reason for disabling ${rule.label}`}
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      if (reasonError) setReasonError(null);
                    }}
                    placeholder="e.g. Client network uses duplicate lab addresses by design"
                    className="w-full h-8 text-xs"
                  />
                  {reasonError && (
                    <div className="text-[10.5px] text-rose-300">{reasonError}</div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={resetDraft}
                      className="h-7 px-2.5 text-[11px]"
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="danger-soft"
                      onPress={() => confirmDisable(rule.id)}
                      className="h-7 px-2.5 text-[11px]"
                    >
                      Confirm Disable
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </AppModal>
  );
};
