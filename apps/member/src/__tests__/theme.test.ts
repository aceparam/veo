import { contrastRatio } from '../test-support/contrast';
import { appSourceFiles } from '../test-support/sourceFiles';
import type { ColorToken } from '../theme/tokens';
import { colors, contrastPairs, minimumTouchTarget } from '../theme/tokens';

describe('colour tokens', () => {
  it('measures contrast the way WCAG defines it', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBe(1);
    // #767676 on white is the well-known boundary case, just over 4.5 to 1.
    expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeLessThan(4.5);
  });

  it.each(contrastPairs)(
    '$foreground on $background has a contrast ratio of at least 4.5 to 1',
    ({ foreground, background }) => {
      expect(contrastRatio(colors[foreground], colors[background])).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('leaves no colour token outside the checked pairs', () => {
    const checked = new Set<ColorToken>(
      contrastPairs.flatMap(({ foreground, background }) => [foreground, background]),
    );
    expect([...checked].sort()).toEqual(Object.keys(colors).sort());
  });

  it('is the only place a colour is written', () => {
    const colourLiteral = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i;
    const offenders = appSourceFiles()
      .filter(({ name }) => name !== 'theme/tokens.ts')
      .filter(({ text }) => colourLiteral.test(text))
      .map(({ name }) => name);
    expect(offenders).toEqual([]);
  });
});

describe('touch target token', () => {
  it('is at least 48, the Android and iOS minimum, which also covers the 24 pixel web minimum', () => {
    expect(minimumTouchTarget).toBeGreaterThanOrEqual(48);
  });
});
