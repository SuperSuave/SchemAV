import React, { useEffect, useState } from 'react';
import { Save, Download, Check, FileJson } from 'lucide-react';
import { Alert, Button, Card, Input, Label, Separator } from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import { buildProjectFilename, downloadProjectJsonFile } from '../utils/projectLibrary';

interface SaveProjectAsModalProps {
  isOpen: boolean;
  onClose: () => void;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onSaveAsCopy: (newName: string, newRevision: string) => void;
}

export const SaveProjectAsModal: React.FC<SaveProjectAsModalProps> = ({
  isOpen,
  onClose,
  metadata,
  sheets,
  activeSheetId,
  onSaveAsCopy,
}) => {
  const [projectName, setProjectName] = useState(metadata.name);
  const [revision, setRevision] = useState(metadata.revision || 'Rev A');
  const [error, setError] = useState<string | null>(null);
  const [downloadedFile, setDownloadedFile] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setProjectName(`${metadata.name} Copy`);
      setRevision(metadata.revision || 'Rev A');
      setError(null);
      setDownloadedFile(false);
    }
  }, [isOpen, metadata.name, metadata.revision]);

  const handleSaveCopy = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = projectName.trim();
    if (!trimmed) {
      setError('Enter a name for the saved project copy.');
      return;
    }
    onSaveAsCopy(trimmed, revision.trim() || metadata.revision || 'Rev A');
    onClose();
  };

  const handleDownloadFile = () => {
    const trimmed = projectName.trim() || metadata.name;
    downloadProjectJsonFile(
      { ...metadata, name: trimmed, revision: revision.trim() || metadata.revision },
      sheets,
      activeSheetId
    );
    setDownloadedFile(true);
    setTimeout(() => setDownloadedFile(false), 2500);
  };

  const previewFilename = buildProjectFilename(projectName.trim() || metadata.name);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Save Project As"
      subtitle="Save a named copy to your project library or download a portable .schemav.json file"
      icon={<Save className="w-4 h-4" />}
      maxWidthClass="max-w-lg"
      footer={
        <>
          <span className="text-xs text-muted font-mono truncate max-w-[220px]">
            {sheets.length} {sheets.length === 1 ? 'sheet' : 'sheets'}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              type="submit"
              form="save-project-as-form"
              className="gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save Copy to Library</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-5">
        <form id="save-project-as-form" onSubmit={handleSaveCopy} className="space-y-3.5">
          {error && (
            <Alert status="danger" className="text-xs">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title className="text-xs">Project Name Required</Alert.Title>
                <Alert.Description className="text-xs">{error}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          <div className="space-y-1">
            <Label htmlFor="save-as-name" className="text-xs font-medium text-foreground/90">
              Project Name *
            </Label>
            <Input
              id="save-as-name"
              type="text"
              fullWidth
              autoFocus
              value={projectName}
              onChange={(e) => {
                setProjectName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Boardroom AV - Option B"
              className="h-9 px-3 text-sm"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="save-as-revision" className="text-xs font-medium text-foreground/90">
              Revision
            </Label>
            <Input
              id="save-as-revision"
              type="text"
              fullWidth
              value={revision}
              onChange={(e) => setRevision(e.target.value)}
              placeholder="Rev A"
              className="h-8 px-2.5 text-xs font-mono"
            />
          </div>
        </form>

        <Separator />

        {/* Download to Disk Card */}
        <Card
          variant="secondary"
          className="bg-background/80 p-3.5 rounded-xl border border-border space-y-2.5 shadow-none"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <FileJson className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>Download Project File to Computer</span>
              </div>
              <p className="text-[11px] text-muted leading-snug">
                Exports all sheets, wiring, commissioning data, and title block metadata as{' '}
                <span className="font-mono text-foreground/90 break-all">{previewFilename}</span>.
              </p>
            </div>
          </div>

          <Button
            size="sm"
            variant="secondary"
            fullWidth
            onPress={handleDownloadFile}
            className="gap-1.5"
          >
            {downloadedFile ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Project File Downloaded</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-sky-400" />
                <span>Download .schemav.json File</span>
              </>
            )}
          </Button>
        </Card>
      </div>
    </AppModal>
  );
};
