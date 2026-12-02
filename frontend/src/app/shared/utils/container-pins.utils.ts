import type { DockerContainerInfo } from '../types/docker-api.types';
import { UI_STORAGE_DEFAULTS } from './storage.utils';

export const MIN_PINNED_CONTAINERS_LIMIT = 1;
export const MAX_PINNED_CONTAINERS_LIMIT = 50;

export interface PinnedContainerRef {
  id: string;
  name: string;
}

type PinTargetContainer = Pick<DockerContainerInfo, 'Id' | 'Names'>;

/** Validates and clamps a configured max pinned container limit. */
export function clampMaxPinnedContainers(value: unknown): number {
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED;
  }

  return Math.min(MAX_PINNED_CONTAINERS_LIMIT, Math.max(MIN_PINNED_CONTAINERS_LIMIT, parsed));
}

/** Returns the container's primary display name without a leading slash. */
export function getPrimaryContainerName(container: PinTargetContainer): string {
  const first = container.Names?.[0] ?? container.Id;
  return first.replace(/^\//, '');
}

/** Validates, deduplicates, and caps persisted pinned container entries. */
export function normalizePinnedContainers(
  raw: unknown,
  maxPins: number = MAX_PINNED_CONTAINERS_LIMIT
): PinnedContainerRef[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const limit = Math.max(0, Math.floor(maxPins));
  const normalized: PinnedContainerRef[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  for (const entry of raw) {
    if (normalized.length >= limit) {
      break;
    }
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const record = entry as Record<string, unknown>;
    const id = typeof record['id'] === 'string' ? record['id'].trim() : '';
    const name = typeof record['name'] === 'string' ? record['name'].trim().replace(/^\//, '') : '';
    if (!id && !name) {
      continue;
    }

    if ((id && seenIds.has(id)) || (name && seenNames.has(name))) {
      continue;
    }

    if (id) {
      seenIds.add(id);
    }
    if (name) {
      seenNames.add(name);
    }

    normalized.push({ id: id || name, name: name || id });
  }

  return normalized;
}

/** Finds the pin index for a container, matching by ID first and falling back to name. */
export function findPinnedIndex(container: PinTargetContainer, pins: readonly PinnedContainerRef[]): number {
  const idIndex = pins.findIndex(pin => pin.id === container.Id);
  if (idIndex !== -1) {
    return idIndex;
  }

  const primaryName = getPrimaryContainerName(container);
  return pins.findIndex(pin => pin.name === primaryName);
}

/** Returns whether a container is currently pinned. */
export function isContainerPinned(container: PinTargetContainer, pins: readonly PinnedContainerRef[]): boolean {
  return findPinnedIndex(container, pins) !== -1;
}

/**
 * Reconciles persisted pins against the live container list so recreated containers
 * refresh their new IDs and deleted containers are pruned.
 */
export function reconcilePinnedContainers(
  containers: readonly PinTargetContainer[],
  pins: readonly PinnedContainerRef[],
  maxPins: number = MAX_PINNED_CONTAINERS_LIMIT
): { pins: PinnedContainerRef[]; changed: boolean } {
  if (pins.length === 0) {
    return { pins: [], changed: false };
  }

  const limit = Math.max(0, Math.floor(maxPins));
  const byId = new Map<string, PinTargetContainer>();
  const byName = new Map<string, PinTargetContainer>();
  for (const container of containers) {
    byId.set(container.Id, container);
    byName.set(getPrimaryContainerName(container), container);
  }

  const next: PinnedContainerRef[] = [];
  const seenIds = new Set<string>();

  for (const pin of pins) {
    if (next.length >= limit) {
      break;
    }

    const matched = byId.get(pin.id) ?? byName.get(pin.name);
    if (!matched || seenIds.has(matched.Id)) {
      continue;
    }

    seenIds.add(matched.Id);
    next.push({
      id: matched.Id,
      name: getPrimaryContainerName(matched)
    });
  }

  const changed =
    next.length !== pins.length ||
    next.some((pin, index) => pin.id !== pins[index]?.id || pin.name !== pins[index]?.name);

  return { pins: changed ? next : [...pins], changed };
}

/** Adds containers to the pinned list without exceeding maxPins. */
export function addPinnedContainers(
  containersToAdd: readonly PinTargetContainer[],
  existingPins: readonly PinnedContainerRef[],
  maxPins: number = UI_STORAGE_DEFAULTS.SETTINGS_CONTAINER_MAX_PINNED
): PinnedContainerRef[] {
  const limit = clampMaxPinnedContainers(maxPins);
  const next = [...existingPins];

  for (const container of containersToAdd) {
    if (next.length >= limit) {
      break;
    }
    if (isContainerPinned(container, next)) {
      continue;
    }
    next.push({
      id: container.Id,
      name: getPrimaryContainerName(container)
    });
  }

  return next;
}

/** Removes matching containers from the pinned list. */
export function removePinnedContainers(
  containersToRemove: readonly PinTargetContainer[],
  existingPins: readonly PinnedContainerRef[]
): PinnedContainerRef[] {
  const ids = new Set(containersToRemove.map(container => container.Id));
  const names = new Set(containersToRemove.map(container => getPrimaryContainerName(container)));

  return existingPins.filter(pin => !ids.has(pin.id) && !names.has(pin.name));
}
