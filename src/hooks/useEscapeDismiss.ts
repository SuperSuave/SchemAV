import { useEffect, useRef } from 'react';
import {
  ESCAPE_PRIORITY,
  ensureGlobalEscapeListener,
  globalEscapeStack,
} from '../utils/escapeStack';

export { ESCAPE_PRIORITY };

/**
 * Registers a dismiss/cancel handler on the global capture-phase Escape stack
 * while `isActive` is true.
 *
 * Handlers run topmost-first (highest priority first, ties broken by LIFO order),
 * ensuring nested modals, inline cancelable forms, confirmation bars, floating
 * inspectors, and active canvas modes always unwind one layer per Escape press.
 */
export function useEscapeDismiss(
  isActive: boolean,
  onDismiss: () => void,
  priority: number = ESCAPE_PRIORITY.MODAL
): void {
  const callbackRef = useRef(onDismiss);
  callbackRef.current = onDismiss;

  const entryIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isActive) return;

    ensureGlobalEscapeListener();
    const id = globalEscapeStack.register(() => {
      callbackRef.current();
    }, priority);
    entryIdRef.current = id;

    return () => {
      globalEscapeStack.unregister(id);
      if (entryIdRef.current === id) {
        entryIdRef.current = null;
      }
    };
  }, [isActive, priority]);
}
