export interface ShortcutDefinition {
  id: string;
  combo: string;
  group: '导航与检索' | '视图与布局' | '3D 舞台与外观';
  description: string;
}

export const PLATFORM_SHORTCUTS: readonly ShortcutDefinition[] = [
  {
    id: 'palette',
    combo: 'Ctrl + K',
    group: '导航与检索',
    description: '打开全局秒搜与快捷命令启动器（游戏 / 合集 / 平台动作）',
  },
  {
    id: 'history-back',
    combo: 'Alt + ←',
    group: '导航与检索',
    description: '后退到上一个访问视图或游戏档案',
  },
  {
    id: 'history-forward',
    combo: 'Alt + →',
    group: '导航与检索',
    description: '前进到下一个访问视图或游戏档案',
  },
  {
    id: 'shortcuts-help',
    combo: 'Ctrl + /',
    group: '导航与检索',
    description: '打开或关闭快捷键速查表',
  },
  {
    id: 'view-workbench',
    combo: 'Ctrl + 1',
    group: '视图与布局',
    description: '切换到「项目工作台」（单项目 5 页全生命周期流程）',
  },
  {
    id: 'view-design',
    combo: 'Ctrl + 2',
    group: '视图与布局',
    description: '直达当前项目的「02 提示词工坊」（5 块核心提示词，默认预览优先）',
  },
  {
    id: 'view-hall',
    combo: 'Ctrl + 3',
    group: '视图与布局',
    description: '切换到「游戏大厅」卡片与合集视图',
  },
  {
    id: 'view-monitor',
    combo: 'Ctrl + 4',
    group: '视图与布局',
    description: '切换到「运行与战绩」监控与截图画廊视图',
  },
  {
    id: 'view-prompt-guide',
    combo: 'Ctrl + 5',
    group: '视图与布局',
    description: '切换到「提示词规范」（AI 游戏提示词规律、反模式与模板库）',
  },
  {
    id: 'design-save',
    combo: 'Ctrl + S',
    group: '视图与布局',
    description: '在「创意先行」或「提示词工坊」立即保存当前项目修改',
  },
  {
    id: 'toggle-sidebar',
    combo: 'Ctrl + B',
    group: '视图与布局',
    description: '展开或折叠左侧游戏监控栏',
  },
  {
    id: 'toggle-settings',
    combo: 'Ctrl + ,',
    group: '视图与布局',
    description: '打开或关闭右侧独立设置面板',
  },
  {
    id: 'stage-fullscreen',
    combo: 'F11',
    group: '3D 舞台与外观',
    description: '在 3D 游戏舞台中切换沉浸全屏模式',
  },
  {
    id: 'zoom-in',
    combo: 'Ctrl + =',
    group: '3D 舞台与外观',
    description: '放大原生界面缩放（最大 150%，也可按住 Ctrl 滚动滚轮）',
  },
  {
    id: 'zoom-out',
    combo: 'Ctrl + -',
    group: '3D 舞台与外观',
    description: '缩小原生界面缩放（最小 80%）',
  },
  {
    id: 'zoom-reset',
    combo: 'Ctrl + 0',
    group: '3D 舞台与外观',
    description: '一键还原 100% 默认界面缩放',
  },
  {
    id: 'escape-layer',
    combo: 'Esc',
    group: '3D 舞台与外观',
    description: '逐层关闭弹窗、灯箱、设置面板或退出沉浸全屏',
  },
] as const;

export function findDuplicateShortcuts(
  list: readonly ShortcutDefinition[] = PLATFORM_SHORTCUTS,
): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const item of list) {
    const key = item.combo.replace(/\s+/g, '').toLowerCase();
    if (seen.has(key)) {
      duplicates.push(item.combo);
    } else {
      seen.add(key);
    }
  }
  return duplicates;
}

export function scoreFuzzyMatch(text: string, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const target = text.toLowerCase();
  if (target === q) return 100;
  if (target.startsWith(q)) return 80;
  const idx = target.indexOf(q);
  if (idx >= 0) return 60 - Math.min(idx, 30);

  // 子序列模糊匹配
  let qi = 0;
  let score = 20;
  for (let i = 0; i < target.length && qi < q.length; i += 1) {
    if (target[i] === q[qi]) {
      qi += 1;
      score += 2;
    }
  }
  return qi === q.length ? score : 0;
}
