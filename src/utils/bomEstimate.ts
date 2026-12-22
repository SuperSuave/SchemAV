import {
  BomCableEstimateLine,
  BomEquipmentEstimateLine,
  BomEstimatingSettings,
  BomExtraCategory,
  BomExtraEstimateLine,
  BomExtraItem,
  BomPriceEntry,
  BomRevisionSnapshot,
  CanvasSheet,
  PlacedDevice,
  ProjectMetadata,
} from '../types/cad';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { METERS_TO_FEET } from '../data/cableLibrary';
import { getUniqueProjectCables } from './commissioning';
import { buildXlsxBlob, XlsxCell, XlsxSheet } from './xlsx';

export const BOM_CURRENCIES: { code: string; label: string }[] = [
  { code: 'USD', label: 'USD - US Dollar' },
  { code: 'CAD', label: 'CAD - Canadian Dollar' },
  { code: 'EUR', label: 'EUR - Euro' },
  { code: 'GBP', label: 'GBP - British Pound' },
  { code: 'AUD', label: 'AUD - Australian Dollar' },
  { code: 'NZD', label: 'NZD - New Zealand Dollar' },
  { code: 'MXN', label: 'MXN - Mexican Peso' },
  { code: 'CHF', label: 'CHF - Swiss Franc' },
  { code: 'JPY', label: 'JPY - Japanese Yen' },
  { code: 'INR', label: 'INR - Indian Rupee' },
  { code: 'AED', label: 'AED - UAE Dirham' },
  { code: 'SAR', label: 'SAR - Saudi Riyal' },
];

export const BOM_EXTRA_CATEGORIES: {
  id: BomExtraCategory;
  label: string;
  defaultUnit: string;
  suggestedName: string;
}[] = [
  { id: 'connector', label: 'Connector', defaultUnit: 'ea', suggestedName: 'RJ45 connector' },
  { id: 'mount', label: 'Mount', defaultUnit: 'ea', suggestedName: 'Display wall mount' },
  { id: 'patch-cord', label: 'Patch Cord', defaultUnit: 'ea', suggestedName: 'Cat6A patch cord' },
  { id: 'license', label: 'License', defaultUnit: 'ea', suggestedName: 'Control system license' },
  { id: 'other', label: 'Other', defaultUnit: 'ea', suggestedName: 'Miscellaneous item' },
];

export const DEFAULT_BOM_ESTIMATING_SETTINGS: BomEstimatingSettings = {
  currency: 'USD',
  laborRate: 85,
  cableLaborHoursPerRun: 0.35,
  equipmentPrices: {},
  equipmentLaborHours: {},
  cablePrices: {},
  extraItems: [],
  revisionSnapshots: [],
};

export const MAX_BOM_REVISION_SNAPSHOTS = 12;

export interface BomEstimate {
  settings: BomEstimatingSettings;
  equipment: (BomEquipmentEstimateLine & {
    supplier?: string;
    partNumber?: string;
    laborHoursPerUnit: number;
    laborHours: number;
    laborCost: number;
    materialCost: number;
    rackUnits: number;
    powerWatts: number;
    locations: string[];
  })[];
  cables: (BomCableEstimateLine & {
    supplier?: string;
    partNumber?: string;
    laborHours: number;
    laborCost: number;
    materialCost: number;
  })[];
  extras: (BomExtraEstimateLine & {
    supplier?: string;
    partNumber?: string;
    description?: string;
  })[];
  laborHours: number;
  laborRate: number;
  totals: {
    equipment: number;
    cables: number;
    extras: number;
    material: number;
    labor: number;
    total: number;
  };
  cableRuns: number;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function clampNonNegative(value: unknown, fallback: number): number {
  const n = toFiniteNumber(value, fallback);
  return Math.max(0, n);
}

function normalizePriceEntries(
  raw: unknown
): Record<string, BomPriceEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, BomPriceEntry> = {};
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || !entry || typeof entry !== 'object') continue;
    const e = entry as Partial<BomPriceEntry>;
    const unitCost = clampNonNegative(e.unitCost, 0);
    const supplier = typeof e.supplier === 'string' ? e.supplier.trim() : undefined;
    const partNumber = typeof e.partNumber === 'string' ? e.partNumber.trim() : undefined;
    if (unitCost === 0 && !supplier && !partNumber) continue;
    result[key] = {
      unitCost,
      ...(supplier ? { supplier } : {}),
      ...(partNumber ? { partNumber } : {}),
    };
  }
  return result;
}

function normalizeLaborHours(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key) continue;
    const hours = clampNonNegative(value, 0);
    if (hours > 0) result[key] = Math.round(hours * 100) / 100;
  }
  return result;
}

function isValidExtraCategory(value: unknown): value is BomExtraCategory {
  return (
    value === 'connector' ||
    value === 'mount' ||
    value === 'patch-cord' ||
    value === 'license' ||
    value === 'other'
  );
}

