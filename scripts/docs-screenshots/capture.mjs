import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import {
  captureTime,
  composeNetwork,
  containerId,
  dashboardVolume,
  dockerFixture,
  imageId,
  pinnedDemoContainers,
  utilsPath
} from './docker-fixtures.mjs';
import { platforms, settingsFixture } from './settings-fixtures.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const app = path.join(root, 'frontend/dist/catbee-container-studio/browser');
const output = path.join(root, '__screenshots__/docs');
const width = 1920;
const height = 1200;
// One half-step on Chromium's 1.2 zoom scale. The 192px sidebar measures 210px in the references.
const zoom = Math.sqrt(1.2);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml'
};

async function serve() {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
      const local = path.resolve(app, relative);
      if (path.relative(app, local).startsWith('..') || path.isAbsolute(path.relative(app, local))) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader('Content-Type', types[path.extname(local)] ?? 'application/octet-stream');
      response.end(await readFile(local));
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

function chromeExecutable() {
  const candidates = [
    process.env.DOCS_CHROME,
    ...(process.platform === 'win32'
      ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
          .filter(Boolean)
          .map(directory => path.join(directory, 'Google/Chrome/Application/chrome.exe'))
      : []),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  const executable = process.env.DOCS_CHROME ?? candidates.filter(Boolean).find(file => existsSync(file));
  assert.ok(executable, 'Install Chrome or Chromium, or set DOCS_CHROME to its executable.');
  return executable;
}

async function waitFor(description, check, timeout = 12000) {
  const deadline = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + description);
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not connect to Chromium')), { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const { id, error, result } = JSON.parse(data);
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timeout);
    if (error) request.reject(new Error(error.message));
    else request.resolve(result);
  });
  socket.addEventListener('close', () => {
    for (const request of pending.values()) {
      clearTimeout(request.timeout);
      request.reject(new Error('Chromium disconnected'));
    }
    pending.clear();
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Timed out running ' + method));
      }, 20000);
      pending.set(id, { resolve, reject, timeout });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return {
    send,
    close: () => socket.close(),
    async evaluate(fn, ...args) {
      const result = await send('Runtime.evaluate', {
        expression: '(' + fn + ')(...' + JSON.stringify(args) + ')',
        awaitPromise: true,
        returnByValue: true
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      }
      return result.result.value;
    }
  };
}

