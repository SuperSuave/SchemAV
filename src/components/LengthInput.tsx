import React from 'react';
import { Input } from '@heroui/react';
import { MeasurementSystem } from '../types/cad';
import { formatLengthInput, fromMeters, parseLengthInput } from '../utils/measurementUnits';
import { useNumericDraft } from '../hooks/useNumericDraft';

export interface LengthInputProps {
  id?: string;
  ariaLabel?: string;
  /** Canonical length in meters. Leave undefined for an empty optional field. */
  valueMeters?: number;
  system: MeasurementSystem;
  /** Receives a canonical length in meters. */
  onCommitMeters: (meters: number) => void;
  /** Optional clear handler for optional measured lengths. */
  onClear?: () => void;
  minMeters?: number;
  maxMeters?: number;
  /** Stepper size in the current display unit. */
  step?: number;
  decimals?: number;
  /** Keep trailing zeros in the display (for example 55.0 instead of 55). */
  fixedDecimals?: boolean;
  placeholder?: string;
  className?: string;
}

/**
 * Shared length entry control. All stored values stay in meters; the field
 * displays and parses values in the app-wide Imperial/Metric unit system and
 * keeps the typed text local while the user is editing.
 */
export const LengthInput: React.FC<LengthInputProps> = ({
  id,
  ariaLabel,
  valueMeters,
  system,
  onCommitMeters,
  onClear,
  minMeters = 0,
  maxMeters = 100000,
  step,
  decimals = 1,
  fixedDecimals = false,
  placeholder,
  className,
}) => {
  const format = (meters: number | undefined): string =>
    formatLengthInput(meters, system, decimals, fixedDecimals);

  const clampMeters = (meters: number): number =>
    Math.min(maxMeters, Math.max(minMeters, meters));

  const draft = useNumericDraft<number | undefined>({
    value: valueMeters,
    format,
    parse: (raw) => parseLengthInput(raw, system, minMeters, maxMeters),
    onCommit: (meters) => onCommitMeters(clampMeters(meters)),
    onClear,
    clamp: clampMeters,
    resetKey: `${system}|${decimals}|${fixedDecimals}`,
  });

  return (
    <Input
      id={id}
      aria-label={ariaLabel}
      type="number"
      inputMode="decimal"
      min={Number(fromMeters(minMeters, system, 3))}
      max={Number(fromMeters(maxMeters, system, 3))}
      step={step}
      value={draft.text}
      onFocus={draft.onFocus}
      onBlur={draft.onBlur}
      onChange={(e) => draft.onChange(e.target.value)}
      placeholder={placeholder}
      className={className}
    />
  );
};