function normalizeExtraItem(raw: unknown, index: number): BomExtraItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<BomExtraItem>;
  const category = isValidExtraCategory(item.category) ? item.category : 'other';
  const name = typeof item.name === 'string' ? item.name : '';
  const supplier = typeof item.supplier === 'string' ? item.supplier : '';
  const partNumber = typeof item.partNumber === 'string' ? item.partNumber : '';
  const unit = typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : 'ea';
  const quantity = clampNonNegative(item.quantity, 0);
  const unitCost = clampNonNegative(item.unitCost, 0);
  const description = typeof item.description === 'string' ? item.description : undefined;
  // Drop blank placeholder rows that have no name, quantity, or cost.
  if (!name.trim() && quantity === 0 && unitCost === 0 && !supplier.trim() && !partNumber.trim()) {
    return null;
  }
  return {
    id:
      typeof item.id === 'string' && item.id.trim()
        ? item.id
        : `bom-extra-${index + 1}`,
    category,
    name: name.slice(0, 120),
    ...(description?.trim() ? { description } : {}),
    ...(supplier.trim() ? { supplier } : {}),
    ...(partNumber.trim() ? { partNumber } : {}),
    unit,
    quantity,
    unitCost,
  };
}

function normalizeSnapshot(raw: unknown): BomRevisionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<BomRevisionSnapshot>;
  if (
    typeof s.id !== 'string' ||
    !s.id ||
    typeof s.label !== 'string' ||
    !s.label.trim() ||
    typeof s.createdAt !== 'string' ||
    !s.totals ||
    typeof s.totals.total !== 'number'
  ) {
    return null;
  }
  return {
    id: s.id,
    label: s.label,
    createdAt: s.createdAt,
    projectRevision: typeof s.projectRevision === 'string' ? s.projectRevision : '',
    currency: typeof s.currency === 'string' && s.currency ? s.currency : 'USD',
    equipment: Array.isArray(s.equipment) ? s.equipment : [],
    cables: Array.isArray(s.cables) ? s.cables : [],
    extras: Array.isArray(s.extras) ? s.extras : [],
    labor: {
      hours: toFiniteNumber(s.labor?.hours, 0),
      rate: toFiniteNumber(s.labor?.rate, 0),
      cost: toFiniteNumber(s.labor?.cost, 0),
    },
    totals: {
      equipment: toFiniteNumber(s.totals.equipment, 0),
      cables: toFiniteNumber(s.totals.cables, 0),
      extras: toFiniteNumber(s.totals.extras, 0),
      material: toFiniteNumber(s.totals.material, 0),
      labor: toFiniteNumber(s.totals.labor, 0),
      total: toFiniteNumber(s.totals.total, 0),
    },
  };
}

