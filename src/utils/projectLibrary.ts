import { CanvasSheet, ProjectMetadata } from '../types/cad';
import { ProjectTemplate } from '../data/templates';
import { parseProjectBundle, ParseBundleResult } from './projectMerge';

export const PROJECT_LIBRARY_STORAGE_KEY = 'schemav_saved_projects_v1';

export interface SavedProjectRecord {
  id: string;
  savedAt: string;
  activeSheetId: string;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
}

export interface BlankProjectOptions {
  name: string;
  client?: string;
  location?: string;
  engineer?: string;
  company?: string;
  notes?: string;
  firstSheetName?: string;
  firstSheetNumber?: string;
  now?: Date;
}

export interface ProjectStatePayload {
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
}

export interface ProjectSummaryStats {
  sheetCount: number;
  deviceCount: number;
  cableCount: number;
}

export interface ParsedOpenedProject {
  ok: true;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
  exportedAt?: string;
}

export type OpenProjectFileResult =
  | ParsedOpenedProject
  | { ok: false; error: string };

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function generateProjectId(prefix = 'proj'): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function formatIsoDate(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Creates a clean, blank single-sheet SchemAV project ready for schematic authoring.
 */
export function createBlankProject(options: BlankProjectOptions): ProjectStatePayload {
  const now = options.now ?? new Date();
  const dateStr = formatIsoDate(now);
  const projectId = generateProjectId('proj');
  const trimmedName = options.name.trim() || 'Untitled AV Project';
  const sheetId = `sheet-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`;
  const sheetName = options.firstSheetName?.trim() || 'System Schematic';
  const sheetNumber = options.firstSheetNumber?.trim() || 'AV-101';
  const engineer = options.engineer?.trim() || '';

  const metadata: ProjectMetadata = {
    id: projectId,
    name: trimmedName,
    client: options.client?.trim() || '',
    location: options.location?.trim() || '',
    engineer,
    company: options.company?.trim() || '',
    revision: 'Rev A',
    date: dateStr,
    notes: options.notes?.trim() || '',
    revisions: [
      {
        id: `rev-${now.getTime()}`,
        rev: 'Rev A',
        date: dateStr,
        description: 'Initial schematic project created',
        approvedBy: engineer || 'Lead Engineer',
      },
    ],
  };

  const sheet: CanvasSheet = {
    id: sheetId,
    name: sheetName,
    sheetNumber,
    description: 'Single-line AV signal flow diagram',
    devices: [],
    cables: [],
    annotations: [],
    symbols: [],
  };

  return {
    metadata,
    sheets: [sheet],
    activeSheetId: sheet.id,
  };
}

/**
 * Clones a built-in AV template into an independent project with a fresh ID and optional overrides.
 */
export function cloneTemplateAsNewProject(
  template: ProjectTemplate,
  overrides?: Partial<Pick<ProjectMetadata, 'name' | 'client' | 'location' | 'engineer' | 'company'>>,
  now: Date = new Date()
): ProjectStatePayload {
  const dateStr = formatIsoDate(now);
  const clonedMeta = deepClone(template.metadata);
  const clonedSheets = deepClone(template.sheets);
  const nextName = overrides?.name?.trim() || clonedMeta.name;

  const metadata: ProjectMetadata = {
    ...clonedMeta,
    id: generateProjectId('proj'),
    name: nextName,
    client: overrides?.client !== undefined ? overrides.client.trim() : clonedMeta.client,
    location: overrides?.location !== undefined ? overrides.location.trim() : clonedMeta.location,
    engineer: overrides?.engineer !== undefined ? overrides.engineer.trim() : clonedMeta.engineer,
    company: overrides?.company !== undefined ? overrides.company.trim() : clonedMeta.company,
    date: dateStr,
  };

  return {
    metadata,
    sheets: clonedSheets,
    activeSheetId: clonedSheets[0]?.id || '',
  };
}

/**
 * Deterministic fingerprint of project content to detect unsaved edits.
 */
export function createProjectSnapshotHash(
  metadata: ProjectMetadata,
  sheets: CanvasSheet[]
): string {
  return JSON.stringify({ metadata, sheets });
}

/**
 * Serializes a project into a portable SchemAV JSON project file compatible with both Open and Merge.
 */
export function serializeProjectFile(
  metadata: ProjectMetadata,
  sheets: CanvasSheet[],
  activeSheetId?: string,
  exportedAt: string = new Date().toISOString()
): string {
  const validActiveSheetId =
    activeSheetId && sheets.some((s) => s.id === activeSheetId)
      ? activeSheetId
      : sheets[0]?.id || '';

  return JSON.stringify(
    {
      version: '1.0.0',
      app: 'SchemAV',
      exportedAt,
      activeSheetId: validActiveSheetId,
      metadata,
      sheets,
    },
    null,
    2
  );
}

/**
 * Builds a filesystem-safe download filename for a SchemAV project JSON file.
 */
export function buildProjectFilename(projectName: string): string {
  const safeBase = projectName
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${safeBase || 'SchemAV_Project'}.schemav.json`;
}

/**
 * Parses and validates an opened .schemav.json / .json project file.
 */
export function parseOpenedProjectFile(rawJson: string): OpenProjectFileResult {
  const parsed: ParseBundleResult = parseProjectBundle(rawJson);
  if (!parsed.ok) {
    return parsed;
  }

  let requestedActiveSheetId: string | undefined;
  try {
    const rawObj = JSON.parse(rawJson) as { activeSheetId?: unknown };
    if (typeof rawObj?.activeSheetId === 'string') {
      requestedActiveSheetId = rawObj.activeSheetId;
    }
  } catch {
    // Already validated by parseProjectBundle
  }

  const sheets = parsed.bundle.sheets;
  const activeSheetId =
    requestedActiveSheetId && sheets.some((s) => s.id === requestedActiveSheetId)
      ? requestedActiveSheetId
      : sheets[0].id;

  const metadata: ProjectMetadata = {
    ...parsed.bundle.metadata,
    id:
      typeof parsed.bundle.metadata.id === 'string' && parsed.bundle.metadata.id.trim().length > 0
        ? parsed.bundle.metadata.id
        : generateProjectId('proj'),
  };

  return {
    ok: true,
    metadata,
    sheets,
    activeSheetId,
    exportedAt: parsed.bundle.exportedAt,
  };
}

function sortRecordsBySavedAt(records: SavedProjectRecord[]): SavedProjectRecord[] {
  return [...records].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/**
 * Inserts or updates a project in the saved project library list (pure function).
 */
export function upsertSavedProject(
  projects: SavedProjectRecord[],
  entry: {
    id?: string;
    metadata: ProjectMetadata;
    sheets: CanvasSheet[];
    activeSheetId: string;
    savedAt?: string;
  }
): { projects: SavedProjectRecord[]; savedRecord: SavedProjectRecord } {
  const recordId =
    (entry.id && entry.id.trim()) ||
    (entry.metadata.id && entry.metadata.id.trim()) ||
    generateProjectId('proj');
  const savedAt = entry.savedAt || new Date().toISOString();
  const clonedSheets = deepClone(entry.sheets);
  const validActiveSheetId = clonedSheets.some((s) => s.id === entry.activeSheetId)
    ? entry.activeSheetId
    : clonedSheets[0]?.id || '';

  const clonedMetadata: ProjectMetadata = {
    ...deepClone(entry.metadata),
    id: recordId,
  };

  const savedRecord: SavedProjectRecord = {
    id: recordId,
    savedAt,
    activeSheetId: validActiveSheetId,
    metadata: clonedMetadata,
    sheets: clonedSheets,
  };

  const remaining = projects.filter((p) => p.id !== recordId);
  return {
    projects: sortRecordsBySavedAt([savedRecord, ...remaining]),
    savedRecord,
  };
}

/**
 * Saves the current project as a brand-new named copy in the project library (pure function).
 */
export function saveProjectAsCopy(
  projects: SavedProjectRecord[],
  entry: {
    newName: string;
    newRevision?: string;
    metadata: ProjectMetadata;
    sheets: CanvasSheet[];
    activeSheetId: string;
    savedAt?: string;
  }
): { projects: SavedProjectRecord[]; savedRecord: SavedProjectRecord } {
  const newId = generateProjectId('proj');
  const trimmedName = entry.newName.trim() || entry.metadata.name || 'Untitled AV Project';
  const nextMeta: ProjectMetadata = {
    ...deepClone(entry.metadata),
    id: newId,
    name: trimmedName,
    revision: entry.newRevision?.trim() || entry.metadata.revision,
  };

  return upsertSavedProject(projects, {
    id: newId,
    metadata: nextMeta,
    sheets: entry.sheets,
    activeSheetId: entry.activeSheetId,
    savedAt: entry.savedAt,
  });
}

/**
 * Duplicates an existing saved project in the library with a fresh ID and " (Copy)" suffix.
 */
export function duplicateSavedProject(
  projects: SavedProjectRecord[],
  projectId: string,
  savedAt: string = new Date().toISOString()
): { projects: SavedProjectRecord[]; duplicated: SavedProjectRecord | null } {
  const source = projects.find((p) => p.id === projectId);
  if (!source) {
    return { projects, duplicated: null };
  }

  const copyName = `${source.metadata.name} (Copy)`;
  const result = saveProjectAsCopy(projects, {
    newName: copyName,
    metadata: source.metadata,
    sheets: source.sheets,
    activeSheetId: source.activeSheetId,
    savedAt,
  });

  return {
    projects: result.projects,
    duplicated: result.savedRecord,
  };
}

/**
 * Removes a saved project by ID from the library list (pure function).
 */
export function deleteSavedProject(
  projects: SavedProjectRecord[],
  projectId: string
): SavedProjectRecord[] {
  return projects.filter((p) => p.id !== projectId);
}

/**
 * Summarizes sheet, device, and unique cable counts for a saved project card.
 */
export function summarizeSavedProject(record: Pick<SavedProjectRecord, 'sheets'>): ProjectSummaryStats {
  const sheetCount = record.sheets.length;
  let deviceCount = 0;
  const uniqueCableIds = new Set<string>();

  for (const sheet of record.sheets) {
    deviceCount += sheet.devices.length;
    for (const cable of sheet.cables) {
      uniqueCableIds.add(cable.id);
    }
  }

  return {
    sheetCount,
    deviceCount,
    cableCount: uniqueCableIds.size,
  };
}

/**
 * Formats an ISO saved timestamp into a readable short local label.
 */
export function formatSavedTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Loads the saved project library from browser localStorage safely.
 */
export function loadSavedProjects(): SavedProjectRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(PROJECT_LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item: unknown): item is SavedProjectRecord =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SavedProjectRecord).id === 'string' &&
        typeof (item as SavedProjectRecord).savedAt === 'string' &&
        Boolean((item as SavedProjectRecord).metadata) &&
        typeof (item as SavedProjectRecord).metadata.name === 'string' &&
        Array.isArray((item as SavedProjectRecord).sheets) &&
        (item as SavedProjectRecord).sheets.length > 0
    );
    return sortRecordsBySavedAt(valid);
  } catch {
    return [];
  }
}

/**
 * Persists the saved project library to browser localStorage.
 */
export function persistSavedProjects(projects: SavedProjectRecord[]): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify(projects));
    return true;
  } catch {
    return false;
  }
}

/**
 * Triggers a clean browser file download for a SchemAV project JSON file.
 */
export function downloadProjectJsonFile(
  metadata: ProjectMetadata,
  sheets: CanvasSheet[],
  activeSheetId?: string
): void {
  const content = serializeProjectFile(metadata, sheets, activeSheetId);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = buildProjectFilename(metadata.name);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
