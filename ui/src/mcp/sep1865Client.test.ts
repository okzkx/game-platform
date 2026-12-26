import { afterEach, describe, expect, it } from 'vitest';
import { McpHostBridge } from '../host/mcpHostBridge';
import { DEFAULT_PREFERENCES, type BootstrapPayload, type GameEntry } from '../types';
import { McpGameTransport } from './mcpGameTransport';
import { Sep1865Client } from './sep1865Client';

function createFakeHost(
  responder: (msg: { id?: number; method: string; params?: Record<string, unknown> }) => unknown,
) {
  const sent: Array<{ id?: number; method: string; params?: Record<string, unknown> }> = [];
  const fakeParent = {
    postMessage(data: { id?: number; method: string; params?: Record<string, unknown> }) {
      sent.push(data);
      if (data.id === undefined) return;
      const result = responder(data);
      window.setTimeout(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            source: fakeParent as unknown as Window,
            data: {
              jsonrpc: '2.0',
              id: data.id,
              result,
            },
          }),
        );
      }, 0);
    },
  } as unknown as Window;

  return { fakeParent, sent };
}

describe('Sep1865Client / McpGameTransport / McpHostBridge', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-host');
    document.documentElement.style.removeProperty('--color-background-primary');
    document.documentElement.style.removeProperty('--color-background-secondary');
  });

  it('completes ui/initialize handshake, syncs 3 themes live, and resolves loopback stage URLs', async () => {
    const bootstrapPayload: BootstrapPayload = {
      version: '0.1.0',
      dataDir: 'C:\\Users\\demo\\AppData\\Local\\game-platform',
      registry: {
        version: 1,
        categories: ['动作跑酷'],
        games: [],
        collections: [],
      },
      preferences: { ...DEFAULT_PREFERENCES },
      recoveredFromBackup: false,
      openSettingsOnBoot: false,
      assetBaseUrl: 'http://127.0.0.1:52345/',
    };

    const { fakeParent, sent } = createFakeHost((msg) => {
      if (msg.method === 'ui/initialize') {
        return {
          protocolVersion: '2025-11-21',
          hostContext: {
            theme: 'light',
            styles: {
              variables: {
                '--color-background-primary': '#f8f4d8',
                '--color-background-secondary': '',
              },
            },
          },
        };
      }
      if (msg.method === 'tools/call') {
        const name = msg.params?.name;
        if (name === 'game_bootstrap') {
          return {
            structuredContent: { data: bootstrapPayload },
          };
        }
        if (name === 'game_toggle_pin') {
          return {
            isError: true,
            structuredContent: { error: '游戏不存在' },
          };
        }
        if (name === 'game_get_design') {
          const callArgs = msg.params?.arguments as { gameId?: string } | undefined;
          return {
            structuredContent: {
              data: {
                gameId: callArgs?.gameId ?? 'neon-orbit-runner',
                gameplayPrompt: 'MCP 玩法提示词',
                artAssetPrompt: 'MCP 美术资产提示词',
                uiHudPrompt: 'MCP 界面提示词',
                audioSoundscapePrompt: 'MCP 声景提示词',
                techPlatformPrompt: 'MCP 工程提示词',
                updatedAt: 1700000000,
                source: 'saved',
              },
            },
          };
        }
      }
      return {};
    });

    const client = new Sep1865Client({ targetWindow: fakeParent });
    const bridge = new McpHostBridge(client);
    const transport = new McpGameTransport(client);

    expect(bridge.hostKind).toBe('mcp');
    expect(bridge.canControlWindow).toBe(false);
    expect(bridge.canToggleTheme).toBe(false);
    expect(bridge.canZoomUi).toBe(false);

    const boot = await transport.bootstrap();
    expect(boot.assetBaseUrl).toBe('http://127.0.0.1:52345/');
    expect(transport.getAssetBaseUrl()).toBe('http://127.0.0.1:52345');

    // 验证握手已发送 ui/initialize 与 ui/notifications/initialized
    expect(sent.some((m) => m.method === 'ui/initialize')).toBe(true);
    expect(sent.some((m) => m.method === 'ui/notifications/initialized')).toBe(true);

    // 验证初始暖纸浅色且空字符串变量未被内联覆盖（保留原生多表面 fallback）
    expect(bridge.getHostTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.getPropertyValue('--color-background-primary')).toBe(
      '#f8f4d8',
    );
    expect(document.documentElement.style.getPropertyValue('--color-background-secondary')).toBe('');

    // 验证宿主切换深色与羊皮纸实时同步
    const observedThemes: string[] = [];
    const unsub = bridge.subscribeHostTheme((t) => observedThemes.push(t));
    window.dispatchEvent(
      new MessageEvent('message', {
        source: fakeParent as unknown as Window,
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/host-context-changed',
          params: {
            theme: 'dark',
            styles: { variables: { '--color-background-primary': '#121418' } },
          },
        },
      }),
    );
    expect(document.documentElement.dataset.theme).toBe('dark');

    window.dispatchEvent(
      new MessageEvent('message', {
        source: fakeParent as unknown as Window,
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/host-context-changed',
          params: {
            theme: 'light',
            styles: { variables: { '--color-background-primary': '#fbf8ee' } },
          },
        },
      }),
    );
    expect(document.documentElement.dataset.theme).toBe('warm_beige');
    expect(observedThemes).toEqual(['light', 'dark', 'warm_beige']);
    unsub();

    // 验证游戏舞台 URL 自动指向本机回环资源服，Web URL 原样保留
    const builtinGame = {
      id: 'neon-orbit-runner',
      sourceKind: 'builtin',
      entryFile: 'index.html',
    } as GameEntry;
    expect(transport.getGameStageUrl(builtinGame, 3)).toBe(
      'http://127.0.0.1:52345/game/neon-orbit-runner/index.html?v=3',
    );

    const webGame = {
      id: 'demo-url',
      sourceKind: 'web_url',
      entryFile: 'http://127.0.0.1:5173',
    } as GameEntry;
    expect(transport.getGameStageUrl(webGame, 1)).toBe('http://127.0.0.1:5173');

    const designOnly = {
      id: 'design_1',
      sourceKind: 'design_only',
      entryFile: '',
    } as GameEntry;
    expect(transport.getGameStageUrl(designOnly, 1)).toBe('about:blank');

    const designDoc = await transport.getGameDesign('neon-orbit-runner');
    expect(designDoc.gameplayPrompt).toBe('MCP 玩法提示词');
    expect(designDoc.artAssetPrompt).toBe('MCP 美术资产提示词');
    expect(designDoc.uiHudPrompt).toBe('MCP 界面提示词');
    expect(designDoc.audioSoundscapePrompt).toBe('MCP 声景提示词');
    expect(designDoc.techPlatformPrompt).toBe('MCP 工程提示词');

    // 验证工具错误透传
    await expect(transport.togglePin('missing')).rejects.toThrow('游戏不存在');

    client.dispose();
  });
});
