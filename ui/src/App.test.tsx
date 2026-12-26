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

  it('imports a local Three.js game, navigates all 5 project tabs, launches stage and returns with keepalive', async () => {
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

    // 自动切到单项目工作台（03 AI 开发页展示代码/美术/文档）
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'neon-cube' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /01.*创意先行/ })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /02.*提示词工坊/ })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /03.*AI 开发/ })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /04.*运行游玩/ })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /05.*数据记录/ })).toBeInTheDocument();
      expect(screen.getByText('game.js')).toBeInTheDocument();
    });

    // 切到「05 数据记录」核验项目专属高分/存档与截图画廊
    fireEvent.click(screen.getByRole('tab', { name: /05.*数据记录/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '本项目历史高分榜' })).toBeInTheDocument();
      expect(screen.getByText('本项目截图画廊（0）')).toBeInTheDocument();
    });

    // 点击「立即开玩」进入 04 运行游玩 3D 舞台并展示控制条
    fireEvent.click(screen.getByRole('button', { name: /立即开玩/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /返回档案/ })).toBeInTheDocument();
    });

    // 返回后，实例仍在后台保活暂停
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

  it('edits and previews 01 Idea + 02 Prompts (preview-first) inside single project and links source in 03 AI Dev without splitting cards', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();
    await transport.addGameFromPath('F:\\demo\\star-run', '星轨跑酷', '动作跑酷');

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    // 1. 在同一项目内点击「02 提示词工坊」，空白块自动展开编辑
    fireEvent.click(screen.getByRole('tab', { name: /02.*提示词工坊/ }));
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

    // 手动保存并一键切「全部预览」渲染 Markdown
    fireEvent.click(screen.getByRole('button', { name: '保存设计' }));
    await waitFor(() => {
      expect(screen.getByText('已独立保存')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '全部预览' }));
    expect(screen.getByText('三车道高速闪避与连击拾晶')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '玩法提示词' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /03 UI \/ HUD/ }));
    expect(screen.getByText('顶部连击徽章与底部按键指引')).toBeInTheDocument();
    expect(screen.queryByText('切道滤波脉冲与拾晶递增音阶')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '全览（5）' }));

    // 2. 切到「01 创意先行」新建一条纯构想项目（含 00 创意简报 + 5/5 块提示词）
    fireEvent.click(screen.getByRole('tab', { name: /01.*创意先行/ }));
    fireEvent.click(screen.getByRole('button', { name: '新建创意项目' }));
    const ideaDialog = screen.getByRole('dialog', { name: '导入纯 Web 小游戏' });
    fireEvent.change(within(ideaDialog).getByLabelText('灵感 / 游戏名称'), {
      target: { value: '蒸汽浮岛拼图' },
    });
    fireEvent.change(within(ideaDialog).getByLabelText(/00\. 创意先行简报/), {
      target: { value: '黄铜蒸汽浮岛拼接核心灵感' },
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

    // 严格默认预览优先：已填的 5/5 块直接以美观 Markdown 预览呈现，且可点「关联游戏本体」进入 03 AI 开发
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '蒸汽浮岛拼图' })).toBeInTheDocument();
      expect(
        screen.getByText('旋转齿轮拼接浮岛轨道引导蒸汽火车通达灯塔'),
      ).toBeInTheDocument();
      expect(screen.getByText('毛玻璃悬浮关数与齿轮旋转提示')).toBeInTheDocument();
      expect(screen.getByText('蒸汽汽笛与黄铜齿轮咔嗒啮合声')).toBeInTheDocument();
      expect(screen.getByText('已完成 5/5 块')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '关联游戏本体' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('textbox', { name: '玩法提示词' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '立即开玩' })).not.toBeInTheDocument();

    // 3. 在同一项目的「03 AI 开发」原位关联游戏目录：解锁「立即开玩」并完整保留全部提示词
    fireEvent.click(screen.getByRole('button', { name: '关联游戏本体' }));
    fireEvent.change(screen.getByLabelText('关联游戏路径或 URL'), {
      target: { value: 'F:\\demo\\steam-island' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认关联' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '立即开玩' })).toBeInTheDocument();
    });

    // 切回 02 提示词工坊核验全部提示词完整无损保留且依然默认预览态
    fireEvent.click(screen.getByRole('tab', { name: /02.*提示词工坊/ }));
    await waitFor(() => {
      expect(
        screen.getByText('旋转齿轮拼接浮岛轨道引导蒸汽火车通达灯塔'),
      ).toBeInTheDocument();
      expect(screen.getByText('黄铜齿轮 + 暖纸手绘云海等距 3D')).toBeInTheDocument();
      expect(screen.getByText('毛玻璃悬浮关数与齿轮旋转提示')).toBeInTheDocument();
      expect(screen.getByText('蒸汽汽笛与黄铜齿轮咔嗒啮合声')).toBeInTheDocument();
    });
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

    // 进入 02 提示词工坊（默认预览态）→ 点「全部编辑」修改后直接移出，不应在卸载时触发幽灵 saveGameDesign
    await waitFor(() => {
      expect(screen.getByText('初始玩法')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '全部编辑' }));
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

  it('opens PromptGuide view via TopBar, Ctrl+5, and 02 提示词工坊 cross-link', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();
    await transport.addGameFromPath('F:\\demo\\tidepool-ref', '海屿参考', '3D 创意');

    render(<App transport={transport} hostBridge={host} />);

    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    // 从顶栏切入「提示词规范」专页
    fireEvent.click(screen.getByRole('tab', { name: /提示词规范/ }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: '怎样写提示词，才能做出一款好看的游戏' }),
      ).toBeInTheDocument();
    });

    // 一键跳回当前项目的「02 提示词工坊」
    fireEvent.click(screen.getByRole('button', { name: /返回「海屿参考」工坊/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /6 步反推技巧/ })).toBeInTheDocument();
    });

    // 从「02 提示词工坊」点击「提示词规范」直达规范专页
    fireEvent.click(screen.getByRole('button', { name: '提示词规范' }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: '怎样写提示词，才能做出一款好看的游戏' }),
      ).toBeInTheDocument();
    });

    // 切到游戏大厅后再用 Ctrl+5 直切提示词规范
    fireEvent.click(screen.getByRole('tab', { name: /游戏大厅/ }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /探索与收藏/ })).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: '5', ctrlKey: true });
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: '怎样写提示词，才能做出一款好看的游戏' }),
      ).toBeInTheDocument();
    });
  });
});
