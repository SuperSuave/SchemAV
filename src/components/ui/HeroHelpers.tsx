import React from 'react';
import {
  Modal,
  Select,
  ListBox,
  Checkbox,
  Label,
} from '@heroui/react';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../../hooks/useEscapeDismiss';

export interface AppModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  containerSize?: 'xs' | 'sm' | 'md' | 'lg' | 'cover' | 'full';
  dialogClassName?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

/**
 * Uniform HeroUI v3 Modal frame used across all SchemAV engineering dialogs.
 * Handles backdrop blur, ESC/outside-click dismissal, inner scrolling, and consistent header/footer spacing.
 */
export const AppModal: React.FC<AppModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  headerExtra,
  footer,
  maxWidthClass = 'max-w-3xl',
  containerSize = 'cover',
  dialogClassName = 'max-h-[90vh]',
  bodyClassName = 'p-5',
  children,
}) => {
  useEscapeDismiss(isOpen, onClose, ESCAPE_PRIORITY.MODAL);

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Modal.Backdrop variant="blur" isDismissable isKeyboardDismissDisabled>
        <Modal.Container size={containerSize} scroll="inside" placement="center" className="p-4">
          <Modal.Dialog
            className={`w-full ${maxWidthClass} ${dialogClassName} flex flex-col overflow-hidden bg-surface border border-border rounded-xl shadow-2xl p-0`}
          >
            <Modal.Header className="flex-row items-center justify-between gap-3 px-5 py-3.5 border-b border-separator bg-surface-secondary/70 shrink-0 mb-0">
              <div className="flex items-center gap-3 min-w-0">
                {icon && (
                  <div className="w-8 h-8 rounded-lg bg-accent/15 border border-accent/30 flex items-center justify-center shrink-0 text-sky-400">
                    {icon}
                  </div>
                )}
                <div className="min-w-0">
                  <Modal.Heading className="text-sm font-semibold text-foreground leading-tight truncate">
                    {title}
                  </Modal.Heading>
                  {subtitle && (
                    <p className="text-[11px] text-muted mt-0.5 truncate">{subtitle}</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {headerExtra}
                <Modal.CloseTrigger
                  aria-label="Close modal"
                  className="static relative inset-auto bg-transparent hover:bg-default text-muted hover:text-foreground rounded-lg"
                />
              </div>
            </Modal.Header>

            <Modal.Body className={`flex-1 min-h-0 overflow-y-auto text-foreground ${bodyClassName}`}>
              {children}
            </Modal.Body>

            {footer && (
              <Modal.Footer className="px-5 py-3 border-t border-separator bg-surface-secondary/60 flex items-center justify-between gap-3 shrink-0 mt-0">
                {footer}
              </Modal.Footer>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
};

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  isDisabled?: boolean;
}

export interface AppSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  ariaLabel: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  isDisabled?: boolean;
  className?: string;
  triggerClassName?: string;
}

/**
 * Uniform HeroUI v3 Select built on React Aria Select + ListBox.
 * Renders popovers in a high z-index portal so selects work reliably inside modals and floating inspectors.
 */
export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  ariaLabel,
  size = 'sm',
  fullWidth = true,
  isDisabled = false,
  className = '',
  triggerClassName = '',
}) => {
  const heightClass =
    size === 'xs'
      ? 'h-7 min-h-7 pl-2 pr-7 py-0 text-[11px] rounded-md'
      : size === 'sm'
      ? 'h-8 min-h-8 pl-2.5 pr-7 py-0 text-xs rounded-lg'
      : 'h-9 min-h-9 pl-3 pr-8 py-0 text-xs rounded-lg';

  return (
    <Select
      aria-label={ariaLabel}
      selectedKey={value || null}
      onSelectionChange={(key) => {
        if (key !== null && key !== undefined) {
          onChange(String(key));
        }
      }}
      placeholder={placeholder}
      fullWidth={fullWidth}
      isDisabled={isDisabled}
      className={className}
    >
      <Select.Trigger
        className={`bg-field-background border border-field-border text-foreground flex items-center justify-between ${heightClass} ${triggerClassName}`}
      >
        <Select.Value className="min-w-0 flex-1 truncate text-left" />
        <Select.Indicator className="text-muted" />
      </Select.Trigger>
      <Select.Popover className="bg-overlay border border-border rounded-lg shadow-xl max-h-64 overflow-y-auto p-1 min-w-[var(--trigger-width)]">
        <ListBox className="outline-none flex flex-col gap-0.5">
          {options.map((opt) => (
            <ListBox.Item
              key={opt.value}
              id={opt.value}
              textValue={opt.label}
              isDisabled={opt.isDisabled}
              className="px-2.5 py-1.5 rounded-md text-xs text-foreground cursor-pointer outline-none data-[hovered]:bg-default data-[focused]:bg-default data-[selected]:bg-accent/20 data-[selected]:text-sky-300 data-[disabled]:opacity-40 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="truncate">{opt.label}</div>
                {opt.description && (
                  <div className="text-[10px] text-muted truncate">{opt.description}</div>
                )}
              </div>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
};

export interface AppCheckboxProps {
  isSelected: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
}

/**
 * Uniform HeroUI v3 Checkbox following React Aria CheckboxField -> Checkbox.Content -> Checkbox.Control pattern.
 */
export const AppCheckbox: React.FC<AppCheckboxProps> = ({
  isSelected,
  onChange,
  label,
  description,
  className = '',
}) => {
  return (
    <Checkbox
      isSelected={isSelected}
      onChange={onChange}
      className={`cursor-pointer ${className}`}
    >
      <Checkbox.Content className="flex items-start gap-2.5">
        <Checkbox.Control className="mt-0.5 shrink-0">
          <Checkbox.Indicator />
        </Checkbox.Control>
        <div className="min-w-0">
          <Label className="text-xs font-medium text-foreground cursor-pointer leading-snug">
            {label}
          </Label>
          {description && (
            <p className="text-[11px] text-muted mt-0.5 leading-snug">{description}</p>
          )}
        </div>
      </Checkbox.Content>
    </Checkbox>
  );
};
