import type { screen } from '@testing-library/react-native';
import type { TextStyle, ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native';

/** A rendered host element, as the testing library's queries return it. */
export type Rendered = ReturnType<typeof screen.getByTestId>;

/** The style a rendered element ends up with, whether it was given as an object or an array. */
export function styleOf(element: Rendered): ViewStyle & TextStyle {
  return StyleSheet.flatten(element.props.style as ViewStyle) ?? {};
}

/** The words of a rendered piece of text, as a person reads them. */
export function wordsOf(text: Rendered): string {
  return text.children.filter((child) => typeof child === 'string').join('');
}

/** The words of every piece of text inside `root`, in the order they appear. */
export function everythingSaidIn(root: Rendered): string[] {
  return root.queryAll((element) => element.type === 'Text').map(wordsOf);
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
 * - every piece of text, and every field a person types in, keeps font
 *   scaling on, with no cap on the scale;
 * - no text is limited to a number of lines or shrunk to fit;
 * - neither a text or a field nor anything around it has a fixed or maximum
 *   height, or clips what overflows;
 * - everything sits in a scrolling area, so content taller than the display
 *   can still be reached.
 *
 * Returns the text elements that were checked.
 */
export function expectTextCanGrowWithoutBeingCutOff(root: Rendered): Rendered[] {
  const texts = root.queryAll((element) => element.type === 'Text');
  const fields = root.queryAll((element) => element.type === 'TextInput');

  for (const text of [...texts, ...fields]) {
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

/** The roles a control of this app can have. */
export const controlRoles = ['button', 'link', 'checkbox'] as const;

/**
 * Everything a person can press or type into: every element the system
 * treats as one accessible thing that is not plain text, and every text
 * field.
 */
export function controlsIn(root: Rendered): Rendered[] {
  return root.queryAll(
    (element) =>
      element.type === 'TextInput' ||
      (element.type === 'View' && element.props.accessible === true),
  );
}

/**
 * A control offers a target of at least 48 by 48 density-independent pixels:
 * that is its own smallest size, with no fixed size that large text could
 * outgrow and no enlarged hit area standing in for a small control.
 */
export function expectTouchTarget(control: Rendered): void {
  const style = styleOf(control);
  expect(style.minWidth).toBeGreaterThanOrEqual(48);
  expect(style.minHeight).toBeGreaterThanOrEqual(48);
  expect(style.width).toBeUndefined();
  expect(style.height).toBeUndefined();
  expect(style.maxHeight).toBeUndefined();
  expect(control.props.hitSlop ?? null).toBeNull();
}
