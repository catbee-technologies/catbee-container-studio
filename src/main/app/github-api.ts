import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { logger as appLogger } from '../logger';

const logger = appLogger.child({}, { msgPrefix: '[GitHubApi] ' });
const PROXY_BASE_URL = 'https://api.hprasath.com/v1/integrations/github';
const NOT_FOUND_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

export const LATEST_RELEASE_TTL_MS = 60 * 60 * 1000;
export const VERSIONED_RELEASE_TTL_MS = 24 * LATEST_RELEASE_TTL_MS;

export interface GitHubRelease {
  tag_name: string;
  draft: boolean;
  name?: string | null;
  body?: string | null;
  published_at?: string | null;
  html_url?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isGitHubRelease(value: unknown): value is GitHubRelease {
  return (
    isRecord(value) &&
    typeof value.tag_name === 'string' &&
    value.tag_name.length > 0 &&
    value.draft === false &&
    ['name', 'body', 'published_at', 'html_url'].every(key => value[key] == null || typeof value[key] === 'string')
  );
}

export function isGitHubReleaseList(value: unknown): value is GitHubRelease[] {
  return Array.isArray(value) && value.every(isGitHubRelease);
}

export type GitHubFetcher = (
  url: string,
  options: { headers: Record<string, string>; signal: AbortSignal }
) => Promise<Response>;

interface ReleaseRequest<T> {
  proxyBaseUrl?: string;
  proxyPath: string;
  githubUrl: string;
  ttlMs: number;
  validate: (value: unknown) => value is T;
  fetcher?: GitHubFetcher;
}

interface CacheEntry {
  data: unknown;
  expiresAt: number;
}

interface CacheState {
  entries: Record<string, CacheEntry>;
  blockedUntil: Record<string, number>;
}

let statePromise: Promise<CacheState> | undefined;
let writes = Promise.resolve();
const inFlight = new Map<string, Promise<unknown>>();

function cachePath(): string {
  return path.join(app.getPath('userData'), 'github-release-cache.json');
}

async function loadState(): Promise<CacheState> {
  const state: CacheState = { entries: {}, blockedUntil: {} };
  try {
    const raw: unknown = JSON.parse(await readFile(cachePath(), 'utf8'));
    if (!isRecord(raw) || !isRecord(raw.entries) || !isRecord(raw.blockedUntil)) {
      throw new Error('Invalid GitHub release cache');
    }
    for (const [key, entry] of Object.entries(raw.entries)) {
      if (isRecord(entry) && typeof entry.expiresAt === 'number' && entry.expiresAt > Date.now()) {
        state.entries[key] = { data: entry.data, expiresAt: entry.expiresAt };
      }
    }
    for (const [origin, until] of Object.entries(raw.blockedUntil)) {
      if (typeof until === 'number' && until > Date.now()) state.blockedUntil[origin] = until;
    }
  } catch (err) {
    if (!isRecord(err) || err.code !== 'ENOENT') {
      logger.warn({ err }, 'Could not load GitHub release cache; fetching fresh metadata');
    }
  }
  return state;
}

async function persistState(state: CacheState): Promise<void> {
  writes = writes.then(async () => {
    const file = cachePath();
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      for (const [key, entry] of Object.entries(state.entries)) {
        if (entry.expiresAt <= Date.now()) delete state.entries[key];
      }
      const keys = Object.keys(state.entries);
      for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CACHE_ENTRIES))) {
        delete state.entries[key];
      }
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(temp, JSON.stringify(state), 'utf8');
      await rename(temp, file);
    } catch (err) {
      logger.warn({ err }, 'Could not persist GitHub release cache');
    } finally {
      await rm(temp, { force: true }).catch(err => {
        logger.warn({ err }, 'Could not remove temporary GitHub release cache');
      });
    }
  });
  await writes;
}

function rateLimitReset(response: Response): number | null {
  const retryAfter = response.headers.get('retry-after');
  const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
  if (response.status !== 429 && !exhausted && !(response.status === 403 && retryAfter)) return null;

  const now = Date.now();
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const until = Number.isFinite(seconds) ? now + seconds * 1000 : Date.parse(retryAfter);
    if (until > now) return until;
  }
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  // GitHub sends an epoch timestamp; our proxy sends a duration in seconds.
  const until = reset < 1_000_000_000 ? now + reset * 1000 : reset * 1000;
  return Number.isFinite(until) && until > now ? until : now + 60_000;
}

async function requestSource<T>(
  url: string,
  proxy: boolean,
  options: ReleaseRequest<T>,
  state: CacheState
): Promise<T | null> {
  const reqUrl = new URL(url);
  const origin = reqUrl.origin;
  const blockedUntil = state.blockedUntil[origin] ?? 0;
  if (blockedUntil > Date.now()) {
    throw new Error(`${origin} is rate-limited until ${new Date(blockedUntil).toISOString()}`);
  }

  const version = app.getVersion();
  if (proxy) {
    reqUrl.searchParams.set('app_version', version);
    reqUrl.searchParams.set('platform', process.platform);
    reqUrl.searchParams.set('arch', process.arch);
  }

  const response = await (options.fetcher ?? fetch)(reqUrl.toString(), {
    headers: {
      'User-Agent': `CatBee-Container-Studio-App/${version}`,
      Accept: proxy ? 'application/json' : 'application/vnd.github+json'
    },
    signal: AbortSignal.timeout(proxy ? 15_000 : 8000)
  });
  const reset = rateLimitReset(response);
  if (reset !== null) {
    state.blockedUntil[origin] = reset;
    logger.warn(`${origin} is rate-limited; pausing requests until ${new Date(reset).toISOString()}`);
    await persistState(state);
  }
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`${origin} release request failed (HTTP ${response.status})`);
  }

  const body: unknown = await response.json();
  if (proxy && (!isRecord(body) || body.error === true || !('data' in body))) {
    throw new Error('Release proxy returned an invalid response envelope');
  }
  const data: unknown = proxy && isRecord(body) ? body.data : body;
  if (!options.validate(data)) throw new Error(`${origin} returned invalid release metadata`);
  return data;
}

/** Cache public metadata, never credentials. A proxy 404 is authoritative; other failures use GitHub. */
export async function fetchGitHubRelease<T>(options: ReleaseRequest<T>): Promise<T | null> {
  statePromise ??= loadState();
  const state = await statePromise;
  const key = options.githubUrl;
  const cached = state.entries[key];
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.data === null || options.validate(cached.data)) return cached.data;
    logger.warn('Discarding invalid cached GitHub release metadata');
    delete state.entries[key];
  }
  const pending = inFlight.get(key);
  if (pending) {
    const data = await pending;
    if (data === null || options.validate(data)) return data;
    throw new Error('Invalid concurrent GitHub release response');
  }

  const request = (async () => {
    let data: T | null;
    try {
      data = await requestSource(`${options.proxyBaseUrl ?? PROXY_BASE_URL}${options.proxyPath}`, true, options, state);
    } catch (err) {
      logger.warn({ err }, 'Release proxy unavailable; falling back to the public GitHub API');
      data = await requestSource(options.githubUrl, false, options, state);
    }
    state.entries[key] = {
      data,
      expiresAt: Date.now() + (data === null ? NOT_FOUND_TTL_MS : options.ttlMs)
    };
    await persistState(state);
    return data;
  })();
  inFlight.set(key, request);
  try {
    return await request;
  } finally {
    inFlight.delete(key);
  }
}
