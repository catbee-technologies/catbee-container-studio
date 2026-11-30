import { EventEmitter } from 'node:events';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { DOCKER_CLI_RELEASE_VERSION, DOCKER_CREDENTIAL_HELPERS_VERSION } from '../../../../src/constants.docker';
import {
  ensureHostDockerCli,
  ensureShellPath,
  getDockerCliDownloadInfo,
  getVerifiedDockerComposePath,
  removeShellPath,
  waitForHostDockerComposeInstall
} from '../../../../src/main/docker/embedded/engine-utils';
import { logger } from '../../../../src/main/logger';

const { spawn, home, bin, downloads, fetch } = vi.hoisted(() => ({
  spawn: vi.fn(),
  home: vi.fn(),
  bin: vi.fn(),
  downloads: vi.fn(),
  fetch: vi.fn()
}));
vi.mock('electron', () => ({ net: { fetch } }));
vi.mock('node:child_process', () => ({ spawn }));
vi.mock('../../../../src/main/docker/embedded/engine-settings', () => ({
  getEngineSettings: async () => ({ desktopProxy: { mode: 'system' } })
}));
vi.mock('../../../../src/constants.docker', async importOriginal => {
  const original = await importOriginal<typeof import('../../../../src/constants.docker')>();
  const { createHash } = await import('node:crypto');
  const fixtureHash = createHash('sha256').update('test credential helper').digest('hex');
  return {
    ...original,
    DOCKER_CREDENTIAL_HELPERS: {
      ...original.DOCKER_CREDENTIAL_HELPERS,
      darwin: { osxkeychain: { ...original.DOCKER_CREDENTIAL_HELPERS.darwin.osxkeychain, arm64: fixtureHash } }
    },
    DOCKER_CLI_PLUGINS: Object.fromEntries(
      Object.entries(original.DOCKER_CLI_PLUGINS).map(([plugin, release]) => [
        plugin,
        {
          ...release,
          sha256: {
            ...release.sha256,
            linux: { ...release.sha256.linux, x64: createHash('sha256').update(`test ${plugin}`).digest('hex') }
          }
        }
      ])
    )
  };
});
vi.mock('../../../../src/main/docker/embedded/engine-paths', () => ({
  getEngineBinDir: bin,
  getEngineDownloadsDir: downloads,
  homeDir: home,
  SHELL_PROFILE_TARGETS: ['.bashrc', '.bash_profile', '.zshrc', '.zprofile']
}));

const testPlatform = process.platform;
let directory: string;

it('configures Zsh on macOS even when a Bash profile already exists', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'darwin' } }));
  directory = await mkdtemp(path.join(tmpdir(), 'catbee-shell-path-test-'));
  home.mockReturnValue(directory);
  bin.mockReturnValue('/Users/example/.catbee/bin');
  const bashProfile = path.join(directory, '.bash_profile');
  const zshProfile = path.join(directory, '.zshrc');
  await writeFile(bashProfile, 'export EDITOR=vim\n');

  await ensureShellPath();
  const zshContent = await readFile(zshProfile, 'utf8');
  expect(zshContent).toContain(`export PATH='/Users/example/.catbee/bin':"$PATH"`);
  await ensureShellPath();
  expect(await readFile(zshProfile, 'utf8')).toBe(zshContent);

  await removeShellPath();
  expect((await readFile(bashProfile, 'utf8')).trim()).toBe('export EDITOR=vim');
  expect(await readFile(zshProfile, 'utf8')).not.toContain('.catbee/bin');
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  fetch.mockReset();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function prepareCurrentCli(
  platform: NodeJS.Platform,
  arch: NodeJS.Architecture,
  hasPlugin: (plugin: string) => boolean | Promise<boolean> = () => true
): Promise<string> {
  vi.stubGlobal('process', Object.create(process, { platform: { value: platform }, arch: { value: arch } }));
  directory = await mkdtemp(path.join(tmpdir(), 'catbee-host-credentials-test-'));
  const binDir = path.join(directory, 'bin');
  home.mockReturnValue(directory);
  bin.mockReturnValue(binDir);
  vi.stubEnv('DOCKER_CONFIG', path.join(directory, '.docker'));
  await mkdir(binDir);
  const cli = path.join(binDir, platform === 'win32' ? 'docker.exe' : 'docker');
  await writeFile(cli, 'existing CLI');
  spawn.mockImplementation((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn()
    });
    void Promise.resolve()
      .then(async () => {
        if (args[0] === '--version') child.stdout.write(`Docker version ${DOCKER_CLI_RELEASE_VERSION}\n`);
        const isPluginProbe = args[0] === 'compose' || args[0] === 'buildx';
        child.emit('close', !isPluginProbe || (await hasPlugin(args[0])) ? 0 : 1);
      })
      .catch(err => child.emit('error', err));
    return child;
  });
  return cli;
}

