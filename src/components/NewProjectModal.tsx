import React, { useState, useEffect } from 'react';
import { FilePlus2, LayoutTemplate, Sparkles, Check } from 'lucide-react';
import { Alert, Button, Card, Chip, Input, Label } from '@heroui/react';
import { AppCheckbox, AppModal } from './ui/HeroHelpers';
import { ProjectMetadata } from '../types/cad';
import { PROJECT_TEMPLATES, ProjectTemplate } from '../data/templates';
import {
  cloneTemplateAsNewProject,
  createBlankProject,
  ProjectStatePayload,
} from '../utils/projectLibrary';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentMetadata: ProjectMetadata;
  hasUnsavedChanges: boolean;
  onCreateProject: (
    payload: ProjectStatePayload,
    options: { saveCurrentFirst: boolean }
  ) => void;
}

type StartMode = 'blank' | 'template';

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  isOpen,
  onClose,
  currentMetadata,
  hasUnsavedChanges,
  onCreateProject,
}) => {
  const [startMode, setStartMode] = useState<StartMode>('blank');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(PROJECT_TEMPLATES[0].id);

  const [projectName, setProjectName] = useState('');
  const [client, setClient] = useState('');
  const [location, setLocation] = useState('');
  const [engineer, setEngineer] = useState('');
  const [company, setCompany] = useState('');
  const [firstSheetNumber, setFirstSheetNumber] = useState('AV-101');
  const [firstSheetName, setFirstSheetName] = useState('System Schematic');
  const [saveCurrentFirst, setSaveCurrentFirst] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStartMode('blank');
      setSelectedTemplateId(PROJECT_TEMPLATES[0].id);
      setProjectName('');
      setClient('');
      setLocation('');
      setEngineer(currentMetadata.engineer || '');
      setCompany(currentMetadata.company || '');
      setFirstSheetNumber('AV-101');
      setFirstSheetName('System Schematic');
      setSaveCurrentFirst(true);
      setValidationError(null);
    }
  }, [isOpen, currentMetadata.engineer, currentMetadata.company]);

  const selectedTemplate: ProjectTemplate =
    PROJECT_TEMPLATES.find((t) => t.id === selectedTemplateId) || PROJECT_TEMPLATES[0];

  const handleSelectTemplate = (tmpl: ProjectTemplate) => {
    setSelectedTemplateId(tmpl.id);
    if (!projectName.trim()) {
      setProjectName(tmpl.metadata.name);
      setValidationError(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = projectName.trim();
    if (!trimmedName) {
      setValidationError('Enter a project name before creating your schematic.');
      return;
    }

    if (startMode === 'blank') {
      const payload = createBlankProject({
        name: trimmedName,
        client,
        location,
        engineer,
        company,
        firstSheetNumber: firstSheetNumber.trim() || 'AV-101',
        firstSheetName: firstSheetName.trim() || 'System Schematic',
      });
      onCreateProject(payload, { saveCurrentFirst: hasUnsavedChanges && saveCurrentFirst });
      onClose();
      return;
    }

    const payload = cloneTemplateAsNewProject(selectedTemplate, {
      name: trimmedName,
      client: client.trim() ? client : selectedTemplate.metadata.client,
      location: location.trim() ? location : selectedTemplate.metadata.location,
      engineer: engineer.trim() ? engineer : selectedTemplate.metadata.engineer,
      company: company.trim() ? company : selectedTemplate.metadata.company,
    });
    onCreateProject(payload, { saveCurrentFirst: hasUnsavedChanges && saveCurrentFirst });
    onClose();
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Start a New Project"
      subtitle="Create a clean blank AV schematic or initialize from a multi-sheet system template"
      icon={<FilePlus2 className="w-4 h-4" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <span className="text-xs text-muted">
            {startMode === 'blank'
              ? `Starts with 1 blank sheet (${firstSheetNumber.trim() || 'AV-101'})`
              : `Starts with ${selectedTemplate.sheets.length} sheet(s) from template`}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              type="submit"
              form="new-project-form"
              className="gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Create Project</span>
            </Button>
          </div>
        </>
      }
    >
      <form id="new-project-form" onSubmit={handleSubmit} className="space-y-5">
        {/* Mode Switcher */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            aria-pressed={startMode === 'blank'}
            onClick={() => {
              setStartMode('blank');
              setValidationError(null);
            }}
            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              startMode === 'blank'
                ? 'border-sky-500/70 bg-sky-500/10 text-foreground'
                : 'border-border bg-background/60 text-muted hover:text-foreground hover:border-muted'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>Blank Schematic</span>
            </div>
            <p className="text-[11px] text-muted mt-1 leading-snug">
              Empty canvas with one drawing sheet ready for equipment placement.
            </p>
          </button>

          <button
            type="button"
            aria-pressed={startMode === 'template'}
            onClick={() => {
              setStartMode('template');
              setValidationError(null);
              if (!projectName.trim()) {
                setProjectName(selectedTemplate.metadata.name);
              }
            }}
            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
              startMode === 'template'
                ? 'border-sky-500/70 bg-sky-500/10 text-foreground'
                : 'border-border bg-background/60 text-muted hover:text-foreground hover:border-muted'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <LayoutTemplate className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>From AV Template</span>
            </div>
            <p className="text-[11px] text-muted mt-1 leading-snug">
              Preloaded room topology, devices, and signal routing sheets.
            </p>
          </button>
        </div>

        {/* Unsaved current project protection */}
        {hasUnsavedChanges && (
          <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10">
            <AppCheckbox
              isSelected={saveCurrentFirst}
              onChange={setSaveCurrentFirst}
              label={`Save "${currentMetadata.name}" to your project library before switching`}
              description="Keeps your latest edits safe so you can reopen this project anytime."
            />
          </div>
        )}

        {validationError && (
          <Alert status="danger" className="text-xs">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title className="text-xs">Project Name Required</Alert.Title>
              <Alert.Description className="text-xs">{validationError}</Alert.Description>
            </Alert.Content>
          </Alert>
        )}

        {/* Template Picker when in template mode */}
        {startMode === 'template' && (
          <div className="space-y-2">
            <Label className="text-xs font-medium text-foreground/90 block">
              Reference System Template
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-48 overflow-y-auto pr-0.5">
              {PROJECT_TEMPLATES.map((tmpl) => {
                const isSelected = tmpl.id === selectedTemplateId;
                return (
                  <button
                    key={tmpl.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectTemplate(tmpl)}
                    className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-sky-500/70 bg-sky-500/10'
                        : 'border-border bg-background/70 hover:border-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Chip
                        size="sm"
                        color="accent"
                        variant="soft"
                        className="text-[10px] font-mono uppercase h-4.5 px-1.5"
                      >
                        {tmpl.category}
                      </Chip>
                      <span className="text-[10px] font-mono text-muted tabular-nums">
                        {tmpl.sheets.length} {tmpl.sheets.length === 1 ? 'sheet' : 'sheets'}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-foreground mt-1.5 truncate">
                      {tmpl.name}
                    </div>
                    <div className="text-[10px] text-muted mt-0.5 line-clamp-2 leading-snug">
                      {tmpl.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Project Details Form */}
        <Card
          variant="secondary"
          className="bg-background/70 p-4 rounded-xl border border-border space-y-3.5 shadow-none"
        >
          <div className="space-y-1">
            <Label htmlFor="new-project-name" className="text-xs font-medium text-foreground/90">
              Project Name *
            </Label>
            <Input
              id="new-project-name"
              type="text"
              fullWidth
              autoFocus
              value={projectName}
              onChange={(e) => {
                setProjectName(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder="e.g. West Wing Executive Boardroom AV"
              className="h-9 px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="new-project-client" className="text-xs font-medium text-foreground/90">
                Client / Organization
              </Label>
              <Input
                id="new-project-client"
                type="text"
                fullWidth
                value={client}
                onChange={(e) => setClient(e.target.value)}
                placeholder="e.g. Northwind Holdings"
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="new-project-location" className="text-xs font-medium text-foreground/90">
                Facility / Room Location
              </Label>
              <Input
                id="new-project-location"
                type="text"
                fullWidth
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Building B, Suite 400"
                className="h-8 px-2.5 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="new-project-engineer" className="text-xs font-medium text-foreground/90">
                Lead Engineer
              </Label>
              <Input
                id="new-project-engineer"
                type="text"
                fullWidth
                value={engineer}
                onChange={(e) => setEngineer(e.target.value)}
                placeholder="e.g. A. Medina, CTS-D"
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="new-project-company" className="text-xs font-medium text-foreground/90">
                Engineering Firm
              </Label>
              <Input
                id="new-project-company"
                type="text"
                fullWidth
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="e.g. Apex AV Systems"
                className="h-8 px-2.5 text-xs"
              />
            </div>
          </div>

          {startMode === 'blank' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-separator">
              <div className="space-y-1">
                <Label htmlFor="new-sheet-number" className="text-xs font-medium text-foreground/90">
                  First Sheet #
                </Label>
                <Input
                  id="new-sheet-number"
                  type="text"
                  fullWidth
                  value={firstSheetNumber}
                  onChange={(e) => setFirstSheetNumber(e.target.value)}
                  placeholder="AV-101"
                  className="h-8 px-2.5 text-xs font-mono"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <Label htmlFor="new-sheet-name" className="text-xs font-medium text-foreground/90">
                  First Sheet Title
                </Label>
                <Input
                  id="new-sheet-name"
                  type="text"
                  fullWidth
                  value={firstSheetName}
                  onChange={(e) => setFirstSheetName(e.target.value)}
                  placeholder="System Schematic"
                  className="h-8 px-2.5 text-xs"
                />
              </div>
            </div>
          )}
        </Card>
      </form>
    </AppModal>
  );
};
