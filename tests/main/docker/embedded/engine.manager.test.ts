import { afterEach, describe, expect, it, vi } from 'vitest';
import { WslEngineDriver } from '../../../../src/main/docker/embedded/drivers/wsl-engine.driver';
import { DEFAULT_ENGINE_SETTINGS } from '../../../../src/main/docker/embedded/engine-settings';
import { EngineManager } from '../../../../src/main/docker/embedded/engine.manager';
import { logger } from '../../../../src/main/logger';

vi.mock('electron', () => ({}));

it('logs the latest download status at the throttled progress cadence', async () => {
  vi.useFakeTimers();
  const debug = vi.mocked(logger.debug);
  debug.mockClear();
  try {
    const driver = new WslEngineDriver();
    vi.spyOn(driver, 'getStatus').mockResolvedValue('stopped');
    vi.spyOn(driver, 'install').mockImplementation(async report => {
      report(3, 'Downloading (0.2 MB)');
      report(3, 'Downloading (0.3 MB)');
      report(3, 'Downloading (0.4 MB)');
      await vi.advanceTimersByTimeAsync(250);
      report(4, 'Downloading (1.2 MB)');
      return {
        schemaVersion: 2,
        backend: 'wsl2',
        engineVersion: 'test',
        platform: 'win32',
        architecture: 'x64',
        distribution: 'test',
        installedAt: '2026-01-01T00:00:00Z'
      };
    });

    await new EngineManager(driver).install();

    expect(debug.mock.calls.map(([message]) => message)).toEqual([
      '[EngineManager] install 0%: Preparing installation...',
      '[EngineManager] install 3%: Downloading (0.2 MB)',
      '[EngineManager] install 3%: Downloading (0.4 MB)',
      '[EngineManager] install 4%: Downloading (1.2 MB)'
    ]);
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

describe('WSL integration transactions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses the installed distro name and rejects names absent from WSL’s user distro list', async () => {
    const driver = new WslEngineDriver();
    const list = vi.spyOn(driver, 'getInstalledDistros').mockResolvedValue(['Ubuntu-24.04']);
    const configure = vi.spyOn(driver, 'configureWslDistroIntegration').mockResolvedValue(true);
    const manager = new EngineManager(driver);

    await expect(manager.configureWslDistroIntegration('Unknown', true)).resolves.toBe(false);
    expect(configure).not.toHaveBeenCalled();
    await expect(manager.configureWslDistroIntegration('ubuntu-24.04', true)).resolves.toBe(true);
    expect(list).toHaveBeenCalledWith(true);
    expect(configure).toHaveBeenCalledExactlyOnceWith('Ubuntu-24.04', true);
  });

  it('rolls back changes in reverse order when the settings write fails', async () => {
    const driver = new WslEngineDriver();
    vi.spyOn(driver, 'getInstalledDistros').mockResolvedValue(['Ubuntu', 'Debian']);
    const configure = vi.spyOn(driver, 'configureWslDistroIntegration').mockResolvedValue(true);
    const manager = new EngineManager(driver);
    const previous = { ...DEFAULT_ENGINE_SETTINGS, wslIntegrationEnabled: true, wslAdditionalDistros: ['ubuntu'] };
    const updated = { ...previous, wslAdditionalDistros: ['DEBIAN'] };
    const persist = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error('settings file locked'));

    await expect(manager.applyWslIntegration(previous, updated, persist)).rejects.toThrow('settings file locked');
    expect(configure.mock.calls).toEqual([
      ['Ubuntu', false],
      ['Debian', true],
      ['Debian', false],
      ['Ubuntu', true]
    ]);
    expect(persist).toHaveBeenCalledOnce();

    configure.mockClear();
    persist.mockResolvedValue(undefined);
    await manager.applyWslIntegration(previous, updated, persist);
    expect(configure.mock.calls).toEqual([
      ['Ubuntu', false],
      ['Debian', true]
    ]);
  });

  it('skips persistence when a distro change fails and restores earlier changes', async () => {
    const driver = new WslEngineDriver();
    vi.spyOn(driver, 'getInstalledDistros').mockResolvedValue(['Ubuntu', 'Debian']);
    const configure = vi
      .spyOn(driver, 'configureWslDistroIntegration')
      .mockResolvedValue(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const manager = new EngineManager(driver);
    const previous = { ...DEFAULT_ENGINE_SETTINGS, wslIntegrationEnabled: true, wslAdditionalDistros: ['Ubuntu'] };
    const persist = vi.fn(async () => {});

    await expect(
      manager.applyWslIntegration(previous, { ...previous, wslAdditionalDistros: ['Debian'] }, persist)
    ).rejects.toThrow('Could not enable Docker integration for "Debian"');
    expect(persist).not.toHaveBeenCalled();
    expect(configure.mock.calls).toEqual([
      ['Ubuntu', false],
      ['Debian', true],
      ['Ubuntu', true]
    ]);
  });
});