it('repairs a missing macOS helper with an existing current CLI and leaves Docker config intact', async () => {
  const cli = await prepareCurrentCli('darwin', 'arm64');
  const binDir = path.dirname(cli);
  const configDir = path.join(directory, '.docker');
  const configPath = path.join(configDir, 'config.json');
  const config = '{"credsStore":"osxkeychain"}\n';
  await mkdir(configDir);
  await writeFile(configPath, config);
  fetch
    .mockResolvedValueOnce(new Response('bad download'))
    .mockResolvedValueOnce(new Response('test credential helper'));

  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  expect(await readdir(binDir)).toEqual(['docker']);
  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  await expect(ensureHostDockerCli()).resolves.toBe(cli);

  const helper = path.join(binDir, 'docker-credential-osxkeychain');
  expect(await readFile(helper, 'utf8')).toBe('test credential helper');
  if (testPlatform !== 'win32') expect((await stat(helper)).mode & 0o100).toBe(0o100);
  expect(await readFile(configPath, 'utf8')).toBe(config);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0][0]).toBe(
    `https://github.com/docker/docker-credential-helpers/releases/download/${DOCKER_CREDENTIAL_HELPERS_VERSION}/docker-credential-osxkeychain-${DOCKER_CREDENTIAL_HELPERS_VERSION}.darwin-arm64`
  );
});

it('selects the Windows host plugins and Credential Manager executable for the host architecture', async () => {
  const cli = await prepareCurrentCli('win32', 'x64', () => false);
  fetch.mockImplementation(async () => new Response(null, { status: 503 }));
  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  expect(fetch).toHaveBeenCalledTimes(3);
  const assets = fetch.mock.calls.map(([url]) => new URL(url).pathname.split('/').pop());
  expect(assets).toEqual(
    expect.arrayContaining([
      'docker-compose-windows-x86_64.exe',
      expect.stringMatching(/^buildx-v[\d.]+\.windows-amd64\.exe$/),
      expect.stringMatching(/^docker-credential-wincred-v[\d.]+\.windows-amd64\.exe$/)
    ])
  );
});

it('installs Linux helpers only when selected in Docker config', async () => {
  const cli = await prepareCurrentCli('linux', 'x64');
  vi.stubEnv('DOCKER_CONFIG', directory);
  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  expect(fetch).not.toHaveBeenCalled();

  await writeFile(
    path.join(directory, 'config.json'),
    JSON.stringify({ credsStore: 'secretservice', credHelpers: { one: 'pass', two: 'pass', three: 'custom' } })
  );
  fetch.mockImplementation(async () => new Response(null, { status: 503 }));
  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  expect(fetch.mock.calls.map(([url]) => new URL(url).pathname.split('/').pop()).sort()).toEqual([
    `docker-credential-pass-${DOCKER_CREDENTIAL_HELPERS_VERSION}.linux-amd64`,
    `docker-credential-secretservice-${DOCKER_CREDENTIAL_HELPERS_VERSION}.linux-amd64`
  ]);
});