// Runs before Angular boots. The compiled preload still defines the actual renderer bridge.
function rendererFixture({ profile, values, logs, globalTail, snapshots, terminal, time, zoomFactor, extraStorage }) {
  Object.defineProperty(navigator, 'platform', { get: () => profile.navigator });
  const stamp = Date.parse(time);
  globalThis.Date = new Proxy(Date, {
    construct: (native, args, target) => Reflect.construct(native, args.length ? args : [stamp], target),
    apply: () => new Date().toString(),
    get: (native, key) => (key === 'now' ? () => stamp : Reflect.get(native, key))
  });

  const styles = document.createElement('style');
  // Apply zoom inside the desktop/popout shell and overlay children separately so fixed CDK overlay coordinates are not double-scaled.
  styles.textContent =
    `.desktop-shell, .popout-shell { zoom: ${zoomFactor}; height: calc(100dvh / ${zoomFactor}) !important } ` +
    `.cdk-overlay-container .cdk-overlay-pane > * { zoom: ${zoomFactor} }`;
  // New-document scripts can run before the root element is created.
  if (document.documentElement) document.documentElement.append(styles);
  else {
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      document.documentElement.append(styles);
      observer.disconnect();
    });
    observer.observe(document, { childList: true });
  }

  const local = {
    'catbee.docker.ui.containers.sort-key': 'id',
    'catbee.docker.ui.containers.sort-direction': 'asc',
    'catbee.docker.ui.containers.visible-columns': JSON.stringify([
      'name',
      'id',
      'image',
      'ports',
      'state',
      'status',
      'cpu',
      'memory'
    ]),
    'catbee.docker.ui.containers.column-widths': JSON.stringify({
      name: null,
      id: 128,
      image: 195,
      ports: 175,
      state: 100,
      status: 145,
      cpu: 95,
      memory: 185,
      disk: 160,
      network: 160,
      pids: 80
    }),
    'catbee.docker.ui.networks.column-widths': JSON.stringify({
      name: null,
      id: 140,
      driver: 100,
      subnet: 340,
      flags: 130,
      containers: 120,
      created: 150
    }),
    'catbee.docker.ui.images.sort-key': 'id',
    'catbee.docker.ui.images.sort-direction': 'asc',
    'catbee.docker.logs.show-timestamps': 'false',
    'catbee.docker.logs.wrap-lines': 'true',
    'catbee.docker.logs.local-dates': 'false',
    'catbee.docker.logs.global-show-timestamps': 'true',
    'catbee.docker.logs.global-max-log-entries': '25000'
  };
  localStorage.clear();
  for (const [key, value] of Object.entries({ ...local, ...(extraStorage ?? {}) })) {
    localStorage.setItem(key, value);
  }

  const byId = new Set([
    'docker:containers:inspect',
    'docker:containers:stats',
    'docker:volumes:inspect',
    'docker:networks:inspect'
  ]);
  const listeners = new Map();
  const timers = new Map();
  const globalStreams = new Map();
  let globalFlush;
  let nextId = 0;
  function emit(channel, data) {
    for (const listener of listeners.get(channel) ?? []) listener(null, data);
  }
  function stream(kind, chunks) {
    const streamId = kind + '-' + ++nextId;
    if (chunks.length) {
      const timer = setTimeout(() => {
        timers.delete(streamId);
        for (const data of chunks) {
          emit('docker:streams:event', { streamId, kind, type: 'data', timestamp: time, channel: 'stdout', data });
        }
      }, 100);
      timers.set(streamId, timer);
    }
    return streamId;
  }
  function globalLogStream(containerId) {
    const streamId = 'logs-' + ++nextId;
    globalStreams.set(streamId, containerId);
    clearTimeout(globalFlush);
    globalFlush = setTimeout(() => {
      const emitLogs = (streamId, data, timestamp) =>
        emit('docker:streams:event', {
          streamId,
          kind: 'logs',
          type: 'data',
          channel: 'stdout',
          timestamp,
          data
        });
      const streamsByContainer = new Map();
      for (const [id, container] of globalStreams) {
        streamsByContainer.set(container, id);
        if (logs[container]) emitLogs(id, logs[container], time);
      }
      for (const { containerId, line, timestamp } of globalTail) {
        const id = streamsByContainer.get(containerId);
        if (id) emitLogs(id, line + '\n', timestamp);
      }
      globalStreams.clear();
    }, 100);
    return streamId;
  }
  const success = data => ({ ok: true, data });
  return {
    contextBridge: {
      exposeInMainWorld: (key, value) => {
        globalThis[key] = value;
      }
    },
    ipcRenderer: {
      async invoke(channel, ...args) {
        const [key, options] = args;
        switch (channel) {
          case 'docker:streams:start-logs':
            return success({
              streamId: location.hash === '#/logs' ? globalLogStream(key) : stream('logs', [logs[key] ?? ''])
            });
          case 'docker:streams:start-stats':
            return success({
              streamId: stream('stats', key === values.serverId ? snapshots : [values['docker:containers:stats'][key]])
            });
          case 'docker:streams:start-events':
            return success({ streamId: stream('events', []) });
          case 'docker:streams:stop':
          case 'docker:exec-session:close':
            clearTimeout(timers.get(key));
            timers.delete(key);
            globalStreams.delete(key);
            return success({ stopped: true, closed: true });
          case 'docker:exec-session:create':
            return success({ sessionId: stream('exec', [terminal]), execId: 'docs-shell' });
          case 'docker:exec-session:resize':
            return success({ resized: true });
          case 'docker:containers:files:list':
            return success(values[channel][options ?? '/'] ?? []);
          case 'docker:containers:files:read':
          case 'docker:volumes:files:read':
            return success(new TextEncoder().encode(values[channel]));
          case 'docker:volumes:usage':
            return success(key ? { [key]: values[channel][key] } : values[channel]);
          case 'docker:images:inspect':
            return success(
              values[channel][key] ?? Object.values(values[channel]).find(image => image.RepoTags.includes(key))
            );
          case 'app:updater:check-for-updates':
            setTimeout(
              () =>
                emit('app:updater:status', {
                  status: 'not-available',
                  version: values['app:platform:get-info'].appVersion
                }),
              50
            );
            return success(null);
        }
        if (Object.hasOwn(values, channel)) return success(byId.has(channel) ? values[channel][key] : values[channel]);
        return { ok: false, error: { message: 'Missing docs screenshot fixture for ' + channel } };
      },
      on(channel, listener) {
        if (!listeners.has(channel)) listeners.set(channel, new Set());
        listeners.get(channel).add(listener);
      },
      removeListener(channel, listener) {
        listeners.get(channel)?.delete(listener);
      },
      send(channel) {
        if (channel === 'app:initialization:renderer-ready') {
          queueMicrotask(() =>
            emit('app:initialization:docker:status', {
              state: 'ready',
              message: 'Engine running',
              runtime: { source: 'embedded', runtimeName: 'CatBee Built-in Container Engine' }
            })
          );
        }
      }
    }
  };
}

