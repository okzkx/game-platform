import React, { useEffect, useMemo, useState } from 'react';
import { scoreFuzzyMatch } from '../shortcuts';
import {
  isPlayableGame,
  sourceKindLabel,
  type ActiveGameInstance,
  type GameCollection,
  type GameEntry,
  type MainView,
  type ThemeId,
} from '../types';
import {
  IconActivity,
  IconBook,
  IconCube,
  IconDesign,
  IconGamepad,
  IconHall,
  IconManage,
  IconPlay,
  IconPlus,
  IconSearch,
  IconSettings,
  IconStop,
  IconX,
} from './Icons';

interface PaletteItem {
  id: string;
  kind: 'game' | 'collection' | 'action';
  title: string;
  subtitle: string;
  badge?: string;
  kbd?: string;
  keywords: string;
  game?: GameEntry;
  run: (directPlay?: boolean) => void;
}

interface PaletteModalProps {
  games: GameEntry[];
  collections: GameCollection[];
  activeInstances: Record<string, ActiveGameInstance>;
  clickDirectPlay: boolean;
  onInspectGame: (game: GameEntry) => void;
  onPlayGame: (game: GameEntry) => void;
  onOpenDesign: (game: GameEntry) => void;
  onSelectView: (view: MainView) => void;
  onOpenManage: () => void;
  onOpenImport: () => void;
  onOpenTemplate: () => void;
  onOpenCreateDesign: () => void;
  onOpenCreateCollection: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
  onSwitchTheme: (theme: ThemeId) => void;
  onCloseBackgroundGames: () => void;
  onClose: () => void;
}