it('installs missing plugins in the active Docker config for an already current CLI', async () => {
  const cli = await prepareCurrentCli('linux', 'x64', async plugin => {
    return (
      await readFile(path.join(directory, 'profile', 'cli-plugins', `docker-${plugin}`), 'utf8').catch(() => '')
    ).startsWith('test ');
  });
  const configDir = path.join(directory, 'profile');
  const pluginDir = path.join(configDir, 'cli-plugins');
  vi.stubEnv('DOCKER_CONFIG', configDir);
  fetch.mockImplementation(async (url: string) => {
    return new Response(url.includes('/compose/') ? 'test compose' : 'test buildx');
  });

  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  expect(await readdir(pluginDir)).toEqual(['docker-buildx', 'docker-compose']);
  expect(await readFile(path.join(pluginDir, 'docker-buildx'), 'utf8')).toBe('test buildx');
  expect(await readFile(path.join(pluginDir, 'docker-compose'), 'utf8')).toBe('test compose');
  await expect(ensureHostDockerCli()).resolves.toBe(cli);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('rechecks plugin discovery and offers only a verified Compose binary when discovery stays blocked', async () => {
  const hasPlugin = vi.fn((plugin: string) => plugin === 'buildx');
  const cli = await prepareCurrentCli('linux', 'x64', hasPlugin);
  const configDir = path.join(directory, '.docker');
  const configPath = path.join(configDir, 'config.json');
  const config = JSON.stringify({ cliPluginsExtraDirs: [path.join(directory, 'external-plugins')] });
  await mkdir(configDir);
  await writeFile(configPath, config);
  fetch.mockResolvedValueOnce(new Response('test compose'));

  await expect(ensureHostDockerCli()).resolves.toBe(cli);

  expect(hasPlugin.mock.calls.filter(([plugin]) => plugin === 'compose')).toHaveLength(2);
  expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('higher-priority cliPluginsExtraDirs'));
  expect(await readFile(configPath, 'utf8')).toBe(config);
  const compose = path.join(configDir, 'cli-plugins', 'docker-compose');
  await expect(getVerifiedDockerComposePath()).resolves.toBe(compose);
  await writeFile(compose, 'different binary');
  await expect(getVerifiedDockerComposePath()).resolves.toBeNull();
});

it('finishes Compose setup while the Buildx download is still pending', async () => {
  const cli = await prepareCurrentCli('linux', 'x64', async plugin => {
    return (
      await readFile(path.join(directory, '.docker', 'cli-plugins', `docker-${plugin}`), 'utf8').catch(() => '')
    ).startsWith('test ');
  });
  const buildx = Promise.withResolvers<Response>();
  fetch.mockImplementation((url: string) =>
    url.includes('/compose/') ? Promise.resolve(new Response('test compose')) : buildx.promise
  );
  const install = ensureHostDockerCli();
  try {
    await expect(waitForHostDockerComposeInstall()).resolves.toBe(true);
    await expect(getVerifiedDockerComposePath()).resolves.toBeTruthy();
  } finally {
    buildx.resolve(new Response('test buildx'));
    await expect(install).resolves.toBe(cli);
  }
});

it.skipIf(testPlatform === 'win32')(
  'repairs a dangling plugin symlink and preserves a working external plugin',
  async () => {
    const cli = await prepareCurrentCli('linux', 'x64', plugin => plugin === 'buildx');
    const pluginDir = path.join(directory, '.docker', 'cli-plugins');
    await mkdir(pluginDir, { recursive: true });
    const compose = path.join(pluginDir, 'docker-compose');
    await symlink(path.join(directory, 'removed-docker-compose'), compose);
    const externalBuildx = path.join(directory, 'external-docker-buildx');
    const buildx = path.join(pluginDir, 'docker-buildx');
    await writeFile(externalBuildx, 'existing Buildx');
    await symlink(externalBuildx, buildx);
    fetch.mockResolvedValueOnce(new Response('bad download')).mockResolvedValueOnce(new Response('test compose'));

    await ensureHostDockerCli();
    expect((await lstat(compose)).isSymbolicLink()).toBe(true);
    await expect(ensureHostDockerCli()).resolves.toBe(cli);
    expect((await lstat(compose)).isSymbolicLink()).toBe(false);
    expect(await readFile(compose, 'utf8')).toBe('test compose');
    expect((await lstat(buildx)).isSymbolicLink()).toBe(true);
    expect(await readFile(buildx, 'utf8')).toBe('existing Buildx');
  }
);

it('keeps the existing CLI after interrupted extraction and replaces it on retry', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
  directory = await mkdtemp(path.join(tmpdir(), 'catbee-host-cli-test-'));
  const binDir = path.join(directory, 'bin');
  const downloadDir = path.join(directory, 'downloads');
  const cacheDir = path.join(downloadDir, 'host-cli');
  const target = path.join(binDir, 'docker');
  home.mockReturnValue(directory);
  bin.mockReturnValue(binDir);
  downloads.mockReturnValue(downloadDir);
  await mkdir(binDir);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(target, 'existing CLI');
  const { archiveName } = getDockerCliDownloadInfo();
  await writeFile(path.join(cacheDir, archiveName), 'cached archive');
  let interrupt = true;
  spawn.mockImplementation((command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn()
    });
    void Promise.resolve().then(async () => {
      try {
        if (command === 'tar') {
          await writeFile(path.join(args[args.indexOf('-C') + 1], 'docker'), 'new CLI');
          if (interrupt) {
            interrupt = false;
            child.stderr.write('interrupted extraction');
            child.emit('close', 1);
            return;
          }
        } else {
          const version = command === target ? '0.0.1' : DOCKER_CLI_RELEASE_VERSION;
          child.stdout.write(`Docker version ${version}\n`);
        }
        child.emit('close', 0);
      } catch (error) {
        child.emit('error', error);
      }
    });
    return child;
  });

  const first = ensureHostDockerCli();
  expect(ensureHostDockerCli()).toBe(first);
  await expect(first).rejects.toThrow('interrupted extraction');
  expect(await readFile(target, 'utf8')).toBe('existing CLI');
  expect(await readdir(cacheDir)).toEqual([archiveName]);
  expect(await readdir(binDir)).toEqual(['docker']);

  await expect(ensureHostDockerCli()).resolves.toBe(target);
  expect(await readFile(target, 'utf8')).toBe('new CLI');
  expect(await readdir(cacheDir)).toEqual([archiveName]);
});

