/**
 * Minimal generic object pool for recycling road segments and reusable runtime objects
 * without repeated heap/GPU container churn during long endless drives.
 */
export class ObjectPool<T> {
  private readonly factory: () => T;
  private readonly onRelease?: (item: T) => void;
  private readonly onDispose?: (item: T) => void;
  private readonly available: T[] = [];
  private createdCount = 0;

  constructor(
    factory: () => T,
    options?: {
      onRelease?: (item: T) => void;
      onDispose?: (item: T) => void;
    },
  ) {
    this.factory = factory;
    this.onRelease = options?.onRelease;
    this.onDispose = options?.onDispose;
  }

  get pooledCount(): number {
    return this.available.length;
  }

  get totalCreated(): number {
    return this.createdCount;
  }

  acquire(): T {
    const reused = this.available.pop();
    if (reused !== undefined) {
      return reused;
    }
    this.createdCount += 1;
    return this.factory();
  }

  release(item: T): void {
    this.onRelease?.(item);
    this.available.push(item);
  }

  disposeAll(): void {
    if (this.onDispose) {
      for (const item of this.available) {
        this.onDispose(item);
      }
    }
    this.available.length = 0;
  }
}
