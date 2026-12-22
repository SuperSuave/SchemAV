import { useEffect, useRef, useState } from 'react';

export interface UseNumericDraftOptions<T> {
  /** Current canonical value. */
  value: T;
  /** Format the canonical value for display in the input. */
  format: (value: T | number) => string;
  /** Parse input text into a canonical value, or null when incomplete/invalid. */
  parse: (text: string) => number | null;
  /** Called only with valid, clamped values. */
  onCommit: (value: number) => void;
  /** Optional clear handler for fields that allow an empty value. */
  onClear?: () => void;
  /** Clamp a parsed canonical value before commit. */
  clamp?: (value: number) => number;
  /** When this key changes (for example the unit system), reset the draft. */
  resetKey?: unknown;
}

export interface NumericDraftHandlers {
  text: string;
  onFocus: () => void;
  onBlur: () => void;
  onChange: (text: string) => void;
}

/**
 * Keeps numeric entry as local text while the field is focused, commits only
 * valid values, and never rewrites a value on focus/blur when the user did not
 * edit the field. This prevents converting rounded display strings back into
 * canonical storage and stops multi-digit typing from being overwritten.
 */
export function useNumericDraft<T>({
  value,
  format,
  parse,
  onCommit,
  onClear,
  clamp,
  resetKey,
}: UseNumericDraftOptions<T>): NumericDraftHandlers {
  const [text, setText] = useState<string>(() => format(value));
  const focusedRef = useRef(false);
  const lastCommittedTextRef = useRef<string>(format(value));
  const lastResetKeyRef = useRef<unknown>(resetKey);

  useEffect(() => {
    const keyChanged = resetKey !== lastResetKeyRef.current;
    if (keyChanged) lastResetKeyRef.current = resetKey;
    if (keyChanged || !focusedRef.current) {
      const formatted = format(value);
      setText(formatted);
      lastCommittedTextRef.current = formatted;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, resetKey]);

  const clampValue = (parsed: number): number => {
    const clamped = clamp ? clamp(parsed) : parsed;
    return Math.round(clamped * 1000) / 1000;
  };

  const handleFocus = () => {
    focusedRef.current = true;
    const formatted = format(value);
    setText(formatted);
    lastCommittedTextRef.current = formatted;
  };

  const handleChange = (raw: string) => {
    setText(raw);
    if (raw.trim() === '') {
      if (onClear) {
        onClear();
        lastCommittedTextRef.current = raw;
      }
      return;
    }
    const parsed = parse(raw);
    if (parsed === null || !Number.isFinite(parsed)) return;
    onCommit(clampValue(parsed));
    lastCommittedTextRef.current = raw;
  };

  const handleBlur = () => {
    focusedRef.current = false;
    const raw = text;

    // The field was not edited (or the edit was already committed on change):
    // display the current canonical value again without rewriting it.
    if (raw === lastCommittedTextRef.current) {
      const formatted = format(value);
      setText(formatted);
      lastCommittedTextRef.current = formatted;
      return;
    }

    if (raw.trim() === '') {
      if (onClear) {
        onClear();
        lastCommittedTextRef.current = raw;
        setText('');
      } else {
        const formatted = format(value);
        setText(formatted);
        lastCommittedTextRef.current = formatted;
      }
      return;
    }

    const parsed = parse(raw);
    if (parsed === null || !Number.isFinite(parsed)) {
      const formatted = format(value);
      setText(formatted);
      lastCommittedTextRef.current = formatted;
      return;
    }

    const next = clampValue(parsed);
    onCommit(next);
    const formatted = format(next);
    setText(formatted);
    lastCommittedTextRef.current = formatted;
  };

  return {
    text,
    onFocus: handleFocus,
    onBlur: handleBlur,
    onChange: handleChange,
  };
}
