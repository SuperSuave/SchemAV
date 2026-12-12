import React from 'react';
import { Power, Save, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Alert, Button } from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';

interface CloseAppModalProps {
  isOpen: boolean;
  onCancel: () => void;
  projectName: string;
  hasUnsavedChanges: boolean;
  isElectron: boolean;
  onSaveAndClose: () => void;
  onCloseWithoutSaving: () => void;
}

export const CloseAppModal: React.FC<CloseAppModalProps> = ({
  isOpen,
  onCancel,
  projectName,
  hasUnsavedChanges,
  isElectron,
  onSaveAndClose,
  onCloseWithoutSaving,
}) => {
  return (
    <AppModal
      isOpen={isOpen}
      onClose={onCancel}
      title={hasUnsavedChanges ? 'Save Changes Before Closing?' : 'Close SchemAV'}
      subtitle={
        hasUnsavedChanges
          ? `“${projectName}” has edits not yet saved to your project library`
          : isElectron
          ? 'Ready to close the desktop window'
          : 'All changes in this project are saved'
      }
      icon={
        hasUnsavedChanges ? (
          <AlertTriangle className="w-4 h-4 text-amber-400" />
        ) : (
          <Power className="w-4 h-4 text-sky-400" />
        )
      }
      maxWidthClass="max-w-md"
      containerSize="md"
      dialogClassName="h-auto max-h-[85vh]"
      bodyClassName="p-5 flex-initial"
      footer={
        hasUnsavedChanges ? (
          <div className="flex items-center justify-between gap-2 w-full">
            <Button
              size="sm"
              variant="danger-soft"
              onPress={onCloseWithoutSaving}
            >
              Close Without Saving
            </Button>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" onPress={onCancel}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                onPress={onSaveAndClose}
                className="gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save &amp; Close</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 w-full">
            <Button size="sm" variant="primary" onPress={onCancel}>
              Keep Editing
            </Button>
          </div>
        )
      }
    >
      {hasUnsavedChanges ? (
        <Alert status="warning" className="text-xs">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title className="text-xs">Unsaved Project Changes</Alert.Title>
            <Alert.Description className="text-xs">
              Save your latest edits to the project library before exiting, or close without
              saving.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : (
        <Alert status="success" className="text-xs">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title className="text-xs flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Project Saved</span>
            </Alert.Title>
            <Alert.Description className="text-xs">
              {isElectron
                ? 'Your work is saved and ready to close.'
                : 'In the packaged PC desktop app, this button closes the window immediately. In a browser preview tab, you can close the tab directly or keep editing.'}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </AppModal>
  );
};
