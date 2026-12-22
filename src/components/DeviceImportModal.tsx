import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import { Button, Chip, Input, Label } from '@heroui/react';
import { CanvasSheet, PlacedDevice } from '../types/cad';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import {
  DEVICE_IMPORT_CSV_TEMPLATE,
  DeviceDraft,
  deviceDraftsToPlacedDevices,
  deviceRowsToDrafts,
  parseDeviceListCsv,
  parseDeviceListXlsx,
} from '../utils/deviceListImport';
import { dxfDraftsToPlacedDevices, parseDxfDevices } from '../utils/dxf';
import { triggerBlobDownload } from '../utils/handoverPackage';

export interface DeviceImportTarget {
  mode: 'new-sheet' | 'active-sheet';
  sheetName: string;
  sheetNumber: string;
}

interface DeviceImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  safeBounds: { minX: number; minY: number; maxX: number; maxY: number };
  onImportDevices: (devices: PlacedDevice[], target: DeviceImportTarget) => void;
}

interface PreviewEntry {
  tag: string;
  name: string;
  manufacturer: string;
  model: string;
  category: string;
  location: string;
  ports: string;
}

const TARGET_OPTIONS = [
  { value: 'new-sheet', label: 'Create a new sheet' },
  { value: 'active-sheet', label: 'Add to the active sheet' },
];

