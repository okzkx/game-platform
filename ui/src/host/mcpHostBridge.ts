import type { Sep1865Client, Sep1865HostContext } from '../mcp/sep1865Client';
import type { ThemeId } from '../types';
import type { HostBridge } from './types';

function resolveThemeFromHostContext(ctx: Sep1865HostContext): ThemeId {
  if (ctx.theme === 'dark') return 'dark';
  const bgPrimary = ctx.styles?.variables?.['--color-background-primary']?.trim().toLowerCase();
  if (bgPrimary === '#fbf8ee') return 'warm_beige';
  return 'light';
}

function applyHostStyleVarsToDocument(ctx: Sep1865HostContext): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vars = ctx.styles?.variables;
  if (vars && typeof vars === 'object') {
    for (const [key, val] of Object.entries(vars)) {
      if (!key.startsWith('--')) continue;
      if (typeof val === 'string' && val.trim().length > 0) {
        root.style.setProperty(key, val);
      } else {
        // 关键：当 app-platform 为保护原生多表面暖纸层传空串时清除内联覆盖，让 CSS fallback 生效
        root.style.removeProperty(key);
      }
    }
  }
}

/**
 * SEP-1865 MCP App 宿主桥接实现（零 `@tauri-apps/*` 依赖）：
 * - 自动隐藏冗余窗口控制按钮（— □ ×）与手动缩放；
 * - 监听 `ui/notifications/host-context-changed` 实时同步暖纸 / 深色 / 羊皮纸三主题与色板变量。
 */
export class McpHostBridge implements HostBridge {
  readonly hostKind = 'mcp' as const;
  readonly canPickFiles = false;
  readonly canControlWindow = false;
  readonly canToggleTheme = false;
  readonly canZoomUi = false;

  private currentTheme: ThemeId | null = null;
  private readonly themeListeners = new Set<(theme: ThemeId) => void>();

  constructor(client: Sep1865Client) {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.host = 'mcp';
    }
    client.subscribeHostContext((ctx) => {
      this.applyHostContext(ctx);
    });
    void client.initialize();
  }

  private applyHostContext(ctx: Sep1865HostContext): void {
    applyHostStyleVarsToDocument(ctx);
    const nextTheme = resolveThemeFromHostContext(ctx);
    this.currentTheme = nextTheme;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = nextTheme;
      document.documentElement.style.colorScheme = nextTheme === 'dark' ? 'dark' : 'light';
    }
    for (const cb of this.themeListeners) {
      cb(nextTheme);
    }
  }

  getHostTheme(): ThemeId | null {
    return this.currentTheme;
  }

  subscribeHostTheme(cb: (theme: ThemeId) => void): () => void {
    this.themeListeners.add(cb);
    if (this.currentTheme) {
      cb(this.currentTheme);
    }
    return () => {
      this.themeListeners.delete(cb);
    };
  }

  async pickDirectory(): Promise<string | null> {
    return null;
  }

  async pickHtmlFile(): Promise<string | null> {
    return null;
  }

  async setWindowTitle(title: string): Promise<void> {
    if (typeof document !== 'undefined') {
      document.title = title;
    }
  }

  async setUiZoom(zoom: number): Promise<number> {
    return zoom;
  }

  async minimizeWindow(): Promise<void> {}

  async toggleMaximizeWindow(): Promise<boolean> {
    return false;
  }

  async setFullscreen(fullscreen: boolean): Promise<boolean> {
    return fullscreen;
  }

  async closeWindow(): Promise<void> {}

  async forceCloseWindow(): Promise<void> {}

  async isWindowMaximized(): Promise<boolean> {
    return false;
  }

  subscribeWindowMaximized(): () => void {
    return () => {};
  }

  subscribeWindowCloseRequested(): () => void {
    return () => {};
  }

  subscribeFileDrop(): () => void {
    return () => {};
  }
}
