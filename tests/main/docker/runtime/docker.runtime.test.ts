import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { getDockerCliPath, getDockerCliVersion } from '../../../../src/main/docker/runtime/docker.runtime';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));

type VersionCommand = (
  binary: string,
  args: string[],
  options: { windowsHide: boolean },
  callback: (error: Error | null, result: { stdout: string; stderr: string }) => void
) => void;

it('switches from a cached external CLI to the CatBee CLI when provisioning finishes', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'catbee-docker-cli-'));
  const externalCli = path.join(home, '.local', 'bin', 'docker');
  const catbeeCli = path.join(home, '.catbee', 'bin', 'docker');
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'linux' } }));
  vi.stubEnv('HOME', home);
  vi.stubEnv('SNAP_REAL_HOME', undefined);
  vi.mocked(execFile as unknown as VersionCommand).mockImplementation((binary, _args, _options, callback) => {
    const version = binary === externalCli ? '28.0.0' : '29.0.0';
    callback(null, { stdout: `Docker version ${version}, build test`, stderr: '' });
  });

  try {
    await mkdir(path.dirname(externalCli), { recursive: true });
    await writeFile(externalCli, '', { mode: 0o755 });
    await expect(getDockerCliPath()).resolves.toBe(externalCli);
    await expect(getDockerCliVersion()).resolves.toBe('28.0.0');

    await mkdir(path.dirname(catbeeCli), { recursive: true });
    await writeFile(catbeeCli, '', { mode: 0o755 });
    await expect(getDockerCliVersion()).resolves.toBe('29.0.0');
    await expect(getDockerCliPath()).resolves.toBe(catbeeCli);

    await rm(catbeeCli);
    await expect(getDockerCliVersion()).resolves.toBe('28.0.0');
    await expect(getDockerCliPath()).resolves.toBe(externalCli);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await rm(home, { recursive: true, force: true });
  }
});
