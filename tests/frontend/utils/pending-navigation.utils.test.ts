import { describe, expect, it } from 'vitest';
import { PendingNavigation } from '../../../frontend/src/app/shared/utils/pending-navigation.utils';

describe('PendingNavigation', () => {
  it('resolves a pending navigation request with the provided decision', async () => {
    const pending = new PendingNavigation();
    const decision = pending.request();
    pending.resolve(true);
    await expect(decision).resolves.toBe(true);
  });

  it('cancels an earlier pending request when a new request starts', async () => {
    const pending = new PendingNavigation();
    const first = pending.request();
    const second = pending.request();

    await expect(first).resolves.toBe(false);
    pending.resolve(true);
    await expect(second).resolves.toBe(true);
  });

  it('safely ignores resolve when no request is active', () => {
    const pending = new PendingNavigation();
    expect(() => pending.resolve(false)).not.toThrow();
  });
});