function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export const DeviceImportModal: React.FC<DeviceImportModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  safeBounds,
  onImportDevices,
}) => {
  const [fileLabel, setFileLabel] = useState('');
  const [sourceKind, setSourceKind] = useState<'csv' | 'xlsx' | 'dxf' | null>(null);
  const [drafts, setDrafts] = useState<DeviceDraft[]>([]);
  const [dxfPrepared, setDxfPrepared] = useState<PlacedDevice[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);
  const [targetMode, setTargetMode] = useState<'new-sheet' | 'active-sheet'>('new-sheet');
  const [sheetName, setSheetName] = useState('Imported Devices');
  const [sheetNumber, setSheetNumber] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSheet = useMemo(
    () => sheets.find((sheet) => sheet.id === activeSheetId) || sheets[0],
    [sheets, activeSheetId]
  );

  const defaultSheetNumber = useMemo(() => {
    const numeric = sheets
      .map((sheet) => {
        const match = (sheet.sheetNumber || '').match(/(\d+)\s*$/);
        return match ? Number.parseInt(match[1], 10) : 100;
      })
      .filter((n) => Number.isFinite(n));
    const next = (numeric.length > 0 ? Math.max(...numeric) : 100) + 1;
    return `AV-${next}`;
  }, [sheets]);

  useEffect(() => {
    if (!isOpen) return;
    setFileLabel('');
    setSourceKind(null);
    setDrafts([]);
    setDxfPrepared(null);
    setErrors([]);
    setWarnings([]);
    setParsing(false);
    setTargetMode('new-sheet');
    setSheetName('Imported Devices');
    setSheetNumber(defaultSheetNumber);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [isOpen, defaultSheetNumber]);

  const previewEntries: PreviewEntry[] = useMemo(() => {
    if (dxfPrepared) {
      return dxfPrepared.map((device) => ({
        tag: device.deviceTag || '',
        name: device.customName || device.productName || '',
        manufacturer: device.manufacturer,
        model: device.model,
        category: device.category,
        location: device.location || '',
        ports: '—',
      }));
    }
    return drafts.map((draft) => ({
      tag: draft.deviceTag || '(auto)',
      name: draft.customName,
      manufacturer: draft.manufacturer,
      model: draft.model,
      category: draft.category,
      location: draft.location || '',
      ports: `${draft.inputs.length} in / ${draft.outputs.length} out`,
    }));
  }, [dxfPrepared, drafts]);

  const deviceCount = dxfPrepared ? dxfPrepared.length : drafts.length;
  const canImport = deviceCount > 0 && !parsing && (targetMode === 'active-sheet' || sheetName.trim().length > 0);

  const computeCsvXlsxDevices = (): PlacedDevice[] => {
    const allExistingTags = sheets.flatMap((sheet) =>
      sheet.devices.map((device) => device.deviceTag || '').filter(Boolean)
    );
    const usableWidth = Math.max(400, safeBounds.maxX - safeBounds.minX - 120);
    const columns = Math.max(2, Math.min(6, Math.floor(usableWidth / 280)));
    let startX = safeBounds.minX + 60;
    let startY = safeBounds.minY + 100;
    if (targetMode === 'active-sheet' && activeSheet && activeSheet.devices.length > 0) {
      const maxBottom = Math.max(...activeSheet.devices.map((device) => device.y + device.height));
      startY = Math.max(startY, Math.min(safeBounds.maxY - 160, maxBottom + 120));
    }
    return deviceDraftsToPlacedDevices(drafts, {
      startX: Math.max(safeBounds.minX + 60, startX),
      startY,
      columns,
      cellWidth: 280,
      cellHeight: 230,
      existingTags: allExistingTags,
    });
  };

  const computeDxfDevices = (): PlacedDevice[] => {
    if (!dxfPrepared) return [];
    const allExistingTags = sheets.flatMap((sheet) =>
      sheet.devices.map((device) => device.deviceTag || '').filter(Boolean)
    );
    const used = new Set(allExistingTags);
    return dxfPrepared.map((device) => {
      let tag = device.deviceTag || 'DXF';
      if (used.has(tag)) {
        let suffix = 2;
        while (used.has(`${tag}-${suffix}`)) suffix += 1;
        tag = `${tag}-${suffix}`;
      }
      used.add(tag);
      return { ...device, deviceTag: tag };
    });
  };

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setParsing(true);
    setErrors([]);
    setWarnings([]);
    setDrafts([]);
    setDxfPrepared(null);
    setSourceKind(null);
    setFileLabel(file.name);
    setSheetName(baseName(file.name) ? `${baseName(file.name)} Devices`.slice(0, 60) : 'Imported Devices');
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const parsed = await parseDeviceListXlsx(buffer);
        setSourceKind('xlsx');
        setDrafts(deviceRowsToDrafts(parsed.rows));
        setErrors(parsed.errors);
      } else if (lower.endsWith('.dxf')) {
        const text = await file.text();
        const result = parseDxfDevices(text);
        setSourceKind('dxf');
        setWarnings(result.warnings);
        if (result.devices.length === 0) {
          setErrors(['No importable text labels or closed shapes were found in this DXF file.']);
          setDxfPrepared(null);
        } else {
          const baseDevices = dxfDraftsToPlacedDevices(result.devices);
          const shifted = baseDevices.map((device) => ({
            ...device,
            x: Math.max(safeBounds.minX + 40, Math.round(device.x + safeBounds.minX)),
            y: Math.max(safeBounds.minY + 60, Math.round(device.y + safeBounds.minY)),
          }));
          setDxfPrepared(shifted);
        }
      } else if (lower.endsWith('.csv') || lower.endsWith('.txt') || file.type.includes('csv')) {
        const text = await file.text();
        const parsed = parseDeviceListCsv(text);
        setSourceKind('csv');
        setDrafts(deviceRowsToDrafts(parsed.rows));
        setErrors(parsed.errors);
      } else {
        setErrors([
          'Unsupported file type. Choose a device list (.csv or .xlsx) or a CAD drawing (.dxf).',
        ]);
      }
    } catch (error) {
      setErrors([
        error instanceof Error ? `Could not read the file: ${error.message}` : 'Could not read the file.',
      ]);
    } finally {
      setParsing(false);
    }
  };

  const handleImport = () => {
    if (!canImport) return;
    const devices = dxfPrepared ? computeDxfDevices() : computeCsvXlsxDevices();
    if (devices.length === 0) {
      setErrors(['No devices were prepared for import.']);
      return;
    }
    onImportDevices(devices, {
      mode: targetMode,
      sheetName: targetMode === 'new-sheet' ? sheetName.trim() : activeSheet?.name || 'Active Sheet',
      sheetNumber: targetMode === 'new-sheet' ? sheetNumber.trim() || defaultSheetNumber : activeSheet?.sheetNumber || '',
    });
    onClose();
  };

  const handleDownloadTemplate = () => {
    triggerBlobDownload(
      new Blob([DEVICE_IMPORT_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' }),
      'SchemAV_Device_Import_Template.csv'
    );
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Import Devices & DXF"
      subtitle="Bring in a CSV/XLSX equipment list or extract devices from a DXF drawing"
      icon={<Upload className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-[11px] text-muted font-mono">
            {deviceCount > 0 ? `${deviceCount} device${deviceCount === 1 ? '' : 's'} ready` : 'No devices loaded'}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              isDisabled={!canImport}
              onPress={handleImport}
              className="gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import {deviceCount > 0 ? `${deviceCount} Device${deviceCount === 1 ? '' : 's'}` : 'Devices'}</span>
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
              <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
              Choose an Equipment List or DXF Drawing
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
              accept=".csv,.xlsx,.dxf,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/dxf"
              className="hidden"
              aria-label="Choose device list or DXF file"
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
            <span className="text-[11px] text-muted font-mono truncate max-w-[240px]">
              {fileLabel || '.csv, .xlsx, or .dxf'}
            </span>
            {sourceKind && (
              <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-sky-300">
                {sourceKind === 'dxf' ? 'DXF Drawing' : sourceKind === 'xlsx' ? 'Excel Workbook' : 'CSV Device List'}
              </Chip>
            )}
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            <strong className="text-foreground/90">CSV/XLSX columns:</strong> Tag, Name, Manufacturer,
            Model, Category, Location, IP Address, Hostname, Serial Number, Quantity, Inputs, Outputs,
            Signal, Connector, Notes. Separate multiple port names with semicolons (for example
            <code className="mx-1">IN 1;IN 2</code>) or enter a port count.
          </p>
          <p className="text-[11px] text-muted leading-relaxed">
            <strong className="text-foreground/90">DXF import:</strong> TEXT/MTEXT labels inside closed
            polylines or circles become placed devices on a new or active sheet, keeping label, layer,
            and approximate position. Raster images, hatches, and 3D solids are ignored.
          </p>
        </section>

        {(errors.length > 0 || warnings.length > 0) && (
          <section className="space-y-1.5">
            {errors.map((message, index) => (
              <div
                key={`err-${index}`}
                className="flex items-start gap-2 text-[11px] text-amber-200 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{message}</span>
              </div>
            ))}
            {warnings.map((message, index) => (
              <div
                key={`warn-${index}`}
                className="text-[11px] text-muted px-3 py-1.5 rounded-lg border border-border bg-surface-secondary/40"
              >
                {message}
              </div>
            ))}
          </section>
        )}

        {/* Preview */}
        {previewEntries.length > 0 && (
          <section className="rounded-xl border border-border bg-background/60 overflow-hidden">
            <div className="px-3 py-2 border-b border-border flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Import Preview
              </span>
              <span className="text-[10px] text-muted font-mono">
                Showing {Math.min(previewEntries.length, 40)} of {previewEntries.length}
              </span>
            </div>
            <div className="overflow-x-auto max-h-56 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-surface-secondary/60 text-muted sticky top-0">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Tag</th>
                    <th className="px-3 py-1.5 font-medium">Name</th>
                    <th className="px-3 py-1.5 font-medium">Manufacturer / Model</th>
                    <th className="px-3 py-1.5 font-medium">Category</th>
                    <th className="px-3 py-1.5 font-medium">Location</th>
                    <th className="px-3 py-1.5 font-medium">Ports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-separator">
                  {previewEntries.slice(0, 40).map((entry, index) => (
                    <tr key={`${entry.tag}-${index}`} className="text-foreground/90">
                      <td className="px-3 py-1.5 font-mono whitespace-nowrap">{entry.tag}</td>
                      <td className="px-3 py-1.5 max-w-[150px] truncate">{entry.name}</td>
                      <td className="px-3 py-1.5 max-w-[170px] truncate">
                        {entry.manufacturer} {entry.model}
                      </td>
                      <td className="px-3 py-1.5 whitespace-nowrap">{entry.category}</td>
                      <td className="px-3 py-1.5 max-w-[110px] truncate">{entry.location || '—'}</td>
                      <td className="px-3 py-1.5 font-mono whitespace-nowrap">{entry.ports}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Placement target */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
            <FileCode2 className="w-3.5 h-3.5 text-violet-400" />
            Placement Target
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Where should imported devices go?</Label>
              <AppSelect
                ariaLabel="Import target"
                value={targetMode}
                onChange={(value) => setTargetMode(value as 'new-sheet' | 'active-sheet')}
                options={TARGET_OPTIONS}
                size="sm"
              />
            </div>
            {targetMode === 'new-sheet' && (
              <>
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted">New Sheet Name</Label>
                  <Input
                    aria-label="Imported sheet name"
                    value={sheetName}
                    onChange={(e) => setSheetName(e.target.value)}
                    maxLength={60}
                    placeholder="Imported Devices"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted">Sheet Number</Label>
                  <Input
                    aria-label="Imported sheet number"
                    value={sheetNumber}
                    onChange={(e) => setSheetNumber(e.target.value)}
                    maxLength={20}
                    placeholder={defaultSheetNumber}
                    className="w-full font-mono"
                  />
                </div>
              </>
            )}
            {targetMode === 'active-sheet' && (
              <div className="sm:col-span-2 text-[11px] text-muted leading-relaxed self-end">
                Devices are added to <strong className="text-foreground/90">{activeSheet?.name || 'Active Sheet'}</strong>{' '}
                ({activeSheet?.sheetNumber || 'no sheet number'}). For CSV/XLSX imports, new devices are
                placed below existing devices in a grid.
                {sourceKind === 'dxf' && ' DXF coordinates are kept as imported; check for overlap with existing devices.'}
              </div>
            )}
          </div>
          {targetMode === 'new-sheet' && sourceKind !== 'dxf' && (
            <p className="text-[10px] text-muted leading-relaxed">
              CSV/XLSX devices are arranged in an automatic grid on the new sheet with unique tags and
              generated input/output ports. Ports use the selected signal category and connector type.
            </p>
          )}
        </section>
      </div>
    </AppModal>
  );
};