async function click(web, selector, label, context) {
  await waitFor(label ?? selector, () =>
    web.evaluate(
      (selector, label, context) => {
        const elements = [...document.querySelectorAll(selector)];
        const element = elements.find(
          el =>
            el.getClientRects().length &&
            !el.disabled &&
            (!label || el.textContent.trim().includes(label)) &&
            (!context || el.closest('tr')?.textContent.includes(context))
        );
        if (!element) return false;
        element.click();
        element.blur();
        return true;
      },
      selector,
      label ?? null,
      context ?? null
    )
  );
}

const tab = (web, name) => click(web, '[data-tab-id="' + name + '"]');
const textVisible = (web, selector, text = '') =>
  waitFor(selector + ' ' + text, () =>
    web.evaluate(
      (selector, text) =>
        [...document.querySelectorAll(selector)].some(
          el => el.getClientRects().length && (!text || el.innerText?.replaceAll('\u00a0', ' ').includes(text))
        ),
      selector,
      text
    )
  );
const container = name => '/containers/' + containerId(name);
const settings = name => '/settings?tab=' + name;
const appTag = name => 'catbee-container-studio-' + name;
const details = appTag('container-details-page');
const logs = appTag('container-logs-tab');
const browser = '.file-browser';
const followingLogs = logs + ' .logs-toolbar-right input[role=switch]:checked';

async function showContainerStats(web, memory) {
  await tab(web, 'stats');
  await textVisible(web, appTag('container-overview-card'), memory);
}

async function editFile(web, filename, sourceText) {
  await click(web, '.entry-button', filename);
  await click(web, '.preview-actions button[aria-label="Edit file"]');
  await textVisible(web, '.monaco-editor .view-lines', sourceText);
}

