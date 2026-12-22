import React, { useState, useRef, useEffect, useMemo } from 'react';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import {
  Share2,
  Download,
  Upload,
  CheckCircle2,
  Award,
  MessageSquare,
  FileJson,
  Copy,
  Check,
  GitMerge,
  ClipboardPaste,
  RotateCcw,
  RefreshCw,
} from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  Separator,
  TextArea,
} from '@heroui/react';
import { AppCheckbox, AppModal, AppSelect, SelectOption } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';
import { isReviewReadyForApproval } from '../utils/review';
import {
  analyzeProjectMerge,
  applyProjectMerge,
  MergeResultSummary,
  parseProjectBundle,
  ProjectBundle,
  SheetMergeAction,
  SheetMergeDiff,
} from '../utils/projectMerge';

interface CollaborationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  canEdit?: boolean;
  onUpdateMetadata?: (meta: ProjectMetadata) => void;
  onImportProject: (
    sheets: CanvasSheet[],
    metadata: ProjectMetadata,
    options?: { mode: 'merge' | 'replace'; summaryText: string }
  ) => void;
  canUndoLastImport?: boolean;
  lastImportSummary?: string | null;
  onUndoLastImport?: () => void;
  onResolveAnnotation: (pinId: string) => void;
}

const EXISTING_SHEET_OPTIONS: SelectOption[] = [
  { value: 'merge-additive', label: 'Merge Both' },
  { value: 'merge-annotations-only', label: 'Comments Only' },
  { value: 'use-incoming', label: 'Replace Sheet' },
  { value: 'keep-current', label: 'Keep Mine' },
];

const NEW_SHEET_OPTIONS: SelectOption[] = [
  { value: 'add-sheet', label: 'Add Sheet' },
  { value: 'skip', label: 'Skip Sheet' },
];

function getActionHint(action: SheetMergeAction): string {
  switch (action) {
    case 'merge-additive':
      return 'Keeps your items + adds/updates teammate changes & comments';
    case 'merge-annotations-only':
      return 'Pulls review comments & statuses only; wiring stays untouched';
    case 'use-incoming':
      return 'Replaces only this sheet with the incoming version';
    case 'keep-current':
      return 'Ignores incoming changes on this sheet';
    case 'add-sheet':
      return 'Appends as a new sheet in your project';
    case 'skip':
      return 'Does not import this sheet';
  }
}

function formatDiffHighlights(diff: SheetMergeDiff): string {
  if (diff.status === 'new') {
    const parts: string[] = [];
    parts.push(`${diff.devicesAdded} device${diff.devicesAdded === 1 ? '' : 's'}`);
    parts.push(`${diff.cablesAdded} cable${diff.cablesAdded === 1 ? '' : 's'}`);
    if (diff.annotationsAdded > 0) {
      parts.push(`${diff.annotationsAdded} comment${diff.annotationsAdded === 1 ? '' : 's'}`);
    }
    return `New sheet · ${parts.join(' · ')}`;
  }

  if (diff.status === 'unchanged') {
    return 'Identical to your current sheet';
  }

  const parts: string[] = [];
  if (diff.devicesAdded > 0) parts.push(`+${diff.devicesAdded} device${diff.devicesAdded === 1 ? '' : 's'}`);
  if (diff.devicesUpdated > 0) parts.push(`${diff.devicesUpdated} updated device${diff.devicesUpdated === 1 ? '' : 's'}`);
  if (diff.cablesAdded > 0) parts.push(`+${diff.cablesAdded} cable${diff.cablesAdded === 1 ? '' : 's'}`);
  if (diff.cablesUpdated > 0) parts.push(`${diff.cablesUpdated} updated cable${diff.cablesUpdated === 1 ? '' : 's'}`);
  if (diff.symbolsAdded > 0) parts.push(`+${diff.symbolsAdded} symbol${diff.symbolsAdded === 1 ? '' : 's'}`);
  if (diff.annotationsAdded > 0) parts.push(`+${diff.annotationsAdded} review note${diff.annotationsAdded === 1 ? '' : 's'}`);
  if (diff.annotationsUpdated > 0) parts.push(`${diff.annotationsUpdated} updated note${diff.annotationsUpdated === 1 ? '' : 's'}`);
  if (diff.sheetMetaChanged) parts.push('sheet details changed');
  if (diff.devicesOnlyInCurrent > 0) {
    parts.push(`${diff.devicesOnlyInCurrent} local-only device${diff.devicesOnlyInCurrent === 1 ? '' : 's'} preserved`);
  }

  return parts.length > 0 ? parts.join(' · ') : 'Differences detected';
}

