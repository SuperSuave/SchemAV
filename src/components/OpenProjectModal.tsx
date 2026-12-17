import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Upload,
  Search,
  Trash2,
  Copy,
  Download,
  Save,
  Clock,
  Layers,
  Cpu,
  Cable,
  FilePlus2,
  X,
} from 'lucide-react';
import { Alert, Button, Card, Chip, Input } from '@heroui/react';
import { AppCheckbox, AppModal } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';
import { ProjectMetadata } from '../types/cad';
import {
  downloadProjectJsonFile,
  formatSavedTimestamp,
  parseOpenedProjectFile,
  ProjectStatePayload,
  SavedProjectRecord,
  summarizeSavedProject,
} from '../utils/projectLibrary';

interface OpenProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedProjects: SavedProjectRecord[];
  currentMetadata: ProjectMetadata;
  hasUnsavedChanges: boolean;
  onOpenSavedProject: (
    record: SavedProjectRecord,
    options: { saveCurrentFirst: boolean }
  ) => void;
  onOpenFromFile: (
    payload: ProjectStatePayload,
    options: { saveCurrentFirst: boolean; saveOpenedToLibrary: boolean }
  ) => void;
  onSaveCurrentProject: () => void;
  onDuplicateSavedProject: (projectId: string) => void;
  onDeleteSavedProject: (projectId: string) => void;
  onRequestNewProject: () => void;
}

