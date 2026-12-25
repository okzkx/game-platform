import type { ThemeId } from '../types';

export interface HostBridge {
  readonly hostKind: 'tauri' | 'mcp' | 'browser';
  readonly canPickFiles: boolean;
  readonly canControlWindow: boolean;
  readonly canToggleTheme: boolean;
  readonly canZoomUi: boolean;

  pickDirectory(title?: string, defaultPath?: string): Promise<string | null>;
  pickHtmlFile(title?: string, defaultPath?: string): Promise<string | null>;
  setWindowTitle(title: string): Promise<void>;
  setUiZoom(zoom: number): Promise<number>;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<boolean>;
  setFullscreen(fullscreen: boolean): Promise<boolean>;
  closeWindow(): Promise<void>;
  forceCloseWindow(): Promise<void>;
  isWindowMaximized(): Promise<boolean>;
  subscribeWindowMaximized(cb: (maximized: boolean) => void): () => void;
  subscribeWindowCloseRequested(onClose: () => Promise<boolean> | boolean): () => void;
  subscribeFileDrop(cb: (paths: string[]) => void): () => void;
  subscribeTrayPlayGame?(cb: (gameId: string) => void): () => void;
  getHostTheme?(): ThemeId | null;
  subscribeHostTheme?(cb: (theme: ThemeId) => void): () => void;
}