const scenes = [
  [
    'containers-list',
    '/containers',
    'tbody tr',
    'Pinned',
    async web => {
      for (const name of ['standalone-nginx', 'catbee-restart-worker', 'catbee-log-collector']) {
        await click(web, 'tbody input[type=checkbox]', null, name);
      }
      await textVisible(web, appTag('containers-page'), 'Selected: 3');
    },
    { 'catbee.docker.ui.containers.pinned': JSON.stringify(pinnedDemoContainers) }
  ],
  [
    'containers-logs',
    container('catbee-log-tester'),
    logs + ' .log-line',
    'Visual Log',
    async web => {
      await showContainerStats(web, '644 KB');
      await tab(web, 'logs');
      await textVisible(web, logs + ' .log-line', 'Visual Log');
      await textVisible(web, followingLogs);
      await textVisible(web, logs + ' .log-line .ansi-fg-xterm-75');
      await textVisible(web, logs + ' a.log-url[href="https://catbee.in/docs/containers"]');
      await click(web, 'button', 'Options');
    }
  ],
  [
    'containers-env',
    container('catbee-kafka'),
    details,
    'catbee-kafka',
    async web => {
      await showContainerStats(web, '579.9 MB');
      await tab(web, 'env');
      await textVisible(web, 'tbody tr', 'KAFKA_ADVERTISED_LISTENERS');
    }
  ],
  [
    'containers-mounts',
    container('catbee-kafka'),
    details,
    'catbee-kafka',
    async web => {
      await showContainerStats(web, '579.9 MB');
      await tab(web, 'mounts');
      await textVisible(web, appTag('container-mounts-tab'), '/var/lib/kafka/data');
    }
  ],
  [
    'containers-files',
    container('catbee-server'),
    details,
    'catbee-server',
    async web => {
      await tab(web, 'files');
      for (const directory of utilsPath.split('/').filter(Boolean)) await click(web, '.entry-button', directory);
      await editFile(web, 'index.cjs', 'require');
    }
  ],
  [
    'containers-shell',
    container('catbee-web'),
    details,
    'catbee-web',
    async web => {
      await showContainerStats(web, '19.4 MB');
      await tab(web, 'shell');
      await textVisible(web, appTag('container-shell-tab'), 'Connected');
      await textVisible(web, '.xterm-rows', 'server_name');
    }
  ],
  [
    'containers-stats',
    container('catbee-server'),
    details,
    'catbee-server',
    async web => {
      await tab(web, 'stats');
      await textVisible(web, appTag('container-stats-tab'), '97.5');
      await textVisible(web, 'canvas');
    }
  ],
  ['images-list', '/images', 'tbody tr', 'mailhog/mailhog'],
  ['images-details', '/images/' + imageId('catbee/kafka:4.3.1'), 'tbody tr', 'ARG RELEASE'],
  [
    'images-run',
    '/images',
    'tbody tr',
    'postgres',
    async web => {
      await click(web, 'button[aria-label="Run container from this image"]', null, 'postgres');
      await textVisible(web, '[role=dialog]', 'Run a new container');
      await textVisible(web, '[role=dialog]', '5432');
    }
  ],
  ['volumes-list', '/volumes', 'tbody tr', 'catbee-server_catbee-web_logs'],
  [
    'volumes-files',
    '/volumes/' + dashboardVolume,
    appTag('volume-details-page'),
    dashboardVolume,
    async web => {
      await tab(web, 'files');
      await textVisible(web, browser, 'index.html');
      await editFile(web, 'index.html', 'Welcome to nginx!');
    }
  ],
  ['networks-list', '/networks', 'tbody tr', 'catbee-server_default'],
  ['networks-containers', '/networks/' + composeNetwork, 'tbody tr', 'catbee-gateway'],
  [
    'global-logs',
    '/logs',
    '.log-line',
    'status=',
    async web => {
      await waitFor('the newest global logs to settle in view', () =>
        web.evaluate(() => {
          const panel = document.querySelector('.logs-page .logs-scroll-panel');
          const gap = panel.scrollHeight - panel.clientHeight - panel.scrollTop;
          if (gap > 2) panel.scrollTop = panel.scrollHeight;
          return gap <= 2 && panel.innerText.includes('target=health-service status=healthy');
        })
      );
      await textVisible(web, followingLogs);
      await textVisible(web, '.log-line .ansi-fg-32', 'Container catbee-web');
      await textVisible(web, '.log-line .ansi-fg-31', '502 Bad Gateway');
      await textVisible(web, '.log-line a.log-url[href="https://logs.catbee.in/ingest/batch-297"]');
      await textVisible(web, '.log-line a.log-url[href="https://catbee.in/troubleshoot/err-502"]');
    }
  ],
  ['settings-general', settings('general'), 'main', 'Theme selection'],
  ['settings-docker-engine', settings('engine'), 'main', 'Builders & BuildKit'],
  ['settings-kubernetes', settings('kubernetes'), 'main', 'Cluster Status'],
  ['settings-troubleshoot', settings('troubleshoot'), 'main', 'Clean / Purge Data'],
  [
    'settings-updates',
    settings('updates'),
    'main',
    "What's new",
    async web => {
      await click(web, 'button', 'Check for updates');
      await textVisible(web, 'main', 'already up to date');
      await waitFor('update check spinner to clear', () =>
        web.evaluate(() =>
          [...document.querySelectorAll('button')].some(
            el => !el.disabled && el.textContent.includes('Check for updates')
          )
        )
      );
      // The release panel may start collapsed in a fresh profile.
      if (!(await web.evaluate(() => document.body.innerText.includes('This release introduces')))) {
        await click(web, 'button, summary', "What's new");
      }
      await textVisible(web, 'main', 'This release introduces');
    }
  ]
].map(([name, route, selector, visible, prepare, storage], index) => ({
  file: index + 1 + '.' + name + '.png',
  route,
  selector,
  visible,
  prepare,
  storage,
  platform: 'windows'
}));

