import { Platform } from 'react-native';

import type { TextFieldInput } from '../components/TextField';

// Bringing a control into view on web, in a way that does not depend on the
// browser's engine.
//
// Left to itself, a browser that is asked to focus a field scrolls it into
// view in its own way, and the engines differ. Chromium shows the whole
// field. WebKit, which every browser on an iPhone uses, shows the place
// where the typing will go and no more: the top of the field, and its label
// above it, can be left cut off at the edge of the display. So focus is
// moved without any scrolling, and the scrolling is done here, to the whole
// of the control, the same way everywhere.

const nothingToUndo = () => undefined;

/** Where the control ends up: in the middle of the display, or only as far as it takes to show it. */
export type Placement = 'center' | 'nearest';

/**
 * Scrolls a control fully into view, on web. Give it the control itself, as
 * a ref holds it, not something found by searching the page.
 *
 * It scrolls at once, and once more when the browser is about to draw the
 * next frame. The first covers the ordinary case: asking where an element is
 * makes the browser finish laying the page out first, messages that have
 * just been added included. The second is for anything that moved the page
 * in between: a message that was added just after this was called, or a
 * browser finishing a movement of its own. Scrolling a control that is
 * already in place changes nothing.
 *
 * Returns how to call the second one off, for an effect to return.
 * Android and iOS do nothing here: there the screen's scrolling area and the
 * keyboard are the system's business.
 */
export function bringIntoView(control: unknown, placement: Placement = 'center'): () => void {
  if (Platform.OS !== 'web') return nothingToUndo;
  const element = control as Element | null;
  if (!element || typeof element.scrollIntoView !== 'function') return nothingToUndo;

  const scroll = () => {
    if (element.isConnected) element.scrollIntoView({ block: placement, inline: 'nearest' });
  };
  scroll();
  if (typeof requestAnimationFrame !== 'function') return nothingToUndo;
  const frame = requestAnimationFrame(scroll);
  return () => cancelAnimationFrame(frame);
}

/**
 * Puts the person back in a field whose content was refused, with the whole
 * field in view.
 *
 * On web the focus is moved without the browser's own scrolling
 * (`preventScroll`), and the field is then brought into view by
 * `bringIntoView`. A browser too old to know `preventScroll` scrolls its own
 * way first and is then corrected. On Android and iOS the field simply takes
 * focus.
 *
 * Returns how to call off what is still to come, for an effect to return.
 */
export function focusAndBringIntoView(input: TextFieldInput | null): () => void {
  if (!input) return nothingToUndo;
  if (Platform.OS !== 'web') {
    input.focus();
    return nothingToUndo;
  }
  (input as unknown as HTMLElement).focus({ preventScroll: true });
  return bringIntoView(input, 'center');
}
