import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { app, type BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoUpdater, type BaseUpdater } from 'electron-updater';
import { logger } from '../../../src/main/logger';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  return {
    app: Object.assign(new EventEmitter(), {
      getVersion: () => '0.6.0',
      quit: vi.fn(),
      releaseSingleInstanceLock: vi.fn()
    })
  };
});
vi.mock('../../../src/main/app/constants', () => ({ isDev: false, isMacOS: false }));
vi.mock('electron-updater', async () => {
  const { EventEmitter } = await import('node:events');
  return {
    autoUpdater: Object.assign(new EventEmitter(), {
      quitAndInstall: vi.fn(),
      installAsync: vi.fn(),
      checkForUpdates: vi.fn(),
      setFeedURL: vi.fn()
    })
  };
});

describe('Electron updater', () => {
  let updater: typeof import('../../../src/main/app/updater');
  const send = vi.fn();
  const downloadedUpdate = { version: '0.7.0', files: [], releaseDate: '', downloadedFile: 'update.exe' };

  beforeEach(async () => {
    vi.resetModules();
    vi.resetAllMocks();
    app.removeAllListeners('quit');
    autoUpdater.removeAllListeners();
    updater = await import('../../../src/main/app/updater.js');
    updater.initializeAutoUpdater({ isDestroyed: () => false, webContents: { send } } as unknown as BrowserWindow);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps update request headers on the feed origin', () => {
    const hop = { from: new URL('https://github.com'), to: new URL('https://release-assets.githubusercontent.com') };

    expect(autoUpdater.crossOriginHeaders?.(['authorization', 'x-user-staging-id'], hop)).toEqual([]);
  });

  it('routes Electron updater logs through the backend log levels', () => {
    const updaterLogger = autoUpdater.logger;
    updaterLogger?.info('installer progress');
    updaterLogger?.debug?.('installer detail');
    updaterLogger?.warn('installer warning');
    updaterLogger?.error('installer error');

    expect(logger.debug).toHaveBeenCalledWith('[ElectronUpdater] %s', 'installer progress');
    expect(logger.debug).toHaveBeenCalledWith('[ElectronUpdater] %s', 'installer detail');
    expect(logger.warn).toHaveBeenCalledWith('[ElectronUpdater] %s', 'installer warning');
    expect(logger.error).toHaveBeenCalledWith('[ElectronUpdater] %s', 'installer error');
  });

  it.each([
    ['alpha', 'v2.3.0-alpha.1'],
    ['beta', 'v2.2.0-beta.1'],
    ['rc', 'v2.1.0-rc.1']
  ])('finds the highest eligible update for the %s channel', async (channel, tag) => {
    vi.spyOn(app, 'getVersion').mockReturnValue(`2.0.0-${channel}.1`);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json([
          { tag_name: 'v9.0.0', draft: true },
          { tag_name: 'v8.0.0-nightly.1', prerelease: true },
          { tag_name: 'v2.2.0-beta.1', prerelease: true },
          { tag_name: 'v2.0.0' },
          { tag_name: 'v2.3.0-alpha.1', prerelease: true },
          { tag_name: 'v2.1.0-rc.1', prerelease: true }
        ])
      )
    );

    await updater.checkForUpdates();

    expect(autoUpdater.setFeedURL).toHaveBeenCalledExactlyOnceWith({
      provider: 'generic',
      url: `https://github.com/catbee-technologies/catbee-container-studio/releases/download/${tag}/`,
      useMultipleRangeRequest: false
    });
    expect(autoUpdater.setFeedURL).toHaveBeenCalledBefore(vi.mocked(autoUpdater.checkForUpdates));
  });

  it('offers the final release to an RC even when newer alpha and beta builds exist', async () => {
    vi.spyOn(app, 'getVersion').mockReturnValue('2.0.0-rc.2');
    const fetchReleases = vi.fn(async () =>
      Response.json([
        { tag_name: 'v2.1.0-beta.1', prerelease: true },
        { tag_name: 'v2.0.0-rc.10', prerelease: true },
        { tag_name: 'v2.1.0-alpha.1', prerelease: true },
        { tag_name: 'v2.0.0', prerelease: false }
      ])
    );
    vi.stubGlobal('fetch', fetchReleases);

    await Promise.all([updater.checkForUpdates(), updater.checkForUpdates()]);

    expect(fetchReleases).toHaveBeenCalledOnce();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
    expect(autoUpdater.setFeedURL).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining('/download/v2.0.0/') })
    );
  });

  it('checks later release pages before reporting an RC is up to date', async () => {
    vi.spyOn(app, 'getVersion').mockReturnValue('2.0.0-rc.2');
    const fetchReleases = vi
      .fn()
      .mockResolvedValueOnce(Response.json(Array.from({ length: 100 }, () => ({ tag_name: 'v2.0.0-rc.1' }))))
      .mockResolvedValueOnce(Response.json([{ tag_name: 'v2.0.0-rc.2' }, { tag_name: 'v3.0.0-beta.1' }]));
    vi.stubGlobal('fetch', fetchReleases);

    await updater.checkForUpdates();

    expect(fetchReleases).toHaveBeenNthCalledWith(2, expect.stringContaining('&page=2'), expect.any(Object));
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(send).toHaveBeenLastCalledWith(expect.any(String), { status: 'not-available', version: '2.0.0-rc.2' });
  });

  it('falls back to the standard GitHub feed after a preview release lookup fails', async () => {
    vi.spyOn(app, 'getVersion').mockReturnValue('2.0.0-rc.2');
    const fetchReleases = vi
      .fn()
      .mockResolvedValueOnce(Response.json([{ tag_name: 'v2.0.0' }]))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    vi.stubGlobal('fetch', fetchReleases);

    await updater.checkForUpdates();
    await updater.checkForUpdates();

    expect(autoUpdater.setFeedURL).toHaveBeenNthCalledWith(1, expect.objectContaining({ provider: 'generic' }));
    expect(autoUpdater.setFeedURL).toHaveBeenNthCalledWith(2, {
      provider: 'github',
      owner: 'catbee-technologies',
      repo: 'catbee-container-studio'
    });
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ status: 'error' }));
  });

  it('leaves stable builds on the packaged GitHub feed', async () => {
    const fetchReleases = vi.fn();
    vi.stubGlobal('fetch', fetchReleases);

    await updater.checkForUpdates();

    expect(autoUpdater.allowPrerelease).toBe(false);
    expect(fetchReleases).not.toHaveBeenCalled();
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
  });

  it('waits for background shutdown and ignores duplicate install requests', async () => {
    autoUpdater.emit('update-downloaded', downloadedUpdate);
    const shutdown = Promise.withResolvers<() => void>();
    const prepare = vi.fn(() => shutdown.promise);

    const install = updater.restartAndInstallUpdate(prepare);
    expect(send).toHaveBeenLastCalledWith(expect.any(String), {
      status: 'downloaded',
      version: downloadedUpdate.version,
      install: { phase: 'preparing' }
    });
    await updater.restartAndInstallUpdate(prepare);
    expect(prepare).toHaveBeenCalledOnce();
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    await updater.checkForUpdates();
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(send).toHaveBeenLastCalledWith(expect.any(String), {
      status: 'downloaded',
      version: downloadedUpdate.version,
      install: { phase: 'preparing' }
    });
    shutdown.resolve(vi.fn<() => void>());
    await install;
    expect(send).toHaveBeenLastCalledWith(expect.any(String), {
      status: 'downloaded',
      version: downloadedUpdate.version,
      install: { phase: 'installing' }
    });
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('blocks installation on shutdown failure and permits retry', async () => {
    autoUpdater.emit('update-downloaded', downloadedUpdate);
    await updater.restartAndInstallUpdate(async () => {
      throw new Error('engine still running');
    });
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      '[AutoUpdater] Background shutdown did not finish before update installation.'
    );
    expect(send).toHaveBeenLastCalledWith(expect.any(String), {
      status: 'downloaded',
      version: downloadedUpdate.version,
      install: { phase: 'failed', message: 'CatBee could not finish shutting down.' }
    });
    await updater.restartAndInstallUpdate(async () => vi.fn<() => void>());
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledOnce();
  });

  it('offers manual update instructions when the Linux package has no updater', async () => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
    vi.mocked(autoUpdater.checkForUpdates).mockResolvedValue(null);
    await updater.checkForUpdates();
    expect(send).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ status: 'error', message: expect.stringContaining('Download a new archive') })
    );
  });

  it.each(['deb', 'rpm'])('reopens CatBee after a successful Linux %s update', async extension => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
    autoUpdater.emit('update-downloaded', { ...downloadedUpdate, downloadedFile: `update.${extension}` });
    const install = Promise.withResolvers<boolean>();
    vi.mocked((autoUpdater as BaseUpdater).installAsync).mockReturnValue(install.promise);
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);

    const update = updater.restartAndInstallUpdate(async () => vi.fn<() => void>());
    await Promise.resolve();
    expect((autoUpdater as BaseUpdater).installAsync).toHaveBeenCalledWith(false, false);
    expect(app.quit).not.toHaveBeenCalled();
    install.resolve(true);
    await update;

    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalledOnce();
    expect(spawn).not.toHaveBeenCalled();
    app.emit('quit', {} as Electron.Event, 0);
    expect(app.releaseSingleInstanceLock).toHaveBeenCalledBefore(vi.mocked(spawn));
    expect(spawn).toHaveBeenCalledWith(process.execPath, process.argv.slice(1), { detached: true, stdio: 'ignore' });
    expect(child.unref).toHaveBeenCalledOnce();
  });

  it('restores shutdown state and permits retry after a Linux package update fails', async () => {
    vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
    autoUpdater.emit('update-downloaded', { ...downloadedUpdate, downloadedFile: 'update.deb' });
    vi.mocked((autoUpdater as BaseUpdater).installAsync)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const restore = vi.fn<() => void>();
    const prepare = vi.fn(async () => restore);

    await updater.restartAndInstallUpdate(prepare);
    expect(restore).toHaveBeenCalledOnce();
    expect(app.quit).not.toHaveBeenCalled();
    expect(app.listenerCount('quit')).toBe(0);
    expect(send).toHaveBeenLastCalledWith(expect.any(String), {
      status: 'downloaded',
      version: downloadedUpdate.version,
      install: { phase: 'failed', message: 'Could not install the update.' }
    });

    await updater.restartAndInstallUpdate(prepare);
    expect(app.quit).toHaveBeenCalledOnce();
  });

  it.each(['synchronous', 'asynchronous'])(
    'restores shutdown state after a %s installer failure and permits retry',
    async failure => {
      autoUpdater.emit('update-downloaded', downloadedUpdate);
      const restore = vi.fn<() => void>();
      const prepare = vi.fn(async () => restore);
      const installer = vi.mocked(autoUpdater.quitAndInstall);
      if (failure === 'synchronous') {
        installer.mockImplementationOnce(() => {
          throw new Error('installer failed');
        });
      }

      await updater.restartAndInstallUpdate(prepare);
      if (failure === 'asynchronous') autoUpdater.emit('error', new Error('installer failed'));
      expect(restore).toHaveBeenCalledOnce();
      expect(send).toHaveBeenLastCalledWith(expect.any(String), {
        status: 'downloaded',
        version: downloadedUpdate.version,
        install: {
          phase: 'failed',
          message: failure === 'synchronous' ? 'Could not start the update installer.' : 'Could not install the update.'
        }
      });

      await updater.restartAndInstallUpdate(prepare);
      expect(installer).toHaveBeenCalledTimes(2);
    }
  );

  it('keeps Store installations out of the standalone installer path', async () => {
    vi.stubGlobal(
      'process',
      Object.create(process, {
        platform: { value: 'win32' },
        windowsStore: { value: true }
      })
    );
    autoUpdater.emit('update-downloaded', downloadedUpdate);
    const prepare = vi.fn(async () => vi.fn<() => void>());

    expect(updater.isMicrosoftStoreInstallation()).toBe(true);
    await updater.restartAndInstallUpdate(prepare);
    expect(prepare).not.toHaveBeenCalled();
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  });
});
