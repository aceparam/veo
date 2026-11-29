import type { screen } from '@testing-library/react-native';
import type { TextStyle, ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native';

/** A rendered host element, as the testing library's queries return it. */
export type Rendered = ReturnType<typeof screen.getByTestId>;

/** The style a rendered element ends up with, whether it was given as an object or an array. */
export function styleOf(element: Rendered): ViewStyle & TextStyle {
  return StyleSheet.flatten(element.props.style as ViewStyle) ?? {};
}

function ancestorsOf(element: Rendered): Rendered[] {
  const ancestors: Rendered[] = [];
  for (let current = element.parent; current; current = current.parent) ancestors.push(current);
  return ancestors;
}

/**
 * Jest has no layout engine, so it cannot measure whether text fits. What it
 * can prove is that nothing in the rendered tree is able to cut text off or
 * stop it growing, which is what makes text survive a large font size on a
 * device:
 *
 * - every piece of text keeps font scaling on, with no cap on the scale;
 * - no text is limited to a number of lines or shrunk to fit;
 * - neither a text nor anything around it has a fixed or maximum height, or
 *   clips what overflows;
 * - everything sits in a scrolling area, so content taller than the display
 *   can still be reached.
 *
 * Returns the text elements that were checked.
 */
export function expectTextCanGrowWithoutBeingCutOff(root: Rendered): Rendered[] {
  const texts = root.queryAll((element) => element.type === 'Text');

  for (const text of texts) {
    expect(text.props.allowFontScaling).not.toBe(false);
    expect(text.props.maxFontSizeMultiplier ?? null).toBeNull();
    expect(text.props.numberOfLines ?? null).toBeNull();
    expect(text.props.adjustsFontSizeToFit ?? false).toBe(false);

    const ancestors = ancestorsOf(text);
    for (const element of [text, ...ancestors]) {
      const style = styleOf(element);
      expect(style.height).toBeUndefined();
      expect(style.maxHeight).toBeUndefined();
      expect(style.overflow ?? 'visible').toBe('visible');
    }
    expect(ancestors.map((element) => element.type)).toContain('RCTScrollView');
  }
  return texts;
}
