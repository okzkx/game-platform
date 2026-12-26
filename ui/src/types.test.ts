import { describe, expect, it } from 'vitest';
import {
  clampUiZoom,
  designSourceLabel,
  formatPlayDuration,
  formatScore,
  isPlayableGame,
  sourceKindLabel,
  themeLabel,
} from './types';

describe('types helpers', () => {
  it('clamps ui zoom safely between 80% and 150%', () => {
    expect(clampUiZoom(0.4)).toBe(0.8);
    expect(clampUiZoom(1.30004)).toBe(1.3);
    expect(clampUiZoom(2.1)).toBe(1.5);
    expect(clampUiZoom(Number.NaN)).toBe(1.0);
  });

  it('formats play duration and scores cleanly', () => {
    expect(formatPlayDuration(0)).toBe('0 分钟');
    expect(formatPlayDuration(45)).toBe('45 秒');
    expect(formatPlayDuration(185)).toBe('3 分钟');
    expect(formatPlayDuration(3725)).toBe('1 小时 2 分');
    expect(formatScore(null)).toBe('—');
    expect(formatScore(12850)).toBe('12,850');
  });

  it('returns Chinese labels for themes and source kinds', () => {
    expect(themeLabel('light')).toBe('暖纸浅色');
    expect(themeLabel('dark')).toBe('深色模式');
    expect(themeLabel('warm_beige')).toBe('米黄羊皮纸');
    expect(sourceKindLabel('builtin')).toBe('内置 3D');
    expect(sourceKindLabel('local_dir')).toBe('本地目录');
    expect(sourceKindLabel('design_only')).toBe('设计构想');
    expect(isPlayableGame({ sourceKind: 'builtin' })).toBe(true);
    expect(isPlayableGame({ sourceKind: 'design_only' })).toBe(false);
    expect(designSourceLabel('saved')).toBe('已独立保存');
    expect(designSourceLabel('builtin_seed')).toBe('内置示例稿');
  });
});
