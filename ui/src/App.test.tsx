import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

describe('App M1 shell', () => {
  it('renders 游戏创意中心 subtitle, switches themes and zoom via SettingsPanel', async () => {
    const transport = new MockGameTransport();
    const host = createMockHost();

    render(<App transport={transport} hostBridge={host} />);

    // 先等待初始 bootstrap 完成再操作控件（防异步偏好回写竞态）
    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1);
    });

    expect(screen.getAllByText('游戏创意中心').length).toBeGreaterThan(0);

    // 打开设置面板
    fireEvent.click(screen.getByRole('button', { name: '设置面板' }));
    expect(screen.getByRole('dialog', { name: '设置面板' })).toBeInTheDocument();

    // 切换深色主题
    fireEvent.click(screen.getByRole('radio', { name: /深色模式/ }));
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });

    // 调整缩放至 130%
    fireEvent.click(screen.getByRole('radio', { name: '130%' }));
    await waitFor(() => {
      expect(host.setUiZoom).toHaveBeenCalledWith(1.3);
    });

    // 关闭设置面板并点击左侧顶置「游戏库管理」
    fireEvent.click(screen.getByRole('button', { name: '关闭设置面板' }));
    fireEvent.click(screen.getByRole('button', { name: /游戏库管理/ }));
    expect(screen.getByRole('heading', { name: '游戏库管理中心' })).toBeInTheDocument();
  });
});
