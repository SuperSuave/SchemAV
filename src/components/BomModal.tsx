import React, { useEffect, useMemo, useState } from 'react';
import {
  BomEstimatingSettings,
  BomExtraItem,
  BomRevisionSnapshot,
  CanvasSheet,
  ProjectMetadata,
} from '../types/cad';
import {
  Cable as CableIcon,
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  Plus,
  Save,
  Server,
  SlidersHorizontal,
  Trash2,
  Zap,
} from 'lucide-react';
import { Button, Chip, Input, Label, Tabs } from '@heroui/react';
import { useMeasurementSystem } from '../utils/measurementUnits';
import { useNumericDraft } from '../hooks/useNumericDraft';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import { triggerBlobDownload } from '../utils/handoverPackage';
import {
  BOM_CURRENCIES,
  BOM_EXTRA_CATEGORIES,
  BomRevisionDiffRow,
  addBomExtraItem,
  addBomRevisionSnapshot,
  buildBomExcelFile,
  compareBomRevisions,
  computeBomEstimate,
  createBomRevisionSnapshot,
  formatBomCurrency,
  getBomExtraCategoryLabel,
  normalizeBomEstimating,
  removeBomExtraItem,
  removeBomRevisionSnapshot,
  setBomCurrency,
  setBomEquipmentLaborHours,
  setBomLaborSettings,
  setBomPriceEntry,
  updateBomExtraItem,
} from '../utils/bomEstimate';

interface BomModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
}

type BomTab = 'equipment' | 'cables' | 'extras' | 'revisions';

interface NumericCellInputProps {
  value: number;
  onCommit: (value: number) => void;
  ariaLabel: string;
  min?: number;
  max?: number;
  decimals?: number;
  className?: string;
  placeholder?: string;
}

const NumericCellInput: React.FC<NumericCellInputProps> = ({
  value,
  onCommit,
  ariaLabel,
  min = 0,
  max = 10_000_000,
  decimals = 2,
  className = '',
  placeholder,
}) => {
  const factor = 10 ** decimals;
  const draft = useNumericDraft<number>({
    value,
    format: (v) => {
      const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
      return decimals === 0 ? String(Math.round(n)) : String(Math.round(n * factor) / factor);
    },
    parse: (raw) => {
      const cleaned = raw.replace(/[$,\s]/g, '');
      if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
      const parsed = Number(cleaned);
      return Number.isFinite(parsed) ? parsed : null;
    },
    onCommit: (n) => onCommit(Math.min(max, Math.max(min, n))),
    clamp: (n) => Math.min(max, Math.max(min, n)),
  });

  return (
    <Input
      aria-label={ariaLabel}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={decimals === 0 ? 1 : 0.01}
      value={draft.text}
      onFocus={draft.onFocus}
      onBlur={draft.onBlur}
      onChange={(e) => draft.onChange(e.target.value)}
      placeholder={placeholder}
      className={`w-full min-w-[76px] ${className}`}
    />
  );
};

function formatSignedCurrency(delta: number, currency: string): string {
  if (Math.abs(delta) < 0.005) return formatBomCurrency(0, currency);
  const formatted = formatBomCurrency(Math.abs(delta), currency);
  return delta > 0 ? `+${formatted}` : `-${formatted}`;
}

function deltaClass(delta: number): string {
  if (Math.abs(delta) < 0.005) return 'text-muted';
  return delta > 0 ? 'text-rose-300' : 'text-emerald-300';
}

function formatSnapshotDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function statusChip(status: BomRevisionDiffRow['status']): React.ReactNode {
  if (status === 'added') {
    return (
      <Chip size="sm" variant="soft" className="h-4 px-1.5 text-[9px] font-mono text-emerald-300">
        Added
      </Chip>
    );
  }
  if (status === 'removed') {
    return (
      <Chip size="sm" variant="soft" className="h-4 px-1.5 text-[9px] font-mono text-rose-300">
        Removed
      </Chip>
    );
  }
  if (status === 'changed') {
    return (
      <Chip size="sm" variant="soft" className="h-4 px-1.5 text-[9px] font-mono text-amber-300">
        Changed
      </Chip>
    );
  }
  return (
    <Chip size="sm" variant="soft" className="h-4 px-1.5 text-[9px] font-mono text-muted">
      Same
    </Chip>
  );
}

