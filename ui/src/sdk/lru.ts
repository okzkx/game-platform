/**
 * WebGL 多游戏保活池纯函数 LRU 管理：
 * - 访问或启动某游戏时将其推到队列末尾（最新活跃）；
 * - 超出上限时优先淘汰最久未活跃且非当前展示的游戏 ID。
 */
export function touchLruAndEvict(
  order: readonly string[],
  targetId: string,
  limit: number,
  protectedId?: string | null,
): { nextOrder: string[]; evicted: string[] } {
  const safeLimit = Math.max(1, Math.min(8, Math.floor(limit) || 3));
  const nextOrder = order.filter((id) => id !== targetId);
  nextOrder.push(targetId);

  const evicted: string[] = [];
  while (nextOrder.length > safeLimit) {
    const idx = nextOrder.findIndex((id) => id !== targetId && id !== protectedId);
    if (idx < 0) break;
    const [removed] = nextOrder.splice(idx, 1);
    if (removed) evicted.push(removed);
  }

  return { nextOrder, evicted };
}
