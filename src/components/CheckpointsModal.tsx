import React, { useEffect, useState } from 'react';
import { Bookmark, GitCompareArrows, History, RotateCcw, Save, Trash2 } from 'lucide-react';
import { Button, Chip, Input, Label, TextArea } from '@heroui/react';
import {
  NamedCheckpoint,
  formatCheckpointTimestamp,
  summarizeCheckpoint,
} from '../utils/projectHistory';
import { AppModal } from './ui/HeroHelpers';
import { SaveCheckpointOutcome } from '../hooks/useProjectHistory';

interface CheckpointsModalProps {
  isOpen: boolean;
  onClose: () => void;
  checkpoints: NamedCheckpoint[];
  currentSheetCount: number;
  currentDeviceCount: number;
  currentCableCount: number;
  onSaveCheckpoint: (name: string, note?: string) => SaveCheckpointOutcome;
  onCompareCheckpoint: (checkpointId: string) => void;
  onRestoreCheckpoint: (checkpointId: string) => void;
  onDeleteCheckpoint: (checkpointId: string) => void;
}

export const CheckpointsModal: React.FC<CheckpointsModalProps> = ({
  isOpen,
  onClose,
  checkpoints,
  currentSheetCount,
  currentDeviceCount,
  currentCableCount,
  onSaveCheckpoint,
  onCompareCheckpoint,
  onRestoreCheckpoint,
  onDeleteCheckpoint,
}) => {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setSavedNotice(null);
    }
  }, [isOpen]);

  const handleSave = () => {
    setError(null);
    setSavedNotice(null);
    const result = onSaveCheckpoint(name, note);
    if (!result.ok) {
      setError(result.error || 'Could not save the checkpoint.');
      return;
    }
    setSavedNotice(`Saved checkpoint "${name.trim()}".`);
    setName('');
    setNote('');
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Named Checkpoints"
      subtitle="Save a named project state, compare changes side by side, and restore it later. Undo (Ctrl+Z) also works for edits and restores."
      icon={<Bookmark className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-[11px] text-muted flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 shrink-0" />
            Up to 20 named checkpoints are kept for this project.
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-xs">
        <section className="p-4 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-xs font-semibold text-foreground">Save Current State</h3>
              <p className="text-[11px] text-muted mt-0.5">
                Current project: {currentSheetCount} sheet{currentSheetCount === 1 ? '' : 's'} ·{' '}
                {currentDeviceCount} device{currentDeviceCount === 1 ? '' : 's'} ·{' '}
                {currentCableCount} cable{currentCableCount === 1 ? '' : 's'}
              </p>
            </div>
            <Chip size="sm" variant="soft" className="font-mono text-[10px]">
              {checkpoints.length} saved
            </Chip>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr] gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Checkpoint Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Design review draft"
                aria-label="Checkpoint name"
                maxLength={80}
                className="w-full"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Note (optional)</Label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What is included or why you saved it"
                aria-label="Checkpoint note"
                maxLength={240}
                className="w-full"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-[11px] text-rose-400">
              {error}
            </p>
          )}
          {savedNotice && (
            <p role="status" className="text-[11px] text-emerald-400">
              {savedNotice}
            </p>
          )}

          <div className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              onPress={handleSave}
              isDisabled={!name.trim()}
              className="gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              Save Checkpoint
            </Button>
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-foreground">Saved Checkpoints</h3>
            <span className="text-[10px] text-muted font-mono">Newest first</span>
          </div>

          {checkpoints.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-border text-center text-muted space-y-1">
              <Bookmark className="w-5 h-5 mx-auto opacity-60" />
              <p className="text-xs">No named checkpoints yet.</p>
              <p className="text-[11px]">
                Save one before a large layout change, BOM update, or revision handoff.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {checkpoints.map((checkpoint) => {
                const summary = summarizeCheckpoint(checkpoint);
                return (
                  <li
                    key={checkpoint.id}
                    className="p-3 rounded-lg border border-border bg-surface-secondary/50 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="font-semibold text-foreground truncate">{checkpoint.name}</div>
                      {checkpoint.note && (
                        <div className="text-[11px] text-muted break-words">{checkpoint.note}</div>
                      )}
                      <div className="text-[10px] text-muted font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{formatCheckpointTimestamp(checkpoint.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {summary.sheetCount} sheet{summary.sheetCount === 1 ? '' : 's'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {summary.deviceCount} device{summary.deviceCount === 1 ? '' : 's'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {summary.cableCount} cable{summary.cableCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => onCompareCheckpoint(checkpoint.id)}
                        aria-label={`Compare checkpoint ${checkpoint.name}`}
                        className="h-7 px-2 text-[11px] gap-1.5"
                      >
                        <GitCompareArrows className="w-3 h-3" />
                        Compare
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => onRestoreCheckpoint(checkpoint.id)}
                        aria-label={`Restore checkpoint ${checkpoint.name}`}
                        className="h-7 px-2 text-[11px] gap-1.5"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Restore
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={() => onDeleteCheckpoint(checkpoint.id)}
                        aria-label={`Delete checkpoint ${checkpoint.name}`}
                        className="h-7 px-2 text-[11px] text-muted hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </AppModal>
  );
};
