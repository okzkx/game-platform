import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MockGameTransport } from '../transport';
import { PromptGuideView } from './PromptGuideView';

describe('PromptGuideView (AI game prompt specification & custom lessons)', () => {
  it('renders 8 chapters, filters rules by keyword/section/priority, switches subviews, and persists custom rules', async () => {
    const transport = new MockGameTransport();
    const onNotify = vi.fn();

    render(
      <PromptGuideView
        transport={transport}
        activeGame={null}
        onNotify={onNotify}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: '怎样写提示词，才能做出一款好看的游戏' }),
      ).toBeInTheDocument();
    });

    // 章节目录与内置规则呈现
    expect(screen.getByRole('heading', { name: '五块结构与双总监分工' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '视觉反模式红线清单' })).toBeInTheDocument();
    expect(screen.getByText(/用硬尺寸与比例锁死主体体量/)).toBeInTheDocument();

    // 按关键词过滤
    const searchInput = screen.getByLabelText('搜索提示词规范');
    fireEvent.change(searchInput, { target: { value: 'ToneMapping' } });
    expect(screen.getByText(/显示空间直出，绕过 ToneMapping/)).toBeInTheDocument();
    expect(screen.queryByText(/分区指针交互必须严格互斥/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /重置筛选/ }));
    expect(screen.getByText(/分区指针交互必须严格互斥/)).toBeInTheDocument();

    // 切换到「好坏提示词对照表」
    fireEvent.click(screen.getByRole('tab', { name: '好坏提示词对照表' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText(/踩坑模糊写法/)).toBeInTheDocument();

    // 切换到「即拷模板与发稿自检」并勾选自检项
    fireEvent.click(screen.getByRole('tab', { name: /即拷模板与发稿自检/ }));
    expect(screen.getByText('提示词发稿前 12 项自检清单')).toBeInTheDocument();
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes.length).toBeGreaterThanOrEqual(4);
    fireEvent.click(checkboxes[0]);
    expect(screen.getByText(/1\/\d+（25%）/)).toBeInTheDocument();
    expect(screen.getByText(/5 块高分游戏提示词标准骨架/)).toBeInTheDocument();

    // 切回规范正文并新增一条自沉淀规则
    fireEvent.click(screen.getByRole('tab', { name: '规范正文（按章阅读）' }));
    fireEvent.click(screen.getByRole('button', { name: /新增经验规则/ }));
    const dialog = screen.getByRole('dialog', { name: '新增自沉淀提示词规范' });
    fireEvent.change(within(dialog).getByLabelText(/规则标题/), {
      target: { value: '高空轨道场景必须启用对数深度缓冲' },
    });
    fireEvent.change(within(dialog).getByLabelText(/核心规律要点/), {
      target: { value: '跨 0→120km 尺度时开启 logarithmicDepthBuffer 根治远处 Z-fighting。' },
    });
    fireEvent.change(within(dialog).getByLabelText(/踩坑写法/), {
      target: { value: '用默认透视相机从地面拉到 120km 太空' },
    });
    fireEvent.change(within(dialog).getByLabelText(/高分写法（正例/), {
      target: { value: 'WebGLRenderer 显式开启 logarithmicDepthBuffer: true 保障 0→120km 零闪烁' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '写入规范库' }));

    await waitFor(() => {
      expect(screen.getByText('高空轨道场景必须启用对数深度缓冲')).toBeInTheDocument();
      expect(document.body.textContent).toContain('自沉淀 1 条');
    });

    // 仅看自沉淀过滤并删除该规则
    fireEvent.click(screen.getByRole('button', { name: '自沉淀' }));
    expect(screen.getByText('高空轨道场景必须启用对数深度缓冲')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '删除 高空轨道场景必须启用对数深度缓冲' }));
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(document.body.textContent).toContain('自沉淀 0 条');
    });
  });

  it('guards PromptRuleModal Escape during IME composition and deduplicates repeated tags', async () => {
    const transport = new MockGameTransport();
    const onNotify = vi.fn();

    render(
      <PromptGuideView
        transport={transport}
        activeGame={null}
        onNotify={onNotify}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: '怎样写提示词，才能做出一款好看的游戏' }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /新增经验规则/ }));
    const dialog = screen.getByRole('dialog', { name: '新增自沉淀提示词规范' });

    // 模拟中文输入法组字期间按下 Escape：不得误关弹窗
    fireEvent.keyDown(window, { key: 'Escape', isComposing: true, keyCode: 229 });
    expect(screen.getByRole('dialog', { name: '新增自沉淀提示词规范' })).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/规则标题/), {
      target: { value: '重复标签去重验证规则' },
    });
    fireEvent.change(within(dialog).getByLabelText(/核心规律要点/), {
      target: { value: '输入重复标签时自动保序去重，避免重复渲染键冲突。' },
    });
    fireEvent.change(within(dialog).getByLabelText(/关键词标签/), {
      target: { value: '赛道，赛道，平行传输，赛道' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '写入规范库' }));

    await waitFor(() => {
      expect(screen.getByText('重复标签去重验证规则')).toBeInTheDocument();
    });
    expect(screen.getAllByRole('button', { name: '#赛道' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: '#平行传输' })).toHaveLength(1);
  });
});
