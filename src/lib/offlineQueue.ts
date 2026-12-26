import { QueuedOfflineAction } from '../types';

const QUEUE_KEY = 'shop_livreur_offline_queue_v1';

export function readOfflineQueue(): QueuedOfflineAction[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeOfflineQueue(items: QueuedOfflineAction[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function enqueueOfflineAction(action: Omit<QueuedOfflineAction, 'id' | 'queuedAtIso'>): QueuedOfflineAction {
  const queue = readOfflineQueue();
  const next: QueuedOfflineAction = {
    ...action,
    id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    queuedAtIso: new Date().toISOString(),
  };

  // Avoid duplicate queued scan for the same token/order
  const duplicate = queue.some(
    (item) => item.type === action.type && item.orderIdOrToken === action.orderIdOrToken
  );
  if (!duplicate) {
    queue.push(next);
    writeOfflineQueue(queue);
  }
  return next;
}

export function removeOfflineAction(id: string): void {
  const queue = readOfflineQueue().filter((item) => item.id !== id);
  writeOfflineQueue(queue);
}

export function clearOfflineQueue(): void {
  writeOfflineQueue([]);
}
