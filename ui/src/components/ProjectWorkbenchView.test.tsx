import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { HostBridge } from '../host/types';
import { MockGameTransport } from '../transport';
import type { ProjectTab } from '../types';
import { ProjectWorkbenchView } from './ProjectWorkbenchView';

function createMockHost(): HostBridge {
  return {
    hostKind: 'tauri',
    canPickFiles: true,
    canControlWindow: true,
    canToggleTheme: true,
    canZoomUi: true,
    pickDirectory: vi.fn(async () => null),
    pickHtmlFile: vi.fn(async () => null),
    setWindowTitle: vi.fn(async () => {}),
    setUiZoom: vi.fn(async (z: number) => z),
    minimizeWindow: vi.fn(async () => {}),
    toggleMaximizeWindow: vi.fn(async () => false),
    setFullscreen: vi.fn(async (f: boolean) => f),
    closeWindow: vi.fn(async () => {}),
    forceCloseWindow: vi.fn(async () => {}),
    isWindowMaximized: vi.fn(async () => false),
    subscribeWindowMaximized: vi.fn(() => () => {}),
    subscribeWindowCloseRequested: vi.fn(() => () => {}),
    subscribeFileDrop: vi.fn(() => () => {}),
  };
}

describe('ProjectWorkbenchView (single-project 5-tab workflow & preview-first prompts)', () => {
  it('defaults filled Idea and Prompts blocks to Markdown preview and toggles reverse-technique drawer', async () => {
    const transport = new MockGameTransport();
    const added = await transport.addGameFromPath('F:\\demo\\tidepool', '果冻海屿', '3D 创意');
    await transport.saveGameDesign(added.game.id, {
      ideaBrief: '## 一句话核心灵感\n一池软弹晶莹透明果冻海水里的微型潮间带小岛。',
      promptTechniqueNotes: '先锁正交相机与无外罩水体',
      gameplayPrompt: '## 玩法\n触水起波与沉睡巨蟹唤醒',
      artAssetPrompt: '## 美术\n正交等距博物树脂标本',
      uiHudPrompt: '',
      audioSoundscapePrompt: '',
      techPlatformPrompt: '',
    });

    const onSelectTab = vi.fn();
    const { rerender } = render(
      <ProjectWorkbenchView
        game={added.game}
        allGames={[added.game]}
        activeTab={'idea' as ProjectTab}
        stageActiveForThisGame={false}
        immersive={false}
        transport={transport}
        hostBridge={createMockHost()}
        onSelectTab={onSelectTab}
        onPlay={vi.fn()}
        onCloseInstance={vi.fn()}
        onTogglePin={vi.fn()}
        onToggleFavorite={vi.fn()}
        onEditGame={vi.fn()}
        onRemoveGame={vi.fn(async () => {})}
        onOpenCreateIdea={vi.fn()}
        onOpenTemplateModal={vi.fn()}
        onRegistryUpdated={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    // 01 创意先行：有内容时默认渲染 Markdown 预览，不直接弹出原始 textarea
    await waitFor(() => {
      expect(
        screen.getByText('一池软弹晶莹透明果冻海水里的微型潮间带小岛。'),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('textbox', { name: '创意先行简报' })).not.toBeInTheDocument();

    // 切换到 02 提示词工坊：已填的 01/02 默认处于预览态，空白的 03/04/05 自动展开编辑框
    rerender(
      <ProjectWorkbenchView
        game={added.game}
        allGames={[added.game]}
        activeTab={'prompts' as ProjectTab}
        stageActiveForThisGame={false}
        immersive={false}
        transport={transport}
        hostBridge={createMockHost()}
        onSelectTab={onSelectTab}
        onPlay={vi.fn()}
        onCloseInstance={vi.fn()}
        onTogglePin={vi.fn()}
        onToggleFavorite={vi.fn()}
        onEditGame={vi.fn()}
        onRemoveGame={vi.fn(async () => {})}
        onOpenCreateIdea={vi.fn()}
        onOpenTemplateModal={vi.fn()}
        onRegistryUpdated={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('触水起波与沉睡巨蟹唤醒')).toBeInTheDocument();
      expect(screen.getByText('正交等距博物树脂标本')).toBeInTheDocument();
    });
    expect(screen.queryByRole('textbox', { name: '玩法提示词' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '界面与交互（UI / HUD）' })).toBeInTheDocument();

    // 点击「全部编辑」切换为编辑态，再点「全部预览」回到预览态
    fireEvent.click(screen.getByRole('button', { name: '全部编辑' }));
    expect(screen.getByRole('textbox', { name: '玩法提示词' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '全部预览' }));
    expect(screen.queryByRole('textbox', { name: '玩法提示词' })).not.toBeInTheDocument();

    // 展开 6 步反推与编排技巧抽屉
    fireEvent.click(screen.getByRole('button', { name: /6 步反推技巧/ }));
    expect(screen.getByText('先锁相机与舞台底色，再谈模型')).toBeInTheDocument();
    expect(
      screen.getByLabelText(/本项目反推与编排技巧备注/),
    ).toHaveValue('先锁正交相机与无外罩水体');
  });

  it('renders Code, Art and Docs three-column workspace in 03 AI 开发 tab', async () => {
    const transport = new MockGameTransport();
    const added = await transport.addGameFromPath('F:\\demo\\tidepool', '果冻海屿', '3D 创意');

    render(
      <ProjectWorkbenchView
        game={added.game}
        allGames={[added.game]}
        activeTab="dev"
        stageActiveForThisGame={false}
        immersive={false}
        transport={transport}
        hostBridge={createMockHost()}
        onSelectTab={vi.fn()}
        onPlay={vi.fn()}
        onCloseInstance={vi.fn()}
        onTogglePin={vi.fn()}
        onToggleFavorite={vi.fn()}
        onEditGame={vi.fn()}
        onRemoveGame={vi.fn(async () => {})}
        onOpenCreateIdea={vi.fn()}
        onOpenTemplateModal={vi.fn()}
        onRegistryUpdated={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('game.js')).toBeInTheDocument();
      expect(screen.getByText('cover.svg')).toBeInTheDocument();
      expect(screen.getByText(/README\.md/)).toBeInTheDocument();
    });
  });
});
