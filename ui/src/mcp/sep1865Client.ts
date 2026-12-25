/**
 * 零外部依赖 SEP-1865 MCP App `postMessage` JSON-RPC 2.0 客户端：
 * - 同时兼容 `app-platform` 右侧直显宿主与 Antigravity Global/侧栏插件宿主；
 * - 严格按 `event.source === targetWindow` 与 `jsonrpc === '2.0'` 过滤消息，与子游戏 `GP_GAME_SDK` 零串扰。
 */

export interface Sep1865HostContext {
  theme?: 'light' | 'dark' | string;
  displayMode?: string;
  styles?: {
    variables?: Record<string, string>;
    css?: {
      fonts?: string;
    };
  };
}

interface JsonRpcResponseMsg {
  jsonrpc?: string;
  id?: number | string | null;
  result?: unknown;
  error?: { code?: number; message?: string };
}

interface JsonRpcNotificationMsg {
  jsonrpc?: string;
  method?: string;
  params?: unknown;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: number;
}

const DEFAULT_CALL_TIMEOUT_MS = 30_000;
const DEFAULT_INIT_TIMEOUT_MS = 8_000;

export class Sep1865Client {
  private readonly targetWindow: Window | null;
  private readonly listenWindow: Window | null;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private hostContext: Sep1865HostContext | null = null;
  private readonly contextListeners = new Set<(ctx: Sep1865HostContext) => void>();
  private initPromise: Promise<Sep1865HostContext | null> | null = null;
  private disposed = false;

  constructor(options?: { targetWindow?: Window | null; listenWindow?: Window | null }) {
    const win = typeof window !== 'undefined' ? window : null;
    this.listenWindow = options?.listenWindow !== undefined ? options.listenWindow : win;
    this.targetWindow =
      options?.targetWindow !== undefined
        ? options.targetWindow
        : win && win.parent !== win
          ? win.parent
          : null;

    this.listenWindow?.addEventListener('message', this.handleMessage);
  }

  private handleMessage = (event: MessageEvent): void => {
    if (this.disposed) return;
    if (this.targetWindow && event.source && event.source !== this.targetWindow) {
      return;
    }
    const data = event.data as (JsonRpcResponseMsg & JsonRpcNotificationMsg) | null;
    if (!data || typeof data !== 'object' || data.jsonrpc !== '2.0') {
      return;
    }

    // 响应帧：带 id 且无 method
    if (data.id !== undefined && data.id !== null && typeof data.method !== 'string') {
      const numericId = typeof data.id === 'number' ? data.id : Number(data.id);
      const entry = this.pending.get(numericId);
      if (!entry) return;
      this.pending.delete(numericId);
      window.clearTimeout(entry.timer);
      if (data.error) {
        entry.reject(new Error(data.error.message || 'MCP 宿主返回错误'));
      } else {
        entry.resolve(data.result);
      }
      return;
    }

    // 宿主主动下发通知帧
    if (data.method === 'ui/notifications/host-context-changed' && data.params) {
      const nextCtx = data.params as Sep1865HostContext;
      this.hostContext = nextCtx;
      for (const cb of this.contextListeners) {
        cb(nextCtx);
      }
    }
  };

  /** 执行或复用 SEP-1865 `ui/initialize` 握手，获取初始宿主色板与主题。 */
  initialize(): Promise<Sep1865HostContext | null> {
    if (this.initPromise) return this.initPromise;
    if (!this.targetWindow) {
      this.initPromise = Promise.resolve(null);
      return this.initPromise;
    }

    this.initPromise = this.request<{ hostContext?: Sep1865HostContext }>(
      'ui/initialize',
      {
        protocolVersion: '2025-11-21',
        appInfo: {
          name: 'game-platform',
          version: '0.1.0',
        },
        appCapabilities: {},
      },
      DEFAULT_INIT_TIMEOUT_MS,
    )
      .then((res) => {
        this.notify('ui/notifications/initialized', {});
        const ctx = res?.hostContext ?? null;
        if (ctx) {
          this.hostContext = ctx;
          for (const cb of this.contextListeners) {
            cb(ctx);
          }
        }
        return ctx;
      })
      .catch(() => null);

    return this.initPromise;
  }

  getHostContext(): Sep1865HostContext | null {
    return this.hostContext;
  }

  subscribeHostContext(cb: (ctx: Sep1865HostContext) => void): () => void {
    this.contextListeners.add(cb);
    if (this.hostContext) {
      cb(this.hostContext);
    }
    return () => {
      this.contextListeners.delete(cb);
    };
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    if (!this.targetWindow) return;
    this.targetWindow.postMessage(
      {
        jsonrpc: '2.0',
        method,
        params,
      },
      '*',
    );
  }

  request<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = DEFAULT_CALL_TIMEOUT_MS,
  ): Promise<T> {
    if (!this.targetWindow) {
      return Promise.reject(new Error(`当前未处于 MCP 宿主容器内，无法调用 ${method}`));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`调用 MCP 宿主方法 ${method} 超时`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        timer,
      });

      this.targetWindow!.postMessage(
        {
          jsonrpc: '2.0',
          id,
          method,
          params,
        },
        '*',
      );
    });
  }

  /** 经宿主透传调用后端纯 Rust MCP Server 的业务工具并自动解包结果。 */
  async callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.initialize();
    const raw = await this.request<{
      isError?: boolean;
      structuredContent?: { data?: unknown; error?: string } & Record<string, unknown>;
      content?: Array<{ type: string; text?: string }>;
    }>('tools/call', {
      name,
      arguments: args,
    });

    if (raw?.isError) {
      const msg =
        (typeof raw.structuredContent?.error === 'string' && raw.structuredContent.error) ||
        raw.content?.find((c) => c.type === 'text')?.text ||
        `调用工具 ${name} 失败`;
      throw new Error(msg);
    }

    if (raw?.structuredContent && 'data' in raw.structuredContent) {
      return raw.structuredContent.data as T;
    }

    const text = raw?.content?.find((c) => c.type === 'text')?.text;
    if (text !== undefined) {
      return JSON.parse(text) as T;
    }
    return undefined as T;
  }

  async openLink(url: string): Promise<void> {
    await this.initialize();
    await this.request('ui/open-link', { url }).catch(() => {});
  }

  dispose(): void {
    this.disposed = true;
    this.listenWindow?.removeEventListener('message', this.handleMessage);
    for (const [, entry] of this.pending) {
      window.clearTimeout(entry.timer);
      entry.reject(new Error('MCP 客户端已释放'));
    }
    this.pending.clear();
    this.contextListeners.clear();
  }
}