export const BomModal: React.FC<BomModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onUpdateMetadata,
}) => {
  const [activeTab, setActiveTab] = useState<BomTab>('equipment');
  const [measurementSystem] = useMeasurementSystem();
  const cableUnit: 'meters' | 'feet' = measurementSystem === 'imperial' ? 'feet' : 'meters';

  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [revisionError, setRevisionError] = useState<string | null>(null);
  const [baseId, setBaseId] = useState<string>('');
  const [compareId, setCompareId] = useState<string>('current');
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportingDoc, setExportingDoc] = useState<'quote' | 'purchase-order' | null>(null);

  const settings = useMemo(() => normalizeBomEstimating(metadata.bomEstimating), [metadata.bomEstimating]);
  const estimate = useMemo(() => computeBomEstimate(sheets, settings), [sheets, settings]);
  const currency = settings.currency;

  const persistSettings = (next: BomEstimatingSettings) => {
    onUpdateMetadata({ ...metadata, bomEstimating: next });
  };
  const mutateSettings = (
    updater: (current: BomEstimatingSettings) => BomEstimatingSettings
  ) => {
    persistSettings(updater(normalizeBomEstimating(metadata.bomEstimating)));
  };

  useEffect(() => {
    if (isOpen) {
      setExportNotice(null);
      setRevisionError(null);
    }
  }, [isOpen]);

  const snapshots = settings.revisionSnapshots || [];
  const snapshotOptions = useMemo(
    () => [
      { value: 'current', label: 'Current working estimate' },
      ...snapshots.map((s) => ({
        value: s.id,
        label: `${s.label}${s.projectRevision ? ` (${s.projectRevision})` : ''}`,
      })),
    ],
    [snapshots]
  );

  const currentSnapshot = useMemo(
    () => createBomRevisionSnapshot(estimate, 'Current working estimate', metadata.revision),
    [estimate, metadata.revision]
  );

  const validOptionIds = useMemo(
    () => new Set(['current', ...snapshots.map((s) => s.id)]),
    [snapshots]
  );
  const fallbackBaseId = snapshots[0]?.id || 'current';
  const effectiveBaseId =
    baseId && validOptionIds.has(baseId) ? baseId : fallbackBaseId;
  const effectiveCompareId =
    compareId && validOptionIds.has(compareId) ? compareId : 'current';
  const baseSnapshot: BomRevisionSnapshot =
    effectiveBaseId === 'current'
      ? currentSnapshot
      : snapshots.find((s) => s.id === effectiveBaseId) || currentSnapshot;
  const compareSnapshot: BomRevisionSnapshot =
    effectiveCompareId === 'current'
      ? currentSnapshot
      : snapshots.find((s) => s.id === effectiveCompareId) || currentSnapshot;
  const baseLabel = effectiveBaseId === 'current' ? 'Current estimate' : baseSnapshot.label;
  const compareLabel =
    effectiveCompareId === 'current' ? 'Current estimate' : compareSnapshot.label;

  const comparison = useMemo(
    () => compareBomRevisions(baseSnapshot, compareSnapshot),
    [baseSnapshot, compareSnapshot]
  );

  const handleSaveSnapshot = () => {
    if (!snapshotLabel.trim()) {
      setRevisionError('Enter a label for this revision snapshot.');
      return;
    }
    setRevisionError(null);
    const snapshot = createBomRevisionSnapshot(estimate, snapshotLabel, metadata.revision);
    persistSettings(addBomRevisionSnapshot(settings, snapshot));
    setBaseId(snapshot.id);
    setCompareId('current');
    setSnapshotLabel('');
  };

  const handleDeleteSnapshot = (snapshotId: string) => {
    persistSettings(removeBomRevisionSnapshot(settings, snapshotId));
    if (baseId === snapshotId) setBaseId('');
    if (compareId === snapshotId) setCompareId('current');
  };

  const handleExportExcel = async (documentType: 'quote' | 'purchase-order') => {
    if (exportingDoc) return;
    setExportingDoc(documentType);
    setExportNotice(null);
    try {
      const comparePayload =
        snapshots.length > 0
          ? { baseLabel, compareLabel, comparison }
          : null;
      const { blob, filename } = await buildBomExcelFile({
        estimate,
        metadata,
        documentType,
        compare: comparePayload,
      });
      triggerBlobDownload(blob, filename);
      setExportNotice(`Downloaded ${filename}`);
    } catch (error) {
      console.error('BOM Excel export failed', error);
      setExportNotice('Could not create the Excel file. Check browser storage and try again.');
    } finally {
      setExportingDoc(null);
    }
  };

  const currencyOptions = BOM_CURRENCIES.map((c) => ({ value: c.code, label: c.label }));
  const extraCategoryOptions = BOM_EXTRA_CATEGORIES.map((c) => ({
    value: c.id,
    label: c.label,
  }));

  const totalPowerWatts = estimate.equipment.reduce(
    (sum, line) => sum + line.powerWatts * line.qty,
    0
  );
  const totalRackUnits = estimate.equipment.reduce(
    (sum, line) => sum + line.rackUnits * line.qty,
    0
  );

  const renderDiffSection = (
    title: string,
    rows: BomRevisionDiffRow[],
    qtyHeading: string
  ) => {
    const visibleRows = showUnchanged
      ? rows
      : rows.filter((r) => r.status !== 'unchanged');
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground">{title}</h4>
          <span className="text-[10px] font-mono text-muted">
            {rows.filter((r) => r.status !== 'unchanged').length} changed of {rows.length}
          </span>
        </div>
        {visibleRows.length === 0 ? (
          <p className="text-[11px] text-muted px-3 py-2 rounded-lg border border-border bg-background/50">
            No changes in this group.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs border-collapse min-w-[720px]">
              <thead className="bg-background border-b border-border text-[10px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Item</th>
                  <th className="py-2 px-3 text-right">{qtyHeading} (Base → Compare)</th>
                  <th className="py-2 px-3 text-right">Unit Cost (Base → Compare)</th>
                  <th className="py-2 px-3 text-right">Cost (Base → Compare)</th>
                  <th className="py-2 px-3 text-right">Cost Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {visibleRows.map((row) => (
                  <tr key={row.key} className="hover:bg-surface-secondary/50">
                    <td className="py-2 px-3">{statusChip(row.status)}</td>
                    <td className="py-2 px-3">
                      <div className="font-medium text-foreground">{row.name}</div>
                      {row.detail && (
                        <div className="text-[10px] text-muted">{row.detail}</div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {row.baseQty} → {row.compareQty}
                      <span
                        className={`block text-[10px] ${deltaClass(row.deltaQty)}`}
                      >
                        {row.deltaQty > 0 ? '+' : ''}
                        {Math.round(row.deltaQty * 100) / 100}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatBomCurrency(row.baseUnitCost, currency)} →{' '}
                      {formatBomCurrency(row.compareUnitCost, currency)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatBomCurrency(row.baseCost, currency)} →{' '}
                      {formatBomCurrency(row.compareCost, currency)}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono font-semibold tabular-nums ${deltaClass(
                        row.deltaCost
                      )}`}
                    >
                      {formatSignedCurrency(row.deltaCost, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Bill of Materials & Cost Estimate"
      subtitle="Equipment, cable, extras and labor estimate with Excel quotes, purchase orders, and revision comparison"
      icon={<SlidersHorizontal className="w-4 h-4" />}
      maxWidthClass="max-w-6xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      headerExtra={
        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(k) => setActiveTab(String(k) as BomTab)}
          variant="primary"
        >
          <Tabs.ListContainer>
            <Tabs.List
              aria-label="BOM View"
              className="bg-background p-0.5 rounded-lg border border-border flex"
            >
              <Tabs.Tab
                id="equipment"
                className="text-xs px-2.5 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Server className="w-3.5 h-3.5 shrink-0" />
                <span>Equipment ({estimate.equipment.length})</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="cables"
                className="text-xs px-2.5 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <CableIcon className="w-3.5 h-3.5 shrink-0" />
                <span>Cables ({estimate.cables.length})</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="extras"
                className="text-xs px-2.5 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Zap className="w-3.5 h-3.5 shrink-0" />
                <span>Extras &amp; Labor</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="revisions"
                className="text-xs px-2.5 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
                <span>Revisions ({snapshots.length})</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      }
      footer={
        <>
          <div className="min-w-0">
            <span className="text-xs text-muted block truncate">
              Material {formatBomCurrency(estimate.totals.material, currency)} · Labor{' '}
              {formatBomCurrency(estimate.totals.labor, currency)} ·{' '}
              <strong className="text-foreground">
                Total {formatBomCurrency(estimate.totals.total, currency)}
              </strong>
            </span>
            {exportNotice && (
              <span role="status" className="text-[10px] text-emerald-400 block truncate">
                {exportNotice}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void handleExportExcel('quote')}
              isDisabled={Boolean(exportingDoc)}
              className="gap-1.5 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{exportingDoc === 'quote' ? 'Exporting...' : 'Export Quote (Excel)'}</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void handleExportExcel('purchase-order')}
              isDisabled={Boolean(exportingDoc)}
              className="gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {exportingDoc === 'purchase-order' ? 'Exporting...' : 'Export PO (Excel)'}
              </span>
            </Button>
            <Button size="sm" variant="primary" onPress={onClose}>
              Close
            </Button>
          </div>
        </>
      }
    >
      {/* Summary strip */}
      <div className="p-3.5 border-b border-border grid grid-cols-2 lg:grid-cols-5 gap-2.5 bg-background/50 shrink-0">
        <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
          <span className="text-[10px] text-muted block uppercase font-mono">Equipment Material</span>
          <strong className="text-sm text-foreground font-mono tabular-nums">
            {formatBomCurrency(estimate.totals.equipment, currency)}
          </strong>
          <span className="text-[10px] text-muted block">
            {estimate.equipment.length} models · {totalRackUnits} RU · {totalPowerWatts} W
          </span>
        </div>
        <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
          <span className="text-[10px] text-muted block uppercase font-mono">Cable Material</span>
          <strong className="text-sm text-foreground font-mono tabular-nums">
            {formatBomCurrency(estimate.totals.cables, currency)}
          </strong>
          <span className="text-[10px] text-muted block">
            {estimate.cableRuns} cable run{estimate.cableRuns === 1 ? '' : 's'}
          </span>
        </div>
        <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
          <span className="text-[10px] text-muted block uppercase font-mono">Extras &amp; Labor</span>
          <strong className="text-sm text-foreground font-mono tabular-nums">
            {formatBomCurrency(estimate.totals.extras + estimate.totals.labor, currency)}
          </strong>
          <span className="text-[10px] text-muted block">
            Extras {formatBomCurrency(estimate.totals.extras, currency)} · Labor{' '}
            {formatBomCurrency(estimate.totals.labor, currency)}
          </span>
        </div>
        <div className="p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
          <span className="text-[10px] text-emerald-300 block uppercase font-mono">Estimated Total</span>
          <strong className="text-sm text-foreground font-mono tabular-nums">
            {formatBomCurrency(estimate.totals.total, currency)}
          </strong>
          <span className="text-[10px] text-muted block">
            {estimate.laborHours.toFixed(1)} labor hr{estimate.laborHours === 1 ? '' : 's'} @{' '}
            {formatBomCurrency(estimate.laborRate, currency)}/hr
          </span>
        </div>
        <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
          <span className="text-[10px] text-muted block uppercase font-mono mb-1">Currency</span>
          <AppSelect
            ariaLabel="Estimate currency"
            value={currency}
            onChange={(value) => mutateSettings((current) => setBomCurrency(current, value))}
            options={currencyOptions}
            size="xs"
          />
        </div>
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === 'equipment' && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs border-collapse min-w-[980px]">
              <thead className="bg-background sticky top-0 border-b border-border text-[10px] text-muted uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Model / Part Number</th>
                  <th className="py-2.5 px-3">Manufacturer</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-2">Supplier</th>
                  <th className="py-2.5 px-2">Part Number</th>
                  <th className="py-2.5 px-2">Unit Cost ({currency})</th>
                  <th className="py-2.5 px-2">Hrs / Unit</th>
                  <th className="py-2.5 px-3 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {estimate.equipment.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-muted">
                      No equipment placed on the schematic yet.
                    </td>
                  </tr>
                ) : (
                  estimate.equipment.map((line, idx) => {
                    const price = settings.equipmentPrices?.[line.key];
                    const lineTotal = line.materialCost + line.laborCost;
                    return (
                      <tr key={line.key} className="hover:bg-surface-secondary/60 align-top">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-foreground">
                            {String(idx + 1).padStart(2, '0')} · {line.model}
                          </div>
                          <div className="text-[10px] text-muted mt-0.5">
                            {line.category} · {line.qty * line.rackUnits} RU ·{' '}
                            {line.qty * line.powerWatts} W
                          </div>
                          {line.locations.length > 0 && (
                            <div className="text-[10px] text-amber-400/90 mt-0.5 truncate max-w-[280px]">
                              {line.locations.join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-foreground/85">{line.manufacturer}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400 tabular-nums">
                          {line.qty}
                        </td>
                        <td className="py-2 px-1.5 w-[150px]">
                          <Input
                            aria-label={`Supplier for ${line.model}`}
                            value={price?.supplier || ''}
                            onChange={(e) =>
                              mutateSettings((current) =>
                                setBomPriceEntry(current, 'equipment', line.key, {
                                  supplier: e.target.value,
                                })
                              )
                            }
                            placeholder="Supplier"
                            className="w-full"
                          />
                        </td>
                        <td className="py-2 px-1.5 w-[130px]">
                          <Input
                            aria-label={`Part number for ${line.model}`}
                            value={price?.partNumber || ''}
                            onChange={(e) =>
                              mutateSettings((current) =>
                                setBomPriceEntry(current, 'equipment', line.key, {
                                  partNumber: e.target.value,
                                })
                              )
                            }
                            placeholder="Part #"
                            className="w-full"
                          />
                        </td>
                        <td className="py-2 px-1.5 w-[110px]">
                          <NumericCellInput
                            ariaLabel={`Unit cost for ${line.model}`}
                            value={line.unitCost}
                            onCommit={(value) =>
                              mutateSettings((current) =>
                                setBomPriceEntry(current, 'equipment', line.key, { unitCost: value })
                              )
                            }
                          />
                        </td>
                        <td className="py-2 px-1.5 w-[90px]">
                          <NumericCellInput
                            ariaLabel={`Labor hours per unit for ${line.model}`}
                            value={line.laborHoursPerUnit}
                            onCommit={(value) =>
                              mutateSettings((current) =>
                                setBomEquipmentLaborHours(current, line.key, value)
                              )
                            }
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-foreground">
                            {formatBomCurrency(lineTotal, currency)}
                          </div>
                          <div className="text-[10px] text-muted">
                            Mat {formatBomCurrency(line.materialCost, currency)} · Lab{' '}
                            {formatBomCurrency(line.laborCost, currency)}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'cables' && (
          <div className="space-y-3">
            <p className="text-[11px] text-muted">
              Cable material uses 1,000 ft (305 m) boxes based on planned lengths. Enter the supplier
              cost for each box.
            </p>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs border-collapse min-w-[1000px]">
                <thead className="bg-background sticky top-0 border-b border-border text-[10px] text-muted uppercase tracking-wider font-semibold">
                  <tr>
                    <th className="py-2.5 px-3">Cable Model / Specification</th>
                    <th className="py-2.5 px-3">Signal</th>
                    <th className="py-2.5 px-3 text-right">Runs</th>
                    <th className="py-2.5 px-3 text-right">
                      Total Pull ({cableUnit === 'meters' ? 'm' : 'ft'})
                    </th>
                    <th className="py-2.5 px-3 text-right">Boxes (1k ft)</th>
                    <th className="py-2.5 px-2">Cost / Box ({currency})</th>
                    <th className="py-2.5 px-2">Supplier</th>
                    <th className="py-2.5 px-2">Part Number</th>
                    <th className="py-2.5 px-3 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-separator">
                  {estimate.cables.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-muted">
                        No cables placed on the schematic yet.
                      </td>
                    </tr>
                  ) : (
                    estimate.cables.map((line, idx) => {
                      const price = settings.cablePrices?.[line.key];
                      return (
                        <tr key={line.key} className="hover:bg-surface-secondary/60 align-top">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-foreground font-mono">
                              {String(idx + 1).padStart(2, '0')} · {line.modelName}
                            </div>
                            <div className="text-[10px] text-muted mt-0.5">{line.manufacturer}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <Chip size="sm" variant="soft" className="uppercase text-[10px] font-mono h-5 px-1.5">
                              {line.signalCategory}
                            </Chip>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400 tabular-nums">
                            {line.count}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {cableUnit === 'meters'
                              ? `${Math.round(line.totalMeters)} m`
                              : `${line.totalFeet} ft`}
                            <span className="text-[10px] text-muted block">
                              {cableUnit === 'meters'
                                ? `(${line.totalFeet} ft)`
                                : `(${Math.round(line.totalMeters)} m)`}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-amber-400 tabular-nums">
                            {line.spools}
                          </td>
                          <td className="py-2 px-1.5 w-[110px]">
                            <NumericCellInput
                              ariaLabel={`Cost per box for ${line.modelName}`}
                              value={line.unitCost}
                              onCommit={(value) =>
                                mutateSettings((current) =>
                                  setBomPriceEntry(current, 'cable', line.key, { unitCost: value })
                                )
                              }
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[140px]">
                            <Input
                              aria-label={`Supplier for ${line.modelName}`}
                              value={price?.supplier || ''}
                              onChange={(e) =>
                                mutateSettings((current) =>
                                  setBomPriceEntry(current, 'cable', line.key, {
                                    supplier: e.target.value,
                                  })
                                )
                              }
                              placeholder="Supplier"
                              className="w-full"
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[130px]">
                            <Input
                              aria-label={`Part number for ${line.modelName}`}
                              value={price?.partNumber || line.partNumber || ''}
                              onChange={(e) =>
                                mutateSettings((current) =>
                                  setBomPriceEntry(current, 'cable', line.key, {
                                    partNumber: e.target.value,
                                  })
                                )
                              }
                              placeholder="Part #"
                              className="w-full"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <div className="font-semibold text-foreground">
                              {formatBomCurrency(line.materialCost, currency)}
                            </div>
                            <div className="text-[10px] text-muted">
                              Lab {formatBomCurrency(line.laborCost, currency)}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'extras' && (
          <div className="space-y-4">
            <section className="p-3.5 rounded-xl border border-border bg-background/60 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted">
                  Installation Labor Rate ({currency} / hour)
                </Label>
                <NumericCellInput
                  ariaLabel="Installation labor rate per hour"
                  value={settings.laborRate}
                  onCommit={(value) =>
                    mutateSettings((current) => setBomLaborSettings(current, { laborRate: value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted">Cable Labor Hours per Run</Label>
                <NumericCellInput
                  ariaLabel="Cable labor hours per run"
                  value={settings.cableLaborHoursPerRun}
                  onCommit={(value) =>
                    mutateSettings((current) =>
                      setBomLaborSettings(current, { cableLaborHoursPerRun: value })
                    )
                  }
                />
              </div>
              <div className="p-2.5 rounded-lg bg-surface-secondary/60 border border-border flex flex-col justify-center">
                <span className="text-[10px] text-muted uppercase font-mono">Estimated Labor</span>
                <strong className="text-sm font-mono tabular-nums text-foreground">
                  {estimate.laborHours.toFixed(2)} hrs ·{' '}
                  {formatBomCurrency(estimate.totals.labor, currency)}
                </strong>
                <span className="text-[10px] text-muted">
                  Equipment hours + cable runs × hours per run
                </span>
              </div>
            </section>

            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-foreground">
                    Connectors, Mounts, Patch Cords &amp; Licenses
                  </h3>
                  <p className="text-[11px] text-muted">
                    Add buy-out items that are not tied to a placed device or cable.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {BOM_EXTRA_CATEGORIES.map((cat) => (
                    <Button
                      key={cat.id}
                      size="sm"
                      variant="secondary"
                      onPress={() =>
                        mutateSettings((current) => addBomExtraItem(current, cat.id).settings)
                      }
                      aria-label={`Add ${cat.label} item`}
                      className="h-7 px-2 text-[11px] gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>{cat.label}</span>
                    </Button>
                  ))}
                </div>
              </div>

              {(settings.extraItems || []).length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-border text-center text-muted space-y-1">
                  <p className="text-xs">No extra items yet.</p>
                  <p className="text-[11px]">
                    Use the buttons above to add connectors, mounts, patch cords, licenses, or other
                    buy-out items.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs border-collapse min-w-[1020px]">
                    <thead className="bg-background sticky top-0 border-b border-border text-[10px] text-muted uppercase tracking-wider font-semibold">
                      <tr>
                        <th className="py-2.5 px-2">Category</th>
                        <th className="py-2.5 px-2">Item Name</th>
                        <th className="py-2.5 px-2">Supplier</th>
                        <th className="py-2.5 px-2">Part Number</th>
                        <th className="py-2.5 px-2 text-right">Qty</th>
                        <th className="py-2.5 px-2">Unit</th>
                        <th className="py-2.5 px-2">Unit Cost ({currency})</th>
                        <th className="py-2.5 px-3 text-right">Extended Cost</th>
                        <th className="py-2.5 px-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-separator">
                      {(settings.extraItems || []).map((item: BomExtraItem) => (
                        <tr key={item.id} className="hover:bg-surface-secondary/60 align-middle">
                          <td className="py-2 px-1.5 w-[130px]">
                            <AppSelect
                              ariaLabel="Extra item category"
                              value={item.category}
                              onChange={(value) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, {
                                    category: value as BomExtraItem['category'],
                                  })
                                )
                              }
                              options={extraCategoryOptions}
                              size="xs"
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[190px]">
                            <Input
                              aria-label={`Name for ${getBomExtraCategoryLabel(item.category)} item`}
                              value={item.name}
                              onChange={(e) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, { name: e.target.value })
                                )
                              }
                              placeholder={
                                BOM_EXTRA_CATEGORIES.find((c) => c.id === item.category)
                                  ?.suggestedName || 'Item name'
                              }
                              className="w-full"
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[130px]">
                            <Input
                              aria-label="Extra item supplier"
                              value={item.supplier || ''}
                              onChange={(e) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, {
                                    supplier: e.target.value,
                                  })
                                )
                              }
                              placeholder="Supplier"
                              className="w-full"
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[120px]">
                            <Input
                              aria-label="Extra item part number"
                              value={item.partNumber || ''}
                              onChange={(e) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, {
                                    partNumber: e.target.value,
                                  })
                                )
                              }
                              placeholder="Part #"
                              className="w-full"
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[84px]">
                            <NumericCellInput
                              ariaLabel={`Quantity for ${item.name || 'extra item'}`}
                              value={item.quantity}
                              onCommit={(value) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, { quantity: value })
                                )
                              }
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[74px]">
                            <Input
                              aria-label="Extra item unit"
                              value={item.unit}
                              onChange={(e) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, { unit: e.target.value })
                                )
                              }
                              placeholder="ea"
                              className="w-full"
                            />
                          </td>
                          <td className="py-2 px-1.5 w-[110px]">
                            <NumericCellInput
                              ariaLabel={`Unit cost for ${item.name || 'extra item'}`}
                              value={item.unitCost}
                              onCommit={(value) =>
                                mutateSettings((current) =>
                                  updateBomExtraItem(current, item.id, { unitCost: value })
                                )
                              }
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-foreground tabular-nums">
                            {formatBomCurrency(item.quantity * item.unitCost, currency)}
                          </td>
                          <td className="py-2 px-2 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              isIconOnly
                              aria-label={`Remove ${item.name || 'extra item'}`}
                              onPress={() =>
                                mutateSettings((current) => removeBomExtraItem(current, item.id))
                              }
                              className="h-7 w-7 min-w-7 text-muted hover:text-rose-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'revisions' && (
          <div className="space-y-4">
            <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
              <div>
                <h3 className="text-xs font-semibold text-foreground">Save Revision Snapshot</h3>
                <p className="text-[11px] text-muted mt-0.5">
                  Capture equipment, cable, extra item and labor costs for this project revision.
                  Compare snapshots to see what changed.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                <div className="flex-1 space-y-1.5">
                  <Label className="text-[11px] text-muted">Snapshot Label</Label>
                  <Input
                    aria-label="Revision snapshot label"
                    value={snapshotLabel}
                    onChange={(e) => setSnapshotLabel(e.target.value)}
                    placeholder={`e.g. ${metadata.revision || 'Rev A'} - Design review`}
                    maxLength={80}
                    className="w-full"
                  />
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onPress={handleSaveSnapshot}
                  isDisabled={!snapshotLabel.trim()}
                  className="gap-1.5 shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Snapshot
                </Button>
              </div>
              {revisionError && (
                <p role="alert" className="text-[11px] text-rose-400">
                  {revisionError}
                </p>
              )}
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">
                  Saved Snapshots ({snapshots.length})
                </h3>
                <span className="text-[10px] text-muted font-mono">
                  Up to 12 per project · newest first
                </span>
              </div>
              {snapshots.length === 0 ? (
                <div className="p-5 rounded-xl border border-dashed border-border text-center text-muted">
                  <p className="text-xs">No saved revision snapshots yet.</p>
                  <p className="text-[11px] mt-1">
                    Save a baseline before you change quantities, suppliers, or prices.
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {snapshots.map((snapshot) => (
                    <li
                      key={snapshot.id}
                      className="p-3 rounded-lg border border-border bg-surface-secondary/50 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate flex items-center gap-2">
                          <span>{snapshot.label}</span>
                          {snapshot.projectRevision && (
                            <Chip size="sm" variant="soft" className="h-4 px-1.5 text-[9px] font-mono">
                              {snapshot.projectRevision}
                            </Chip>
                          )}
                        </div>
                        <div className="text-[10px] text-muted font-mono mt-0.5">
                          {formatSnapshotDate(snapshot.createdAt)} · {snapshot.currency} · Equipment{' '}
                          {formatBomCurrency(snapshot.totals.equipment, snapshot.currency)} · Cables{' '}
                          {formatBomCurrency(snapshot.totals.cables, snapshot.currency)} · Labor{' '}
                          {formatBomCurrency(snapshot.totals.labor, snapshot.currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right font-mono">
                          <div className="text-[10px] text-muted uppercase">Total</div>
                          <div className="font-semibold text-foreground tabular-nums">
                            {formatBomCurrency(snapshot.totals.total, snapshot.currency)}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          isIconOnly
                          aria-label={`Delete revision snapshot ${snapshot.label}`}
                          onPress={() => handleDeleteSnapshot(snapshot.id)}
                          className="h-7 w-7 min-w-7 text-muted hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-foreground">Compare Revisions</h3>
                  <p className="text-[11px] text-muted mt-0.5">
                    Shows device, cable, extra item, labor, and cost changes between two points.
                  </p>
                </div>
                {snapshots.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => setShowUnchanged((prev) => !prev)}
                    className="h-7 px-2 text-[11px]"
                  >
                    {showUnchanged ? 'Show Changes Only' : 'Show Unchanged Lines'}
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted">Base Revision</Label>
                  <AppSelect
                    ariaLabel="Base revision for comparison"
                    value={effectiveBaseId}
                    onChange={(value) => setBaseId(value)}
                    options={snapshotOptions}
                    size="sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted">Compare To</Label>
                  <AppSelect
                    ariaLabel="Compare revision for comparison"
                    value={effectiveCompareId}
                    onChange={(value) => setCompareId(value)}
                    options={snapshotOptions}
                    size="sm"
                  />
                </div>
              </div>

              {snapshots.length === 0 ? (
                <p className="text-[11px] text-muted p-3 rounded-lg border border-dashed border-border">
                  Save at least one revision snapshot to compare it with the current estimate or
                  another snapshot.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
                      <span className="text-[10px] text-muted uppercase font-mono block">Base Total</span>
                      <strong className="text-sm font-mono tabular-nums text-foreground">
                        {formatBomCurrency(comparison.totals.base.total, currency)}
                      </strong>
                      <span className="text-[10px] text-muted block truncate">Base: {baseLabel}</span>
                    </div>
                    <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
                      <span className="text-[10px] text-muted uppercase font-mono block">Compare Total</span>
                      <strong className="text-sm font-mono tabular-nums text-foreground">
                        {formatBomCurrency(comparison.totals.compare.total, currency)}
                      </strong>
                      <span className="text-[10px] text-muted block truncate">
                        Compare: {compareLabel}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-lg border border-border bg-surface-secondary/40">
                      <span className="text-[10px] text-muted uppercase font-mono block">
                        Total Cost Change
                      </span>
                      <strong
                        className={`text-sm font-mono tabular-nums ${deltaClass(
                          comparison.totals.deltaTotal
                        )}`}
                      >
                        {formatSignedCurrency(comparison.totals.deltaTotal, currency)}
                      </strong>
                      <span className="text-[10px] text-muted block">
                        {comparison.changedCount} changed line
                        {comparison.changedCount === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono tabular-nums">
                    {[
                      { label: 'Equipment', delta: comparison.totals.deltaEquipment },
                      { label: 'Cables', delta: comparison.totals.deltaCables },
                      { label: 'Extras', delta: comparison.totals.deltaExtras },
                      { label: 'Material', delta: comparison.totals.deltaMaterial },
                      { label: 'Labor', delta: comparison.totals.deltaLabor },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="px-2.5 py-2 rounded-lg border border-border bg-surface-secondary/30 flex items-center justify-between gap-2"
                      >
                        <span className="text-muted">{item.label}</span>
                        <span className={`font-semibold ${deltaClass(item.delta)}`}>
                          {formatSignedCurrency(item.delta, currency)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {comparison.changedCount === 0 && (
                    <p className="text-[11px] text-emerald-300 px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10">
                      No device, cable, extra item, labor, or cost changes between these revisions.
                    </p>
                  )}

                  {renderDiffSection('Equipment Changes', comparison.equipment, 'Qty')}
                  {renderDiffSection('Cable Changes', comparison.cables, 'Boxes')}
                  {renderDiffSection('Extra Item Changes', comparison.extras, 'Qty')}

                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-foreground">Labor Changes</h4>
                    <div className="p-3 rounded-lg border border-border bg-surface-secondary/40 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-mono tabular-nums">
                      <span>
                        Hours: {comparison.labor.baseHours.toFixed(2)} →{' '}
                        {comparison.labor.compareHours.toFixed(2)}{' '}
                        <span className={deltaClass(comparison.labor.deltaHours)}>
                          ({comparison.labor.deltaHours > 0 ? '+' : ''}
                          {comparison.labor.deltaHours.toFixed(2)})
                        </span>
                      </span>
                      <span>
                        Rate: {formatBomCurrency(comparison.labor.baseRate, currency)} →{' '}
                        {formatBomCurrency(comparison.labor.compareRate, currency)}
                      </span>
                      <span>
                        Cost: {formatBomCurrency(comparison.labor.baseCost, currency)} →{' '}
                        {formatBomCurrency(comparison.labor.compareCost, currency)}{' '}
                        <span className={`font-semibold ${deltaClass(comparison.labor.deltaCost)}`}>
                          ({formatSignedCurrency(comparison.labor.deltaCost, currency)})
                        </span>
                      </span>
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </AppModal>
  );
};
