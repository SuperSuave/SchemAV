import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  MAX_NAMED_CHECKPOINTS,
  MAX_UNDO_STEPS,
  NamedCheckpoint,
  ProjectSnapshot,
  addCheckpointToList,
  cloneProjectSnapshot,
  createNamedCheckpoint,
  loadCheckpointsForProject,
  persistCheckpointsForProject,
  removeCheckpointFromList,
} from '../utils/projectHistory';

interface UseProjectHistoryParams {
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
  applySnapshot: (snapshot: ProjectSnapshot) => void;
}

export interface SaveCheckpointOutcome {
  ok: boolean;
  error?: string;
}

interface UseProjectHistoryResult {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => boolean;
  redo: () => boolean;
  resetHistory: (nextSnapshot?: ProjectSnapshot) => void;
  checkpoints: NamedCheckpoint[];
  saveCheckpoint: (name: string, note?: string) => SaveCheckpointOutcome;
  restoreCheckpoint: (checkpointId: string) => boolean;
  deleteCheckpoint: (checkpointId: string) => boolean;
}

const COMMIT_DELAY_MS = 180;

/**
 * Snapshot-based undo/redo for project metadata and sheets, plus named checkpoints
 * persisted per project. Rapid consecutive changes (e.g. drags) collapse into one step.
 */