function formatMergeSummary(summary: MergeResultSummary): string {
  const parts: string[] = [];
  if (summary.sheetsAdded > 0) {
    parts.push(`${summary.sheetsAdded} new sheet${summary.sheetsAdded === 1 ? '' : 's'} added`);
  }
  if (summary.sheetsMerged > 0) {
    parts.push(`${summary.sheetsMerged} sheet${summary.sheetsMerged === 1 ? '' : 's'} merged`);
  }
  if (summary.sheetsReplaced > 0) {
    parts.push(`${summary.sheetsReplaced} sheet${summary.sheetsReplaced === 1 ? '' : 's'} replaced`);
  }
  if (summary.sheetsCommentsOnly > 0) {
    parts.push(
      `comments merged on ${summary.sheetsCommentsOnly} sheet${summary.sheetsCommentsOnly === 1 ? '' : 's'}`
    );
  }
  if (summary.devicesAdded > 0) {
    parts.push(`+${summary.devicesAdded} device${summary.devicesAdded === 1 ? '' : 's'}`);
  }
  if (summary.cablesAdded > 0) {
    parts.push(`+${summary.cablesAdded} cable${summary.cablesAdded === 1 ? '' : 's'}`);
  }
  if (summary.annotationsAdded + summary.annotationsUpdated > 0) {
    const totalNotes = summary.annotationsAdded + summary.annotationsUpdated;
    parts.push(`${totalNotes} review note${totalNotes === 1 ? '' : 's'}`);
  }
  if (summary.revisionsAdded > 0) {
    parts.push(`+${summary.revisionsAdded} revision${summary.revisionsAdded === 1 ? '' : 's'}`);
  }
  if (summary.signOffUpdated) {
    parts.push('CTS-D sign-off updated');
  }
  if (summary.titleBlockUpdated) {
    parts.push('title block updated');
  }

  return parts.length > 0 ? `Merged: ${parts.join(', ')}.` : 'Merge completed with no changes.';
}

