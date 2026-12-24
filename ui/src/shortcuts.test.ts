import { describe, expect, it } from 'vitest';
import {
  PLATFORM_SHORTCUTS,
  findDuplicateShortcuts,
  scoreFuzzyMatch,
} from './shortcuts';

describe('platform shortcuts and fuzzy matcher', () => {
  it('keeps every registered global shortcut unique without collisions', () => {
    expect(PLATFORM_SHORTCUTS.length).toBeGreaterThanOrEqual(12);
    expect(findDuplicateShortcuts(PLATFORM_SHORTCUTS)).toEqual([]);
  });

  it('ranks exact, prefix, substring and subsequence fuzzy matches accurately', () => {
    const exact = scoreFuzzyMatch('霓虹轨道冲刺', '霓虹轨道冲刺');
    const prefix = scoreFuzzyMatch('霓虹轨道冲刺', '霓虹');
    const substr = scoreFuzzyMatch('霓虹轨道冲刺', '轨道');
    const subseq = scoreFuzzyMatch('Neon Orbit Runner', 'nor');
    const miss = scoreFuzzyMatch('浮空积木塔', 'zzz');

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(substr);
    expect(substr).toBeGreaterThan(subseq);
    expect(subseq).toBeGreaterThan(0);
    expect(miss).toBe(0);
  });
});
