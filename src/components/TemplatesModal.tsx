import React from 'react';
import { ProjectTemplate, PROJECT_TEMPLATES } from '../data/templates';
import { FolderGit2, ArrowRight } from 'lucide-react';
import { Button, Card, Chip } from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplate: (template: ProjectTemplate) => void;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
  isOpen,
  onClose,
  onSelectTemplate,
}) => {
  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Multi-Page AV Project Templates"
      subtitle="Preload industry-standard multi-sheet AV topologies, cable runs, and signal routing"
      icon={<FolderGit2 className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-xs text-muted">
            {PROJECT_TEMPLATES.length} reference architectures available
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PROJECT_TEMPLATES.map((tmpl) => (
          <Card
            key={tmpl.id}
            variant="secondary"
            className="bg-background/80 border border-border hover:border-accent/60 rounded-xl p-4 flex flex-col justify-between transition-all group shadow-none"
          >
            <Card.Header className="p-0 pb-2 gap-1.5">
              <div className="flex items-center justify-between gap-2 w-full">
                <Chip size="sm" color="accent" variant="soft" className="text-[10px] font-mono uppercase h-5 px-2">
                  {tmpl.category}
                </Chip>
                <span className="text-[11px] text-muted font-mono tabular-nums">
                  {tmpl.sheets.length} {tmpl.sheets.length === 1 ? 'Sheet' : 'Sheets'}
                </span>
              </div>
              <Card.Title className="text-sm font-semibold text-foreground group-hover:text-sky-300 transition-colors mt-1">
                {tmpl.name}
              </Card.Title>
              <Card.Description className="text-xs text-muted leading-relaxed">
                {tmpl.description}
              </Card.Description>
            </Card.Header>

            <Card.Content className="p-0 pt-2.5 mt-2 border-t border-separator space-y-1 text-[11px] font-mono">
              {tmpl.sheets.map((s) => (
                <div key={s.id} className="flex items-center gap-2">
                  <span className="text-muted">{s.sheetNumber}:</span>
                  <span className="text-foreground/85 truncate">{s.name}</span>
                </div>
              ))}
            </Card.Content>

            <Card.Footer className="p-0 pt-4 mt-2">
              <Button
                fullWidth
                size="sm"
                variant="secondary"
                onPress={() => {
                  onSelectTemplate(tmpl);
                  onClose();
                }}
                className="group-hover:bg-accent group-hover:text-accent-foreground transition-colors gap-1.5"
              >
                <span>Load Project Template</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </Card.Footer>
          </Card>
        ))}
      </div>
    </AppModal>
  );
};
