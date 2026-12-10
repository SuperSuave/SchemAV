import React, { useState, useRef } from 'react';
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
} from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  Separator,
} from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';

interface CollaborationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onImportProject: (sheets: CanvasSheet[], metadata: ProjectMetadata) => void;
  onResolveAnnotation: (pinId: string) => void;
}

export const CollaborationModal: React.FC<CollaborationModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onImportProject,
  onResolveAnnotation,
}) => {
  const [copiedJson, setCopiedJson] = useState(false);
  const [stampSigned, setStampSigned] = useState(false);
  const [engineerSignee, setEngineerSignee] = useState(metadata.engineer || 'A. Medina, CTS-D');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allAnnotations = sheets.flatMap((s) =>
    s.annotations.map((a) => ({ ...a, sheetName: s.name, sheetNumber: s.sheetNumber }))
  );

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
      try {
        const content = event.target?.result as string;
        const parsed = JSON.parse(content);
        if (parsed.sheets && parsed.metadata) {
          onImportProject(parsed.sheets, parsed.metadata);
          onClose();
        } else {
          setImportError('Invalid project file schema: missing sheets or metadata.');
        }
      } catch {
        setImportError('Unable to parse JSON project file. Please verify the file format.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Project Collaboration & Engineering Sign-Off"
      subtitle="Exchange multi-sheet JSON bundles, apply CTS-D sign-off seals, and resolve review markups"
      icon={<Share2 className="w-4 h-4 text-teal-400" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-xs text-muted">
            {sheets.length} sheet(s) · {allAnnotations.length} open review note(s)
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Section 1: File Bundle Sharing */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted flex items-center gap-2">
            <FileJson className="w-3.5 h-3.5 text-sky-400" />
            <span>Project Exchange Bundle (.json)</span>
          </h4>
          <p className="text-xs text-muted leading-relaxed">
            Export the entire multi-sheet CAD project including device placements, cable routes,
            engineering notes, and metadata to share with team members.
          </p>

          {importError && (
            <Alert status="danger" className="text-xs">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title className="text-xs">Import Failed</Alert.Title>
                <Alert.Description className="text-xs">{importError}</Alert.Description>
              </Alert.Content>
            </Alert>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="sm" variant="primary" onPress={handleExportJson} className="gap-1.5">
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
              <span>Import Project File</span>
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleFileImport}
              className="hidden"
            />
          </div>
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

              <div className="flex items-center gap-2 pt-1">
                <Label className="text-[11px] text-muted shrink-0">Signee:</Label>
                <Input
                  type="text"
                  value={engineerSignee}
                  onChange={(e) => setEngineerSignee(e.target.value)}
                  className="h-7 px-2.5 text-xs max-w-xs"
                />
              </div>
            </div>

            <Button
              variant="ghost"
              onPress={() => setStampSigned(!stampSigned)}
              className={`h-auto py-3 px-4 rounded-xl border-2 border-dashed flex flex-col items-center justify-center text-center transition-all w-52 shrink-0 ${
                stampSigned
                  ? 'border-emerald-500 bg-emerald-950/25 text-emerald-400 hover:bg-emerald-950/35'
                  : 'border-border hover:border-muted bg-surface text-muted'
              }`}
            >
              <Award
                className={`w-6 h-6 mb-1 ${stampSigned ? 'text-emerald-400' : 'text-muted'}`}
              />
              <span className="text-xs font-bold uppercase tracking-wider">
                {stampSigned ? 'APPROVED FOR INSTALL' : 'CLICK TO SEAL'}
              </span>
              <span className="text-[9px] font-mono mt-0.5 opacity-85">
                {stampSigned ? `${engineerSignee} · ${metadata.date}` : 'AVIXA / CTS-D Standard'}
              </span>
            </Button>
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
                      <span className="text-[10px] text-muted font-mono">{pin.createdAt}</span>
                    </div>
                    <p className="text-[11px] text-foreground/85">{pin.comment}</p>
                  </div>

                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => onResolveAnnotation(pin.id)}
                    className="h-7 px-2.5 text-[11px] hover:bg-emerald-600 hover:text-white gap-1 shrink-0"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Resolve</span>
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
};
