import { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';
import path from 'node:path';
import { isDev, isMacOS } from './app/constants';
import { setupMacTrafficLights } from './app/mac-traffic-lights';

function createAppWindow(options: BrowserWindowConstructorOptions, routePath = ''): BrowserWindow {
  const window = new BrowserWindow({
    show: false,
    frame: isMacOS,
    titleBarStyle: isMacOS ? 'hiddenInset' : 'hidden',
    titleBarOverlay: false,
    backgroundColor: '#07121f',
    ...options,
    webPreferences: {
      preload: path.join(__dirname, '../preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev
    }
  });

  if (isMacOS) {
    setupMacTrafficLights(window);
  }

  const hash = routePath ? `#/${routePath}` : '';
  if (isDev) {
    void window.loadURL(`http://localhost:4281/${hash}`);
    // window.webContents.openDevTools();
  } else {
    void window.loadURL(`catbee://app/${hash}`);
  }

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  window.webContents.on('before-input-event', (event, input) => {
    const isReloadKey = input.key === 'F5' || input.key.toLowerCase() === 'r';
    const isModifierPressed = input.control || input.meta;
    if (input.type === 'keyDown' && (input.key === 'F5' || (isModifierPressed && isReloadKey))) {
      event.preventDefault();
    }
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  return window;
}

export function createMainWindow(): BrowserWindow {
  return createAppWindow({ width: 1400, height: 900 });
}

export function createPopoutWindow(routePath: string, title: string, parent?: BrowserWindow | null): BrowserWindow {
  const parentBounds = parent && !parent.isDestroyed() ? parent.getBounds() : null;
  const width = 1100;
  const height = 720;

  return createAppWindow(
    {
      title,
      width,
      height,
      minWidth: 560,
      minHeight: 360,
      ...(parentBounds && {
        x: Math.round(parentBounds.x + (parentBounds.width - width) / 2),
        y: Math.round(parentBounds.y + (parentBounds.height - height) / 2)
      })
    },
    routePath
  );
}