const resourceTabs = {
  macos: [
    ['advanced', 'Virtual Machine Allocation'],
    ['file-sharing', '/var/folders'],
    ['proxies', 'Engine proxy'],
    ['network', 'Docker subnet']
  ],
  windows: [
    ['advanced', 'Resource Saver'],
    ['proxies', 'Engine proxy'],
    ['network', 'networkingMode=mirrored'],
    ['wsl', 'Ubuntu-24.04']
  ],
  linux: [
    ['advanced', 'Rootless Docker Engine (native)'],
    ['proxies', 'Engine proxy'],
    ['network', 'Docker subnet']
  ]
};
for (const [platform, tabs] of Object.entries(resourceTabs)) {
  for (const [name, visible] of tabs) {
    scenes.push({
      file:
        scenes.length +
        1 +
        '.settings-resources-' +
        platform +
        '-' +
        (name === 'wsl' ? 'wsl-integration' : name) +
        '.png',
      route: settings('resources'),
      selector: 'main',
      visible,
      platform,
      prepare: async web => {
        await tab(web, name);
        if (name === 'wsl') {
          await waitFor('WSL distros refresh to finish', () =>
            web.evaluate(() =>
              [...document.querySelectorAll('button')].some(
                el => !el.disabled && el.textContent.includes('Refetch distros')
              )
            )
          );
        }
      },
      verifyAfterPrepare: true
    });
  }
}

