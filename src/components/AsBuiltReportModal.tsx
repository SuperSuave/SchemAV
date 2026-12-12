import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, FileDown, AlertTriangle } from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Separator,
  TextArea,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { CanvasSheet, ProjectCommissioningSignOff, ProjectMetadata } from '../types/cad';
import { computeCommissioningStats } from '../utils/commissioning';
import { exportAsBuiltReportPdf } from '../utils/asBuiltPdfExport';
import { AppModal } from './ui/HeroHelpers';

interface AsBuiltReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
}

export const AsBuiltReportModal: React.FC<AsBuiltReportModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onUpdateMetadata,
}) => {
  const stats = useMemo(() => computeCommissioningStats(sheets), [sheets]);
  const [signOff, setSignOff] = useState<ProjectCommissioningSignOff>(() => ({
    leadTechnician: metadata.commissioningSignOff?.leadTechnician || metadata.engineer || '',
    clientRepresentative: metadata.commissioningSignOff?.clientRepresentative || '',
    commissioningDate:
      metadata.commissioningSignOff?.commissioningDate ||
      new Date().toISOString().split('T')[0],
    acceptanceStatus: metadata.commissioningSignOff?.acceptanceStatus || 'in-progress',
    generalNotes: metadata.commissioningSignOff?.generalNotes || '',
  }));

  useEffect(() => {
    if (!isOpen) return;
    setSignOff({
      leadTechnician: metadata.commissioningSignOff?.leadTechnician || metadata.engineer || '',
      clientRepresentative: metadata.commissioningSignOff?.clientRepresentative || '',
      commissioningDate:
        metadata.commissioningSignOff?.commissioningDate ||
        new Date().toISOString().split('T')[0],
      acceptanceStatus: metadata.commissioningSignOff?.acceptanceStatus || 'in-progress',
      generalNotes: metadata.commissioningSignOff?.generalNotes || '',
    });
  }, [isOpen, metadata]);

  const handleSaveAndExport = () => {
    const nextMeta: ProjectMetadata = {
      ...metadata,
      commissioningSignOff: signOff,
    };
    onUpdateMetadata(nextMeta);
    exportAsBuiltReportPdf(sheets, nextMeta);
    onClose();
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="As-Built Commissioning Sign-Off Report PDF"
      subtitle="Formal handover package: progress sign-off, cable variance, asset register & punch-list"
      icon={<ClipboardCheck className="w-4 h-4 text-emerald-400" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <span className="text-xs font-mono tabular-nums text-muted">
            4-Section Vector PDF · {stats.verifiedItems}/{stats.totalItems} verified ·{' '}
            {stats.faultItems} open fault{stats.faultItems === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={handleSaveAndExport}
              className="gap-1.5 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Export As-Built Report PDF</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-5 text-xs">
        {/* Readiness Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pb-1">
          <div className="p-3 rounded-lg bg-background/80 border border-border">
            <div className="text-[10.5px] text-muted">Completion</div>
            <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums mt-0.5">
              {stats.completionPercent}%
            </div>
          </div>
          <div className="p-3 rounded-lg bg-background/80 border border-border">
            <div className="text-[10.5px] text-muted">Cables Verified</div>
            <div className="font-mono text-lg font-bold text-foreground tabular-nums mt-0.5">
              {stats.verifiedCables}/{stats.totalCables}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-background/80 border border-border">
            <div className="text-[10.5px] text-muted">Devices Verified</div>
            <div className="font-mono text-lg font-bold text-foreground tabular-nums mt-0.5">
              {stats.verifiedDevices}/{stats.totalDevices}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-background/80 border border-border">
            <div className="text-[10.5px] text-muted">Open Faults</div>
            <div
              className={`font-mono text-lg font-bold tabular-nums mt-0.5 flex items-center gap-1.5 ${
                stats.faultItems > 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {stats.faultItems > 0 ? (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{stats.faultItems}</span>
            </div>
          </div>
        </div>

        <Separator />

        {/* Sign-Off Fields */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold text-foreground">
            Handover Sign-Off Credentials
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="asbuilt-lead-tech" className="text-[11px] text-muted">
                Lead Commissioning Technician
              </Label>
              <Input
                id="asbuilt-lead-tech"
                aria-label="Lead Commissioning Technician"
                type="text"
                fullWidth
                placeholder="e.g. A. Medina, CTS-I"
                value={signOff.leadTechnician || ''}
                onChange={(e) => setSignOff({ ...signOff, leadTechnician: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="asbuilt-client-rep" className="text-[11px] text-muted">
                Client Representative
              </Label>
              <Input
                id="asbuilt-client-rep"
                aria-label="Client Representative"
                type="text"
                fullWidth
                placeholder="e.g. J. Carter, Facilities Director"
                value={signOff.clientRepresentative || ''}
                onChange={(e) =>
                  setSignOff({ ...signOff, clientRepresentative: e.target.value })
                }
                className="h-8 px-2.5 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="asbuilt-date" className="text-[11px] text-muted">
                Commissioning Date
              </Label>
              <Input
                id="asbuilt-date"
                aria-label="Commissioning Date"
                type="date"
                fullWidth
                value={signOff.commissioningDate || ''}
                onChange={(e) => setSignOff({ ...signOff, commissioningDate: e.target.value })}
                className="h-8 px-2.5 text-xs font-mono"
              />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-muted block">Acceptance Status</span>
              <ToggleButtonGroup
                aria-label="Handover Acceptance Status"
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([signOff.acceptanceStatus || 'in-progress'])}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0] as
                    | 'in-progress'
                    | 'conditional'
                    | 'accepted'
                    | undefined;
                  if (first) setSignOff({ ...signOff, acceptanceStatus: first });
                }}
                className="w-full !grid grid-cols-3 gap-0.5 bg-background p-0.5 rounded-lg border border-border"
              >
                <ToggleButton
                  id="in-progress"
                  className="w-full h-7 px-1.5 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  In Progress
                </ToggleButton>
                <ToggleButton
                  id="conditional"
                  className="w-full h-7 px-1.5 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-amber-500/20 data-[selected]:text-amber-300"
                >
                  Conditional
                </ToggleButton>
                <ToggleButton
                  id="accepted"
                  className="w-full h-7 px-1.5 text-[10.5px] rounded-md justify-center whitespace-nowrap data-[selected]:bg-emerald-500/20 data-[selected]:text-emerald-300"
                >
                  Accepted
                </ToggleButton>
              </ToggleButtonGroup>
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="asbuilt-notes" className="text-[11px] text-muted">
              General Handover &amp; Sign-Off Notes
            </Label>
            <TextArea
              id="asbuilt-notes"
              aria-label="General Handover Notes"
              rows={3}
              fullWidth
              placeholder="Summary of room tuning, client walkthrough, or pending punch-list items..."
              value={signOff.generalNotes || ''}
              onChange={(e) => setSignOff({ ...signOff, generalNotes: e.target.value })}
              className="px-2.5 py-2 text-xs"
            />
          </div>
        </div>

        <Separator />

        {/* Included Sections Grid */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-foreground">
            Included Vector PDF Sections
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="p-2.5 rounded-lg bg-background/60 border border-border/80">
              <div className="font-mono text-[10px] text-sky-400">SECTION 01</div>
              <div className="font-medium text-foreground mt-0.5">Executive Summary &amp; Sign-Off</div>
              <div className="text-[11px] text-muted mt-0.5">
                Verification metrics, lead technician &amp; client acceptance signature blocks.
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-background/60 border border-border/80">
              <div className="font-mono text-[10px] text-sky-400">SECTION 02</div>
              <div className="font-medium text-foreground mt-0.5">Cable Verification &amp; Variance</div>
              <div className="text-[11px] text-muted mt-0.5">
                Planned vs. actual measured lengths, continuity results &amp; signal test notes.
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-background/60 border border-border/80">
              <div className="font-mono text-[10px] text-sky-400">SECTION 03</div>
              <div className="font-medium text-foreground mt-0.5">Device Asset Register</div>
              <div className="text-[11px] text-muted mt-0.5">
                Tag, model, rack location, install stage, Serial #, MAC, firmware &amp; verified IP.
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-background/60 border border-border/80">
              <div className="font-mono text-[10px] text-rose-400">SECTION 04</div>
              <div className="font-medium text-foreground mt-0.5">Open Punch-List &amp; Faults</div>
              <div className="text-[11px] text-muted mt-0.5">
                All Fault / Re-Term cables and hardware exceptions grouped by drawing sheet.
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppModal>
  );
};
