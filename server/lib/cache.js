/**
 * 带 TTL 的内存缓存 + 同一个 key 的并发请求合并（避免重复打上游）。
 */
export class TtlCache {
  #entries = new Map();

  constructor(defaultTtlMs = 5 * 60_000) {
    this.defaultTtlMs = defaultTtlMs;
  }

  get(key) {
    const entry = this.#entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.#entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    this.#entries.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  delete(key) {
    this.#entries.delete(key);
  }

  clear() {
    this.#entries.clear();
  }

  get size() {
    return this.#entries.size;
  }
}

const inflight = new Map();

export async function dedupe(key, loader) {
  const running = inflight.get(key);
  if (running) return running;
  const task = (async () => loader())().finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}
