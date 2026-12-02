import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeStalePrefixedStorageEntries } from '../../../frontend/src/app/shared/utils/storage.utils';

describe('storage utils', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('removes only localStorage keys matching the prefix whose IDs are no longer present', () => {
    const backing = new Map<string, string>([
      ['catbee.docker.ui.containers.selected-tab.keep-1', 'logs'],
      ['catbee.docker.ui.containers.selected-tab.stale-2', 'env'],
      ['catbee.docker.ui.containers.selected-tab.stale-3', 'stats'],
      ['catbee.docker.ui.containers.files-path.stale-2', '/app'],
      ['other.key', 'value']
    ]);

    const storageStub = {
      get length() {
        return backing.size;
      },
      key(index: number) {
        return Array.from(backing.keys())[index] ?? null;
      },
      removeItem(key: string) {
        backing.delete(key);
      }
    };

    vi.stubGlobal('localStorage', storageStub);

    removeStalePrefixedStorageEntries('catbee.docker.ui.containers.selected-tab.', ['keep-1']);

    expect(Array.from(backing.keys())).toEqual([
      'catbee.docker.ui.containers.selected-tab.keep-1',
      'catbee.docker.ui.containers.files-path.stale-2',
      'other.key'
    ]);
  });
});