export const OpenProjectModal: React.FC<OpenProjectModalProps> = ({
  isOpen,
  onClose,
  savedProjects,
  currentMetadata,
  hasUnsavedChanges,
  onOpenSavedProject,
  onOpenFromFile,
  onSaveCurrentProject,
  onDuplicateSavedProject,
  onDeleteSavedProject,
  onRequestNewProject,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [saveCurrentFirst, setSaveCurrentFirst] = useState(true);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setSaveCurrentFirst(true);
      setPendingDeleteId(null);
      setFileError(null);
    }
  }, [isOpen]);

  useEscapeDismiss(
    isOpen && pendingDeleteId !== null,
    () => setPendingDeleteId(null),
    ESCAPE_PRIORITY.INLINE_CANCEL
  );

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedProjects;
    return savedProjects.filter((proj) => {
      return (
        proj.metadata.name.toLowerCase().includes(q) ||
        (proj.metadata.client || '').toLowerCase().includes(q) ||
        (proj.metadata.location || '').toLowerCase().includes(q) ||
        (proj.metadata.revision || '').toLowerCase().includes(q)
      );
    });
  }, [savedProjects, searchQuery]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result ?? '');
      const parsed = parseOpenedProjectFile(content);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      if (!parsed.ok) {
        setFileError(parsed.error);
        return;
      }

      onOpenFromFile(
        {
          metadata: parsed.metadata,
          sheets: parsed.sheets,
          activeSheetId: parsed.activeSheetId,
        },
        {
          saveCurrentFirst: hasUnsavedChanges && saveCurrentFirst,
          saveOpenedToLibrary: true,
        }
      );
      onClose();
    };
    reader.onerror = () => {
      setFileError('Could not read the selected file. Try choosing a valid .schemav.json file.');
    };
    reader.readAsText(file);
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Open Project"
      subtitle="Switch between saved projects in your browser library or open a .schemav.json file from disk"
      icon={<FolderOpen className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-xs text-muted font-mono tabular-nums">
            {savedProjects.length} saved {savedProjects.length === 1 ? 'project' : 'projects'}
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onPress={() => {
                onClose();
                onRequestNewProject();
              }}
              className="gap-1.5"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-sky-400" />
              <span>New Project</span>
            </Button>
            <Button size="sm" variant="secondary" onPress={onClose}>
              Close
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        {/* Top Action Row: Search + Open From Disk */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              fullWidth
              aria-label="Search saved projects"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved projects by name, client, or location..."
              className="h-9 pl-8 pr-8 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear project search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <Button
            size="sm"
            variant="secondary"
            onPress={() => fileInputRef.current?.click()}
            className="h-9 px-3 gap-1.5 shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-sky-400" />
            <span>Open File (.json)</span>
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.schemav.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {/* Unsaved Work Protection */}
        {hasUnsavedChanges && (
          <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10">
            <AppCheckbox
              isSelected={saveCurrentFirst}
              onChange={setSaveCurrentFirst}
              label={`Save "${currentMetadata.name}" before opening another project`}
              description="Prevents losing recent changes to your active workspace."
            />
          </div>
        )}

        {/* File Import Error */}
        {fileError && (
          <Alert status="danger" className="text-xs">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title className="text-xs">Unable to Open Project File</Alert.Title>
              <Alert.Description className="text-xs">{fileError}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}

        {/* Saved Projects List or Empty State */}
        {savedProjects.length === 0 ? (
          <Card
            variant="secondary"
            className="bg-background/70 border border-dashed border-border rounded-xl p-8 text-center space-y-3 shadow-none"
          >
            <div className="w-10 h-10 rounded-xl bg-surface border border-border mx-auto flex items-center justify-center text-sky-400">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">No Saved Projects Yet</h3>
              <p className="text-xs text-muted max-w-md mx-auto leading-relaxed">
                Save your current workspace to keep multiple projects in your local library, or
                open an existing <span className="font-mono text-foreground/90">.schemav.json</span>{' '}
                file from your computer.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Button
                size="sm"
                variant="primary"
                onPress={onSaveCurrentProject}
                className="gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Current Project Now</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onPress={() => fileInputRef.current?.click()}
                className="gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Open File (.json)</span>
              </Button>
            </div>
          </Card>
        ) : filteredProjects.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-xl bg-background/60 border border-border space-y-2">
            <p className="text-xs font-semibold text-foreground">No matching saved projects</p>
            <p className="text-[11px] text-muted">
              No saved projects match &ldquo;{searchQuery}&rdquo;.
            </p>
            <Button size="sm" variant="ghost" onPress={() => setSearchQuery('')}>
              Clear Search
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-0.5">
            {filteredProjects.map((record) => {
              const isCurrent = record.id === currentMetadata.id;
              const stats = summarizeSavedProject(record);
              const isConfirmingDelete = pendingDeleteId === record.id;

              return (
                <Card
                  key={record.id}
                  variant="secondary"
                  className={`bg-background/80 rounded-xl border p-3.5 shadow-none transition-colors ${
                    isCurrent
                      ? 'border-sky-500/60 bg-sky-500/5'
                      : 'border-border hover:border-muted'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-foreground truncate">
                          {record.metadata.name}
                        </span>
                        {record.metadata.revision && (
                          <Chip
                            size="sm"
                            variant="soft"
                            className="text-[10px] font-mono h-5 px-1.5"
                          >
                            {record.metadata.revision}
                          </Chip>
                        )}
                        {isCurrent && (
                          <Chip
                            size="sm"
                            color="accent"
                            variant="soft"
                            className="text-[10px] font-medium h-5 px-1.5"
                          >
                            Current
                          </Chip>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
                        {record.metadata.client && (
                          <span className="truncate max-w-[200px]">{record.metadata.client}</span>
                        )}
                        {record.metadata.client && record.metadata.location && (
                          <span aria-hidden="true">·</span>
                        )}
                        {record.metadata.location && (
                          <span className="truncate max-w-[180px]">{record.metadata.location}</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-muted pt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3 h-3 text-sky-400/80 shrink-0" />
                          {stats.sheetCount} {stats.sheetCount === 1 ? 'sheet' : 'sheets'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Cpu className="w-3 h-3 text-sky-400/80 shrink-0" />
                          {stats.deviceCount} {stats.deviceCount === 1 ? 'device' : 'devices'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Cable className="w-3 h-3 text-sky-400/80 shrink-0" />
                          {stats.cableCount} {stats.cableCount === 1 ? 'cable' : 'cables'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-muted/85">
                          <Clock className="w-3 h-3 shrink-0" />
                          Saved {formatSavedTimestamp(record.savedAt)}
                        </span>
                      </div>
                    </div>

                    {/* Row Actions */}
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-rose-300 mr-1">Delete?</span>
                        <Button
                          size="sm"
                          variant="danger"
                          aria-label={`Confirm delete "${record.metadata.name}"`}
                          onPress={() => {
                            onDeleteSavedProject(record.id);
                            setPendingDeleteId(null);
                          }}
                          className="h-7 px-2.5 text-xs"
                        >
                          Delete
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Cancel delete "${record.metadata.name}"`}
                          onPress={() => setPendingDeleteId(null)}
                          className="h-7 px-2 text-xs"
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant={isCurrent ? 'secondary' : 'primary'}
                          aria-label={`Open "${record.metadata.name}"`}
                          onPress={() => {
                            onOpenSavedProject(record, {
                              saveCurrentFirst:
                                !isCurrent && hasUnsavedChanges && saveCurrentFirst,
                            });
                            onClose();
                          }}
                          className="h-8 px-3 text-xs gap-1.5"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                          <span>{isCurrent ? 'Reload Saved' : 'Open'}</span>
                        </Button>

                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          aria-label={`Download "${record.metadata.name}" JSON file`}
                          onPress={() =>
                            downloadProjectJsonFile(
                              record.metadata,
                              record.sheets,
                              record.activeSheetId
                            )
                          }
                          className="h-8 w-8 min-w-8 text-muted hover:text-foreground"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </Button>

                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          aria-label={`Duplicate "${record.metadata.name}"`}
                          onPress={() => onDuplicateSavedProject(record.id)}
                          className="h-8 w-8 min-w-8 text-muted hover:text-foreground"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>

                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete "${record.metadata.name}"`}
                          onPress={() => setPendingDeleteId(record.id)}
                          className="h-8 w-8 min-w-8 text-muted hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </AppModal>
  );
};
