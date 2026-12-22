import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  PersistedProjectBundle,
  loadPersistedProject,
} from './commissioning';
import {
  SavedProjectRecord,
  loadSavedProjects,
} from './projectLibrary';

export const WORKSPACE_DB_NAME = 'schemav_workspace';
export const WORKSPACE_DB_VERSION = 1;
const PROJECTS_STORE = 'projects';
const STATE_STORE = 'state';
const ACTIVE_PROJECT_KEY = 'active-project';

export interface WorkspaceDbHydration {
  available: boolean;
  projects: SavedProjectRecord[];
  activeProject: PersistedProjectBundle | null;
  migrated: boolean;
  error?: string;
}

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openWorkspaceDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(WORKSPACE_DB_NAME, WORKSPACE_DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STATE_STORE)) {
        db.createObjectStore(STATE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open workspace database.'));
    request.onblocked = () => reject(new Error('Workspace database upgrade is blocked by another tab.'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Workspace database request failed.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Workspace database transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Workspace database transaction was aborted.'));
  });
}

function isSavedProjectRecord(value: unknown): value is SavedProjectRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<SavedProjectRecord>;
  return (
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.savedAt === 'string' &&
    Boolean(record.metadata) &&
    typeof record.metadata?.name === 'string' &&
    Array.isArray(record.sheets) &&
    record.sheets.length > 0
  );
}

function isPersistedBundle(value: unknown): value is PersistedProjectBundle {
  if (!value || typeof value !== 'object') return false;
  const bundle = value as Partial<PersistedProjectBundle>;
  return (
    Boolean(bundle.metadata) &&
    typeof bundle.metadata?.name === 'string' &&
    Array.isArray(bundle.sheets) &&
    bundle.sheets.length > 0
  );
}

export async function dbLoadAllProjects(): Promise<SavedProjectRecord[]> {
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readonly');
    const all = await requestResult(tx.objectStore(PROJECTS_STORE).getAll());
    return (all as unknown[])
      .filter(isSavedProjectRecord)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } finally {
    db.close();
  }
}

export async function dbReplaceAllProjects(projects: SavedProjectRecord[]): Promise<void> {
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    store.clear();
    for (const record of projects) {
      store.put(record);
    }
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function dbPutProjects(projects: SavedProjectRecord[]): Promise<void> {
  if (projects.length === 0) return;
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    for (const record of projects) {
      store.put(record);
    }
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

/** Applies only local additions/edits/deletions so another tab's saved projects are not clobbered. */
export async function dbApplyProjectChanges(changes: {
  upserts?: SavedProjectRecord[];
  deleteIds?: string[];
}): Promise<void> {
  const upserts = changes.upserts || [];
  const deleteIds = changes.deleteIds || [];
  if (upserts.length === 0 && deleteIds.length === 0) return;
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction(PROJECTS_STORE, 'readwrite');
    const store = tx.objectStore(PROJECTS_STORE);
    for (const record of upserts) {
      store.put(record);
    }
    for (const id of deleteIds) {
      store.delete(id);
    }
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function dbSaveActiveProject(
  bundle: Pick<PersistedProjectBundle, 'metadata' | 'sheets' | 'activeSheetId'>
): Promise<void> {
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction(STATE_STORE, 'readwrite');
    const record: PersistedProjectBundle = {
      version: 1,
      savedAt: new Date().toISOString(),
      metadata: bundle.metadata,
      sheets: bundle.sheets,
      activeSheetId: bundle.activeSheetId,
    };
    tx.objectStore(STATE_STORE).put(record, ACTIVE_PROJECT_KEY);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function dbLoadActiveProject(): Promise<PersistedProjectBundle | null> {
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction(STATE_STORE, 'readonly');
    const value = await requestResult(tx.objectStore(STATE_STORE).get(ACTIVE_PROJECT_KEY));
    return isPersistedBundle(value) ? value : null;
  } finally {
    db.close();
  }
}

export async function clearWorkspaceDbForTests(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  const db = await openWorkspaceDb();
  try {
    const tx = db.transaction([PROJECTS_STORE, STATE_STORE], 'readwrite');
    tx.objectStore(PROJECTS_STORE).clear();
    tx.objectStore(STATE_STORE).clear();
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

/**
 * Loads the local-first workspace from IndexedDB and migrates existing
 * localStorage projects/active project on first run. Falls back to
 * localStorage when IndexedDB is unavailable.
 */
export async function hydrateWorkspaceFromDb(): Promise<WorkspaceDbHydration> {
  if (!isIndexedDbAvailable()) {
    return {
      available: false,
      projects: loadSavedProjects(),
      activeProject: loadPersistedProject(),
      migrated: false,
    };
  }

  try {
    let projects = await dbLoadAllProjects();
    let activeProject = await dbLoadActiveProject();
    let migrated = false;

    // Migrate legacy localStorage projects that are missing from IndexedDB, even
    // when IndexedDB already contains other projects (partial or interrupted migration).
    const legacyProjects = loadSavedProjects();
    const existingProjectIds = new Set(projects.map((project) => project.id));
    const missingLegacyProjects = legacyProjects.filter(
      (project) => !existingProjectIds.has(project.id)
    );
    if (missingLegacyProjects.length > 0) {
      await dbPutProjects(missingLegacyProjects);
      projects = [...projects, ...missingLegacyProjects].sort((a, b) =>
        b.savedAt.localeCompare(a.savedAt)
      );
      migrated = true;
    }

    if (!activeProject) {
      const legacyActive = loadPersistedProject();
      if (legacyActive) {
        await dbSaveActiveProject(legacyActive);
        activeProject = legacyActive;
        migrated = true;
      }
    }

    return { available: true, projects, activeProject, migrated };
  } catch (error) {
    console.warn('IndexedDB workspace unavailable, using localStorage fallback.', error);
    return {
      available: false,
      projects: loadSavedProjects(),
      activeProject: loadPersistedProject(),
      migrated: false,
      error: error instanceof Error ? error.message : 'IndexedDB unavailable',
    };
  }
}

export function summarizeWorkspaceStorage(bundle: {
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
}): { sheets: number; devices: number; cables: number } {
  let devices = 0;
  const cableIds = new Set<string>();
  for (const sheet of bundle.sheets) {
    devices += sheet.devices.length;
    for (const cable of sheet.cables) cableIds.add(cable.id);
  }
  return { sheets: bundle.sheets.length, devices, cables: cableIds.size };
}
