import { Platform } from 'react-native';

/**
 * Colour tokens. Screens and components take every colour from here; a test
 * fails if a colour is written anywhere else under `src`.
 */
export const colors = {
  /** Page background. */
  background: '#FFFFFF',
  /** Headings and body text on the page background. */
  text: '#1F2933',
  /** Background of the main action button. */
  primary: '#0B5CAD',
  /** Background of the main action button while it is pressed. */
  primaryPressed: '#084A8C',
  /** Text on the main action button. */
  onPrimary: '#FFFFFF',
  /** Outline drawn around the control that has keyboard focus. */
  focusRing: '#1F2933',
  /** Text of a message saying what is wrong with a field or a form. */
  error: '#B42318',
  /** Outline of a text field, a tick box and the box around a notice. */
  border: '#5B6770',
} as const;

export type ColorToken = keyof typeof colors;

/**
 * Every foreground and background combination the app draws. A unit test
 * holds each pair to a contrast ratio of at least 4.5 to 1, and checks that
 * no colour token is left out, so a colour cannot be used without being
 * checked. Add the pair here when a component combines two tokens in a new
 * way.
 */
export const contrastPairs = [
  { foreground: 'text', background: 'background' },
  { foreground: 'primary', background: 'background' },
  { foreground: 'onPrimary', background: 'primary' },
  { foreground: 'onPrimary', background: 'primaryPressed' },
  { foreground: 'focusRing', background: 'background' },
  { foreground: 'error', background: 'background' },
  { foreground: 'border', background: 'background' },
] as const satisfies readonly { foreground: ColorToken; background: ColorToken }[];

/** Distances between and around elements, in density-independent pixels. */
export const spacing = { small: 8, medium: 16, large: 24, extraLarge: 32 } as const;

/**
 * Smallest size of anything a person presses. Android and iOS ask for 48 by
 * 48 density-independent pixels; the web minimum is 24 by 24 CSS pixels, so
 * one value covers every surface.
 */
export const minimumTouchTarget = 48;

/** The widest a column of text grows, so lines stay comfortable to read. */
export const maximumContentWidth = 560;

/** The outline every control shows while it has keyboard focus. */
export const focusOutline = {
  outlineStyle: 'solid',
  outlineWidth: 3,
  outlineOffset: 3,
  outlineColor: colors.focusRing,
} as const;

const ROOT_FONT_SIZE = 16;

/**
 * A text measurement that follows the size the person has chosen.
 *
 * On Android and iOS a plain number is already scaled by the system font
 * size, as long as font scaling is left on. On web a number would become
 * fixed pixels, which ignore the browser's text size setting, so the value is
 * given in `rem` instead. React Native's types only know the number form.
 */
function scalable(size: number): number {
  if (Platform.OS !== 'web') return size;
  return `${size / ROOT_FONT_SIZE}rem` as unknown as number;
}

/** Text styles. Sizes suit readers aged roughly 40 to 65: body text is 18. */
export const typography = {
  title: { fontSize: scalable(28), lineHeight: scalable(36), fontWeight: '700' },
  heading: { fontSize: scalable(22), lineHeight: scalable(30), fontWeight: '700' },
  body: { fontSize: scalable(18), lineHeight: scalable(28), fontWeight: '400' },
  label: { fontSize: scalable(18), lineHeight: scalable(26), fontWeight: '600' },
  button: { fontSize: scalable(18), lineHeight: scalable(24), fontWeight: '600' },
  /** The digits of a code, large and spaced so each one can be checked against the email. */
  code: { fontSize: scalable(28), lineHeight: scalable(36), fontWeight: '600', letterSpacing: 4 },
} as const;

export type TextVariant = keyof typeof typography;
