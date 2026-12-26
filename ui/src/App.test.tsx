import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { HostBridge } from './host/types';
import { MockGameTransport } from './transport';

function createMockHost(): HostBridge & { setUiZoom: ReturnType<typeof vi.fn> } {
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

describe('App workbench, settings, import and 3D stage flow', () => {
  it('renders 游戏创意中心 subtitle, switches themes and zoom via SettingsPanel', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    expect(screen.getAllByText('游戏创意中心').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '设置面板' }));
    expect(screen.getByRole('dialog', { name: '设置面板' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /深色模式/ }));
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });

    fireEvent.click(screen.getByRole('radio', { name: '130%' }));
    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1.3);
    });

    fireEvent.click(screen.getByRole('button', { name: '关闭设置面板' }));
    fireEvent.click(screen.getByRole('button', { name: /游戏库管理/ }));
    expect(
      screen.getByRole('heading', { name: '全库分类归档、批量整理与模板孵化' }),
    ).toBeInTheDocument();
  });

  it('imports a local Three.js game, opens detail page, launches stage and returns with keepalive', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    // 打开导入游戏弹窗并输入本地路径
    fireEvent.click(screen.getByRole('button', { name: '导入游戏' }));
    const dialog = screen.getByRole('dialog', { name: '导入纯 Web 小游戏' });
    expect(dialog).toBeInTheDocument();

    const pathInput = screen.getByLabelText(/游戏目录或单文件/);
    fireEvent.change(pathInput, { target: { value: 'F:\\demo\\neon-cube' } });
    fireEvent.click(screen.getByRole('button', { name: '确认导入' }));

    // 自动切到游戏详情档案页
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'neon-cube' })).toBeInTheDocument();
    });

    // 点击「立即开玩」进入 3D 舞台并展示控制条
    fireEvent.click(screen.getByRole('button', { name: /立即开玩/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /返回档案/ })).toBeInTheDocument();
    });

    // 返回档案页后，实例仍在后台保活暂停
    fireEvent.click(screen.getByRole('button', { name: /返回档案/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /返回 3D 游戏舞台/ })).toBeInTheDocument();
    });
  });

  it('manages Hall collections, Monitor stats, Screenshot Gallery recycle delete, and Manage Library categories', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();
    const added = await transport.addGameFromPath('F:\\demo\\orbit-3d', '轨道冲刺测试', '动作跑酷');
    await transport.submitScore(added.game.id, 4280, 'S 级');
    await transport.saveScreenshot(
      added.game.id,
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
    );

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    // 1. 切换到「游戏大厅」并创建自定义合集
    fireEvent.click(screen.getByRole('tab', { name: /游戏大厅/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /探索与收藏/ })).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /新建合集/ })[0]);
    const colDialog = screen.getByRole('dialog', { name: '新建游戏合集' });
    expect(colDialog).toBeInTheDocument();
    fireEvent.change(within(colDialog).getByLabelText('合集名称'), {
      target: { value: '午休精品' },
    });
    fireEvent.click(within(colDialog).getByRole('button', { name: /轨道冲刺测试/ }));
    fireEvent.click(within(colDialog).getByRole('button', { name: '创建合集' }));

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /午休精品/ })).toBeInTheDocument();
    });

    // 2. 切换到「运行与战绩」，校验高分总榜与截图画廊灯箱及回收站删除
    fireEvent.click(screen.getByRole('tab', { name: /运行与战绩/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /活跃实例监控/ })).toBeInTheDocument();
      expect(screen.getByText('4,280')).toBeInTheDocument();
      expect(screen.getByText('游戏截图画廊（1）')).toBeInTheDocument();
    });

    const delBtn = screen.getByRole('button', { name: /删除截图/ });
    fireEvent.click(delBtn);
    fireEvent.click(screen.getByRole('button', { name: '移入回收站' }));
    await waitFor(() => {
      expect(screen.getByText('游戏截图画廊（0）')).toBeInTheDocument();
    });

    // 3. 切换到「游戏库管理」，新增自定义分类
    fireEvent.click(screen.getByRole('button', { name: /游戏库管理/ }));
    fireEvent.change(screen.getByPlaceholderText('新增自定义分类...'), {
      target: { value: '实验原型' },
    });
    fireEvent.click(screen.getByRole('button', { name: '添加分类' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '实验原型' })).toBeInTheDocument();
    });

    // 4. 验证 Ctrl+K 全局秒搜、Ctrl+/ 快捷键速查与 Alt+← 历史后退
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = screen.getByRole('dialog', { name: '全局秒搜与快捷命令' });
    expect(palette).toBeInTheDocument();
    const searchInput = within(palette).getByPlaceholderText(/搜索游戏名称/);
    fireEvent.change(searchInput, { target: { value: '深色' } });
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });

    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: '快捷键速查表' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });

    // 从「游戏库管理」按 Alt+← 返回到上一个视图「运行与战绩」
    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /活跃实例监控/ })).toBeInTheDocument();
    });
  });

  it('edits and saves all 5 core prompt blocks on dedicated Game Design page and supports prompt-only idea creation with tech template & later linking', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();
    await transport.addGameFromPath('F:\\demo\\star-run', '星轨跑酷', '动作跑酷');

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    // 1. 从游戏档案页点击「游戏设计」进入专用设计页，同时展示 5 块核心提示词
    fireEvent.click(screen.getByRole('button', { name: '游戏设计' }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: '玩法提示词' })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '美术资产提示词' })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '界面与交互（UI / HUD）' })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '音频与声景' })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '技术与平台工程' })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByRole('textbox', { name: '玩法提示词' }), {
      target: { value: '## 玩法\n三车道高速闪避与连击拾晶' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '美术资产提示词' }), {
      target: { value: '## 美术\n暖金与深靛赛博霓虹风格' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '界面与交互（UI / HUD）' }), {
      target: { value: '## HUD\n顶部连击徽章与底部按键指引' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '音频与声景' }), {
      target: { value: '## 声景\n切道滤波脉冲与拾晶递增音阶' },
    });
    // 点击 05 技术与平台工程一键套用 Three.js 离线标准模板
    fireEvent.click(screen.getByRole('button', { name: /套用 Three\.js 离线标准/ }));
    expect(
      (screen.getByRole('textbox', { name: '技术与平台工程' }) as HTMLTextAreaElement).value,
    ).toContain('/__shared__/three/three.module.min.js');
    expect(screen.getByText('已完成 5/5 块')).toBeInTheDocument();

    // 手动保存并校验预览模式渲染与单块专注切换
    fireEvent.click(screen.getByRole('button', { name: '保存设计' }));
    await waitFor(() => {
      expect(screen.getByText('已独立保存')).toBeInTheDocument();
    });

    const previewTabs = screen.getAllByRole('tab', { name: '预览' });
    fireEvent.click(previewTabs[0]);
    expect(screen.getByText('三车道高速闪避与连击拾晶')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /03 UI \/ HUD/ }));
    expect(screen.getByRole('textbox', { name: '界面与交互（UI / HUD）' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '音频与声景' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '全览（5）' }));

    // 2. 在设计页直接点击「新建灵感」创建只有提示词没有游戏的灵感构想（含展开填写 03/04 与默认 Three.js 05 预填）
    fireEvent.click(screen.getByRole('button', { name: '新建灵感' }));
    const ideaDialog = screen.getByRole('dialog', { name: '导入纯 Web 小游戏' });
    fireEvent.change(within(ideaDialog).getByLabelText('灵感 / 游戏名称'), {
      target: { value: '蒸汽浮岛拼图' },
    });
    fireEvent.change(within(ideaDialog).getByLabelText(/01\. 玩法提示词/), {
      target: { value: '旋转齿轮拼接浮岛轨道引导蒸汽火车通达灯塔' },
    });
    fireEvent.change(within(ideaDialog).getByLabelText(/02\. 美术资产提示词/), {
      target: { value: '黄铜齿轮 + 暖纸手绘云海等距 3D' },
    });
    fireEvent.click(
      within(ideaDialog).getByRole('button', { name: /展开补充 03 UI\/HUD/ }),
    );
    fireEvent.change(within(ideaDialog).getByLabelText(/03\. 界面与交互/), {
      target: { value: '毛玻璃悬浮关数与齿轮旋转提示' },
    });
    fireEvent.change(within(ideaDialog).getByLabelText(/04\. 音频与声景/), {
      target: { value: '蒸汽汽笛与黄铜齿轮咔嗒啮合声' },
    });
    fireEvent.click(within(ideaDialog).getByRole('button', { name: '创建并进入设计页' }));

    // 自动进入新灵感的游戏设计页，且自动套用 Three.js 离线模板（5/5 块全齐），显示「关联游戏本体」
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '蒸汽浮岛拼图' })).toBeInTheDocument();
      expect(screen.getByLabelText('玩法提示词')).toHaveValue(
        '旋转齿轮拼接浮岛轨道引导蒸汽火车通达灯塔',
      );
      expect(screen.getByLabelText('界面与交互（UI / HUD）')).toHaveValue(
        '毛玻璃悬浮关数与齿轮旋转提示',
      );
      expect(screen.getByLabelText('音频与声景')).toHaveValue('蒸汽汽笛与黄铜齿轮咔嗒啮合声');
      expect((screen.getByLabelText('技术与平台工程') as HTMLTextAreaElement).value).toContain(
        'Three.js 离线标准',
      );
      expect(screen.getByText('已完成 5/5 块')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '关联游戏本体' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '立即开玩' })).not.toBeInTheDocument();

    // 3. 后期制作完成后原位关联游戏目录：解锁「立即开玩」并完整保留全部 5 块提示词
    fireEvent.click(screen.getByRole('button', { name: '关联游戏本体' }));
    fireEvent.change(screen.getByLabelText('关联游戏路径或 URL'), {
      target: { value: 'F:\\demo\\steam-island' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认关联' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '立即开玩' })).toBeInTheDocument();
    });
    expect(screen.getByLabelText('玩法提示词')).toHaveValue(
      '旋转齿轮拼接浮岛轨道引导蒸汽火车通达灯塔',
    );
    expect(screen.getByLabelText('美术资产提示词')).toHaveValue('黄铜齿轮 + 暖纸手绘云海等距 3D');
    expect(screen.getByLabelText('界面与交互（UI / HUD）')).toHaveValue(
      '毛玻璃悬浮关数与齿轮旋转提示',
    );
    expect(screen.getByLabelText('音频与声景')).toHaveValue('蒸汽汽笛与黄铜齿轮咔嗒啮合声');
    expect((screen.getByLabelText('技术与平台工程') as HTMLTextAreaElement).value).toContain(
      'Three.js 离线标准',
    );
  });

  it('isolates design_only entries in MonitorStatsView and prevents remove/unmount save races', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();
    await transport.addGameFromPath('F:\\demo\\playable-1', '可玩样机', '动作跑酷');
    await transport.createDesignIdea('纯构想原型', '还没写代码', '3D 创意', {
      gameplayPrompt: '初始玩法',
    });

    const saveSpy = vi.spyOn(transport, 'saveGameDesign');

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    // 切到「运行与战绩」：纯灵感条目在快捷开玩条不出现，在总榜操作列仅显示「设计」
    fireEvent.click(screen.getByRole('tab', { name: /运行与战绩/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /活跃实例监控/ })).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '开玩 纯构想原型' })).not.toBeInTheDocument();
    const statsTable = screen.getByRole('table');
    const ideaRow = within(statsTable).getByText('纯构想原型').closest('tr');
    expect(ideaRow).not.toBeNull();
    expect(within(ideaRow!).queryByRole('button', { name: /开玩/ })).not.toBeInTheDocument();
    fireEvent.click(within(ideaRow!).getByRole('button', { name: /设计/ }));

    // 进入设计页编辑内容后直接点击「移出」，不应在卸载时触发幽灵 saveGameDesign
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: '玩法提示词' })).toHaveValue('初始玩法');
    });
    saveSpy.mockClear();
    fireEvent.change(screen.getByRole('textbox', { name: '玩法提示词' }), {
      target: { value: '还没保存就被移出的草稿' },
    });
    fireEvent.click(screen.getByRole('button', { name: '移出 纯构想原型' }));
    fireEvent.click(screen.getByRole('button', { name: '确认移出' }));

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '纯构想原型' })).not.toBeInTheDocument();
    });
    expect(saveSpy).not.toHaveBeenCalled();
  });
});