it('passes the Windows bin directory as data alongside each fixed PowerShell script', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }));
  const binDir = "C:\\Users\\O'Connor [Archive] $Data\\.catbee\\bin";
  directory = await mkdtemp(path.join(tmpdir(), 'catbee-shell-path-test-'));
  home.mockReturnValue(directory);
  bin.mockReturnValue(binDir);

  const calls: Array<{ command: string; args: string[]; options: { shell?: boolean; env?: NodeJS.ProcessEnv } }> = [];
  spawn.mockImplementation((command: string, args: string[], options: { shell?: boolean; env?: NodeJS.ProcessEnv }) => {
    calls.push({ command, args, options });
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn()
    });
    void Promise.resolve().then(() => child.emit('close', 0));
    return child;
  });

  await ensureShellPath();
  await removeShellPath();

  expect(calls).toHaveLength(4);
  for (const call of calls) {
    expect(call.command).toBe('powershell.exe');
    expect(call.options.shell).toBe(false);
    expect(call.options.env?.CATBEE_BIN_DIR).toBe(binDir);
    expect(call.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-EncodedCommand']);
    const script = Buffer.from(call.args[3], 'base64').toString('utf16le');
    expect(script).toContain('$env:CATBEE_BIN_DIR');
    expect(script).not.toContain(binDir);
  }
});

it('writes a literal POSIX PATH entry and removes it without changing other profile lines', async () => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
  directory = await mkdtemp(path.join(tmpdir(), 'catbee-shell-path-test-'));
  home.mockReturnValue(directory);
  bin.mockReturnValue("/home/O'Connor [Archive] $Data/.catbee/bin");
  const profile = path.join(directory, '.bashrc');
  await writeFile(profile, 'export EDITOR=vim\n');

  await ensureShellPath();
  const content = await readFile(profile, 'utf8');
  expect(content).toContain(String.raw`export PATH='/home/O'\''Connor [Archive] $Data/.catbee/bin':"$PATH"`);
  await ensureShellPath();
  expect(await readFile(profile, 'utf8')).toBe(content);

  await removeShellPath();
  expect((await readFile(profile, 'utf8')).trim()).toBe('export EDITOR=vim');
});
