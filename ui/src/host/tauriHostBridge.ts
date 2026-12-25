import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import type { HostBridge } from './types';

function isTauriEnvironment(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

/**
 * 桌面宿主唯一窗口与对话框桥接实现（严禁在组件内直接导入 `@tauri-apps/*`）。
 */
export class TauriHostBridge implements HostBridge {
  readonly hostKind: 'tauri' | 'browser';
  readonly canPickFiles: boolean;
  readonly canControlWindow: boolean;
  readonly canToggleTheme = true;
  readonly canZoomUi = true;

  constructor() {
    const tauri = isTauriEnvironment();
    this.hostKind = tauri ? 'tauri' : 'browser';
    this.canPickFiles = tauri;
    this.canControlWindow = tauri;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.host = this.hostKind;
    }
  }

  async pickDirectory(title?: string, defaultPath?: string): Promise<string | null> {
    if (!this.canPickFiles) return null;
    const selected = await open({
      directory: true,
      multiple: false,
      title: title || '选择 Three.js / 纯 Web 小游戏目录',
      defaultPath: defaultPath || undefined,
    });
    return typeof selected === 'string' && selected.trim().length > 0 ? selected : null;
  }

  async pickHtmlFile(title?: string, defaultPath?: string): Promise<string | null> {
    if (!this.canPickFiles) return null;
    const selected = await open({
      directory: false,
      multiple: false,
      title: title || '选择单文件 HTML 小游戏 (.html / .htm)',
      defaultPath: defaultPath || undefined,
      filters: [{ name: 'HTML 网页游戏', extensions: ['html', 'htm'] }],
    });
    return typeof selected === 'string' && selected.trim().length > 0 ? selected : null;
  }

  async setWindowTitle(title: string): Promise<void> {
    if (typeof document !== 'undefined') {
      document.title = title;
    }
    if (!this.canControlWindow) return;
    try {
      await getCurrentWindow().setTitle(title);
    } catch {
      // 忽略测试环境无原生窗体异常
    }
  }

  async setUiZoom(zoom: number): Promise<number> {
    if (!this.canControlWindow) return zoom;
    try {
      return await invoke<number>('set_ui_zoom', { zoom });
    } catch {
      return zoom;
    }
  }

  async minimizeWindow(): Promise<void> {
    if (!this.canControlWindow) return;
    try {
      await getCurrentWindow().minimize();
    } catch {
      // 忽略异常
    }
  }

  async toggleMaximizeWindow(): Promise<boolean> {
    if (!this.canControlWindow) return false;
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      return await win.isMaximized();
    } catch {
      return false;
    }
  }

  async setFullscreen(fullscreen: boolean): Promise<boolean> {
    if (!this.canControlWindow) return fullscreen;
    try {
      const win = getCurrentWindow();
      await win.setFullscreen(fullscreen);
      return await win.isFullscreen();
    } catch {
      return false;
    }
  }

  async closeWindow(): Promise<void> {
    if (!this.canControlWindow) return;
    try {
      await getCurrentWindow().close();
    } catch {
      await this.forceCloseWindow();
    }
  }

  async forceCloseWindow(): Promise<void> {
    if (!this.canControlWindow) return;
    try {
      await invoke('force_close_window');
    } catch {
      // 忽略异常
    }
  }

  async isWindowMaximized(): Promise<boolean> {
    if (!this.canControlWindow) return false;
    try {
      return await getCurrentWindow().isMaximized();
    } catch {
      return false;
    }
  }

  subscribeWindowMaximized(cb: (maximized: boolean) => void): () => void {
    if (!this.canControlWindow) return () => {};
    let disposed = false;
    let unlisten: (() => void) | null = null;
    let lastState: boolean | null = null;

    const sync = async () => {
      try {
        const maximized = await getCurrentWindow().isMaximized();
        if (disposed || maximized === lastState) return;
        lastState = maximized;
        cb(maximized);
      } catch {
        // 忽略异常
      }
    };

    void sync();
    void getCurrentWindow()
      .onResized(() => {
        void sync();
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }

  subscribeWindowCloseRequested(onClose: () => Promise<boolean> | boolean): () => void {
    if (!this.canControlWindow) return () => {};
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        const allowClose = await onClose();
        if (!allowClose) {
          event.preventDefault();
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }

  subscribeFileDrop(cb: (paths: string[]) => void): () => void {
    if (!this.canControlWindow) return () => {};
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void getCurrentWindow()
      .onDragDropEvent((event) => {
        if (disposed) return;
        if (event.payload.type === 'drop' && event.payload.paths.length > 0) {
          cb(event.payload.paths);
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }

  subscribeTrayPlayGame(cb: (gameId: string) => void): () => void {
    if (!this.canControlWindow) return () => {};
    let disposed = false;
    let unlisten: (() => void) | null = null;

    void listen<string>('gp://tray-play-game', (event) => {
      if (disposed) return;
      if (typeof event.payload === 'string' && event.payload.trim().length > 0) {
        cb(event.payload);
      }
    })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }
}

export const defaultHostBridge: HostBridge = new TauriHostBridge();
