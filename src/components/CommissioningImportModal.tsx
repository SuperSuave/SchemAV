import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import { Button, Chip } from '@heroui/react';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  COMMISSIONING_IMPORT_CSV_TEMPLATE,
  CommissioningImportResult,
  CommissioningImportUpdate,
  applyCommissioningImport,
  parseCommissioningCsv,
  parseCommissioningXlsx,
} from '../utils/commissioningImport';
import { triggerBlobDownload } from '../utils/handoverPackage';
import { AppModal } from './ui/HeroHelpers';

interface CommissioningImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onApply: (result: CommissioningImportResult) => void;
}

const FIELD_LABELS: Record<string, string> = {
  status: 'Status',
  continuityResult: 'Continuity',
  measuredLengthMeters: 'Length',
  signalTestNote: 'Signal note',
  faultNote: 'Fault note',
  testedBy: 'Tested by',
  serialNumber: 'Serial',
  macAddress: 'MAC',
  firmwareVersion: 'Firmware',
  verifiedIp: 'Verified IP',
  installedLocation: 'Location',
  verifiedBy: 'Verified by',
  notes: 'Notes',
  updatedAt: 'Updated',
};

const FIELD_ORDER = [
  'status',
  'continuityResult',
  'measuredLengthMeters',
  'signalTestNote',
  'faultNote',
  'testedBy',
  'serialNumber',
  'macAddress',
  'firmwareVersion',
  'verifiedIp',
  'installedLocation',
  'verifiedBy',
  'notes',
  'updatedAt',
];

function describePatch(update: CommissioningImportUpdate): string[] {
  const patch = update.patch as Record<string, unknown>;
  const keys = Object.keys(patch);
  const orderedKeys = [
    ...FIELD_ORDER.filter((key) => keys.includes(key)),
    ...keys.filter((key) => !FIELD_ORDER.includes(key)),
  ];
  return orderedKeys
    .map((key) => {
      const value = patch[key];
      if (value === undefined || value === null || value === '') return '';
      const label = FIELD_LABELS[key] || key;
      if (key === 'measuredLengthMeters' && typeof value === 'number') {
        return `${label}: ${value} m`;
      }
      if (key === 'updatedAt' && typeof value === 'string') {
        const parsed = new Date(value);
        return `${label}: ${Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()}`;
      }
      return `${label}: ${String(value)}`;
    })
    .filter(Boolean);
}

