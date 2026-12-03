import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GitHubFetcher } from '../../../src/main/app/github-api';

const electron = vi.hoisted(() => ({ userData: '', version: '1.1.0' }));
vi.mock('electron', () => ({ app: { getPath: () => electron.userData, getVersion: () => electron.version } }));

const release = { tag_name: 'v1.1.0', draft: false, body: 'Release notes' };
const githubUrl = 'https://api.github.com/repos/catbee-technologies/catbee-container-studio/releases/latest';
const proxyOrigin = 'https://example.com';
const proxyBaseUrl = `${proxyOrigin}/v1/integrations/github`;
const proxyBase = `${proxyBaseUrl}/repos/catbee-technologies/catbee-container-studio/releases`;
const withProxyParams = (url: string) => {
  const reqUrl = new URL(url);
  reqUrl.searchParams.set('app_version', electron.version);
  reqUrl.searchParams.set('platform', process.platform);
  reqUrl.searchParams.set('arch', process.arch);
  return reqUrl.toString();
};
const proxyUrl = withProxyParams(`${proxyBase}/latest`);
const json = (body: unknown, status = 200, headers?: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers });

describe('GitHub release metadata', () => {
  let api: typeof import('../../../src/main/app/github-api');
  let fetcher: ReturnType<typeof vi.fn<GitHubFetcher>>;

  const options = () => ({
    proxyBaseUrl,
    proxyPath: '/repos/catbee-technologies/catbee-container-studio/releases/latest',
    githubUrl,
    ttlMs: api.LATEST_RELEASE_TTL_MS,
    validate: api.isGitHubRelease,
    fetcher
  });

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00Z'));
    electron.userData = await mkdtemp(path.join(os.tmpdir(), 'catbee-release-cache-'));
    api = await import('../../../src/main/app/github-api.js');
    fetcher = vi.fn<GitHubFetcher>(async () => json({ error: false, data: release }));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(electron.userData, { recursive: true, force: true });
  });

  it('uses the proxy, coalesces requests and persists its unwrapped data across restarts', async () => {
    await expect(Promise.all([api.fetchGitHubRelease(options()), api.fetchGitHubRelease(options())])).resolves.toEqual([
      release,
      release
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      proxyUrl,
      expect.objectContaining({
        headers: expect.objectContaining({ 'User-Agent': `CatBee-Container-Studio-App/${electron.version}` })
      })
    );
    expect(fetcher.mock.calls[0][1].headers).not.toHaveProperty('Authorization');

    vi.resetModules();
    api = await import('../../../src/main/app/github-api.js');
    await expect(api.fetchGitHubRelease(options())).resolves.toEqual(release);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + api.LATEST_RELEASE_TTL_MS);
    await api.fetchGitHubRelease(options());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps tagged and Lima metadata for exactly 24 hours', async () => {
    const request = () => ({ ...options(), ttlMs: api.VERSIONED_RELEASE_TTL_MS });
    await api.fetchGitHubRelease(request());
    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000 - 1);
    await api.fetchGitHubRelease(request());
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1);
    await api.fetchGitHubRelease(request());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('treats a proxy 404 as authoritative and retries only after five minutes, even after restart', async () => {
    fetcher.mockImplementation(async () => json({}, 404));
    await expect(api.fetchGitHubRelease(options())).resolves.toBeNull();
    vi.resetModules();
    api = await import('../../../src/main/app/github-api.js');
    vi.setSystemTime(Date.now() + 5 * 60 * 1000 - 1);
    await expect(api.fetchGitHubRelease(options())).resolves.toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 1);
    await api.fetchGitHubRelease(options());
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([proxyUrl, proxyUrl]);
  });

  it.each([
    ['network failure', () => Promise.reject(new TypeError('Network unavailable'))],
    ['timeout', () => Promise.reject(new DOMException('Timed out', 'TimeoutError'))],
    ['server error', async () => json({}, 503)],
    ['missing data', async () => json({ error: false })],
    ['error envelope', async () => json({ error: true, data: release })],
    ['invalid metadata', async () => json({ data: { tag_name: 42 } })],
    ['invalid JSON', async () => new Response('not json')]
  ])('falls back to unauthenticated GitHub on %s', async (_label, proxyResponse) => {
    fetcher.mockImplementation(async url => (url === proxyUrl ? proxyResponse() : json(release)));
    await expect(api.fetchGitHubRelease(options())).resolves.toEqual(release);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([proxyUrl, githubUrl]);
    expect(fetcher.mock.calls[0][1].signal).not.toBe(fetcher.mock.calls[1][1].signal);
  });

  it('gives the proxy 15 seconds before trying GitHub with its own timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      fetcher.mockRejectedValueOnce(new DOMException('Timed out', 'TimeoutError')).mockResolvedValueOnce(json(release));
      await api.fetchGitHubRelease(options());
      expect(timeout.mock.calls.map(([milliseconds]) => milliseconds)).toEqual([15_000, 8000]);
    } finally {
      timeout.mockRestore();
    }
  });

  it.each([
    ['retry seconds', { 'Retry-After': '30' }],
    ['retry date', { 'Retry-After': 'Thu, 03 Dec 2026 10:00:30 GMT' }],
    ['relative reset', { 'x-ratelimit-reset': '30' }]
  ])('persists proxy backoff using %s without blocking GitHub', async (_label, headers) => {
    fetcher.mockImplementation(async url =>
      new URL(url).origin === proxyOrigin ? json({}, 429, headers) : json(release)
    );
    await api.fetchGitHubRelease(options());
    vi.resetModules();
    api = await import('../../../src/main/app/github-api.js');
    const next = {
      ...options(),
      proxyPath: '/repos/catbee-technologies/catbee-container-studio/releases/tags/v1.1.0',
      githubUrl: `${githubUrl}/other`
    };
    await api.fetchGitHubRelease(next);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([proxyUrl, githubUrl, next.githubUrl]);
    vi.setSystemTime(Date.now() + 30_000);
    await api.fetchGitHubRelease({ ...next, githubUrl: `${githubUrl}/third` });
    expect(fetcher.mock.calls[3][0]).toBe(withProxyParams(`${proxyBase}/tags/v1.1.0`));
  });

  it('backs off GitHub 403s until the epoch reset and does not cache failures as missing', async () => {
    const reset = Date.now() / 1000 + 60;
    fetcher.mockImplementation(async url =>
      url === proxyUrl
        ? json({}, 503)
        : json({}, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) })
    );
    await expect(api.fetchGitHubRelease(options())).rejects.toThrow('HTTP 403');
    await expect(api.fetchGitHubRelease(options())).rejects.toThrow('rate-limited until');
    expect(fetcher.mock.calls.filter(([url]) => url === githubUrl)).toHaveLength(1);
    vi.setSystemTime(reset * 1000);
    fetcher.mockImplementation(async url => (url === proxyUrl ? json({}, 503) : json(release)));
    await expect(api.fetchGitHubRelease(options())).resolves.toEqual(release);
  });

  it('honors exhausted quota headers on successful responses too', async () => {
    fetcher.mockImplementation(async url =>
      url === proxyUrl
        ? json({ data: release }, 200, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '30' })
        : json(release)
    );
    await api.fetchGitHubRelease(options());
    await api.fetchGitHubRelease({ ...options(), githubUrl: `${githubUrl}/second` });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([proxyUrl, `${githubUrl}/second`]);
  });

  it('unwraps release arrays and preserves prereleases', async () => {
    const releases = [{ ...release, tag_name: 'v1.2.0-beta.1' }, release];
    fetcher.mockImplementation(async () => json({ data: releases }));
    await expect(api.fetchGitHubRelease({ ...options(), validate: api.isGitHubReleaseList })).resolves.toEqual(
      releases
    );
  });

  it('ignores a corrupt disk cache and persists valid metadata instead', async () => {
    const file = path.join(electron.userData, 'github-release-cache.json');
    await writeFile(file, 'invalid JSON');
    await expect(api.fetchGitHubRelease(options())).resolves.toEqual(release);
    expect(JSON.parse(await readFile(file, 'utf8')).entries[githubUrl].data).toEqual(release);
  });
});
