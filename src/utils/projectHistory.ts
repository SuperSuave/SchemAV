import { CanvasSheet, ProjectMetadata } from '../types/cad';

export interface ProjectSnapshot {
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
}

export interface NamedCheckpoint extends ProjectSnapshot {
  id: string;
  name: string;
  note?: string;
  createdAt: string;
}

export type CreateCheckpointResult =
  | { ok: true; checkpoint: NamedCheckpoint }
  | { ok: false; error: string };

export const CHECKPOINTS_STORAGE_KEY = 'schemav_named_checkpoints_v1';
export const MAX_NAMED_CHECKPOINTS = 20;
export const MAX_UNDO_STEPS = 50;

type CheckpointStore = Record<string, NamedCheckpoint[]>;

export function cloneProjectSnapshot(snapshot: ProjectSnapshot): ProjectSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as ProjectSnapshot;
}

export function createNamedCheckpoint(
  snapshot: ProjectSnapshot,
  name: string,
  note?: string,
  now: Date = new Date()
): CreateCheckpointResult {
  const trimmedName = name.trim();
  if (!trimmedName) {
    return { ok: false, error: 'Enter a name for this checkpoint.' };
  }
  const cloned = cloneProjectSnapshot(snapshot);
  const trimmedNote = note?.trim();
  const checkpoint: NamedCheckpoint = {
    id: `chk-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    name: trimmedName.slice(0, 80),
    ...(trimmedNote ? { note: trimmedNote.slice(0, 240) } : {}),
    createdAt: now.toISOString(),
    metadata: cloned.metadata,
    sheets: cloned.sheets,
    activeSheetId: cloned.activeSheetId,
  };
  return { ok: true, checkpoint };
}

export function addCheckpointToList(
  checkpoints: NamedCheckpoint[],
  checkpoint: NamedCheckpoint
): NamedCheckpoint[] {
  const withoutDuplicate = checkpoints.filter((c) => c.id !== checkpoint.id);
  return [checkpoint, ...withoutDuplicate]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_NAMED_CHECKPOINTS);
}

export function removeCheckpointFromList(
  checkpoints: NamedCheckpoint[],
  checkpointId: string
): NamedCheckpoint[] {
  return checkpoints.filter((c) => c.id !== checkpointId);
}

export function isValidCheckpoint(value: unknown): value is NamedCheckpoint {
  if (!value || typeof value !== 'object') return false;
  const cp = value as Partial<NamedCheckpoint>;
  return (
    typeof cp.id === 'string' &&
    cp.id.length > 0 &&
    typeof cp.name === 'string' &&
    cp.name.trim().length > 0 &&
    typeof cp.createdAt === 'string' &&
    Boolean(cp.metadata) &&
    typeof cp.metadata === 'object' &&
    typeof cp.metadata?.name === 'string' &&
    Array.isArray(cp.sheets) &&
    cp.sheets.length > 0 &&
    typeof cp.activeSheetId === 'string'
  );
}

function readCheckpointStore(): CheckpointStore {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CHECKPOINTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as CheckpointStore;
  } catch {
    return {};
  }
}

export function loadCheckpointsForProject(projectId: string): NamedCheckpoint[] {
  if (!projectId) return [];
  const store = readCheckpointStore();
  const rawList = store[projectId];
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(isValidCheckpoint)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function persistCheckpointsForProject(
  projectId: string,
  checkpoints: NamedCheckpoint[]
): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  if (!projectId) return false;
  try {
    const store = readCheckpointStore();
    if (checkpoints.length === 0) {
      delete store[projectId];
    } else {
      store[projectId] = checkpoints;
    }
    window.localStorage.setItem(CHECKPOINTS_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export function summarizeCheckpoint(snapshot: Pick<ProjectSnapshot, 'sheets'>): {
  sheetCount: number;
  deviceCount: number;
  cableCount: number;
} {
  let deviceCount = 0;
  const cableIds = new Set<string>();
  for (const sheet of snapshot.sheets) {
    deviceCount += sheet.devices.length;
    for (const cable of sheet.cables) cableIds.add(cable.id);
  }
  return {
    sheetCount: snapshot.sheets.length,
    deviceCount,
    cableCount: cableIds.size,
  };
}

export function formatCheckpointTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