async function captureWindowPng(origin, port, preload, version, scene) {
  const viewWidth = scene.width ?? width;
  const viewHeight = scene.height ?? height;
  const response = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' });
  assert.ok(response.ok, 'Could not open a Chromium tab');
  const target = await response.json();
  const web = await connect(target.webSocketDebuggerUrl);
  try {
    const profile = platforms[scene.platform ?? 'windows'];
    const data = dockerFixture(scene.route);
    const options = {
      ...data,
      profile,
      values: { ...data.values, ...settingsFixture(profile, version) },
      time: captureTime,
      zoomFactor: zoom,
      extraStorage: scene.storage
    };
    await web.send('Page.enable');
    await web.send('Emulation.setDeviceMetricsOverride', {
      width: viewWidth,
      height: viewHeight,
      deviceScaleFactor: 1,
      mobile: false
    });
    await web.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
    await web.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'dark' },
        { name: 'prefers-reduced-motion', value: 'reduce' }
      ]
    });
    await web.send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        '(() => { const require = () => (' +
        rendererFixture +
        ')(' +
        JSON.stringify(options) +
        '); const exports = {};\n' +
        preload +
        '\n})();'
    });
    await web.send('Page.navigate', { url: origin + '#' + scene.route });
    if (!scene.popout) {
      await textVisible(web, appTag('footer'), 'Kubernetes running');
    }
    await web.evaluate(async () => {
      await document.fonts.ready;
    });
    if (!scene.verifyAfterPrepare) await textVisible(web, scene.selector, scene.visible);
    await scene.prepare?.(web);
    if (scene.verifyAfterPrepare) await textVisible(web, scene.selector, scene.visible);
    await waitFor('the Studio logo', () => web.evaluate(() => document.querySelector('.brand-icon')?.naturalWidth));
    const layout = await web.evaluate(async isPopout => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return isPopout
        ? {
            shellBottom: document.querySelector('.popout-shell').getBoundingClientRect().bottom,
            interLoaded: [...document.fonts].some(face => face.family === 'Inter' && face.status === 'loaded')
          }
        : {
            footer: document.querySelector('catbee-container-studio-footer').getBoundingClientRect().bottom,
            sidebar: document.querySelector('.sidebar').getBoundingClientRect().width,
            interLoaded: [...document.fonts].some(face => face.family === 'Inter' && face.status === 'loaded'),
            titlebarMenu: Boolean(document.querySelector('.titlebar .menu-btn'))
          };
    }, Boolean(scene.popout));
    if (scene.popout) {
      assert.ok(Math.abs(layout.shellBottom - viewHeight) < 2, 'The pop-out shell is outside the capture viewport');
    } else {
      assert.ok(Math.abs(layout.footer - viewHeight) < 2, 'The footer is outside the capture viewport');
      assert.ok(Math.abs(layout.sidebar - 192 * zoom) < 2, 'Unexpected sidebar width at capture zoom');
      assert.equal(layout.titlebarMenu, false, 'Unexpected title bar menu');
    }
    assert.ok(layout.interLoaded, 'Inter did not load. Check access to Google Fonts.');
    const { data: image } = await web.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const png = Buffer.from(image, 'base64');
    assert.equal(png.readUInt32BE(16), viewWidth);
    assert.equal(png.readUInt32BE(20), viewHeight);
    return png;
  } catch (error) {
    const diagnostic = await web.evaluate(() => document.body?.innerText?.slice(-1800)).catch(() => '');
    throw new Error((scene.file ?? scene.route) + ': ' + error.message + '\n' + diagnostic, { cause: error });
  } finally {
    web.close();
    await fetch('http://127.0.0.1:' + port + '/json/close/' + target.id).catch(() => {});
  }
}

async function capturePopoutComposite(origin, port, preload, version) {
  const mainPng = await captureWindowPng(origin, port, preload, version, {
    file: 'main-for-popout',
    route: container('catbee-log-tester'),
    selector: logs + ' .log-line',
    visible: 'Visual Log',
    platform: 'windows',
    width: 1560,
    height: 975,
    storage: { 'catbee.docker.logs.structured-logs': 'false' },
    prepare: async web => {
      await tab(web, 'logs');
      await textVisible(web, logs + ' .log-line', 'Visual Log');
      await textVisible(web, followingLogs);
    }
  });
  const popoutPng = await captureWindowPng(origin, port, preload, version, {
    file: 'popout-window',
    route: '/popout/containers/' + containerId('catbee-api') + '/logs',
    selector: logs + ' .log-line',
    visible: 'Upstream gateway timeout',
    platform: 'windows',
    width: 980,
    height: 800,
    popout: true,
    storage: { 'catbee.docker.logs.structured-logs': 'true' },
    prepare: async web => {
      await textVisible(web, '.popout-meta', 'catbee-api');
      await textVisible(web, '.popout-meta .container-state', 'Running');
      await waitFor('all structured severity levels to render', () =>
        web.evaluate(() =>
          ['trace', 'debug', 'info', 'warn', 'error', 'fatal'].every(level =>
            Boolean(document.querySelector('.log-line[data-severity="' + level + '"]'))
          )
        )
      );
    }
  });

  const response = await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' });
  assert.ok(response.ok, 'Could not open Chromium compositor tab');
  const target = await response.json();
  const web = await connect(target.webSocketDebuggerUrl);
  try {
    await web.send('Page.enable');
    await web.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const frameTree = await web.send('Page.getFrameTree');
    const html =
      '<!doctype html><html><body style="margin:0;width:' +
      width +
      'px;height:' +
      height +
      'px;overflow:hidden;background:radial-gradient(circle at 20% 20%, #0d1d35 0%, #060d18 65%, #030710 100%);position:relative;">' +
      '<img id="main-win" src="data:image/png;base64,' +
      mainPng.toString('base64') +
      '" style="position:absolute;left:32px;top:32px;width:1560px;height:975px;border-radius:10px;border:1px solid rgba(148,163,184,0.22);box-shadow:0 24px 60px rgba(0,0,0,0.55);"/>' +
      '<img id="popout-win" src="data:image/png;base64,' +
      popoutPng.toString('base64') +
      '" style="position:absolute;left:908px;top:356px;width:980px;height:800px;border-radius:10px;border:1px solid rgba(56,189,248,0.3);box-shadow:0 30px 80px rgba(0,0,0,0.82),0 0 0 1px rgba(15,23,42,0.85);"/>' +
      '</body></html>';
    await web.send('Page.setDocumentContent', { frameId: frameTree.frameTree.frame.id, html });
    await web.evaluate(async () => {
      await Promise.all([...document.images].map(img => img.decode()));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const { data: image } = await web.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const png = Buffer.from(image, 'base64');
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), height);
    return png;
  } finally {
    web.close();
    await fetch('http://127.0.0.1:' + port + '/json/close/' + target.id).catch(() => {});
  }
}