export function normalizeBomEstimating(input: BomEstimatingSettings | undefined | null): BomEstimatingSettings {
  const raw = (input || {}) as Partial<BomEstimatingSettings>;
  const currency =
    typeof raw.currency === 'string' &&
    BOM_CURRENCIES.some((c) => c.code === raw.currency)
      ? raw.currency
      : DEFAULT_BOM_ESTIMATING_SETTINGS.currency;
  const extraItems = Array.isArray(raw.extraItems)
    ? raw.extraItems
        .map((item, idx) => normalizeExtraItem(item, idx))
        .filter((item): item is BomExtraItem => Boolean(item))
    : [];
  const revisionSnapshots = Array.isArray(raw.revisionSnapshots)
    ? raw.revisionSnapshots
        .map(normalizeSnapshot)
        .filter((s): s is BomRevisionSnapshot => Boolean(s))
        .slice(0, MAX_BOM_REVISION_SNAPSHOTS)
    : [];

  return {
    currency,
    laborRate: clampNonNegative(raw.laborRate, DEFAULT_BOM_ESTIMATING_SETTINGS.laborRate),
    cableLaborHoursPerRun: clampNonNegative(
      raw.cableLaborHoursPerRun,
      DEFAULT_BOM_ESTIMATING_SETTINGS.cableLaborHoursPerRun
    ),
    equipmentPrices: normalizePriceEntries(raw.equipmentPrices),
    equipmentLaborHours: normalizeLaborHours(raw.equipmentLaborHours),
    cablePrices: normalizePriceEntries(raw.cablePrices),
    extraItems,
    revisionSnapshots,
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function formatBomCurrency(amount: number, currency: string): string {
  const value = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: currency === 'JPY' ? 0 : 2,
      maximumFractionDigits: currency === 'JPY' ? 0 : 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export function getBomExtraCategoryLabel(category: BomExtraCategory): string {
  return BOM_EXTRA_CATEGORIES.find((c) => c.id === category)?.label || 'Other';
}

function resolveDevicePowerWatts(dev: PlacedDevice): number {
  if (typeof dev.powerConsumptionWatts === 'number') return dev.powerConsumptionWatts;
  const matchedTemplate = DEFAULT_DEVICE_TEMPLATES.find(
    (t) =>
      t.id === dev.templateId ||
      (t.manufacturer === dev.manufacturer && t.model === dev.model)
  );
  if (typeof matchedTemplate?.powerConsumptionWatts === 'number') {
    return matchedTemplate.powerConsumptionWatts;
  }
  return dev.category === 'speaker' ? 0 : 45;
}

export function computeBomEstimate(
  sheets: CanvasSheet[],
  settingsInput: BomEstimatingSettings | undefined | null
): BomEstimate {
  const settings = normalizeBomEstimating(settingsInput);
  const equipmentPrices = settings.equipmentPrices || {};
  const equipmentLaborMap = settings.equipmentLaborHours || {};
  const cablePrices = settings.cablePrices || {};

  const deviceGroups: Record<
    string,
    {
      model: string;
      rawModel: string;
      manufacturer: string;
      category: string;
      rackUnits: number;
      powerWatts: number;
      qty: number;
      locations: string[];
    }
  > = {};

  for (const sheet of sheets) {
    for (const dev of sheet.devices) {
      const key = `${dev.manufacturer}___${dev.model}`;
      if (!deviceGroups[key]) {
        deviceGroups[key] = {
          model: dev.productName
            ? `${dev.productName} (${dev.modelNumber || dev.model})`
            : dev.model,
          rawModel: dev.modelNumber || dev.model,
          manufacturer: dev.manufacturer,
          category: dev.category,
          rackUnits: dev.rackUnits || 0,
          powerWatts: resolveDevicePowerWatts(dev),
          qty: 1,
          locations: dev.location ? [dev.location] : [],
        };
      } else {
        deviceGroups[key].qty += 1;
        if (dev.location && !deviceGroups[key].locations.includes(dev.location)) {
          deviceGroups[key].locations.push(dev.location);
        }
      }
    }
  }

  const equipment = Object.entries(deviceGroups).map(([key, group]) => {
    const price = equipmentPrices[key];
    const unitCost = price?.unitCost ?? 0;
    const laborHoursPerUnit = equipmentLaborMap[key] ?? 0;
    const materialCost = group.qty * unitCost;
    const laborHours = group.qty * laborHoursPerUnit;
    return {
      key,
      model: group.model,
      rawModel: group.rawModel,
      manufacturer: group.manufacturer,
      category: group.category,
      qty: group.qty,
      unitCost,
      totalCost: materialCost + laborHours * settings.laborRate,
      supplier: price?.supplier,
      partNumber: price?.partNumber,
      laborHoursPerUnit,
      laborHours,
      laborCost: laborHours * settings.laborRate,
      materialCost,
      rackUnits: group.rackUnits,
      powerWatts: group.powerWatts,
      locations: group.locations,
    };
  });

  const cableGroups: Record<
    string,
    {
      modelName: string;
      manufacturer: string;
      signalCategory: string;
      partNumber?: string;
      count: number;
      totalMeters: number;
    }
  > = {};

  const uniqueCables = getUniqueProjectCables(sheets);
  for (const entry of uniqueCables) {
    const cable = entry.cable;
    const key = cable.cableModelName || cable.cableType || 'Category Cable (General)';
    const meters = cable.lengthMeters ?? 5.0;
    if (!cableGroups[key]) {
      cableGroups[key] = {
        modelName: key,
        manufacturer: cable.cableManufacturer || 'Standard',
        signalCategory: cable.signalCategory,
        partNumber: cable.cablePartNumber,
        count: 1,
        totalMeters: meters,
      };
    } else {
      cableGroups[key].count += 1;
      cableGroups[key].totalMeters += meters;
    }
  }

  const cables = Object.entries(cableGroups)
    .map(([key, group]) => {
      const price = cablePrices[key];
      const totalFeet = Math.round(group.totalMeters * METERS_TO_FEET);
      const spools = group.count > 0 ? Math.max(1, Math.ceil(totalFeet / 1000)) : 0;
      const unitCost = price?.unitCost ?? 0;
      const materialCost = spools * unitCost;
      const laborHours = group.count * settings.cableLaborHoursPerRun;
      return {
        key,
        modelName: group.modelName,
        manufacturer: group.manufacturer,
        signalCategory: group.signalCategory,
        count: group.count,
        totalMeters: group.totalMeters,
        totalFeet,
        spools,
        unitCost,
        totalCost: materialCost + laborHours * settings.laborRate,
        supplier: price?.supplier,
        partNumber: price?.partNumber || group.partNumber,
        laborHours,
        laborCost: laborHours * settings.laborRate,
        materialCost,
      };
    })
    .sort((a, b) => b.totalMeters - a.totalMeters);

  const extras = (settings.extraItems || [])
    .filter((item) => item.name.trim().length > 0 || item.quantity > 0 || item.unitCost > 0)
    .map((item) => ({
      id: item.id,
      category: item.category,
      name: item.name.trim() || getBomExtraCategoryLabel(item.category),
      quantity: item.quantity,
      unit: item.unit || 'ea',
      unitCost: item.unitCost,
      totalCost: item.quantity * item.unitCost,
      supplier: item.supplier,
      partNumber: item.partNumber,
      description: item.description,
    }));

  const equipmentTotal = equipment.reduce((sum, l) => sum + l.materialCost, 0);
  const cableTotal = cables.reduce((sum, l) => sum + l.materialCost, 0);
  const extrasTotal = extras.reduce((sum, l) => sum + l.totalCost, 0);
  const equipmentLaborTotalHours = equipment.reduce((sum, l) => sum + l.laborHours, 0);
  const cableLaborHours = cables.reduce((sum, l) => sum + l.laborHours, 0);
  const laborHours = equipmentLaborTotalHours + cableLaborHours;
  const laborCost = laborHours * settings.laborRate;
  const material = equipmentTotal + cableTotal + extrasTotal;

  return {
    settings,
    equipment,
    cables,
    extras,
    laborHours,
    laborRate: settings.laborRate,
    totals: {
      equipment: equipmentTotal,
      cables: cableTotal,
      extras: extrasTotal,
      material,
      labor: laborCost,
      total: material + laborCost,
    },
    cableRuns: uniqueCables.length,
  };
}

function withUpdatedTimestamp(settings: BomEstimatingSettings): BomEstimatingSettings {
  return {
    ...normalizeBomEstimating(settings),
    updatedAt: new Date().toISOString(),
  };
}

export function setBomCurrency(
  settingsInput: BomEstimatingSettings | undefined | null,
  currency: string
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  return withUpdatedTimestamp({ ...settings, currency });
}

export function setBomLaborSettings(
  settingsInput: BomEstimatingSettings | undefined | null,
  patch: { laborRate?: number; cableLaborHoursPerRun?: number }
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  return withUpdatedTimestamp({
    ...settings,
    ...(patch.laborRate !== undefined ? { laborRate: Math.max(0, patch.laborRate) } : {}),
    ...(patch.cableLaborHoursPerRun !== undefined
      ? { cableLaborHoursPerRun: Math.max(0, patch.cableLaborHoursPerRun) }
      : {}),
  });
}

export function setBomPriceEntry(
  settingsInput: BomEstimatingSettings | undefined | null,
  kind: 'equipment' | 'cable',
  key: string,
  patch: Partial<BomPriceEntry>
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  const field = kind === 'equipment' ? 'equipmentPrices' : 'cablePrices';
  const current = settings[field]?.[key] || { unitCost: 0 };
  const merged: BomPriceEntry = {
    unitCost: Math.max(0, patch.unitCost ?? current.unitCost ?? 0),
    supplier: patch.supplier !== undefined ? patch.supplier : current.supplier,
    partNumber: patch.partNumber !== undefined ? patch.partNumber : current.partNumber,
  };
  const nextMap = { ...(settings[field] || {}) };
  if (
    merged.unitCost === 0 &&
    !(merged.supplier || '').trim() &&
    !(merged.partNumber || '').trim()
  ) {
    delete nextMap[key];
  } else {
    nextMap[key] = merged;
  }
  return withUpdatedTimestamp({ ...settings, [field]: nextMap });
}

export function setBomEquipmentLaborHours(
  settingsInput: BomEstimatingSettings | undefined | null,
  key: string,
  hours: number
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  const nextMap = { ...(settings.equipmentLaborHours || {}) };
  const safeHours = Math.max(0, hours);
  if (safeHours > 0) nextMap[key] = safeHours;
  else delete nextMap[key];
  return withUpdatedTimestamp({ ...settings, equipmentLaborHours: nextMap });
}

export function addBomExtraItem(
  settingsInput: BomEstimatingSettings | undefined | null,
  category: BomExtraCategory
): { settings: BomEstimatingSettings; item: BomExtraItem } {
  const settings = normalizeBomEstimating(settingsInput);
  const meta = BOM_EXTRA_CATEGORIES.find((c) => c.id === category) || BOM_EXTRA_CATEGORIES[4];
  const id = `bom-extra-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const item: BomExtraItem = {
    id,
    category,
    name: '',
    supplier: '',
    partNumber: '',
    unit: meta.defaultUnit,
    quantity: 1,
    unitCost: 0,
  };
  return {
    settings: withUpdatedTimestamp({
      ...settings,
      extraItems: [...(settings.extraItems || []), item],
    }),
    item,
  };
}

export function updateBomExtraItem(
  settingsInput: BomEstimatingSettings | undefined | null,
  id: string,
  patch: Partial<BomExtraItem>
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  const nextItems = (settings.extraItems || []).map((item) => {
    if (item.id !== id) return item;
    return {
      ...item,
      ...patch,
      id: item.id,
      category: patch.category && isValidExtraCategory(patch.category) ? patch.category : item.category,
      quantity: patch.quantity !== undefined ? Math.max(0, patch.quantity) : item.quantity,
      unitCost: patch.unitCost !== undefined ? Math.max(0, patch.unitCost) : item.unitCost,
    };
  });
  return withUpdatedTimestamp({ ...settings, extraItems: nextItems });
}

export function removeBomExtraItem(
  settingsInput: BomEstimatingSettings | undefined | null,
  id: string
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  return withUpdatedTimestamp({
    ...settings,
    extraItems: (settings.extraItems || []).filter((item) => item.id !== id),
  });
}

export function createBomRevisionSnapshot(
  estimate: BomEstimate,
  label: string,
  projectRevision: string,
  now: Date = new Date()
): BomRevisionSnapshot {
  return {
    id: `bomrev-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim() || `${projectRevision || 'Revision'} snapshot`,
    createdAt: now.toISOString(),
    projectRevision: projectRevision || '',
    currency: estimate.settings.currency,
    equipment: estimate.equipment.map((line) => ({
      key: line.key,
      model: line.model,
      rawModel: line.rawModel,
      manufacturer: line.manufacturer,
      category: line.category,
      qty: line.qty,
      unitCost: line.unitCost,
      totalCost: line.materialCost,
    })),
    cables: estimate.cables.map((line) => ({
      key: line.key,
      modelName: line.modelName,
      manufacturer: line.manufacturer,
      signalCategory: line.signalCategory,
      count: line.count,
      totalMeters: line.totalMeters,
      totalFeet: line.totalFeet,
      spools: line.spools,
      unitCost: line.unitCost,
      totalCost: line.materialCost,
    })),
    extras: estimate.extras.map((line) => ({
      id: line.id,
      category: line.category,
      name: line.name,
      quantity: line.quantity,
      unit: line.unit,
      unitCost: line.unitCost,
      totalCost: line.totalCost,
    })),
    labor: {
      hours: estimate.laborHours,
      rate: estimate.laborRate,
      cost: estimate.totals.labor,
    },
    totals: {
      equipment: estimate.totals.equipment,
      cables: estimate.totals.cables,
      extras: estimate.totals.extras,
      material: estimate.totals.material,
      labor: estimate.totals.labor,
      total: estimate.totals.total,
    },
  };
}

export function addBomRevisionSnapshot(
  settingsInput: BomEstimatingSettings | undefined | null,
  snapshot: BomRevisionSnapshot
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  const next = [snapshot, ...(settings.revisionSnapshots || []).filter((s) => s.id !== snapshot.id)]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_BOM_REVISION_SNAPSHOTS);
  return withUpdatedTimestamp({ ...settings, revisionSnapshots: next });
}

export function removeBomRevisionSnapshot(
  settingsInput: BomEstimatingSettings | undefined | null,
  snapshotId: string
): BomEstimatingSettings {
  const settings = normalizeBomEstimating(settingsInput);
  return withUpdatedTimestamp({
    ...settings,
    revisionSnapshots: (settings.revisionSnapshots || []).filter((s) => s.id !== snapshotId),
  });
}

export type BomRevisionDiffStatus = 'added' | 'removed' | 'changed' | 'unchanged';

export interface BomRevisionDiffRow {
  key: string;
  name: string;
  detail: string;
  baseQty: number;
  compareQty: number;
  deltaQty: number;
  baseUnitCost: number;
  compareUnitCost: number;
  baseCost: number;
  compareCost: number;
  deltaCost: number;
  status: BomRevisionDiffStatus;
}

export interface BomRevisionComparison {
  equipment: BomRevisionDiffRow[];
  cables: BomRevisionDiffRow[];
  extras: BomRevisionDiffRow[];
  labor: {
    baseHours: number;
    compareHours: number;
    deltaHours: number;
    baseRate: number;
    compareRate: number;
    baseCost: number;
    compareCost: number;
    deltaCost: number;
  };
  totals: {
    base: BomRevisionSnapshot['totals'];
    compare: BomRevisionSnapshot['totals'];
    deltaEquipment: number;
    deltaCables: number;
    deltaExtras: number;
    deltaMaterial: number;
    deltaLabor: number;
    deltaTotal: number;
  };
  changedCount: number;
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.005;
}

function diffRows(
  baseLines: { key: string; name: string; detail: string; qty: number; unitCost: number; cost: number }[],
  compareLines: { key: string; name: string; detail: string; qty: number; unitCost: number; cost: number }[]
): BomRevisionDiffRow[] {
  const keys = new Set<string>();
  const baseMap = new Map(baseLines.map((l) => [l.key, l]));
  const compareMap = new Map(compareLines.map((l) => [l.key, l]));
  for (const l of baseLines) keys.add(l.key);
  for (const l of compareLines) keys.add(l.key);

  const rows: BomRevisionDiffRow[] = [];
  for (const key of keys) {
    const base = baseMap.get(key);
    const compare = compareMap.get(key);
    const baseQty = base?.qty ?? 0;
    const compareQty = compare?.qty ?? 0;
    const baseUnitCost = base?.unitCost ?? 0;
    const compareUnitCost = compare?.unitCost ?? 0;
    const baseCost = base?.cost ?? 0;
    const compareCost = compare?.cost ?? 0;
    let status: BomRevisionDiffStatus = 'unchanged';
    if (!base && compare) status = 'added';
    else if (base && !compare) status = 'removed';
    else if (
      !nearlyEqual(baseQty, compareQty) ||
      !nearlyEqual(baseUnitCost, compareUnitCost) ||
      !nearlyEqual(baseCost, compareCost)
    ) {
      status = 'changed';
    }
    rows.push({
      key,
      name: (compare || base)?.name || key,
      detail: (compare || base)?.detail || '',
      baseQty,
      compareQty,
      deltaQty: compareQty - baseQty,
      baseUnitCost,
      compareUnitCost,
      baseCost,
      compareCost,
      deltaCost: compareCost - baseCost,
      status,
    });
  }

  return rows.sort((a, b) => {
    const rank = (s: BomRevisionDiffStatus) =>
      s === 'added' ? 0 : s === 'removed' ? 1 : s === 'changed' ? 2 : 3;
    const rankDiff = rank(a.status) - rank(b.status);
    if (rankDiff !== 0) return rankDiff;
    return Math.abs(b.deltaCost) - Math.abs(a.deltaCost) || a.name.localeCompare(b.name);
  });
}

export function compareBomRevisions(
  base: BomRevisionSnapshot,
  compare: BomRevisionSnapshot
): BomRevisionComparison {
  const equipment = diffRows(
    base.equipment.map((l) => ({
      key: l.key,
      name: l.model,
      detail: l.manufacturer,
      qty: l.qty,
      unitCost: l.unitCost,
      cost: l.totalCost,
    })),
    compare.equipment.map((l) => ({
      key: l.key,
      name: l.model,
      detail: l.manufacturer,
      qty: l.qty,
      unitCost: l.unitCost,
      cost: l.totalCost,
    }))
  );

  const cables = diffRows(
    base.cables.map((l) => ({
      key: l.key,
      name: l.modelName,
      detail: l.manufacturer,
      qty: l.spools,
      unitCost: l.unitCost,
      cost: l.totalCost,
    })),
    compare.cables.map((l) => ({
      key: l.key,
      name: l.modelName,
      detail: l.manufacturer,
      qty: l.spools,
      unitCost: l.unitCost,
      cost: l.totalCost,
    }))
  );

  const extraKey = (l: { category: string; name: string; unit: string }) =>
    `${l.category}___${l.name.trim().toLowerCase()}___${l.unit.trim().toLowerCase()}`;
  const extras = diffRows(
    base.extras.map((l) => ({
      key: extraKey(l),
      name: l.name,
      detail: `${getBomExtraCategoryLabel(l.category)} · ${l.unit}`,
      qty: l.quantity,
      unitCost: l.unitCost,
      cost: l.totalCost,
    })),
    compare.extras.map((l) => ({
      key: extraKey(l),
      name: l.name,
      detail: `${getBomExtraCategoryLabel(l.category)} · ${l.unit}`,
      qty: l.quantity,
      unitCost: l.unitCost,
      cost: l.totalCost,
    }))
  );

  const labor = {
    baseHours: base.labor.hours,
    compareHours: compare.labor.hours,
    deltaHours: compare.labor.hours - base.labor.hours,
    baseRate: base.labor.rate,
    compareRate: compare.labor.rate,
    baseCost: base.labor.cost,
    compareCost: compare.labor.cost,
    deltaCost: compare.labor.cost - base.labor.cost,
  };

  const totals = {
    base: base.totals,
    compare: compare.totals,
    deltaEquipment: compare.totals.equipment - base.totals.equipment,
    deltaCables: compare.totals.cables - base.totals.cables,
    deltaExtras: compare.totals.extras - base.totals.extras,
    deltaMaterial: compare.totals.material - base.totals.material,
    deltaLabor: compare.totals.labor - base.totals.labor,
    deltaTotal: compare.totals.total - base.totals.total,
  };

  const changedCount =
    equipment.filter((r) => r.status !== 'unchanged').length +
    cables.filter((r) => r.status !== 'unchanged').length +
    extras.filter((r) => r.status !== 'unchanged').length +
    (nearlyEqual(labor.deltaHours, 0) &&
    nearlyEqual(labor.baseRate, labor.compareRate) &&
    nearlyEqual(labor.deltaCost, 0)
      ? 0
      : 1);

  return { equipment, cables, extras, labor, totals, changedCount };
}

export interface BomExcelComparePayload {
  baseLabel: string;
  compareLabel: string;
  comparison: BomRevisionComparison;
}

export interface BuildBomExcelParams {
  estimate: BomEstimate;
  metadata: ProjectMetadata;
  documentType: 'quote' | 'purchase-order';
  compare?: BomExcelComparePayload | null;
  now?: Date;
}

export type CurrencyCell = { value: number; format: 'currency' };

function money(value: number): CurrencyCell {
  return { value, format: 'currency' };
}

function num(value: number, format: 'number' | 'integer' = 'number'): { value: number; format: 'number' | 'integer' } {
  return { value, format };
}

function formatSignedQty(delta: number): string {
  if (nearlyEqual(delta, 0)) return '0';
  const rounded = Math.round(delta * 100) / 100;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function formatSignedCurrency(delta: number, currency: string): string {
  if (nearlyEqual(delta, 0)) return formatBomCurrency(0, currency);
  const formatted = formatBomCurrency(Math.abs(delta), currency);
  return delta > 0 ? `+${formatted}` : `-${formatted}`;
}

export function buildBomExcelSheets(params: BuildBomExcelParams): XlsxSheet[] {
  const { estimate, metadata, documentType, compare } = params;
  const now = params.now ?? new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const currency = estimate.settings.currency;
  const docTitle = documentType === 'quote' ? 'QUOTATION / ESTIMATE' : 'PURCHASE ORDER';
  const docPrefix = documentType === 'quote' ? 'Q' : 'PO';
  const revisionSlug = (metadata.revision || 'Rev').replace(/[^a-zA-Z0-9]+/g, '').slice(0, 8) || 'Rev';
  const documentNumber = `${docPrefix}-${revisionSlug}-${dateStr.replace(/-/g, '')}`;
  const projectSlug = (metadata.name || 'Project')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Project';
  const priceLabel =
    documentType === 'quote' ? 'Unit Price' : 'Unit Cost';

  const summaryRows: XlsxCell[][] = [
    [`SCHEMAV ${docTitle}`],
    ['Document #', documentNumber, 'Date', dateStr, 'Currency', currency],
    ['Project', metadata.name, 'Revision', metadata.revision || '', 'Client', metadata.client || ''],
    ['Engineer', metadata.engineer || '', 'Company', metadata.company || '', 'Location', metadata.location || ''],
    [],
    ['Category', 'Item', 'Description / Supplier', 'Part Number', 'Qty', 'Unit', priceLabel, 'Extended Cost'],
  ];

  for (const line of estimate.equipment) {
    summaryRows.push([
      'Equipment',
      line.model,
      line.supplier || line.manufacturer,
      line.partNumber || '',
      num(line.qty, 'integer'),
      'ea',
      money(line.unitCost),
      money(line.materialCost),
    ]);
  }
  for (const line of estimate.cables) {
    summaryRows.push([
      'Cable',
      line.modelName,
      line.manufacturer,
      line.partNumber || '',
      num(line.spools, 'integer'),
      '1,000 ft box',
      money(line.unitCost),
      money(line.materialCost),
    ]);
  }
  for (const line of estimate.extras) {
    summaryRows.push([
      `Extras - ${getBomExtraCategoryLabel(line.category)}`,
      line.name,
      line.supplier || line.description || '',
      line.partNumber || '',
      num(line.quantity, 'number'),
      line.unit,
      money(line.unitCost),
      money(line.totalCost),
    ]);
  }
  summaryRows.push([
    'Labor',
    'Installation labor',
    `${estimate.laborHours.toFixed(2)} h @ ${formatBomCurrency(estimate.laborRate, currency)}/h`,
    '',
    num(estimate.laborHours, 'number'),
    'hr',
    money(estimate.laborRate),
    money(estimate.totals.labor),
  ]);
  summaryRows.push([]);
  summaryRows.push(['', '', '', '', '', '', 'Equipment Material Subtotal', money(estimate.totals.equipment)]);
  summaryRows.push(['', '', '', '', '', '', 'Cable Material Subtotal', money(estimate.totals.cables)]);
  summaryRows.push(['', '', '', '', '', '', 'Extras & Licenses Subtotal', money(estimate.totals.extras)]);
  summaryRows.push(['', '', '', '', '', '', 'Installation Labor', money(estimate.totals.labor)]);
  summaryRows.push(['', '', '', '', '', '', 'GRAND TOTAL', { value: estimate.totals.total, format: 'currency', bold: true }]);
  if (documentType === 'purchase-order') {
    summaryRows.push([]);
    summaryRows.push(['Requested By', '', 'Approved By', '', 'Delivery Date', '', 'PO Notes', '']);
    summaryRows.push(['', '', '', '', '', '', '', '']);
  } else {
    summaryRows.push([]);
    summaryRows.push(['Estimate valid for 30 days unless stated otherwise. Prices are in ' + currency + '.']);
  }

  const equipmentSheet: XlsxSheet = {
    name: 'Equipment',
    headerRowIndex: 0,
    columns: [
      { width: 34 }, { width: 22 }, { width: 14 }, { width: 8 }, { width: 22 },
      { width: 18 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 14 }, { width: 14 },
    ],
    rows: [
      ['Model / Product', 'Manufacturer', 'Category', 'Qty', 'Supplier', 'Part Number', 'Unit Cost', 'Material Cost', 'Hrs / Unit', 'Labor Cost', 'Line Total'],
      ...estimate.equipment.map((line) => [
        line.model,
        line.manufacturer,
        line.category,
        num(line.qty, 'integer'),
        line.supplier || '',
        line.partNumber || '',
        money(line.unitCost),
        money(line.materialCost),
        num(line.laborHoursPerUnit, 'number'),
        money(line.laborCost),
        money(line.materialCost + line.laborCost),
      ]),
    ],
  };

  const cableSheet: XlsxSheet = {
    name: 'Cables',
    headerRowIndex: 0,
    columns: [
      { width: 32 }, { width: 22 }, { width: 14 }, { width: 8 }, { width: 12 }, { width: 10 },
      { width: 16 }, { width: 22 }, { width: 18 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 14 },
    ],
    rows: [
      ['Cable Model / Spec', 'Manufacturer', 'Signal', 'Runs', 'Total (m)', 'Total (ft)', 'Spools (1k ft)', 'Cost / Box', 'Supplier', 'Part Number', 'Material Cost', 'Labor Hrs', 'Line Total'],
      ...estimate.cables.map((line) => [
        line.modelName,
        line.manufacturer,
        line.signalCategory,
        num(line.count, 'integer'),
        num(Math.round(line.totalMeters * 10) / 10, 'number'),
        num(line.totalFeet, 'integer'),
        num(line.spools, 'integer'),
        money(line.unitCost),
        line.supplier || '',
        line.partNumber || '',
        money(line.materialCost),
        num(line.laborHours, 'number'),
        money(line.materialCost + line.laborCost),
      ]),
    ],
  };

  const extrasSheet: XlsxSheet = {
    name: 'Extras & Labor',
    headerRowIndex: 3,
    columns: [
      { width: 16 }, { width: 30 }, { width: 22 }, { width: 18 }, { width: 8 }, { width: 10 },
      { width: 14 }, { width: 14 },
    ],
    rows: [
      ['Labor Rate (per hour)', money(estimate.laborRate)],
      ['Cable Labor Hours per Run', num(estimate.settings.cableLaborHoursPerRun, 'number')],
      ['Total Labor Hours', num(estimate.laborHours, 'number')],
      ['Category', 'Item', 'Supplier', 'Part Number', 'Qty', 'Unit', 'Unit Cost', 'Extended Cost'],
      ...estimate.extras.map((line) => [
        getBomExtraCategoryLabel(line.category),
        line.name,
        line.supplier || '',
        line.partNumber || '',
        num(line.quantity, 'number'),
        line.unit,
        money(line.unitCost),
        money(line.totalCost),
      ]),
      [],
      ['', '', '', '', '', '', 'Total Extras & Licenses', money(estimate.totals.extras)],
      ['', '', '', '', '', '', 'Total Installation Labor', money(estimate.totals.labor)],
    ],
  };

  const sheets: XlsxSheet[] = [
    {
      name: documentType === 'quote' ? 'Quote' : 'Purchase Order',
      headerRowIndex: 5,
      freezeHeader: false,
      columns: [
        { width: 22 }, { width: 34 }, { width: 30 }, { width: 18 }, { width: 8 }, { width: 14 },
        { width: 16 }, { width: 16 },
      ],
      rows: summaryRows,
    },
    equipmentSheet,
    cableSheet,
    extrasSheet,
  ];

  if (compare) {
    const c = compare.comparison;
    const diffRowsForSheet = (rows: BomRevisionDiffRow[]) =>
      rows
        .filter((r) => r.status !== 'unchanged')
        .map((r) => [
          r.status.toUpperCase(),
          r.name,
          r.detail,
          `${r.baseQty} -> ${r.compareQty} (${formatSignedQty(r.deltaQty)})`,
          money(r.baseUnitCost),
          money(r.compareUnitCost),
          money(r.baseCost),
          money(r.compareCost),
          formatSignedCurrency(r.deltaCost, currency),
        ]);

    const compareRows: XlsxCell[][] = [
      ['BOM REVISION COMPARISON'],
      ['Base', compare.baseLabel, 'Compare', compare.compareLabel, 'Currency', currency],
      ['Base Total', money(c.totals.base.total), 'Compare Total', money(c.totals.compare.total), 'Delta', formatSignedCurrency(c.totals.deltaTotal, currency)],
      ['Delta Equipment', formatSignedCurrency(c.totals.deltaEquipment, currency), 'Delta Cables', formatSignedCurrency(c.totals.deltaCables, currency), 'Delta Extras', formatSignedCurrency(c.totals.deltaExtras, currency)],
      ['Delta Material', formatSignedCurrency(c.totals.deltaMaterial, currency), 'Delta Labor', formatSignedCurrency(c.totals.deltaLabor, currency), 'Changed Lines', num(c.changedCount, 'integer')],
      [],
      ['EQUIPMENT CHANGES'],
      ['Status', 'Item', 'Manufacturer', 'Qty Base -> Compare (Delta)', 'Base Unit Cost', 'Compare Unit Cost', 'Base Cost', 'Compare Cost', 'Cost Delta'],
      ...diffRowsForSheet(c.equipment),
      [],
      ['CABLE CHANGES'],
      ['Status', 'Cable', 'Manufacturer', 'Spools Base -> Compare (Delta)', 'Base Cost / Box', 'Compare Cost / Box', 'Base Cost', 'Compare Cost', 'Cost Delta'],
      ...diffRowsForSheet(c.cables),
      [],
      ['EXTRA ITEM CHANGES'],
      ['Status', 'Item', 'Category / Unit', 'Qty Base -> Compare (Delta)', 'Base Unit Cost', 'Compare Unit Cost', 'Base Cost', 'Compare Cost', 'Cost Delta'],
      ...diffRowsForSheet(c.extras),
      [],
      ['LABOR'],
      ['Metric', 'Base', 'Compare', 'Delta'],
      ['Hours', num(c.labor.baseHours, 'number'), num(c.labor.compareHours, 'number'), num(c.labor.deltaHours, 'number')],
      ['Hourly Rate', money(c.labor.baseRate), money(c.labor.compareRate), ''],
      ['Labor Cost', money(c.labor.baseCost), money(c.labor.compareCost), formatSignedCurrency(c.labor.deltaCost, currency)],
    ];
    sheets.push({
      name: 'Revision Compare',
      headerRowIndex: -1,
      freezeHeader: false,
      columns: [
        { width: 12 }, { width: 32 }, { width: 24 }, { width: 26 }, { width: 16 }, { width: 16 },
        { width: 16 }, { width: 16 }, { width: 16 },
      ],
      rows: compareRows,
    });
  }

  return sheets;
}

export function buildBomExcelFilename(
  metadata: ProjectMetadata,
  documentType: 'quote' | 'purchase-order',
  now: Date = new Date()
): string {
  const projectSlug =
    (metadata.name || 'Project')
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Project';
  const revSlug = (metadata.revision || 'Rev').replace(/[^a-zA-Z0-9]+/g, '_') || 'Rev';
  const dateStr = now.toISOString().slice(0, 10);
  return `${projectSlug}_${documentType === 'quote' ? 'Quote' : 'Purchase_Order'}_${revSlug}_${dateStr}.xlsx`;
}

export async function buildBomExcelFile(
  params: BuildBomExcelParams
): Promise<{ blob: Blob; filename: string }> {
  const now = params.now ?? new Date();
  const sheets = buildBomExcelSheets({ ...params, now });
  const blob = await buildXlsxBlob(sheets);
  return {
    blob,
    filename: buildBomExcelFilename(params.metadata, params.documentType, now),
  };
}