export const PaletteModal: React.FC<PaletteModalProps> = ({
  games,
  collections,
  activeInstances,
  clickDirectPlay,
  onInspectGame,
  onPlayGame,
  onOpenDesign,
  onSelectView,
  onOpenManage,
  onOpenImport,
  onOpenTemplate,
  onOpenCreateDesign,
  onOpenCreateCollection,
  onOpenSettings,
  onOpenShortcuts,
  onSwitchTheme,
  onCloseBackgroundGames,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    for (const g of games) {
      const inst = activeInstances[g.id];
      const playable = isPlayableGame(g);
      list.push({
        id: `game:${g.id}`,
        kind: 'game',
        title: g.name,
        subtitle: `${g.category} · ${sourceKindLabel(g.sourceKind)}${
          inst ? (inst.status === 'playing' ? ` · 运行中 ${inst.fps} FPS` : ' · 后台保活') : ''
        }`,
        badge: g.sourceKind === 'builtin' ? '内置 3D' : g.sourceKind === 'design_only' ? '设计构想' : g.category,
        keywords: `${g.name} ${g.subtitle} ${g.category} ${g.tags.join(' ')} ${g.engineTags.join(' ')} ${g.rootPath}`,
        game: g,
        run: (directPlay) => {
          onClose();
          if (!playable) {
            onOpenDesign(g);
            return;
          }
          if (directPlay || clickDirectPlay) onPlayGame(g);
          else onInspectGame(g);
        },
      });
    }

    for (const c of collections) {
      list.push({
        id: `col:${c.id}`,
        kind: 'collection',
        title: `合集：${c.name}`,
        subtitle: c.description || `包含 ${c.gameIds.length} 款游戏 · 前往游戏大厅查看`,
        badge: '游戏合集',
        keywords: `${c.name} ${c.description} 合集 游单`,
        run: () => {
          onClose();
          onSelectView('hall');
        },
      });
    }

    const actions: Omit<PaletteItem, 'kind'>[] = [
      {
        id: 'act:workbench',
        title: '切换到「项目工作台」',
        subtitle: '在单项目内流转创意先行、提示词工坊、AI 开发、运行游玩与数据记录',
        kbd: 'Ctrl+1',
        keywords: '项目 游玩 工作台 workbench stage detail',
        run: () => {
          onClose();
          onSelectView('workbench');
        },
      },
      {
        id: 'act:design',
        title: '直达当前项目的「02 提示词工坊」',
        subtitle: '预览、编辑与复制当前项目的 5 块核心设计提示词（默认预览优先）',
        kbd: 'Ctrl+2',
        keywords: '游戏 设计 提示词 玩法 美术 资产 ui hud 音频 声景 技术 工程 prompt design',
        run: () => {
          onClose();
          onSelectView('design');
        },
      },
      {
        id: 'act:hall',
        title: '切换到「游戏大厅」',
        subtitle: '浏览封面卡片网格、最近游玩与游单合集',
        kbd: 'Ctrl+3',
        keywords: '游戏 大厅 hall cards collections',
        run: () => {
          onClose();
          onSelectView('hall');
        },
      },
      {
        id: 'act:monitor',
        title: '切换到「运行与战绩」与截图画廊',
        subtitle: '管控活跃 WebGL 实例、高分排行与截图画廊',
        kbd: 'Ctrl+4',
        keywords: '运行 战绩 监控 截图 画廊 monitor stats gallery',
        run: () => {
          onClose();
          onSelectView('monitor');
        },
      },
      {
        id: 'act:prompt-guide',
        title: '切换到「提示词规范」（AI 游戏开发规律库）',
        subtitle: '查阅 8 章 32 条实战提示词规律、反模式红线、即拷模板与自沉淀规则',
        kbd: 'Ctrl+5',
        keywords: '提示词 规范 规律 反模式 模板 清单 prompt guide spec playbook 经验',
        run: () => {
          onClose();
          onSelectView('prompt_guide');
        },
      },
      {
        id: 'act:new-design-idea',
        title: '新建纯提示词游戏灵感设计',
        subtitle: '无需游戏本体，先记录 5 块核心开发提示词后续再制作',
        keywords: '新建 灵感 设计 纯提示词 构想 idea prompt design',
        run: () => {
          onClose();
          onOpenCreateDesign();
        },
      },
      {
        id: 'act:manage',
        title: '打开「游戏库管理中心」',
        subtitle: '批量归类、新增自定义分类与维护游戏清册',
        keywords: '游戏库 管理 分类 manage library',
        run: () => {
          onClose();
          onOpenManage();
        },
      },
      {
        id: 'act:import',
        title: '导入本地 Three.js 游戏 / 单文件 HTML / URL',
        subtitle: '打开智能探测导入向导',
        keywords: '导入 添加 本地 目录 html url import add',
        run: () => {
          onClose();
          onOpenImport();
        },
      },
      {
        id: 'act:template',
        title: '一键新建 Three.js 游戏模板',
        subtitle: '在指定目录生成可玩纯 Web Three.js 样板并自动入库',
        keywords: '新建 模板 脚手架 three.js template scaffold',
        run: () => {
          onClose();
          onOpenTemplate();
        },
      },
      {
        id: 'act:new-collection',
        title: '新建游戏合集（游单）',
        subtitle: '把常玩或同风格 3D 小游戏整理进自定义合集',
        keywords: '新建 合集 游单 collection',
        run: () => {
          onClose();
          onOpenCreateCollection();
        },
      },
      {
        id: 'act:settings',
        title: '打开右侧独立设置面板',
        subtitle: '调节主题、原生缩放、WebGL 保活上限与托盘行为',
        kbd: 'Ctrl+,',
        keywords: '设置 偏好 缩放 托盘 settings preferences',
        run: () => {
          onClose();
          onOpenSettings();
        },
      },
      {
        id: 'act:shortcuts',
        title: '查看快捷键速查表',
        subtitle: '浏览全部键盘流快捷操作',
        kbd: 'Ctrl+/',
        keywords: '快捷键 帮助 键盘 shortcuts help',
        run: () => {
          onClose();
          onOpenShortcuts();
        },
      },
      {
        id: 'act:theme-light',
        title: '切换主题：暖纸浅色（默认）',
        subtitle: '暖米画布配象牙白浮卡',
        keywords: '主题 暖纸 浅色 theme light',
        run: () => {
          onClose();
          onSwitchTheme('light');
        },
      },
      {
        id: 'act:theme-dark',
        title: '切换主题：深色模式',
        subtitle: '低眩光炭黑工作台',
        keywords: '主题 深色 夜间 theme dark',
        run: () => {
          onClose();
          onSwitchTheme('dark');
        },
      },
      {
        id: 'act:theme-beige',
        title: '切换主题：米黄羊皮纸',
        subtitle: '温润纸面柔和对比',
        keywords: '主题 米黄 羊皮纸 theme warm beige',
        run: () => {
          onClose();
          onSwitchTheme('warm_beige');
        },
      },
      {
        id: 'act:free-bg',
        title: '释放全部后台保活 WebGL 实例',
        subtitle: '卸载后台暂停的游戏 iframe，立即释放显存',
        keywords: '释放 后台 显存 关闭 webgl free close',
        run: () => {
          onClose();
          onCloseBackgroundGames();
        },
      },
    ];

    for (const act of actions) {
      list.push({ ...act, kind: 'action' });
    }
    return list;
  }, [
    games,
    collections,
    activeInstances,
    clickDirectPlay,
    onInspectGame,
    onPlayGame,
    onOpenDesign,
    onSelectView,
    onOpenManage,
    onOpenImport,
    onOpenTemplate,
    onOpenCreateDesign,
    onOpenCreateCollection,
    onOpenSettings,
    onOpenShortcuts,
    onSwitchTheme,
    onCloseBackgroundGames,
    onClose,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return items;
    return items
      .map((item) => ({
        item,
        score: Math.max(
          scoreFuzzyMatch(item.title, q) * 1.2,
          scoreFuzzyMatch(item.keywords, q),
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);
  }, [items, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const clampedIdx = filtered.length === 0 ? 0 : Math.min(activeIdx, filtered.length - 1);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) setActiveIdx((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[clampedIdx];
      if (target) target.run(e.shiftKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const renderIcon = (item: PaletteItem) => {
    if (item.kind === 'game') {
      return item.game && !isPlayableGame(item.game) ? <IconDesign size={14} /> : <IconCube size={14} />;
    }
    if (item.kind === 'collection') return <IconHall size={14} />;
    if (item.id === 'act:workbench') return <IconGamepad size={14} />;
    if (item.id === 'act:design' || item.id === 'act:new-design-idea') return <IconDesign size={14} />;
    if (item.id === 'act:hall') return <IconHall size={14} />;
    if (item.id === 'act:monitor') return <IconActivity size={14} />;
    if (item.id === 'act:prompt-guide') return <IconBook size={14} />;
    if (item.id === 'act:manage') return <IconManage size={14} />;
    if (item.id === 'act:settings') return <IconSettings size={14} />;
    if (item.id === 'act:free-bg') return <IconStop size={13} />;
    return <IconPlus size={13} />;
  };

  return (
    <div className="gp-modal-backdrop" onClick={onClose}>
      <div
        className="gp-palette-box"
        role="dialog"
        aria-modal="true"
        aria-label="全局秒搜与快捷命令"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="gp-palette-input-row">
          <IconSearch size={15} />
          <input
            type="text"
            className="gp-palette-input"
            placeholder="搜索游戏名称、分类、标签、合集或输入命令（如「深色」「模板」「截图」）..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <button type="button" className="gp-icon-btn" onClick={onClose} aria-label="关闭检索">
            <IconX size={13} />
          </button>
        </div>

        <div className="gp-palette-list gp-scroll-col" role="listbox" aria-label="检索结果">
          {filtered.length === 0 ? (
            <div className="gp-empty-inline" style={{ margin: 12 }}>
              没有匹配「{query}」的游戏或命令
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === clampedIdx;
              return (
                <div
                  key={item.id}
                  role="option"
                  aria-selected={active}
                  className={`gp-palette-item ${active ? 'is-active' : ''}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => item.run(false)}
                >
                  <span className="gp-palette-ico">{renderIcon(item)}</span>
                  <div className="gp-palette-text">
                    <div className="gp-palette-title">{item.title}</div>
                    <div className="gp-palette-sub">{item.subtitle}</div>
                  </div>
                  <div className="gp-palette-right">
                    {item.game && isPlayableGame(item.game) && (
                      <button
                        type="button"
                        className="gp-btn gp-btn-sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          item.run(true);
                        }}
                        title="直接进入 3D 游戏舞台 (Shift+Enter)"
                      >
                        <IconPlay size={10} />
                        <span>开玩</span>
                      </button>
                    )}
                    {item.game && !isPlayableGame(item.game) && (
                      <span className="gp-pill">设计构想</span>
                    )}
                    {item.badge && !item.game && <span className="gp-pill">{item.badge}</span>}
                    {item.kbd && <span className="gp-kbd">{item.kbd}</span>}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="gp-palette-foot">
          <span>
            <span className="gp-kbd">↑ ↓</span> 选择 · <span className="gp-kbd">Enter</span> 打开 ·{' '}
            <span className="gp-kbd">Shift + Enter</span> 游戏直开
          </span>
          <span>
            <span className="gp-kbd">Esc</span> 关闭
          </span>
        </div>
      </div>
    </div>
  );
};