scenes.push({
  file: scenes.length + 1 + '.containers-logs-popout.png',
  customCapture: capturePopoutComposite
});

async function captureScene(origin, port, preload, version, scene) {
  const png = scene.customCapture
    ? await scene.customCapture(origin, port, preload, version, scene)
    : await captureWindowPng(origin, port, preload, version, scene);
  const destination = path.join(output, scene.file);
  await rm(destination, { force: true });
  await writeFile(destination, png);
  console.log(scene.file);
}

async function main() {
  const requested = process.argv.slice(2);
  assert.ok(
    requested.every(value => /^[1-9]\d?$/.test(value) && Number(value) <= scenes.length),
    'Pass screenshot numbers from 1 to ' + scenes.length + ', or omit arguments to capture the complete set.'
  );
  const selected = requested.length ? requested.map(value => scenes[Number(value) - 1]) : scenes;
  const preload = await readFile(path.join(root, 'dist/preload.js'), 'utf8');
  const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.ok(existsSync(path.join(app, 'index.html')), 'Run npm run build and npm run build:ui before capturing.');
  const executable = chromeExecutable();
  await mkdir(output, { recursive: true });
  const profile = await mkdtemp(path.join(tmpdir(), 'catbee-docs-'));
  let server;
  let chrome;
  let spawnError;
  let stderr = '';
  try {
    server = await serve();
    chrome = spawn(
      executable,
      [
        '--headless',
        '--disable-gpu',
        '--disable-software-rasterizer',
        '--disable-background-networking',
        ...(process.env.DOCS_CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
        '--no-first-run',
        '--no-default-browser-check',
        '--lang=en-US',
        '--force-color-profile=srgb',
        '--remote-debugging-port=0',
        '--user-data-dir=' + profile,
        'about:blank'
      ],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }
    );
    chrome.on('error', error => {
      spawnError = error;
    });
    chrome.stderr.on('data', data => {
      stderr = (stderr + data).slice(-4000);
    });
    const port = await waitFor('the Chromium debugging port', async () => {
      if (spawnError) throw spawnError;
      if (chrome.exitCode !== null) throw new Error('Chromium exited before capture.\n' + stderr);
      const contents = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return '';
      });
      return contents.split('\n')[0].trim();
    });
    const origin = 'http://127.0.0.1:' + server.address().port + '/';
    let failures = 0;
    for (const scene of selected) {
      try {
        await captureScene(origin, port, preload, version, scene);
      } catch (error) {
        console.error(error.message);
        if (chrome.exitCode !== null) throw error;
        failures++;
      }
    }
    if (failures) process.exitCode = 1;
  } catch (error) {
    if (stderr) console.error(stderr.trim());
    throw error;
  } finally {
    if (chrome?.pid && chrome.exitCode === null) {
      const closed = once(chrome, 'exit');
      chrome.kill();
      await closed;
    }
    server?.closeAllConnections();
    server?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
