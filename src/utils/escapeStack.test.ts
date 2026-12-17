import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEscapeStack,
  ESCAPE_PRIORITY,
  isPopupElementActive,
  shouldYieldEscapeToNativePopup,
} from './escapeStack';

const NO_POPUPS = { hasOpenMenuOrListbox: false, hasOpenPopover: false };

test('nested modals close in LIFO order one Escape press at a time', () => {
  const stack = createEscapeStack();
  const events: string[] = [];

  const baseModalId = stack.register(() => {
    events.push('close-cable-schedule');
    stack.unregister(baseModalId);
  }, ESCAPE_PRIORITY.MODAL);

  const nestedModalId = stack.register(() => {
    events.push('close-cable-library');
    stack.unregister(nestedModalId);
  }, ESCAPE_PRIORITY.MODAL);

  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.deepEqual(events, ['close-cable-library']);
  assert.equal(stack.size(), 1);

  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.deepEqual(events, ['close-cable-library', 'close-cable-schedule']);
  assert.equal(stack.size(), 0);

  assert.equal(stack.handleEscape(NO_POPUPS), false);
});

test('inline cancelable form inside a modal cancels before closing the modal', () => {
  const stack = createEscapeStack();
  const events: string[] = [];

  const modalId = stack.register(() => {
    events.push('close-modal');
    stack.unregister(modalId);
  }, ESCAPE_PRIORITY.MODAL);

  const inlineFormId = stack.register(() => {
    events.push('cancel-inline-form');
    stack.unregister(inlineFormId);
  }, ESCAPE_PRIORITY.INLINE_CANCEL);

  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.deepEqual(events, ['cancel-inline-form']);

  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.deepEqual(events, ['cancel-inline-form', 'close-modal']);
});

test('higher-priority inline cancel cancels even if registered before lower-priority panel', () => {
  const stack = createEscapeStack();
  const events: string[] = [];

  const panelId = stack.register(() => {
    events.push('close-inspector');
    stack.unregister(panelId);
  }, ESCAPE_PRIORITY.PANEL);

  const toolId = stack.register(() => {
    events.push('exit-symbol-tool');
    stack.unregister(toolId);
  }, ESCAPE_PRIORITY.TOOL);

  const gestureId = stack.register(() => {
    events.push('cancel-wiring');
    stack.unregister(gestureId);
  }, ESCAPE_PRIORITY.GESTURE);

  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.deepEqual(events, ['cancel-wiring', 'close-inspector', 'exit-symbol-tool']);
});

test('yields to open Select listbox or Dropdown menu regardless of modal stack', () => {
  const stack = createEscapeStack();
  let dismissed = false;

  stack.register(() => {
    dismissed = true;
  }, ESCAPE_PRIORITY.INLINE_CANCEL);

  const handled = stack.handleEscape({
    hasOpenMenuOrListbox: true,
    hasOpenPopover: true,
  });

  assert.equal(handled, false);
  assert.equal(dismissed, false);
});

test('yields to open generic Popover over floating canvas panel, but allows inline cancel inside Popover', () => {
  assert.equal(
    shouldYieldEscapeToNativePopup(
      { priority: ESCAPE_PRIORITY.PANEL },
      { hasOpenMenuOrListbox: false, hasOpenPopover: true }
    ),
    true
  );

  assert.equal(
    shouldYieldEscapeToNativePopup(
      { priority: ESCAPE_PRIORITY.POPOVER_INLINE_CANCEL },
      { hasOpenMenuOrListbox: false, hasOpenPopover: true }
    ),
    false
  );

  assert.equal(
    shouldYieldEscapeToNativePopup(
      { priority: ESCAPE_PRIORITY.MODAL },
      { hasOpenMenuOrListbox: false, hasOpenPopover: true }
    ),
    false
  );
});

test('updating callback keeps original registration order', () => {
  const stack = createEscapeStack();
  const events: string[] = [];

  const first = stack.register(() => events.push('first-v1'), ESCAPE_PRIORITY.PANEL);
  const second = stack.register(() => events.push('second'), ESCAPE_PRIORITY.PANEL);
  stack.update(first, () => events.push('first-v2'));

  assert.equal(stack.handleEscape(NO_POPUPS), true);
  stack.unregister(second);
  assert.equal(stack.handleEscape(NO_POPUPS), true);
  assert.deepEqual(events, ['second', 'first-v2']);
});

test('ignores exiting or hidden popup elements during close transitions', () => {
  const activeMenu = {
    hidden: false,
    getAttribute: () => null,
    closest: () => null,
  };
  assert.equal(isPopupElementActive(activeMenu), true);

  const menuInsideExitingPopover = {
    hidden: false,
    getAttribute: () => null,
    closest: () => ({}),
  };
  assert.equal(isPopupElementActive(menuInsideExitingPopover), false);

  const exitingPopover = {
    hidden: false,
    getAttribute: (name: string) => (name === 'data-exiting' ? 'true' : null),
    closest: () => null,
  };
  assert.equal(isPopupElementActive(exitingPopover), false);
});
