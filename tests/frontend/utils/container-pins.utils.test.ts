import { describe, expect, it } from 'vitest';
import {
  MAX_PINNED_CONTAINERS_LIMIT,
  MIN_PINNED_CONTAINERS_LIMIT,
  addPinnedContainers,
  clampMaxPinnedContainers,
  findPinnedIndex,
  getPrimaryContainerName,
  isContainerPinned,
  normalizePinnedContainers,
  reconcilePinnedContainers,
  removePinnedContainers
} from '../../../frontend/src/app/shared/utils/container-pins.utils';
import { UI_STORAGE_DEFAULTS } from '../../../frontend/src/app/shared/utils/storage.utils';

function makeContainer(id: string, name: string) {
  return { Id: id, Names: [`/${name}`] };
}

describe('container pins utils', () => {
  it('extracts primary container name without leading slash', () => {
    expect(getPrimaryContainerName(makeContainer('abc', 'web'))).toBe('web');
    expect(getPrimaryContainerName({ Id: 'abc', Names: [] })).toBe('abc');
  });

  it('clamps configured max pin limits and falls back to default on invalid inputs', () => {
    expect(clampMaxPinnedContainers(null)).toBe(UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED);
    expect(clampMaxPinnedContainers('')).toBe(UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED);
    expect(clampMaxPinnedContainers('abc')).toBe(UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED);
    expect(clampMaxPinnedContainers(2.5)).toBe(UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED);
    expect(clampMaxPinnedContainers(0)).toBe(MIN_PINNED_CONTAINERS_LIMIT);
    expect(clampMaxPinnedContainers('999')).toBe(MAX_PINNED_CONTAINERS_LIMIT);
    expect(clampMaxPinnedContainers('12')).toBe(12);
  });

  it('normalizes, deduplicates, and respects explicit max limit', () => {
    const raw = [
      null,
      { id: '', name: '' },
      { id: '1', name: '/api' },
      { id: '1', name: 'api-dup' },
      { id: '2', name: 'api' },
      { id: '2', name: 'db' },
      { id: '3', name: 'redis' },
      { id: '4', name: 'worker' },
      { id: '5', name: 'nginx' },
      { id: '6', name: 'extra' }
    ];

    const normalized = normalizePinnedContainers(raw, 5);
    expect(normalized).toHaveLength(5);
    expect(normalized).toEqual([
      { id: '1', name: 'api' },
      { id: '2', name: 'db' },
      { id: '3', name: 'redis' },
      { id: '4', name: 'worker' },
      { id: '5', name: 'nginx' }
    ]);
  });

  it('adds and removes pins while respecting configured max limit', () => {
    const containers = Array.from({ length: 11 }, (_, idx) => makeContainer(String(idx + 1), `c${idx + 1}`));

    const pinned = addPinnedContainers(containers, []);
    expect(UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED).toBe(10);
    expect(pinned).toHaveLength(UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED);
    expect(isContainerPinned(containers[9], pinned)).toBe(true);
    expect(isContainerPinned(containers[10], pinned)).toBe(false);

    const customPinned = addPinnedContainers(containers, [], 3);
    expect(customPinned).toHaveLength(3);

    const expandedPinned = addPinnedContainers(containers, customPinned, 6);
    expect(expandedPinned).toHaveLength(6);

    const afterRemove = removePinnedContainers([containers[1]], pinned);
    expect(afterRemove).toHaveLength(9);
    expect(findPinnedIndex(containers[1], afterRemove)).toBe(-1);
  });

  it('reconciles recreated container IDs by name and prunes deleted containers', () => {
    const initialPins = [
      { id: 'old-api-id', name: 'api' },
      { id: 'deleted-id', name: 'deleted' }
    ];
    const liveContainers = [makeContainer('new-api-id', 'api'), makeContainer('other-id', 'other')];

    const result = reconcilePinnedContainers(liveContainers, initialPins);
    expect(result.changed).toBe(true);
    expect(result.pins).toEqual([{ id: 'new-api-id', name: 'api' }]);

    const unchanged = reconcilePinnedContainers(liveContainers, result.pins);
    expect(unchanged.changed).toBe(false);
    expect(unchanged.pins).toEqual([{ id: 'new-api-id', name: 'api' }]);
  });
});
