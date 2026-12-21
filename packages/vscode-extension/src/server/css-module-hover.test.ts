import { parse } from '@g-casau/rsfc-core';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { findCssModuleHover } from './css-module-hover';

function hover(source: string, target: string) {
  return findCssModuleHover(ts, parse(source, { filename: 'fixture.rsfc' }), source.indexOf(target) + 1);
}

describe('CSS Module rule hover', () => {
  it('shows the original, complete rule for a camelCase alias', () => {
    const source = '<template><p className={styles.myCard}/></template>' +
      '<style module>@media (min-width: 50em) { .my-card:hover { color: green; } }</style>';
    const result = hover(source, 'myCard');
    expect(result?.rule).toBe('.my-card:hover { color: green; }');
    expect(source.slice(result?.start, result?.end)).toBe('myCard');
  });

  it('supports bracket access on named modules and respects authored collision winners', () => {
    const source = '<template><p className={theme["foo-bar"] + theme.fooBar}/></template>' +
      '<style module="theme">.foo-bar { color: blue; } .fooBar { color: red; }</style>';
    expect(hover(source, '"foo-bar"')?.rule).toBe('.foo-bar { color: blue; }');
    expect(hover(source, 'fooBar')?.rule).toBe('.fooBar { color: red; }');
  });

  it('does not mistake raw JSX text or an unknown property for class access', () => {
    const source = '<template><p title={styles.missing}>styles.real</p></template><style module>.real {}</style>';
    expect(hover(source, 'real')).toBeUndefined();
    expect(hover(source, 'missing')).toBeUndefined();
  });
});
