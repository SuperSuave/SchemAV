/**
 * Centralized LIFO Escape-key dismissal stack.
 *
 * Guarantees that pressing Escape always closes or cancels the topmost active
 * overlay, pop-up, drawer, or inline cancelable form first (including when
 * focus is inside an input/textarea), while yielding cleanly to open native
 * HeroUI / React Aria dropdown menus and select listboxes.
 */

export interface EscapeStackEntry {
  id: number;
  priority: number;
  order: number;
  onDismiss: () => void;
}

export interface NativePopupState {
  /** A Select listbox or Dropdown menu is currently open */
  hasOpenMenuOrListbox: boolean;
  /** A generic popover (e.g. Toolbar View settings popover) is currently open */
  hasOpenPopover: boolean;
}

/** Priority tiers for Escape dismissal (higher runs first; ties break by LIFO order) */
export const ESCAPE_PRIORITY = {
  /** Non-select canvas tools & floating tool HUDs (Symbol Stamp, Location Zone, Wire, etc.) */
  TOOL: 5,
  /** Docked drawers & floating inspectors (Validation drawer, Cable/Symbol/Zone/Commissioning inspectors) */
  PANEL: 10,
  /** Mid-flight cancelable canvas gestures (active wiring line, marquee/zone drag) */
  GESTURE: 15,
  /** Modals & fullscreen dialogs (AppModal, TerminationLibraryModal, CommissioningBottomSheet) */
  MODAL: 20,
  /** Inline cancelable forms or delete confirmations inside an open modal */
  INLINE_CANCEL: 25,
  /** Inline confirmation inside a popover or sidebar (e.g. "Click again to clear sheet") */
  POPOVER_INLINE_CANCEL: 30,
} as const;

export function shouldYieldEscapeToNativePopup(
  topEntry: Pick<EscapeStackEntry, 'priority'> | null,
  popupState: NativePopupState
): boolean {
  // Always let open Select listboxes and Dropdown menus close first on Escape
  if (popupState.hasOpenMenuOrListbox) {
    return true;
  }

  // If a generic popover (like the View settings popover) is open, yield to it
  // unless the topmost handler lives INSIDE a popover (priority >= POPOVER_INLINE_CANCEL)
  // or is a modal stacked above the popover (priority >= MODAL).
  if (popupState.hasOpenPopover) {
    if (!topEntry || topEntry.priority < ESCAPE_PRIORITY.MODAL) {
      return true;
    }
  }

  return false;
}

export function createEscapeStack() {
  let nextId = 1;
  let nextOrder = 1;
  const entries = new Map<number, EscapeStackEntry>();

  const register = (onDismiss: () => void, priority: number = ESCAPE_PRIORITY.MODAL): number => {
    const id = nextId++;
    entries.set(id, {
      id,
      priority,
      order: nextOrder++,
      onDismiss,
    });
    return id;
  };

  const update = (id: number, onDismiss: () => void, priority?: number): void => {
    const existing = entries.get(id);
    if (!existing) return;
    existing.onDismiss = onDismiss;
    if (priority !== undefined) {
      existing.priority = priority;
    }
  };

  const unregister = (id: number): void => {
    entries.delete(id);
  };

  const getTopEntry = (): EscapeStackEntry | null => {
    let top: EscapeStackEntry | null = null;
    for (const entry of entries.values()) {
      if (
        !top ||
        entry.priority > top.priority ||
        (entry.priority === top.priority && entry.order > top.order)
      ) {
        top = entry;
      }
    }
    return top;
  };

  const handleEscape = (popupState: NativePopupState): boolean => {
    const top = getTopEntry();
    if (shouldYieldEscapeToNativePopup(top, popupState)) {
      return false;
    }
    if (!top) {
      return false;
    }
    top.onDismiss();
    return true;
  };

  const size = (): number => entries.size;

  const clear = (): void => {
    entries.clear();
  };

  return {
    register,
    update,
    unregister,
    getTopEntry,
    handleEscape,
    size,
    clear,
  };
}

export const globalEscapeStack = createEscapeStack();

export const EXITING_OR_HIDDEN_ANCESTOR_SELECTOR =
  '[data-exiting="true"], [data-closing="true"], [aria-hidden="true"], [inert]';

export function isPopupElementActive(el: {
  hidden?: boolean;
  getAttribute: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}): boolean {
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.getAttribute('data-exiting') === 'true' || el.getAttribute('data-closing') === 'true') {
    return false;
  }
  if (typeof el.closest === 'function' && el.closest(EXITING_OR_HIDDEN_ANCESTOR_SELECTOR)) {
    return false;
  }
  return true;
}

function isElementVisible(el: Element): boolean {
  if (!isPopupElementActive(el)) return false;
  if (!(el instanceof HTMLElement)) return true;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

export function detectOpenNativePopups(root: ParentNode = document): NativePopupState {
  // HeroUI / React Aria Select listboxes and Dropdown menus render in overlay popovers
  const menuOrListboxCandidates = root.querySelectorAll(
    '[role="menu"], [data-slot="popover-content"] [role="listbox"], [data-slot="select-popover"] [role="listbox"], .react-aria-Popover [role="listbox"]'
  );
  let hasOpenMenuOrListbox = false;
  for (const el of menuOrListboxCandidates) {
    if (isElementVisible(el)) {
      hasOpenMenuOrListbox = true;
      break;
    }
  }

  // Generic HeroUI / React Aria Popover (such as Toolbar's View & Canvas Settings popover)
  const popoverCandidates = root.querySelectorAll(
    '[data-slot="popover-content"], .react-aria-Popover'
  );
  let hasOpenPopover = false;
  for (const el of popoverCandidates) {
    if (isElementVisible(el)) {
      hasOpenPopover = true;
      break;
    }
  }

  return {
    hasOpenMenuOrListbox,
    hasOpenPopover,
  };
}

let isGlobalListenerInstalled = false;

export function ensureGlobalEscapeListener(): void {
  if (isGlobalListenerInstalled || typeof window === 'undefined') return;
  isGlobalListenerInstalled = true;

  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      // Ignore modified Escape combos
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const popupState = detectOpenNativePopups(document);
      const handled = globalEscapeStack.handleEscape(popupState);
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );
}
