import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type Docker from 'dockerode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEngineBinDir } from '../../../../src/main/docker/embedded/engine-paths';
import {
  ensureHostCredentialHelper,
  getVerifiedDockerComposePath,
  waitForHostDockerComposeInstall
} from '../../../../src/main/docker/embedded/engine-utils';
import { getDockerCliPath } from '../../../../src/main/docker/runtime/docker.runtime';
import { DockerContainerService } from '../../../../src/main/docker/services/docker.container.service';

vi.mock('electron', () => ({}));
vi.mock('node:child_process', () => ({ execFile: vi.fn() }));
vi.mock('../../../../src/main/docker/runtime/docker.runtime', () => ({ getDockerCliPath: vi.fn() }));
vi.mock('../../../../src/main/docker/embedded/engine-utils', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../src/main/docker/embedded/engine-utils')>()),
  ensureHostCredentialHelper: vi.fn(),
  getVerifiedDockerComposePath: vi.fn(),
  waitForHostDockerComposeInstall: vi.fn()
}));

type Exec = (
  binary: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
  callback: (error: Error | null, result?: { stdout: string; stderr: string }) => void
) => void;

const command = vi.mocked(execFile as unknown as Exec);

describe('Compose recreation', () => {
  const service = new DockerContainerService({} as Docker, { type: 'tcp', host: '127.0.0.1', port: 23750 });
  const binDir = getEngineBinDir();
  const catbeeCli = path.join(binDir, process.platform === 'win32' ? 'docker.exe' : 'docker');

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getDockerCliPath).mockResolvedValue('docker');
    vi.mocked(waitForHostDockerComposeInstall).mockResolvedValue(false);
    vi.mocked(getVerifiedDockerComposePath).mockResolvedValue(null);
    vi.mocked(ensureHostCredentialHelper).mockResolvedValue(false);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('pins both CLI paths to the selected Docker engine', async () => {
    vi.stubEnv('DOCKER_HOST', 'tcp://other-host:2375');
    vi.stubEnv('DOCKER_CONTEXT', 'other-engine');
    vi.stubEnv('DOCKER_TLS_VERIFY', '1');
    command
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(new Error('unknown command: docker compose'))
      )
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(null, { stdout: 'recreated', stderr: '' })
      );

    const workingDir = path.join(os.tmpdir(), 'release..candidate');
    await service.recreateComposeGroup({ workingDir });

    expect(command.mock.calls.map(([binary, args]) => [binary, ...args])).toEqual([
      ['docker', 'compose', 'up', '-d', '--force-recreate'],
      ['docker-compose', 'up', '-d', '--force-recreate']
    ]);
    for (const [, , { cwd, env }] of command.mock.calls) {
      expect(cwd).toBe(workingDir);
      expect(env['DOCKER_HOST']).toBe('tcp://127.0.0.1:23750');
      expect(env['DOCKER_CONTEXT']).toBeUndefined();
      expect(env['DOCKER_TLS_VERIFY']).toBeUndefined();
    }
  });

  it('makes CatBee credential helpers visible to Compose launched from the desktop app', async () => {
    const pathKey = Object.keys(process.env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
    const inheritedPath = path.join(os.tmpdir(), 'system-bin');
    vi.stubEnv(pathKey, inheritedPath);
    vi.mocked(getDockerCliPath).mockResolvedValue(catbeeCli);
    command.mockImplementationOnce((_binary, _args, _options, callback) =>
      callback(null, { stdout: 'recreated', stderr: '' })
    );

    await service.recreateComposeGroup({ workingDir: os.tmpdir() });

    expect(command.mock.calls[0][2].env[pathKey]).toBe(`${binDir}${path.delimiter}${inheritedPath}`);
    expect(waitForHostDockerComposeInstall).not.toHaveBeenCalled();
    expect(ensureHostCredentialHelper).not.toHaveBeenCalled();
  });

  it('retries the Docker command after an in-flight Compose install succeeds', async () => {
    vi.mocked(getDockerCliPath).mockResolvedValue(catbeeCli);
    vi.mocked(waitForHostDockerComposeInstall).mockResolvedValue(true);
    command
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(new Error('unknown command: docker compose'))
      )
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(null, { stdout: 'recreated', stderr: '' })
      );

    await service.recreateComposeGroup({ workingDir: os.tmpdir() });

    expect(waitForHostDockerComposeInstall).toHaveBeenCalledOnce();
    expect(command.mock.calls.map(([binary]) => binary)).toEqual([catbeeCli, catbeeCli]);
  });

  it('uses the verified Compose binary if Docker plugin discovery stays blocked', async () => {
    const verified = path.join(os.tmpdir(), 'profile', 'cli-plugins', 'docker-compose');
    vi.mocked(getDockerCliPath).mockResolvedValue(catbeeCli);
    vi.mocked(getVerifiedDockerComposePath).mockResolvedValue(verified);
    command
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(Object.assign(new Error('Docker failed'), { stderr: 'docker: unknown command: docker compose' }))
      )
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(null, { stdout: 'recreated', stderr: '' })
      );

    await expect(service.recreateComposeGroup({ workingDir: os.tmpdir() })).resolves.toMatchObject({
      output: 'recreated'
    });

    const [binary, args, { env }] = command.mock.calls[1];
    expect(binary).toBe(verified);
    expect(args).toEqual(['compose', 'up', '-d', '--force-recreate']);
    expect(env['DOCKER_HOST']).toBe('tcp://127.0.0.1:23750');
    expect(env['DOCKER_CLI_PLUGIN_ORIGINAL_CLI_COMMAND']).toBe(catbeeCli);
  });

  it('repairs only the missing credential helper before retrying Compose', async () => {
    vi.mocked(getDockerCliPath).mockResolvedValue(catbeeCli);
    vi.mocked(ensureHostCredentialHelper).mockResolvedValue(true);
    command
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(
          Object.assign(new Error('Compose failed'), {
            stderr:
              'error getting credentials - err: exec: "docker-credential-wincred.exe": executable file not found in %PATH%'
          })
        )
      )
      .mockImplementationOnce((_binary, _args, _options, callback) =>
        callback(null, { stdout: 'recreated', stderr: '' })
      );

    await service.recreateComposeGroup({ workingDir: os.tmpdir() });

    expect(ensureHostCredentialHelper).toHaveBeenCalledExactlyOnceWith(binDir, 'wincred');
    expect(waitForHostDockerComposeInstall).not.toHaveBeenCalled();
    expect(command.mock.calls.map(([binary]) => binary)).toEqual([catbeeCli, catbeeCli]);
  });

  it('explains how to recover when Compose is configured to use the missing Docker Desktop helper', async () => {
    command.mockImplementationOnce((_binary, _args, _options, callback) =>
      callback(
        Object.assign(new Error('Compose failed'), {
          stderr:
            'error getting credentials - err: exec: "docker-credential-desktop": executable file not found in $PATH'
        })
      )
    );

    await expect(service.recreateComposeGroup({ workingDir: os.tmpdir() })).rejects.toThrow(
      /could not find docker-credential-desktop.*Restore the Docker Desktop credential helper.*docker login/
    );
  });

  it('rejects actual traversal before launching Docker', async () => {
    const workingDir = `${os.tmpdir()}${path.sep}..${path.sep}compose`;
    await expect(service.recreateComposeGroup({ workingDir })).rejects.toThrow('without traversal');
    expect(command).not.toHaveBeenCalled();
  });
});
