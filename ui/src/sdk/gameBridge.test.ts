import { describe, expect, it, vi } from 'vitest';
import { MockGameTransport } from '../transport';
import {
  GP_SDK_CHANNEL,
  handleGameSdkMessage,
  isGpSdkMessage,
} from './gameBridge';

describe('GP_GAME_SDK v1 bridge', () => {
  it('validates channel envelope strictly', () => {
    expect(isGpSdkMessage({ __gp: GP_SDK_CHANNEL, gameId: 'g1', type: 'ready' })).toBe(true);
    expect(isGpSdkMessage({ __gp: 'other', gameId: 'g1', type: 'ready' })).toBe(false);
    expect(isGpSdkMessage(null)).toBe(false);
  });

  it('persists scores and game state and returns rpcResponse', async () => {
    const transport = new MockGameTransport();
    const posted: unknown[] = [];
    const fakeWin = {
      postMessage: vi.fn((msg: unknown) => posted.push(msg)),
    } as unknown as Window;

    const onScore = vi.fn();
    await handleGameSdkMessage(
      {
        __gp: GP_SDK_CHANNEL,
        gameId: 'neon-orbit-runner',
        type: 'submitScore',
        reqId: 'req_1',
        payload: { score: 3450, label: '高速轨道' },
      },
      fakeWin,
      transport,
      { onScoreSubmitted: onScore },
    );

    expect(onScore).toHaveBeenCalledTimes(1);
    expect(posted.length).toBe(1);
    const resp1 = posted[0] as { type: string; reqId: string; payload: { highScores: { score: number }[] } };
    expect(resp1.type).toBe('rpcResponse');
    expect(resp1.reqId).toBe('req_1');
    expect(resp1.payload.highScores[0].score).toBe(3450);

    await handleGameSdkMessage(
      {
        __gp: GP_SDK_CHANNEL,
        gameId: 'neon-orbit-runner',
        type: 'saveState',
        reqId: 'req_2',
        payload: { state: { unlockedLevel: 3 } },
      },
      fakeWin,
      transport,
    );

    await handleGameSdkMessage(
      {
        __gp: GP_SDK_CHANNEL,
        gameId: 'neon-orbit-runner',
        type: 'loadState',
        reqId: 'req_3',
        payload: null,
      },
      fakeWin,
      transport,
    );

    const resp3 = posted[2] as { payload: { unlockedLevel: number } };
    expect(resp3.payload.unlockedLevel).toBe(3);
  });
});
