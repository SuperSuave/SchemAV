import React, { useState, useEffect } from 'react';
import { ProjectMetadata, RevisionEntry } from '../types/cad';
import {
  Building2,
  GitCommit,
  Plus,
  Trash2,
  Check,
  History,
  FolderGit2,
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  Surface,
  Tabs,
  TextArea,
} from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';

interface ProjectMetadataModalProps {
  isOpen: boolean;
  onClose: () => void;
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
}

function normalizeMetadata(metadata: ProjectMetadata): ProjectMetadata {
  const existingRevs =
    metadata.revisions && metadata.revisions.length > 0
      ? metadata.revisions
      : [
          {
            id: 'rev-init',
            rev: metadata.revision || 'Rev A',
            date: metadata.date || new Date().toISOString().slice(0, 10),
            description: 'Initial schematic release and signal flow design',
            approvedBy: metadata.engineer || 'Lead Engineer',
          },
        ];
  return { ...metadata, revisions: existingRevs };
}

export const ProjectMetadataModal: React.FC<ProjectMetadataModalProps> = ({
  isOpen,
  onClose,
  metadata,
  onUpdateMetadata,
}) => {
  const [formMeta, setFormMeta] = useState<ProjectMetadata>(() => normalizeMetadata(metadata));
  const [activeTab, setActiveTab] = useState<'info' | 'revisions'>('info');

  const [newRevCode, setNewRevCode] = useState('');
  const [newRevDesc, setNewRevDesc] = useState('');
  const [newRevAuthor, setNewRevAuthor] = useState(metadata.engineer || '');
  const [newRevDate, setNewRevDate] = useState(new Date().toISOString().slice(0, 10));
  const [isAddingRev, setIsAddingRev] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setFormMeta(normalizeMetadata(metadata));
      setNewRevAuthor(metadata.engineer || '');
      setIsAddingRev(false);
    }
  }, [isOpen, metadata]);

  useEscapeDismiss(isOpen && isAddingRev, () => setIsAddingRev(false), ESCAPE_PRIORITY.INLINE_CANCEL);

  const handleAddRevision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRevCode.trim()) return;

    const newEntry: RevisionEntry = {
      id: `rev-${Date.now()}`,
      rev: newRevCode.trim(),
      date: newRevDate || new Date().toISOString().slice(0, 10),
      description: newRevDesc.trim() || 'Engineering design update',
      approvedBy: newRevAuthor.trim() || formMeta.engineer || 'Engineer',
    };

    setFormMeta((prev) => ({
      ...prev,
      revision: newEntry.rev,
      revisions: [newEntry, ...(prev.revisions || [])],
    }));

    setNewRevCode('');
    setNewRevDesc('');
    setIsAddingRev(false);
  };

  const handleDeleteRevision = (id: string) => {
    setFormMeta((prev) => {
      const nextRevs = (prev.revisions || []).filter((r) => r.id !== id);
      return {
        ...prev,
        revisions: nextRevs,
        revision: nextRevs[0] ? nextRevs[0].rev : prev.revision,
      };
    });
  };

  const handleSetActiveRevision = (revCode: string) => {
    setFormMeta((prev) => ({
      ...prev,
      revision: revCode,
    }));
  };

  const handleSave = () => {
    onUpdateMetadata(formMeta);
    onClose();
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <span>Project Information &amp; Revisions</span>
          <Chip size="sm" color="accent" variant="soft" className="font-mono text-[10px] h-5 px-2">
            {formMeta.revision}
          </Chip>
        </span>
      }
      subtitle="Configure CAD schematic title block properties and engineering revision tracking"
      icon={<FolderGit2 className="w-4 h-4" />}
      maxWidthClass="max-w-2xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      footer={
        <>
          <div className="text-xs text-muted flex items-center gap-1.5">
            <span className="font-mono">Current Rev:</span>
            <span className="font-mono font-bold text-sky-400">{formMeta.revision}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onPress={handleSave} className="gap-1.5">
              <Check className="w-3.5 h-3.5" />
              <span>Apply Changes</span>
            </Button>
          </div>
        </>
      }
    >
      {/* HeroUI Tabs Header */}
      <div className="px-5 py-2.5 border-b border-border bg-background/40 shrink-0">
        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(key) => setActiveTab(String(key) as 'info' | 'revisions')}
          variant="primary"
        >
          <Tabs.ListContainer>
            <Tabs.List
              aria-label="Project Settings Tabs"
              className="bg-background p-0.5 rounded-lg border border-border inline-flex"
            >
              <Tabs.Tab
                id="info"
                className="text-xs px-3 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Project &amp; Client Details</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="revisions"
                className="text-xs px-3 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5"
              >
                <History className="w-3.5 h-3.5" />
                <span>Revision History ({formMeta.revisions?.length || 1})</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      </div>

      {/* Scrollable Body */}
      <div className="p-5 overflow-y-auto space-y-5 flex-1">
        {activeTab === 'info' ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <Label className="text-xs font-medium text-foreground/90">
                Project Title / Name
              </Label>
              <Input
                type="text"
                fullWidth
                value={formMeta.name}
                onChange={(e) => setFormMeta({ ...formMeta, name: e.target.value })}
                placeholder="e.g. Global HQ Executive Boardroom AV Integration"
                className="h-9 px-3 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-medium text-foreground/90">
                  Client / Organization
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.client}
                  onChange={(e) => setFormMeta({ ...formMeta, client: e.target.value })}
                  placeholder="e.g. Acme Enterprise Holdings"
                  className="h-9 px-3 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium text-foreground/90">
                  Engineering Firm / Company
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.company}
                  onChange={(e) => setFormMeta({ ...formMeta, company: e.target.value })}
                  placeholder="e.g. Apex Audiovisual Engineering"
                  className="h-9 px-3 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-medium text-foreground/90">
                  Job Location / Facility
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.location}
                  onChange={(e) => setFormMeta({ ...formMeta, location: e.target.value })}
                  placeholder="e.g. Floor 42, Conference Suite A"
                  className="h-9 px-3 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium text-foreground/90">
                  Lead Systems Engineer (CTS)
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.engineer}
                  onChange={(e) => setFormMeta({ ...formMeta, engineer: e.target.value })}
                  placeholder="e.g. A. Medina, CTS-D"
                  className="h-9 px-3 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-medium text-foreground/90">
                  Current Active Revision
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={formMeta.revision}
                  onChange={(e) => setFormMeta({ ...formMeta, revision: e.target.value })}
                  placeholder="e.g. Rev C"
                  className="h-9 px-3 text-xs font-mono"
                />
                <span className="text-[10px] text-muted block">
                  Displays in the CAD title block and sheet headers
                </span>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium text-foreground/90">
                  Drawing Release Date
                </Label>
                <Input
                  type="date"
                  fullWidth
                  value={formMeta.date}
                  onChange={(e) => setFormMeta({ ...formMeta, date: e.target.value })}
                  className="h-9 px-3 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-medium text-foreground/90">
                General Engineering Notes &amp; Specifications
              </Label>
              <TextArea
                fullWidth
                rows={2}
                value={formMeta.notes}
                onChange={(e) => setFormMeta({ ...formMeta, notes: e.target.value })}
                placeholder="e.g. All Cat6A runs shielded F/UTP. Dante primary network isolated on VLAN 20."
                className="p-2.5 text-xs"
              />
            </div>

            {/* Live Title Block Preview Card */}
            <Card variant="secondary" className="p-3 bg-background/80 rounded-xl border border-border shadow-none">
              <div className="text-[10px] font-mono text-muted uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>CAD Title Block Preview</span>
                <span className="text-sky-400">AVIXA / ANSI Standard</span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs border border-border p-2.5 rounded-lg bg-surface font-mono">
                <div className="col-span-2 border-r border-separator pr-2">
                  <div className="font-bold text-sky-300 truncate">
                    {formMeta.company || 'APEX AV'}
                  </div>
                  <div className="text-[10px] text-foreground font-sans truncate">
                    {formMeta.name}
                  </div>
                  <div className="text-[9.5px] text-muted truncate">
                    CLIENT: {formMeta.client || 'N/A'}
                  </div>
                  <div className="text-[9.5px] text-muted truncate">
                    LOC: {formMeta.location || 'N/A'}
                  </div>
                </div>
                <div className="pl-1 flex flex-col justify-between">
                  <div>
                    <div className="text-[9px] text-muted uppercase">REV</div>
                    <div className="font-bold text-amber-300">{formMeta.revision}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-muted uppercase">DATE</div>
                    <div className="text-[10px] text-foreground/90">{formMeta.date}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-muted uppercase">ENG</div>
                    <div className="text-[9.5px] text-foreground/90 truncate">
                      {formMeta.engineer}
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-foreground">
                  Engineering Revisions History
                </h3>
                <p className="text-[11px] text-muted">
                  Track drawing revisions, issued dates, change logs, and sign-offs.
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                onPress={() => setIsAddingRev(true)}
                className="gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Revision</span>
              </Button>
            </div>

            {isAddingRev && (
              <Surface
                variant="secondary"
                className="p-3.5 bg-background rounded-xl border border-accent/40 space-y-3"
              >
                <form onSubmit={handleAddRevision} className="space-y-3">
                  <div className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                    <GitCommit className="w-3.5 h-3.5" />
                    <span>New Revision Entry</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-muted">Revision</Label>
                      <Input
                        type="text"
                        required
                        fullWidth
                        value={newRevCode}
                        onChange={(e) => setNewRevCode(e.target.value)}
                        placeholder="Rev D"
                        className="h-8 px-2.5 text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-muted">Date</Label>
                      <Input
                        type="date"
                        fullWidth
                        value={newRevDate}
                        onChange={(e) => setNewRevDate(e.target.value)}
                        className="h-8 px-2 text-xs font-mono"
                      />
                    </div>
                    <div className="col-span-2 space-y-1">
                      <Label className="text-[10px] text-muted">Approved By</Label>
                      <Input
                        type="text"
                        fullWidth
                        value={newRevAuthor}
                        onChange={(e) => setNewRevAuthor(e.target.value)}
                        placeholder="Engineer / CTS-D"
                        className="h-8 px-2.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted">Description of Changes</Label>
                    <Input
                      type="text"
                      required
                      fullWidth
                      value={newRevDesc}
                      onChange={(e) => setNewRevDesc(e.target.value)}
                      placeholder="e.g. Updated 70V ceiling speaker taps and Dante channel routing"
                      className="h-8 px-2.5 text-xs"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button size="sm" variant="ghost" onPress={() => setIsAddingRev(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" variant="primary">
                      Save Revision &amp; Set Active
                    </Button>
                  </div>
                </form>
              </Surface>
            )}

            <div className="border border-border rounded-xl overflow-hidden bg-background">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-secondary text-muted border-b border-border">
                  <tr>
                    <th className="py-2 px-3 font-medium">Rev</th>
                    <th className="py-2 px-3 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">Description of Changes</th>
                    <th className="py-2 px-3 font-medium">Approved</th>
                    <th className="py-2 px-3 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-separator font-mono">
                  {(formMeta.revisions || []).map((rev) => {
                    const isActive = formMeta.revision === rev.rev;
                    return (
                      <tr
                        key={rev.id}
                        className={`hover:bg-surface-secondary/50 transition-colors ${
                          isActive ? 'bg-accent/10' : ''
                        }`}
                      >
                        <td className="py-2 px-3 font-bold text-sky-400">{rev.rev}</td>
                        <td className="py-2 px-3 text-foreground/85 text-[11px] tabular-nums">
                          {rev.date}
                        </td>
                        <td className="py-2 px-3 font-sans text-foreground text-xs">
                          {rev.description}
                        </td>
                        <td className="py-2 px-3 font-sans text-muted text-[11px]">
                          {rev.approvedBy}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isActive ? (
                              <Chip size="sm" color="success" variant="soft" className="text-[10px] h-5 px-2">
                                <Check className="w-3 h-3 mr-0.5 inline" /> Active
                              </Chip>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                onPress={() => handleSetActiveRevision(rev.rev)}
                                className="h-6 px-2 text-[10px] text-muted hover:text-sky-300"
                              >
                                Set Active
                              </Button>
                            )}
                            {(formMeta.revisions || []).length > 1 && (
                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                onPress={() => handleDeleteRevision(rev.id)}
                                aria-label="Delete revision entry"
                                className="h-6 w-6 min-w-6 text-muted hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppModal>
  );
};