export const CommissioningImportModal: React.FC<CommissioningImportModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onApply,
}) => {
  const [fileName, setFileName] = useState('');
  const [fileKind, setFileKind] = useState<'csv' | 'xlsx' | null>(null);
  const [parsing, setParsing] = useState(false);
  const [result, setResult] = useState<CommissioningImportResult | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetDraft = () => {
    setFileName('');
    setFileKind(null);
    setParsing(false);
    setResult(null);
    setReadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    resetDraft();
    onClose();
  };

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setParsing(true);
    setReadError(null);
    setResult(null);
    setFileName(file.name);
    setFileKind(null);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const parsed = await parseCommissioningXlsx(buffer, sheets);
        setFileKind('xlsx');
        setResult(parsed);
      } else if (lower.endsWith('.csv') || lower.endsWith('.txt') || file.type.includes('csv')) {
        const text = await file.text();
        const parsed = parseCommissioningCsv(text, sheets);
        setFileKind('csv');
        setResult(parsed);
      } else if (lower.endsWith('.xls')) {
        setReadError('Legacy .xls files are not supported. Save the workbook as .xlsx or .csv and try again.');
      } else {
        setReadError('Unsupported file type. Choose a .csv or .xlsx spreadsheet.');
      }
    } catch (error) {
      setReadError(
        error instanceof Error ? `Could not read the file: ${error.message}` : 'Could not read the file.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleDownloadTemplate = () => {
    triggerBlobDownload(
      new Blob([COMMISSIONING_IMPORT_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' }),
      'SchemAV_Commissioning_Import_Template.csv'
    );
  };

  const applyPreview = useMemo(() => {
    if (!result || result.updates.length === 0) return null;
    // Show how many project items will actually change with the current sheets.
    const applied = applyCommissioningImport(sheets, result);
    return { updatedCables: applied.updatedCables, updatedDevices: applied.updatedDevices };
  }, [result, sheets]);

  const updates = result?.updates || [];
  const errors = result?.errors || [];
  const previewUpdates = updates.slice(0, 20);
  const canApply = Boolean(result && updates.length > 0 && !parsing);

  const handleApply = () => {
    if (!result || result.updates.length === 0) return;
    onApply(result);
    resetDraft();
    onClose();
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title="Import Commissioning Test Data"
      subtitle="Fill in completion status, test results, and device details from a spreadsheet"
      icon={<FileSpreadsheet className="w-4 h-4 text-emerald-400" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-[11px] text-muted font-mono">
            {result
              ? `${updates.length} update${updates.length === 1 ? '' : 's'} ready · ${result.receivedRows} row${
                  result.receivedRows === 1 ? '' : 's'
                } read`
              : parsing
              ? 'Reading file...'
              : 'No file loaded'}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onPress={handleClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              isDisabled={!canApply}
              onPress={handleApply}
              className="gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Apply {updates.length > 0 ? `${updates.length} Update${updates.length === 1 ? '' : 's'}` : 'Updates'}</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* File selection */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              Choose a Test Results Spreadsheet for {metadata.name || 'this project'}
            </h3>
            <Button
              size="sm"
              variant="secondary"
              onPress={handleDownloadTemplate}
              className="h-7 px-2.5 text-[11px] rounded-md border border-border gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV Template</span>
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              aria-label="Choose commissioning test data file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                void handleFile(file);
                e.target.value = '';
              }}
            />
            <Button
              size="sm"
              variant="primary"
              isDisabled={parsing}
              onPress={() => fileInputRef.current?.click()}
              className="gap-1.5"
            >
              {parsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>{parsing ? 'Reading File...' : 'Choose File'}</span>
            </Button>
            <span className="text-[11px] text-muted font-mono truncate max-w-[260px]">
              {fileName || '.csv or .xlsx'}
            </span>
            {fileKind && (
              <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-sky-300">
                {fileKind === 'xlsx' ? 'Excel Workbook' : 'CSV Spreadsheet'}
              </Chip>
            )}
          </div>
          <div className="text-[11px] text-muted leading-relaxed space-y-1">
            <p>
              <strong className="text-foreground/90">Required column:</strong> <code>ID</code> (a Cable ID
              such as <code>V1001</code>, or a device tag such as <code>DSP-01</code>). Add{' '}
              <code>Type</code> (<code>Cable</code> or <code>Device</code>) when a tag could mean both.
            </p>
            <p>
              <strong className="text-foreground/90">Cable columns:</strong> Status, Continuity, Measured
              Length (m), Signal Test Note, Fault Note, Tested By.
            </p>
            <p>
              <strong className="text-foreground/90">Device columns:</strong> Status, Serial Number, MAC
              Address, Firmware Version, Verified IP, Installed Location, Verified By, Notes.
            </p>
            <p>
              Optional <code>Updated At</code> overrides the edit time. Blank cells leave the existing
              value unchanged. Cable updates stay in sync across sheets, and existing evidence is kept.
            </p>
          </div>
        </section>

        {readError && (
          <div
            role="alert"
            className="flex items-start gap-2 text-[11px] text-rose-200 px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-500/10"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{readError}</span>
          </div>
        )}

        {result && updates.length === 0 && errors.length === 0 && (
          <div className="flex items-start gap-2 text-[11px] text-amber-200 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>The file has a header row but no data rows to import.</span>
          </div>
        )}

        {errors.length > 0 && (
          <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 overflow-hidden">
            <div className="px-3 py-2 border-b border-amber-500/20 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                {errors.length} row warning{errors.length === 1 ? '' : 's'} (those rows are skipped)
              </span>
            </div>
            <ul className="max-h-36 overflow-y-auto divide-y divide-amber-500/10 text-[11px] text-amber-100">
              {errors.map((message, index) => (
                <li key={`${index}-${message}`} className="px-3 py-1.5">
                  {message}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Preview */}
        {updates.length > 0 && (
          <section className="rounded-xl border border-border bg-background/60 overflow-hidden">
            <div className="px-3 py-2 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Import Preview
              </span>
              <span className="text-[10px] text-muted font-mono">
                {applyPreview
                  ? `Updates ${applyPreview.updatedCables} cable${applyPreview.updatedCables === 1 ? '' : 's'} and ${
                      applyPreview.updatedDevices
                    } device${applyPreview.updatedDevices === 1 ? '' : 's'} in this project`
                  : ''}
              </span>
            </div>
            <div className="overflow-x-auto max-h-60 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-surface-secondary/60 text-muted sticky top-0">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Type</th>
                    <th className="px-3 py-1.5 font-medium">Tag</th>
                    <th className="px-3 py-1.5 font-medium">Fields to Update</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-separator">
                  {previewUpdates.map((update, index) => (
                    <tr key={`${update.type}-${update.id}-${index}`} className="text-foreground/90 align-top">
                      <td className="px-3 py-1.5 whitespace-nowrap">
                        <Chip
                          size="sm"
                          variant="soft"
                          className={`h-5 px-1.5 text-[10px] font-mono ${
                            update.type === 'cable' ? 'text-sky-300' : 'text-violet-300'
                          }`}
                        >
                          {update.type === 'cable' ? 'Cable' : 'Device'}
                        </Chip>
                      </td>
                      <td className="px-3 py-1.5 font-mono whitespace-nowrap">{update.tag}</td>
                      <td className="px-3 py-1.5">
                        <div className="flex flex-wrap gap-1">
                          {describePatch(update).map((entry) => (
                            <span
                              key={entry}
                              className="inline-block max-w-[280px] truncate rounded border border-border bg-surface-secondary/50 px-1.5 py-0.5 font-mono text-[10px] text-foreground/85"
                              title={entry}
                            >
                              {entry}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {updates.length > previewUpdates.length && (
              <div className="px-3 py-1.5 border-t border-border text-[10px] text-muted font-mono">
                Showing {previewUpdates.length} of {updates.length} updates. All valid rows are applied.
              </div>
            )}
          </section>
        )}
      </div>
    </AppModal>
  );
};
