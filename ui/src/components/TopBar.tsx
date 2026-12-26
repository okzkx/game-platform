import React from 'react';
import { sourceKindLabel, type GameEntry, type MainView } from '../types';
import {
  IconActivity,
  IconBook,
  IconCube,
  IconGamepad,
  IconHall,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconWinClose,
  IconWinMaximize,
  IconWinMinimize,
  IconWinRestore,
} from './Icons';

interface TopBarProps {
  sidebarCollapsed: boolean;
  activeGame: GameEntry | null;
  activeView: MainView;
  refreshing: boolean;
  settingsOpen?: boolean;
  showWindowControls: boolean;
  windowMaximized: boolean;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onToggleSidebar: () => void;
  onSelectView: (view: MainView) => void;
  onRefresh: () => void;
  onOpenAddModal: () => void;
  onOpenPalette?: () => void;
  onToggleSettings?: () => void;
  onMinimizeWindow: () => void;
  onToggleMaximizeWindow: () => void;
  onCloseWindow: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  sidebarCollapsed,
  activeGame,
  activeView,
  refreshing,
  settingsOpen = false,
  showWindowControls,
  windowMaximized,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  onToggleSidebar,
  onSelectView,
  onRefresh,
  onOpenAddModal,
  onOpenPalette,
  onToggleSettings,
  onMinimizeWindow,
  onToggleMaximizeWindow,
  onCloseWindow,
}) => {
  const dragOff = showWindowControls ? 'false' : undefined;

  return (
    <header
      className={`gp-topbar ${showWindowControls ? 'has-win-controls' : ''} ${
        activeGame ? 'has-active-game' : ''
      }`}
      data-tauri-drag-region={showWindowControls ? 'deep' : undefined}
    >
      <div className="gp-topbar-left">
        <button
          type="button"
          className={`gp-icon-btn ${!sidebarCollapsed ? 'is-active' : ''}`}
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? '展开左侧游戏栏 (Ctrl+B)' : '收起左侧游戏栏 (Ctrl+B)'}
          aria-label="切换左侧游戏栏"
        >
          <IconSidebar size={14} />
        </button>

        {onGoBack && onGoForward && (
          <div className="gp-nav-btns">
            <button
              type="button"
              className="gp-icon-btn"
              disabled={!canGoBack}
              onClick={onGoBack}
              title="后退 (Alt+←)"
              aria-label="后退"
            >
              ←
            </button>
            <button
              type="button"
              className="gp-icon-btn"
              disabled={!canGoForward}
              onClick={onGoForward}
              title="前进 (Alt+→)"
              aria-label="前进"
            >
              →
            </button>
          </div>
        )}

        <span className="gp-brand" title="game-platform · 游戏创意中心">
          <span className="gp-brand-ico" aria-hidden="true">
            <IconCube size={13} />
          </span>
          <span className="gp-brand-text">game-platform</span>
          <span className="gp-brand-sub">游戏创意中心</span>
        </span>

        {activeGame && (
          <>
            <span className="gp-crumb-sep">/</span>
            <div className="gp-active-crumb">
              <span className="gp-active-name" title={activeGame.name}>
                {activeGame.name}
              </span>
              <span className="gp-pill gp-topbar-pill">
                {sourceKindLabel(activeGame.sourceKind)}
              </span>
            </div>
          </>
        )}
      </div>

      <nav className="gp-topbar-center" aria-label="主视图切换">
        <div className="gp-topic-tabs" role="tablist" data-tauri-drag-region={dragOff}>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'workbench' || activeView === 'design'}
            className={`gp-topic-tab ${
              activeView === 'workbench' || activeView === 'design' ? 'is-active' : ''
            }`}
            onClick={() => onSelectView('workbench')}
          >
            <IconGamepad size={13} />
            <span className="gp-topic-tab-label" data-label="项目工作台">
              项目工作台
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'hall'}
            className={`gp-topic-tab ${activeView === 'hall' ? 'is-active' : ''}`}
            onClick={() => onSelectView('hall')}
          >
            <IconHall size={13} />
            <span className="gp-topic-tab-label" data-label="游戏大厅">
              游戏大厅
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'monitor'}
            className={`gp-topic-tab ${activeView === 'monitor' ? 'is-active' : ''}`}
            onClick={() => onSelectView('monitor')}
          >
            <IconActivity size={13} />
            <span className="gp-topic-tab-label" data-label="运行与战绩">
              运行与战绩
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'prompt_guide'}
            className={`gp-topic-tab ${activeView === 'prompt_guide' ? 'is-active' : ''}`}
            onClick={() => onSelectView('prompt_guide')}
          >
            <IconBook size={13} />
            <span className="gp-topic-tab-label" data-label="提示词规范">
              提示词规范
            </span>
          </button>
        </div>
      </nav>

      <div className="gp-topbar-right">
        {onOpenPalette && (
          <button
            type="button"
            className="gp-btn gp-btn-subtle"
            onClick={onOpenPalette}
            title="全局秒搜与快捷命令 (Ctrl+K)"
            aria-label="全局检索"
          >
            <IconSearch size={12} />
            <span className="gp-btn-hide-narrow">检索</span>
            <span className="gp-topbar-kbd">Ctrl+K</span>
          </button>
        )}

        <button
          type="button"
          className="gp-icon-btn"
          onClick={onRefresh}
          disabled={refreshing}
          title="刷新游戏库与战绩状态"
          aria-label="刷新"
        >
          <IconRefresh size={13} />
        </button>

        <button
          type="button"
          className="gp-btn"
          onClick={onOpenAddModal}
          title="导入本地 Three.js 游戏、单文件 HTML 或开发服 URL"
        >
          <IconPlus size={12} />
          <span>导入游戏</span>
        </button>

        {onToggleSettings && (
          <button
            type="button"
            className={`gp-btn gp-btn-subtle gp-settings-trigger ${settingsOpen ? 'is-active' : ''}`}
            onClick={onToggleSettings}
            title="打开或关闭设置面板（主题、缩放与游玩偏好 · Ctrl+,）"
            aria-label="设置面板"
            aria-expanded={settingsOpen}
          >
            <IconSettings size={13} />
            <span>设置</span>
          </button>
        )}
      </div>

      {showWindowControls && (
        <div
          className="gp-win-controls"
          role="group"
          aria-label="窗口控制"
          data-tauri-drag-region="false"
        >
          <button
            type="button"
            className="gp-win-btn"
            onClick={onMinimizeWindow}
            title="最小化"
            aria-label="最小化窗口"
          >
            <IconWinMinimize size={12} />
          </button>
          <button
            type="button"
            className="gp-win-btn"
            onClick={onToggleMaximizeWindow}
            title={windowMaximized ? '向下还原' : '最大化'}
            aria-label={windowMaximized ? '向下还原窗口' : '最大化窗口'}
          >
            {windowMaximized ? <IconWinRestore size={12} /> : <IconWinMaximize size={12} />}
          </button>
          <button
            type="button"
            className="gp-win-btn is-close"
            onClick={onCloseWindow}
            title="关闭"
            aria-label="关闭窗口"
          >
            <IconWinClose size={12} />
          </button>
        </div>
      )}
    </header>
  );
};
