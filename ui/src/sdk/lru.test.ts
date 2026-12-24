import { describe, expect, it } from 'vitest';
import { touchLruAndEvict } from './lru';

describe('WebGL keepalive LRU', () => {
  it('evicts oldest background game when exceeding limit while protecting active game', () => {
    const r1 = touchLruAndEvict(['g1', 'g2', 'g3'], 'g4', 3, 'g4');
    expect(r1.nextOrder).toEqual(['g2', 'g3', 'g4']);
    expect(r1.evicted).toEqual(['g1']);

    const r2 = touchLruAndEvict(['g2', 'g3', 'g4'], 'g2', 3, 'g2');
    expect(r2.nextOrder).toEqual(['g3', 'g4', 'g2']);
    expect(r2.evicted).toEqual([]);
  });
});