export const CollaborationModal: React.FC<CollaborationModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  canEdit = true,
  onUpdateMetadata,
  onImportProject,
  canUndoLastImport = false,
  lastImportSummary = null,
  onUndoLastImport,
  onResolveAnnotation,
}) => {
  const [copiedJson, setCopiedJson] = useState(false);
  const [stampSigned, setStampSigned] = useState<boolean>(Boolean(metadata.signOff?.signed));
  const [engineerSignee, setEngineerSignee] = useState<string>(
    metadata.signOff?.signee || metadata.engineer || 'A. Medina, CTS-D'
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedJson, setPastedJson] = useState('');

  // Staged bundle for Merge Preview vs Full Replace
  const [stagedBundle, setStagedBundle] = useState<ProjectBundle | null>(null);
  const [stagedSourceLabel, setStagedSourceLabel] = useState<string>('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [sheetActions, setSheetActions] = useState<Record<string, SheetMergeAction>>({});
  const [mergeRevisions, setMergeRevisions] = useState(true);
  const [updateTitleBlock, setUpdateTitleBlock] = useState(false);
  const [adoptSignOff, setAdoptSignOff] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setStampSigned(Boolean(metadata.signOff?.signed));
    setEngineerSignee(metadata.signOff?.signee || metadata.engineer || 'A. Medina, CTS-D');
  }, [isOpen, metadata]);

  useEscapeDismiss(
    isOpen && Boolean(stagedBundle),
    () => {
      setStagedBundle(null);
      setStagedSourceLabel('');
    },
    ESCAPE_PRIORITY.INLINE_CANCEL + 1
  );

  useEscapeDismiss(
    isOpen && showPasteBox && !stagedBundle,
    () => {
      setShowPasteBox(false);
      setPastedJson('');
      setImportError(null);
    },
    ESCAPE_PRIORITY.INLINE_CANCEL
  );

  useEffect(() => {
    if (!isOpen) {
      setImportError(null);
      setShowPasteBox(false);
      setPastedJson('');
      setStagedBundle(null);
      setStagedSourceLabel('');
      setImportMode('merge');
    }
  }, [isOpen]);

  const mergeAnalysis = useMemo(() => {
    if (!stagedBundle) return null;
    return analyzeProjectMerge(sheets, metadata, stagedBundle.sheets, stagedBundle.metadata);
  }, [stagedBundle, sheets, metadata]);

  const stageParsedBundle = (rawContent: string, sourceLabel: string) => {
    setImportError(null);
    const parsed = parseProjectBundle(rawContent);
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }

    const analysis = analyzeProjectMerge(
      sheets,
      metadata,
      parsed.bundle.sheets,
      parsed.bundle.metadata
    );

    setStagedBundle(parsed.bundle);
    setStagedSourceLabel(sourceLabel);
    setImportMode('merge');
    setSheetActions(analysis.defaultSheetActions);
    setMergeRevisions(analysis.defaultMergeRevisions);
    setUpdateTitleBlock(analysis.defaultUpdateTitleBlock);
    setAdoptSignOff(analysis.defaultAdoptSignOff);
    setShowPasteBox(false);
    setPastedJson('');
  };

  const allAnnotations = sheets.flatMap((s) =>
    (s.annotations || []).map((a) => ({ ...a, sheetName: s.name, sheetNumber: s.sheetNumber }))
  );
  const openAnnotationsCount = allAnnotations.filter((a) => a.status === 'open').length;
  const reviewReadyForApproval = isReviewReadyForApproval(sheets);

  const persistSignOff = (signed: boolean, signee: string) => {
    if (!canEdit) return;
    if (signed && !reviewReadyForApproval) return;
    const now = new Date();
    onUpdateMetadata?.({
      ...metadata,
      signOff: {
        signed,
        signee,
        signedAt: signed
          ? metadata.signOff?.signedAt || now.toISOString().split('T')[0]
          : undefined,
        updatedAt: now.toISOString(),
      },
    });
  };

  const handleExportJson = () => {
    const bundle = {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      metadata,
      sheets,
    };
    const dataStr =
      'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(bundle, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `${metadata.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_SchemAV_Project.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleCopyJson = () => {
    const bundle = {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      metadata,
      sheets,
    };
    navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2000);
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result ?? '');
      stageParsedBundle(content, file.name);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleApplyCommentsOnlyPreset = () => {
    if (!mergeAnalysis) return;
    const next: Record<string, SheetMergeAction> = {};
    for (const diff of mergeAnalysis.sheetDiffs) {
      if (!diff.matchedCurrentSheetId) {
        next[diff.incomingSheetId] = 'skip';
      } else if (diff.annotationsAdded > 0 || diff.annotationsUpdated > 0) {
        next[diff.incomingSheetId] = 'merge-annotations-only';
      } else {
        next[diff.incomingSheetId] = 'keep-current';
      }
    }
    setSheetActions(next);
    setMergeRevisions(false);
    setUpdateTitleBlock(false);
    setAdoptSignOff(false);
  };

  const handleApplyDefaultMergePreset = () => {
    if (!mergeAnalysis) return;
    setSheetActions({ ...mergeAnalysis.defaultSheetActions });
    setMergeRevisions(mergeAnalysis.defaultMergeRevisions);
    setUpdateTitleBlock(mergeAnalysis.defaultUpdateTitleBlock);
    setAdoptSignOff(mergeAnalysis.defaultAdoptSignOff);
  };

  const selectedMergeCounts = useMemo(() => {
    if (!mergeAnalysis) {
      return { activeCount: 0, label: '' };
    }
    let addSheets = 0;
    let mergeSheets = 0;
    let replaceSheets = 0;
    let commentsSheets = 0;

    for (const diff of mergeAnalysis.sheetDiffs) {
      const act = sheetActions[diff.incomingSheetId] ?? diff.defaultAction;
      if (act === 'add-sheet') addSheets += 1;
      else if (act === 'merge-additive') mergeSheets += 1;
      else if (act === 'use-incoming') replaceSheets += 1;
      else if (act === 'merge-annotations-only') commentsSheets += 1;
    }

    const metaChanges =
      (mergeRevisions && mergeAnalysis.metadataDiff.newRevisions.length > 0 ? 1 : 0) +
      (updateTitleBlock && mergeAnalysis.metadataDiff.titleBlockFieldsChanged.length > 0 ? 1 : 0) +
      (adoptSignOff && mergeAnalysis.metadataDiff.incomingHasSignOffChange ? 1 : 0);

    const activeCount = addSheets + mergeSheets + replaceSheets + commentsSheets + metaChanges;

    const parts: string[] = [];
    if (addSheets > 0) parts.push(`${addSheets} to add`);
    if (mergeSheets > 0) parts.push(`${mergeSheets} to merge`);
    if (replaceSheets > 0) parts.push(`${replaceSheets} to replace`);
    if (commentsSheets > 0) parts.push(`${commentsSheets} comments-only`);
    if (metaChanges > 0) parts.push(`${metaChanges} metadata update${metaChanges === 1 ? '' : 's'}`);

    return {
      activeCount,
      label: parts.length > 0 ? parts.join(' · ') : 'No changes selected',
    };
  }, [mergeAnalysis, sheetActions, mergeRevisions, updateTitleBlock, adoptSignOff]);

  const handleConfirmStagedImport = () => {
    if (!stagedBundle) return;

    if (importMode === 'replace') {
      onImportProject(stagedBundle.sheets, stagedBundle.metadata, {
        mode: 'replace',
        summaryText: `Replaced project with "${stagedBundle.metadata.name}" (${stagedBundle.sheets.length} sheet${stagedBundle.sheets.length === 1 ? '' : 's'}).`,
      });
      setStagedBundle(null);
      setStagedSourceLabel('');
      return;
    }

    const merged = applyProjectMerge(sheets, metadata, stagedBundle.sheets, stagedBundle.metadata, {
      sheetActions,
      mergeRevisions,
      updateTitleBlock,
      adoptSignOff,
    });

    onImportProject(merged.sheets, merged.metadata, {
      mode: 'merge',
      summaryText: formatMergeSummary(merged.summary),
    });
    setStagedBundle(null);
    setStagedSourceLabel('');
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Project Collaboration & Engineering Sign-Off"
      subtitle="Export multi-sheet JSON bundles, merge teammate changes without overwriting, and sign off drawings"
      icon={<Share2 className="w-4 h-4 text-teal-400" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-xs text-muted">
            {sheets.length} sheet(s) · {openAnnotationsCount} open review note(s)
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Section 1: File Bundle Sharing & Smart Merge */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-2">
            <FileJson className="w-3.5 h-3.5 text-sky-400" />
            <span>Project Exchange &amp; Smart Merge (.json)</span>
          </h4>
          <p className="text-xs text-muted leading-relaxed">
            Share a single <span className="font-mono text-foreground/90">.json</span> bundle via
            Teams or OneDrive. When loading a teammate&apos;s copy, preview differences sheet by
            sheet and merge their work into yours instead of overwriting your project.
          </p>

          {lastImportSummary && !stagedBundle && (
            <Alert status="success" className="text-xs">
              <Alert.Indicator />
              <Alert.Content className="flex-1 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <Alert.Title className="text-xs">Project Updated</Alert.Title>
                    <Alert.Description className="text-xs">{lastImportSummary}</Alert.Description>
                  </div>
                  {canUndoLastImport && onUndoLastImport && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={onUndoLastImport}
                      className="h-7 px-2.5 text-[11px] gap-1 shrink-0 self-start sm:self-center"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Undo Last Import</span>
                    </Button>
                  )}
                </div>
              </Alert.Content>
            </Alert>
          )}

          {importError && (
            <Alert status="danger" className="text-xs">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title className="text-xs">Unable to Load Project Bundle</Alert.Title>
                <Alert.Description className="text-xs">{importError}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              size="sm"
              variant={stagedBundle ? 'secondary' : 'primary'}
              onPress={handleExportJson}
              className="gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Project JSON</span>
            </Button>

            <Button size="sm" variant="secondary" onPress={handleCopyJson} className="gap-1.5">
              {copiedJson ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied to Clipboard</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Project JSON</span>
                </>
              )}
            </Button>

            <Button
              size="sm"
              variant="outline"
              onPress={() => fileInputRef.current?.click()}
              className="gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-teal-400" />
              <span>Merge / Import File</span>
            </Button>

            <Button
              size="sm"
              variant={showPasteBox ? 'secondary' : 'ghost'}
              onPress={() => {
                setImportError(null);
                setShowPasteBox((prev) => !prev);
              }}
              className="gap-1.5"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-sky-400" />
              <span>Paste JSON</span>
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleFileImport}
              className="hidden"
            />
          </div>

          {/* Optional Paste JSON Box */}
          {showPasteBox && !stagedBundle && (
            <Card
              variant="secondary"
              className="bg-background/80 p-3.5 rounded-xl border border-border space-y-2.5 shadow-none"
            >
              <Label className="text-[11px] font-medium text-foreground block">
                Paste Teammate&apos;s Project JSON
              </Label>
              <TextArea
                aria-label="Paste teammate project JSON"
                value={pastedJson}
                onChange={(e) => setPastedJson(e.target.value)}
                placeholder='Paste copied JSON bundle here (starts with { "version": ... })'
                rows={4}
                className="w-full text-[11px] font-mono"
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setShowPasteBox(false);
                    setPastedJson('');
                    setImportError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() => stageParsedBundle(pastedJson, 'Pasted JSON')}
                  className="gap-1.5"
                >
                  <GitMerge className="w-3.5 h-3.5" />
                  <span>Preview Merge</span>
                </Button>
              </div>
            </Card>
          )}

          {/* Staged Merge Preview Panel */}
          {stagedBundle && mergeAnalysis && (
            <Card
              variant="secondary"
              className="bg-background/90 p-4 rounded-xl border border-sky-500/40 space-y-4 shadow-none"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <GitMerge className="w-4 h-4 text-teal-400 shrink-0" />
                    <span className="text-xs font-semibold text-foreground truncate">
                      Incoming: {stagedBundle.metadata.name}
                    </span>
                    {stagedBundle.metadata.revision && (
                      <Chip size="sm" variant="soft" className="text-[10px] font-mono h-5 px-1.5">
                        {stagedBundle.metadata.revision}
                      </Chip>
                    )}
                  </div>
                  <p className="text-[11px] text-muted mt-0.5">
                    Source: <span className="font-mono">{stagedSourceLabel}</span> ·{' '}
                    {stagedBundle.sheets.length} sheet
                    {stagedBundle.sheets.length === 1 ? '' : 's'}
                    {stagedBundle.exportedAt
                      ? ` · Exported ${stagedBundle.exportedAt.split('T')[0]}`
                      : ''}
                  </p>
                </div>

                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    setStagedBundle(null);
                    setStagedSourceLabel('');
                  }}
                  className="h-7 px-2 text-xs"
                >
                  Discard
                </Button>
              </div>

              {/* Mode Selector: Merge (default) vs Replace Entire Project */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={importMode === 'merge'}
                  onClick={() => setImportMode('merge')}
                  className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                    importMode === 'merge'
                      ? 'border-teal-500/70 bg-teal-950/25 text-foreground'
                      : 'border-border bg-surface/50 text-muted hover:text-foreground hover:border-muted'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <GitMerge className="w-3.5 h-3.5 text-teal-400" />
                    <span>Merge Into Current Project</span>
                  </div>
                  <p className="text-[10px] text-muted mt-0.5 leading-snug">
                    Keep your sheets &amp; devices while pulling in teammate changes sheet by sheet.
                  </p>
                </button>

                <button
                  type="button"
                  aria-pressed={importMode === 'replace'}
                  onClick={() => setImportMode('replace')}
                  className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                    importMode === 'replace'
                      ? 'border-amber-500/70 bg-amber-950/25 text-foreground'
                      : 'border-border bg-surface/50 text-muted hover:text-foreground hover:border-muted'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                    <span>Replace Entire Project</span>
                  </div>
                  <p className="text-[10px] text-muted mt-0.5 leading-snug">
                    Overwrite all {sheets.length} current sheet{sheets.length === 1 ? '' : 's'} with
                    the incoming file.
                  </p>
                </button>
              </div>

              {importMode === 'replace' ? (
                <Alert status="warning" className="text-xs">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title className="text-xs">Full Project Replacement</Alert.Title>
                    <Alert.Description className="text-xs">
                      This will replace all {sheets.length} sheet{sheets.length === 1 ? '' : 's'}{' '}
                      and metadata in your workspace with &ldquo;{stagedBundle.metadata.name}&rdquo;
                      ({stagedBundle.sheets.length} sheet
                      {stagedBundle.sheets.length === 1 ? '' : 's'}). You can use Undo Last Import
                      immediately afterward if needed.
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : (
                <div className="space-y-3">
                  {/* Sheet-by-Sheet Review Header & Presets */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Sheet-by-Sheet Merge Plan ({mergeAnalysis.sheetDiffs.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={handleApplyDefaultMergePreset}
                        className="h-6 px-2 text-[11px]"
                      >
                        Merge All Changes
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onPress={handleApplyCommentsOnlyPreset}
                        className="h-6 px-2 text-[11px]"
                      >
                        Comments Only
                      </Button>
                    </div>
                  </div>

                  {!mergeAnalysis.hasAnyChanges && (
                    <Alert status="accent" className="text-xs">
                      <Alert.Indicator />
                      <Alert.Content>
                        <Alert.Title className="text-xs">Already Up to Date</Alert.Title>
                        <Alert.Description className="text-xs">
                          No differences were found between this bundle and your current project.
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  )}

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {mergeAnalysis.sheetDiffs.map((diff) => {
                      const currentAction =
                        sheetActions[diff.incomingSheetId] ?? diff.defaultAction;
                      const options = diff.matchedCurrentSheetId
                        ? EXISTING_SHEET_OPTIONS
                        : NEW_SHEET_OPTIONS;

                      return (
                        <div
                          key={diff.incomingSheetId}
                          className="p-2.5 rounded-lg border border-border bg-surface/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {diff.incomingSheetNumber && (
                                <span className="text-[10px] font-mono text-sky-400 font-semibold">
                                  {diff.incomingSheetNumber}
                                </span>
                              )}
                              <span className="text-xs font-medium text-foreground truncate">
                                {diff.incomingSheetName}
                              </span>
                              <Chip
                                size="sm"
                                variant="soft"
                                color={
                                  diff.status === 'new'
                                    ? 'accent'
                                    : diff.status === 'modified'
                                    ? 'warning'
                                    : 'default'
                                }
                                className="text-[10px] font-mono uppercase h-5 px-1.5"
                              >
                                {diff.status === 'new'
                                  ? 'New Sheet'
                                  : diff.status === 'modified'
                                  ? 'Modified'
                                  : 'Unchanged'}
                              </Chip>
                            </div>
                            <p className="text-[11px] text-muted mt-0.5">
                              {formatDiffHighlights(diff)}
                            </p>
                            <p className="text-[10px] text-muted/80 mt-0.5">
                              {getActionHint(currentAction)}
                            </p>
                          </div>

                          <div className="w-full sm:w-40 shrink-0">
                            <AppSelect
                              ariaLabel={`Merge action for ${diff.incomingSheetNumber || diff.incomingSheetName}`}
                              value={currentAction}
                              onChange={(val) =>
                                setSheetActions((prev) => ({
                                  ...prev,
                                  [diff.incomingSheetId]: val as SheetMergeAction,
                                }))
                              }
                              options={options}
                              size="sm"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Metadata & Revision Merge Checkboxes */}
                  {(mergeAnalysis.metadataDiff.newRevisions.length > 0 ||
                    mergeAnalysis.metadataDiff.incomingHasSignOffChange ||
                    mergeAnalysis.metadataDiff.titleBlockFieldsChanged.length > 0) && (
                    <div className="pt-2 border-t border-border/70 space-y-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted block">
                        Metadata &amp; Sign-Off Options
                      </span>
                      <div className="space-y-2">
                        {mergeAnalysis.metadataDiff.newRevisions.length > 0 && (
                          <AppCheckbox
                            isSelected={mergeRevisions}
                            onChange={setMergeRevisions}
                            label={`Append ${mergeAnalysis.metadataDiff.newRevisions.length} new revision log ${
                              mergeAnalysis.metadataDiff.newRevisions.length === 1
                                ? 'entry'
                                : 'entries'
                            }`}
                            description={mergeAnalysis.metadataDiff.newRevisions
                              .map((r) => `Rev ${r.rev}: ${r.description}`)
                              .join(' · ')}
                          />
                        )}
                        {mergeAnalysis.metadataDiff.incomingHasSignOffChange && (
                          <AppCheckbox
                            isSelected={adoptSignOff}
                            onChange={setAdoptSignOff}
                            label={
                              mergeAnalysis.metadataDiff.incomingSignOffSigned
                                ? `Adopt CTS-D sign-off stamp (${mergeAnalysis.metadataDiff.incomingSignOffSignee})`
                                : 'Clear CTS-D sign-off stamp to match incoming file'
                            }
                          />
                        )}
                        {mergeAnalysis.metadataDiff.titleBlockFieldsChanged.length > 0 && (
                          <AppCheckbox
                            isSelected={updateTitleBlock}
                            onChange={setUpdateTitleBlock}
                            label="Overwrite title block fields with incoming values"
                            description={`Changed: ${mergeAnalysis.metadataDiff.titleBlockFieldsChanged.join(', ')}`}
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Confirm / Cancel Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/70">
                <span className="text-[11px] text-muted font-mono">
                  {importMode === 'replace'
                    ? `Will replace ${sheets.length} sheet(s) with ${stagedBundle.sheets.length} sheet(s)`
                    : selectedMergeCounts.label}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      setStagedBundle(null);
                      setStagedSourceLabel('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant={importMode === 'replace' ? 'danger' : 'primary'}
                    isDisabled={importMode === 'merge' && selectedMergeCounts.activeCount === 0}
                    onPress={handleConfirmStagedImport}
                    className="gap-1.5"
                  >
                    {importMode === 'replace' ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Replace Entire Project</span>
                      </>
                    ) : (
                      <>
                        <GitMerge className="w-3.5 h-3.5" />
                        <span>Apply Merge</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>

        <Separator />

        {/* Section 2: Certified Engineering Sign-off Stamp */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-2">
            <Award className="w-3.5 h-3.5 text-amber-400" />
            <span>Certified Engineering Submittal Stamp</span>
          </h4>

          <Card
            variant="secondary"
            className="bg-background/80 p-4 rounded-xl border border-border flex-col md:flex-row items-center justify-between gap-4 shadow-none"
          >
            <div className="space-y-2 flex-1 min-w-0">
              <span className="text-xs font-semibold text-foreground block">
                AVIXA CTS-D Professional Review Status
              </span>
              <p className="text-[11px] text-muted leading-relaxed">
                Digitally seal this wiring schematic and signal flow diagram for client submittal,
                conduit raceway verification, and field installation.
              </p>
              {!stampSigned && openAnnotationsCount > 0 && (
                <p className="text-[11px] text-amber-300">
                  Resolve {openAnnotationsCount} open review item{openAnnotationsCount === 1 ? '' : 's'} before sealing this design.
                </p>
              )}
              {!canEdit && (
                <p className="text-[11px] text-amber-300">
                  Viewer mode is read-only. Switch to Editor or Owner to seal this design.
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <Label className="text-[11px] text-muted shrink-0">Signee:</Label>
                <Input
                  type="text"
                  value={engineerSignee}
                  readOnly={!canEdit}
                  onChange={(e) => {
                    if (!canEdit) return;
                    const next = e.target.value;
                    setEngineerSignee(next);
                    persistSignOff(stampSigned, next);
                  }}
                  className="h-7 px-2.5 text-xs max-w-xs"
                />
              </div>
            </div>

            <span
              title={
                !canEdit
                  ? 'Viewer mode is read-only. Open Team Workspace to switch role.'
                  : !stampSigned && openAnnotationsCount > 0
                  ? `Resolve ${openAnnotationsCount} open review item${openAnnotationsCount === 1 ? '' : 's'} before sealing this design.`
                  : undefined
              }
              className="shrink-0 w-52"
            >
              <Button
                variant="ghost"
                isDisabled={!canEdit || (!stampSigned && !reviewReadyForApproval)}
                onPress={() => {
                  if (!canEdit || (!stampSigned && !reviewReadyForApproval)) return;
                  const nextSigned = !stampSigned;
                  setStampSigned(nextSigned);
                  persistSignOff(nextSigned, engineerSignee);
                }}
                className={`h-auto py-3 px-4 rounded-xl border-2 border-dashed flex flex-col items-center justify-center text-center transition-all w-full ${
                  stampSigned
                    ? 'border-emerald-500 bg-emerald-950/25 text-emerald-400 hover:bg-emerald-950/35'
                    : 'border-border hover:border-muted bg-surface text-muted'
                } ${!canEdit || (!stampSigned && !reviewReadyForApproval) ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <Award
                  className={`w-6 h-6 mb-1 ${stampSigned ? 'text-emerald-400' : 'text-muted'}`}
                />
                <span className="text-xs font-bold uppercase tracking-wider">
                  {stampSigned ? 'APPROVED FOR INSTALL' : 'CLICK TO SEAL'}
                </span>
                <span className="text-[9px] font-mono mt-0.5 opacity-85">
                  {stampSigned
                    ? `${engineerSignee} · ${metadata.signOff?.signedAt || metadata.date}`
                    : 'AVIXA / CTS-D Standard'}
                </span>
              </Button>
            </span>
          </Card>
        </div>

        <Separator />

        {/* Section 3: Review Annotations List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-2">
              <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
              <span>Design Review Comments ({allAnnotations.length})</span>
            </h4>
          </div>

          {allAnnotations.length === 0 ? (
            <p className="text-xs text-muted italic">
              No review comments placed on the schematic canvas yet. Use the Note (C) tool in the
              toolbar to add markup pins.
            </p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {allAnnotations.map((pin) => (
                <Card
                  key={pin.id}
                  variant="secondary"
                  className="bg-background/80 p-3 rounded-lg border border-border flex-row items-center justify-between gap-3 text-xs shadow-none"
                >
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-2 mb-0.5">
                      <span className="font-semibold text-foreground">{pin.author}</span>
                      <Chip size="sm" variant="soft" className="text-[10px] font-mono h-5 px-1.5">
                        {pin.sheetNumber} - {pin.sheetName}
                      </Chip>
                      <Chip
                        size="sm"
                        variant="soft"
                        color={
                          pin.status === 'open'
                            ? 'warning'
                            : pin.status === 'approved'
                            ? 'accent'
                            : 'success'
                        }
                        className="text-[10px] font-mono uppercase h-5 px-1.5"
                      >
                        {pin.status}
                      </Chip>
                      <span className="text-[10px] text-muted font-mono">{pin.createdAt}</span>
                    </div>
                    <p className="text-[11px] text-foreground/85">{pin.comment}</p>
                  </div>

                  {pin.status === 'open' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={!canEdit}
                      onPress={() => onResolveAnnotation(pin.id)}
                      className={`h-7 px-2.5 text-[11px] hover:bg-emerald-600 hover:text-white gap-1 shrink-0 ${!canEdit ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Resolve</span>
                    </Button>
                  ) : (
                    <Chip
                      size="sm"
                      variant="soft"
                      color="success"
                      className="h-7 px-2.5 text-[11px] gap-1 shrink-0 capitalize"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{pin.status}</span>
                    </Chip>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
};