export function useProjectHistory({
  metadata,
  sheets,
  activeSheetId,
  applySnapshot,
}: UseProjectHistoryParams): UseProjectHistoryResult {
  const pastRef = useRef<ProjectSnapshot[]>([]);
  const futureRef = useRef<ProjectSnapshot[]>([]);
  const committedRef = useRef<ProjectSnapshot>({ metadata, sheets, activeSheetId });
  const currentRef = useRef<ProjectSnapshot>({ metadata, sheets, activeSheetId });
  currentRef.current = { metadata, sheets, activeSheetId };

  const pendingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const applyingRef = useRef(false);

  const [pendingCommit, setPendingCommit] = useState(false);
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });

  const checkpointsRef = useRef<NamedCheckpoint[]>(loadCheckpointsForProject(metadata.id));
  const [checkpoints, setCheckpoints] = useState<NamedCheckpoint[]>(checkpointsRef.current);
  const checkpointsProjectIdRef = useRef(metadata.id);

  const syncCounts = useCallback(() => {
    setHistoryCounts({ past: pastRef.current.length, future: futureRef.current.length });
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commitPending = useCallback(() => {
    clearTimer();
    if (!pendingRef.current) return;
    pendingRef.current = false;
    setPendingCommit(false);
    const prev = committedRef.current;
    const cur = currentRef.current;
    if (prev.metadata === cur.metadata && prev.sheets === cur.sheets) return;
    pastRef.current = [...pastRef.current, prev].slice(-MAX_UNDO_STEPS);
    futureRef.current = [];
    committedRef.current = cur;
    syncCounts();
  }, [clearTimer, syncCounts]);

  // Record every stable project edit as one undo step.
  useEffect(() => {
    if (applyingRef.current) {
      applyingRef.current = false;
      pendingRef.current = false;
      setPendingCommit(false);
      committedRef.current = { metadata, sheets, activeSheetId };
      return;
    }
    if (metadata === committedRef.current.metadata && sheets === committedRef.current.sheets) {
      return;
    }
    pendingRef.current = true;
    setPendingCommit(true);
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      commitPending();
    }, COMMIT_DELAY_MS);
  }, [metadata, sheets, activeSheetId, clearTimer, commitPending]);

  useEffect(() => {
    return () => clearTimer();
  }, [clearTimer]);

  // Switch the visible checkpoint list when another saved project is loaded.
  useEffect(() => {
    if (checkpointsProjectIdRef.current === metadata.id) return;
    checkpointsProjectIdRef.current = metadata.id;
    const loaded = loadCheckpointsForProject(metadata.id);
    checkpointsRef.current = loaded;
    setCheckpoints(loaded);
  }, [metadata.id]);

  const undo = useCallback(() => {
    commitPending();
    const previous = pastRef.current[pastRef.current.length - 1];
    if (!previous) return false;
    const current = committedRef.current;
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [current, ...futureRef.current].slice(0, MAX_UNDO_STEPS);
    committedRef.current = previous;
    applyingRef.current = true;
    pendingRef.current = false;
    setPendingCommit(false);
    clearTimer();
    applySnapshot(previous);
    syncCounts();
    return true;
  }, [applySnapshot, clearTimer, commitPending, syncCounts]);

  const redo = useCallback(() => {
    commitPending();
    const next = futureRef.current[0];
    if (!next) return false;
    const current = committedRef.current;
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current, current].slice(-MAX_UNDO_STEPS);
    committedRef.current = next;
    applyingRef.current = true;
    pendingRef.current = false;
    setPendingCommit(false);
    clearTimer();
    applySnapshot(next);
    syncCounts();
    return true;
  }, [applySnapshot, clearTimer, commitPending, syncCounts]);

  const resetHistory = useCallback(
    (nextSnapshot?: ProjectSnapshot) => {
      clearTimer();
      pendingRef.current = false;
      setPendingCommit(false);
      pastRef.current = [];
      futureRef.current = [];
      applyingRef.current = true;
      if (nextSnapshot) committedRef.current = nextSnapshot;
      syncCounts();
    },
    [clearTimer, syncCounts]
  );

  const saveCheckpoint = useCallback(
    (name: string, note?: string): SaveCheckpointOutcome => {
      commitPending();
      const result = createNamedCheckpoint(currentRef.current, name, note);
      if (!result.ok) return { ok: false, error: result.error };
      const next = addCheckpointToList(checkpointsRef.current, result.checkpoint);
      const persisted = persistCheckpointsForProject(
        checkpointsProjectIdRef.current,
        next.slice(0, MAX_NAMED_CHECKPOINTS)
      );
      if (!persisted) {
        return {
          ok: false,
          error: 'Could not save the checkpoint. Browser storage may be full. Delete old checkpoints and try again.',
        };
      }
      checkpointsRef.current = next;
      setCheckpoints(next);
      return { ok: true };
    },
    [commitPending]
  );

  const restoreCheckpoint = useCallback(
    (checkpointId: string): boolean => {
      const checkpoint = checkpointsRef.current.find((c) => c.id === checkpointId);
      if (!checkpoint) return false;
      commitPending();
      const current = committedRef.current;
      if (current.metadata !== checkpoint.metadata || current.sheets !== checkpoint.sheets) {
        pastRef.current = [...pastRef.current, current].slice(-MAX_UNDO_STEPS);
      }
      futureRef.current = [];
      const restoredSnapshot: ProjectSnapshot = {
        metadata: checkpoint.metadata,
        sheets: checkpoint.sheets,
        activeSheetId: checkpoint.activeSheetId,
      };
      committedRef.current = restoredSnapshot;
      applyingRef.current = true;
      pendingRef.current = false;
      setPendingCommit(false);
      clearTimer();
      applySnapshot(cloneProjectSnapshot(restoredSnapshot));
      syncCounts();
      return true;
    },
    [applySnapshot, clearTimer, commitPending, syncCounts]
  );

  const deleteCheckpoint = useCallback((checkpointId: string): boolean => {
    const next = removeCheckpointFromList(checkpointsRef.current, checkpointId);
    if (next.length === checkpointsRef.current.length) return false;
    const persisted = persistCheckpointsForProject(checkpointsProjectIdRef.current, next);
    checkpointsRef.current = next;
    setCheckpoints(next);
    return persisted;
  }, []);

  return {
    canUndo: historyCounts.past > 0 || pendingCommit,
    canRedo: historyCounts.future > 0 && !pendingCommit,
    undo,
    redo,
    resetHistory,
    checkpoints,
    saveCheckpoint,
    restoreCheckpoint,
    deleteCheckpoint,
  };
}
