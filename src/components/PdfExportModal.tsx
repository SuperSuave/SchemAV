import React, { useState, useEffect } from 'react';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import { exportProjectToPdf, PdfExportOptions } from '../utils/pdfExport';
import { FileDown } from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Separator,
  Surface,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { AppCheckbox, AppModal } from './ui/HeroHelpers';

interface PdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onUpdateMetadata,
}) => {
  const [selectedSheetIds, setSelectedSheetIds] = useState<string[]>(sheets.map((s) => s.id));
  const [includeCableSchedule, setIncludeCableSchedule] = useState(true);
  const [includeBom, setIncludeBom] = useState(true);
  const [pageSize, setPageSize] = useState<'a4' | 'a3'>('a4');
  const [isExporting, setIsExporting] = useState(false);
  const [formMeta, setFormMeta] = useState<ProjectMetadata>(metadata);

  useEffect(() => {
    if (isOpen) {
      setSelectedSheetIds(sheets.map((s) => s.id));
      setFormMeta(metadata);
    }
  }, [isOpen, sheets, metadata]);

  const toggleSheet = (id: string, checked: boolean) => {
    if (!checked) {
      if (selectedSheetIds.length > 1) {
        setSelectedSheetIds(selectedSheetIds.filter((s) => s !== id));
      }
    } else if (!selectedSheetIds.includes(id)) {
      setSelectedSheetIds([...selectedSheetIds, id]);
    }
  };

  const handleExport = () => {
    setIsExporting(true);
    onUpdateMetadata(formMeta);

    setTimeout(() => {
      try {
        const options: PdfExportOptions = {
          sheetIds: selectedSheetIds,
          includeCableSchedule,
          includeBom,
          pageSize,
          orientation: 'landscape',
        };
        exportProjectToPdf(sheets, formMeta, options);
        onClose();
      } catch (err) {
        console.error('PDF export failed', err);
      } finally {
        setIsExporting(false);
      }
    }, 150);
  };

  const totalPages =
    selectedSheetIds.length + (includeCableSchedule ? 1 : 0) + (includeBom ? 1 : 0);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Export Professional AV Documentation PDF"
      subtitle="Generate printable engineering drawings with AVIXA title blocks, cable schedules, and BOM"
      icon={<FileDown className="w-4 h-4" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <span className="text-xs text-muted font-mono tabular-nums">
            Exporting {totalPages} Total Pages
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={handleExport}
              isDisabled={isExporting}
              className="gap-1.5"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{isExporting ? 'Generating PDF...' : 'Download PDF Package'}</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-5">
        {/* Section 1: Title Block Engineering Information */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Drawing Title Block Information
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Project Title
              </Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.name}
                onChange={(e) => setFormMeta({ ...formMeta, name: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">Client</Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.client}
                onChange={(e) => setFormMeta({ ...formMeta, client: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Location / Room
              </Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.location}
                onChange={(e) => setFormMeta({ ...formMeta, location: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                System Engineer
              </Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.engineer}
                onChange={(e) => setFormMeta({ ...formMeta, engineer: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Engineering Firm
              </Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.company}
                onChange={(e) => setFormMeta({ ...formMeta, company: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted">
                  Revision
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.revision}
                  onChange={(e) => setFormMeta({ ...formMeta, revision: e.target.value })}
                  className="h-8 px-2.5 text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted">Date</Label>
                <Input
                  type="date"
                  fullWidth
                  value={formMeta.date}
                  onChange={(e) => setFormMeta({ ...formMeta, date: e.target.value })}
                  className="h-8 px-2 text-[11px] font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        <Separator />

        {/* Section 2: Sheets Selection */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Select Drawing Sheets to Include
          </h4>

          <Surface
            variant="secondary"
            className="space-y-2 max-h-40 overflow-y-auto bg-background/80 p-3 rounded-lg border border-border"
          >
            {sheets.map((sheet) => {
              const isChecked = selectedSheetIds.includes(sheet.id);
              return (
                <AppCheckbox
                  key={sheet.id}
                  isSelected={isChecked}
                  onChange={(checked) => toggleSheet(sheet.id, checked)}
                  label={
                    <span className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-sky-400">
                        {sheet.sheetNumber}
                      </span>
                      <span className="text-foreground font-medium">{sheet.name}</span>
                      <span className="text-[11px] text-muted font-mono">
                        ({sheet.devices.length} devices, {sheet.cables.length} cables)
                      </span>
                    </span>
                  }
                />
              );
            })}
          </Surface>
        </div>

        <Separator />

        {/* Section 3: Appendices & Format */}
        <div className="space-y-3 text-xs">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Documentation Schedules &amp; Layout
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Surface
              variant="secondary"
              className="p-3 rounded-lg bg-background/80 border border-border"
            >
              <AppCheckbox
                isSelected={includeCableSchedule}
                onChange={setIncludeCableSchedule}
                label="Include Cable Schedule Sheet"
                description="Wire run list with tags & distances"
              />
            </Surface>

            <Surface
              variant="secondary"
              className="p-3 rounded-lg bg-background/80 border border-border"
            >
              <AppCheckbox
                isSelected={includeBom}
                onChange={setIncludeBom}
                label="Include Equipment BOM Sheet"
                description="Hardware schedule & power loads"
              />
            </Surface>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <span className="text-muted text-xs">Paper Standard:</span>
            <ToggleButtonGroup
              aria-label="Paper Standard"
              selectionMode="single"
              disallowEmptySelection
              size="sm"
              selectedKeys={new Set([pageSize])}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) setPageSize(first as 'a4' | 'a3');
              }}
              className="bg-background p-0.5 rounded-lg border border-border"
            >
              <ToggleButton
                id="a4"
                className="h-7 px-3 text-xs rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
              >
                A4 Landscape (297 × 210 mm)
              </ToggleButton>
              <ToggleButton
                id="a3"
                className="h-7 px-3 text-xs rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
              >
                A3 Ledger (420 × 297 mm)
              </ToggleButton>
            </ToggleButtonGroup>
          </div>
        </div>
      </div>
    </AppModal>
  );
};
