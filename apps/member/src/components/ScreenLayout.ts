import { createContext, useContext } from 'react';

/**
 * How a screen arranges its content.
 *
 * - `centred`: a short message in the middle of the display, as on the
 *   loading and cannot-connect screens.
 * - `form`: content starts at the top and reads from the leading edge, with
 *   buttons as wide as the column. Used wherever a person reads at length or
 *   types, so the field stays near the top when the keyboard opens.
 */
export type ScreenLayout = 'centred' | 'form';

export const ScreenLayoutContext = createContext<ScreenLayout>('centred');

/** The layout of the screen a component is in. Text and buttons arrange themselves by it. */
export function useScreenLayout(): ScreenLayout {
  return useContext(ScreenLayoutContext);
}
