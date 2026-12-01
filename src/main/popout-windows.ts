import { BrowserWindow } from 'electron';
import { createPopoutWindow } from './window';
import { logger as appLogger } from './logger';

const logger = appLogger.child({}, { msgPrefix: '[Popout] ' });

const CONTAINER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,254}$/;

const containerLogWindows = new Map<string, BrowserWindow>();

export function isValidPopoutContainerId(containerId: unknown): containerId is string {
  return typeof containerId === 'string' && CONTAINER_ID_PATTERN.test(containerId);
}

export function openContainerLogsWindow(containerId: string, parent?: BrowserWindow | null): BrowserWindow {
  const existing = containerLogWindows.get(containerId);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) {
      existing.restore();
    }
    existing.show();
    existing.focus();
    return existing;
  }

  logger.debug(`Opening logs window for container ${containerId.slice(0, 12)}`);
  const window = createPopoutWindow(
    `popout/containers/${encodeURIComponent(containerId)}/logs`,
    `Logs - ${containerId.slice(0, 12)}`,
    parent
  );

  containerLogWindows.set(containerId, window);
  window.on('closed', () => {
    if (containerLogWindows.get(containerId) === window) {
      containerLogWindows.delete(containerId);
    }
  });

  return window;
}

export function closeAllPopoutWindows(): void {
  for (const window of containerLogWindows.values()) {
    if (!window.isDestroyed()) {
      window.close();
    }
  }
  containerLogWindows.clear();
}
