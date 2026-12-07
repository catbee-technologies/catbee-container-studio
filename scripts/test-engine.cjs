const assert = require('node:assert/strict');
const path = require('node:path');
const { mkdir, mkdtemp, readdir, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { app, net } = require('electron');

const REGISTRY_IMAGE = 'docker.io/library/registry:3';
const REGISTRY_USERNAME = 'catbee';
const REGISTRY_PASSWORD = 'catbee-ci-password';

// The test and installer share Electron's net object. Mock only the Lima release
// lookup so the installer selects this version and downloads the official archive.
// Return a cleanup function to restore the original fetch after the test.
function pinLimaRelease(version) {
  const { LIMA_LATEST_RELEASE_URL } = require('../dist/constants.docker.js');
  const limaPath = new URL(LIMA_LATEST_RELEASE_URL).pathname;
  assert.match(version, /^\d+\.\d+\.\d+$/, 'Expected CATBEE_TEST_LIMA_VERSION to be a stable version.');
  assert.ok(Number(version.split('.')[0]) >= 2, 'The engine requires Lima 2.0.0 or newer.');
  const fetch = net.fetch;
  net.fetch = (url, options) => {
    const parsed = new URL(url);
    if (url === LIMA_LATEST_RELEASE_URL) {
      return Promise.resolve(Response.json({ tag_name: `v${version}`, draft: false }));
    }
    if (parsed.pathname.endsWith(limaPath)) {
      return Promise.resolve(Response.json({ error: false, data: { tag_name: `v${version}`, draft: false } }));
    }
    return fetch(url, options);
  };
  return () => {
    net.fetch = fetch;
  };
}

async function pullFixtureImage(pull, image, logger) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await pull(image);
      return;
    } catch (error) {
      const transient = /timeout|timed out|connection reset|unexpected EOF|temporary failure|\b50[234]\b/i.test(
        String(error)
      );
      if (!transient || attempt === 3) throw error;
      logger.warn({ err: error, image, attempt }, 'Retrying test fixture image pull');
      await new Promise(resolve => setTimeout(resolve, 1_000 * attempt));
    }
  }
}

async function seedMacosEngine({ dockerManager, engineManager, runCommand, logger }) {
  const { CATBEE_LIMA_INSTANCE, getLimaHomeDir } = require('../dist/main/docker/embedded/engine-paths.js');
  const instance = path.join(getLimaHomeDir(), CATBEE_LIMA_INSTANCE);
  const logStartup = async () => {
    for (const file of ['ha.stderr.log', 'serial.log']) {
      const result = await runCommand('/usr/bin/tail', ['-n', '80', path.join(instance, file)], {
        timeoutMs: 5_000
      }).catch(() => null);
      if (result?.stdout) logger.warn({ file, output: result.stdout }, 'Lima startup diagnostics');
    }
  };

  try {
    await dockerManager.installEmbeddedEngine();
  } catch (error) {
    await logStartup();
    if (!String(error).includes('did not receive an event with the `running` status')) throw error;

    logger.warn({ err: error }, 'The baseline Lima VM timed out during first boot. Retrying with a fresh VM.');
    try {
      // The seed has not created test data yet. Remove the partial VM while keeping the fixture settings.
      await engineManager.uninstall();
      await dockerManager.installEmbeddedEngine();
    } catch (retryError) {
      await logStartup();
      throw new AggregateError([error, retryError], 'The baseline Lima VM failed to start after one retry.');
    }
  }
}

async function prepareRegistryCredentialStore({ address, binDir, workDir, env, runCommand, cleanups }) {
  const run = (binary, args) => runCommand(binary, args, { env, timeoutMs: 30_000 });
  if (process.platform === 'linux') {
    const { ensureHostCredentialHelper } = require('../dist/main/docker/embedded/engine-utils.js');
    assert.ok(
      await ensureHostCredentialHelper(binDir, 'pass'),
      'Expected CatBee to install the pass credential helper.'
    );
    env.GNUPGHOME = path.join(workDir, 'gnupg');
    env.PASSWORD_STORE_DIR = path.join(workDir, 'pass');
    await mkdir(env.GNUPGHOME, { mode: 0o700 });
    cleanups.push(() => run('gpgconf', ['--kill', 'gpg-agent']));
    const key = 'CatBee CI <catbee-ci@example.invalid>';
    await run('gpg', [
      '--batch',
      '--pinentry-mode',
      'loopback',
      '--passphrase',
      '',
      '--quick-generate-key',
      key,
      'default',
      'default',
      '1d'
    ]);
    await run('pass', ['init', key]);
  }

  const windows = process.platform === 'win32';
  const helper = windows ? 'wincred' : 'pass';
  const binary = path.join(binDir, `docker-credential-${helper}${windows ? '.exe' : ''}`);
  const credential = (action, input) => runCommand(binary, [action], { env, input, timeoutMs: 10_000 });
  return {
    helper,
    store: () =>
      credential(
        'store',
        JSON.stringify({ ServerURL: address, Username: REGISTRY_USERNAME, Secret: REGISTRY_PASSWORD })
      ),
    erase: () => credential('erase', address)
  };
}

async function checkDockerCliTools({ cli, dockerCliEnv, endpoint, image, binDir, runCommand, logger }) {
  const workDir = await mkdtemp(path.join(tmpdir(), 'catbee-cli-tools-'));
  const registry = 'catbee-ci-registry';
  const project = 'catbee-ci-compose';
  const configPath = path.join(workDir, 'config.json');
  const composeFile = path.join(workDir, 'compose.yaml');
  const env = { ...dockerCliEnv(), DOCKER_HOST: endpoint };
  const macos = process.platform === 'darwin';
  if (!macos) {
    const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH') ?? 'PATH';
    env[pathKey] = [binDir, env[pathKey]].filter(Boolean).join(path.delimiter);
  }
  const runDocker = args => runCommand(cli, args, { env, timeoutMs: 180_000 });
  const authDocker = args => runDocker(['--config', workDir, ...args]);
  const compose = args => authDocker(['compose', '-p', project, '-f', composeFile, ...args]);

  const pluginConfig = { cliPluginsExtraDirs: [path.join(env.DOCKER_CONFIG, 'cli-plugins')] };
  const writeConfig = config => writeFile(configPath, JSON.stringify({ ...pluginConfig, ...config }), { mode: 0o600 });
  const cleanups = [];
  try {
    if (macos) {
      await runCommand(path.join(binDir, 'docker-credential-osxkeychain'), ['version'], { timeoutMs: 10_000 });
    }
    await runDocker(['compose', 'version']);
    await runDocker(['buildx', 'version']);

    // Build entirely from local files so this checks Buildx without a base-image pull.
    await writeFile(path.join(workDir, 'Dockerfile'), 'FROM scratch\nCOPY marker /marker\n');
    await writeFile(path.join(workDir, 'marker'), 'catbee-buildx-ok\n');
    await runDocker(['buildx', 'build', '--load', '-t', 'catbee-ci-buildx:smoke', workDir]);
    await runDocker(['image', 'inspect', 'catbee-ci-buildx:smoke']);

    // Disposable registry with an htpasswd hash for the fixed CI-only password.
    const htpasswd = path.join(workDir, 'htpasswd');
    await writeFile(htpasswd, 'catbee:$2y$05$Cuoqpl90khbVznDKviLda.YY60HyCOfFMrBJGFtBw2GvtziONOkzW\n');
    const registryFiles = [[htpasswd, '/htpasswd']];
    const limaAddress = macos ? '127.0.0.1:55000' : null;
    let registryNetwork = ['-p', '127.0.0.1::5000'];
    if (limaAddress) {
      // Keep HTTPS on the Lima guest's loopback, outside Docker and Lima's port forwarding.
      const cert = path.join(workDir, 'registry.crt');
      const key = path.join(workDir, 'registry.key');
      await runCommand(
        '/usr/bin/openssl',
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-days',
          '2',
          '-subj',
          '/CN=localhost',
          '-addext',
          'subjectAltName=IP:127.0.0.1',
          '-out',
          cert,
          '-keyout',
          key
        ],
        { timeoutMs: 10_000 }
      );
      registryFiles.push([cert, '/registry.crt'], [key, '/registry.key']);
      registryNetwork = [
        '--network',
        'host',
        '-e',
        `REGISTRY_HTTP_ADDR=${limaAddress}`,
        '-e',
        'REGISTRY_HTTP_TLS_CERTIFICATE=/registry.crt',
        '-e',
        'REGISTRY_HTTP_TLS_KEY=/registry.key'
      ];
    }
    await runDocker([
      'create',
      '--pull',
      'never',
      '--name',
      registry,
      ...registryNetwork,
      '-e',
      'REGISTRY_AUTH=htpasswd',
      '-e',
      'REGISTRY_AUTH_HTPASSWD_REALM=CatBee CI',
      '-e',
      'REGISTRY_AUTH_HTPASSWD_PATH=/htpasswd',
      REGISTRY_IMAGE
    ]);
    for (const [source, destination] of registryFiles) {
      await runDocker(['cp', source, `${registry}:${destination}`]);
    }
    await runDocker(['start', registry]);
    const address = limaAddress ?? (await runDocker(['port', registry, '5000/tcp'])).stdout.trim();
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    const privateImage = `${address}/catbee-ci/alpine:smoke`;
    let store, erase;
    if (macos) {
      // Keep the registry smoke independent of the hosted runner's Keychain session.
      const auth = Buffer.from(`${REGISTRY_USERNAME}:${REGISTRY_PASSWORD}`).toString('base64');
      store = () => writeConfig({ auths: { [address]: { auth } } });
      erase = () => writeConfig({});
    } else {
      const credentials = await prepareRegistryCredentialStore({ address, binDir, workDir, env, runCommand, cleanups });
      await writeConfig({ credHelpers: { [address]: credentials.helper } });
      ({ store, erase } = credentials);
    }
    await store();
    let credentialsStored = true;
    cleanups.push(async () => {
      if (credentialsStored) await erase();
    });
    await runDocker(['tag', image, privateImage]);
    logger.info({ address }, 'Pushing image to the test registry');
    for (let attempt = 0; ; attempt += 1) {
      try {
        await authDocker(['push', privateImage]);
        break;
      } catch (error) {
        if (attempt >= 9 || !/connection refused|connection reset|EOF/i.test(String(error))) throw error;
        await new Promise(resolve => setTimeout(resolve, 1_000));
      }
    }
    await runDocker(['image', 'rm', privateImage]);
    await writeFile(
      composeFile,
      `services:\n  smoke:\n    image: ${privateImage}\n    command: ["echo", "catbee-compose-ok"]\n`
    );

    await erase();
    credentialsStored = false;
    await assert.rejects(() => compose(['pull']), /unauthorized|authentication required|no basic auth/i);
    await store();
    credentialsStored = true;
    await compose(['pull']);
    const { stdout } = await compose(['run', '--rm', 'smoke']);
    assert.match(stdout, /catbee-compose-ok/);
  } catch (error) {
    const logs = await runCommand(cli, ['logs', '--tail', '25', registry], { env, timeoutMs: 10_000 }).catch(
      () => null
    );
    if (logs) logger.warn({ registryLogs: logs.stdout || logs.stderr }, 'Test registry output');
    throw error;
  } finally {
    await compose(['down']).catch(() => undefined);
    await runDocker(['rm', '-f', registry]).catch(() => undefined);
    for (const cleanup of cleanups.reverse()) {
      await cleanup().catch(err => logger.warn({ err }, 'Could not clean up the test credential store'));
    }
    await rm(workDir, { recursive: true, force: true });
  }
}

async function testEngine(logger, pinnedLimaVersion) {
  const { CATBEE_CONTEXT_NAME } = require('../dist/constants.docker.js');
  const { dockerCliEnv } = require('../dist/main/docker/docker.connection.js');
  const { engineManager } = require('../dist/main/docker/embedded/engine.manager.js');
  const {
    getEngineBinDir,
    getEngineDownloadsDir,
    homeDir,
    SHELL_PROFILE_TARGETS
  } = require('../dist/main/docker/embedded/engine-paths.js');
  const {
    DEFAULT_ENGINE_SETTINGS,
    getEngineSettings,
    saveEngineSettings
  } = require('../dist/main/docker/embedded/engine-settings.js');
  const {
    connectionToUri,
    ensureHostDockerCli,
    pathExists,
    pingDockerEndpoint,
    runCommand
  } = require('../dist/main/docker/embedded/engine-utils.js');
  const { dockerManager } = require('../dist/main/docker/services/docker.manager.js');

  const windows = process.platform === 'win32';
  const macos = process.platform === 'darwin';
  const cli = path.join(getEngineBinDir(), windows ? 'docker.exe' : 'docker');
  const expectedBackend = windows ? 'wsl2' : macos ? 'lima' : 'rootless';
  const context = ['--context', CATBEE_CONTEXT_NAME];
  const phase = process.env.CATBEE_TEST_PHASE ?? 'smoke';
  assert.ok(['smoke', 'seed', 'upgrade'].includes(phase));
  // Both halves of the upgrade use the same Docker profile, isolated from the runner's auth and plugins.
  process.env.DOCKER_CONFIG = path.join(homeDir(), '.catbee', 'ci-docker-config');
  logger.info({ phase, backend: expectedBackend }, 'Starting engine checks');
  const upgrading = phase === 'upgrade';
  const image = 'docker.io/library/alpine:3.22';
  const mount = ['--mount', 'type=volume,source=catbee-ci-data,target=/data'];
  const marker = 'catbee-engine-ok';
  const bashProfile = path.join(homeDir(), '.bash_profile');
  const bashSetting = 'export CATBEE_TEST_CUSTOM_SETTING=preserved';
  const readWindowsUserPath = async () => {
    const { stdout } = await runCommand('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      '[Environment]::GetEnvironmentVariable("Path", "User")'
    ]);
    return stdout.trim().toLowerCase().split(';');
  };
  const findDockerInPowerShell = async () => {
    const { stdout } = await runCommand('powershell.exe', [
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      '(Get-Command docker -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source'
    ]);
    return stdout.trim().toLowerCase();
  };

  assert.equal(await engineManager.isInstalled(), upgrading, 'Unexpected engine state before the test.');
  assert.equal(await pathExists(cli), upgrading, 'Unexpected CLI state before the test.');

  let contextMetadataPath;
  let testFailure;
  let hasTestFailure = false;
  let controlDistroImported = false;
  const controlDistro = 'catbee-ci-control';
  const runWsl = (args, timeoutMs = 60_000) =>
    runCommand('wsl.exe', args, { env: { ...process.env, WSL_UTF8: '1' }, timeoutMs });
  const runControlDistro = args => runWsl(['-d', controlDistro, '-u', 'root', '--exec', ...args]);
  try {
    if (macos && !upgrading) {
      // Lima's own GitHub-hosted Intel tests use a single vCPU with the VZ backend.
      await saveEngineSettings({ resources: { ...DEFAULT_ENGINE_SETTINGS.resources, cpus: 1, memoryGb: 2 } });
      assert.equal(await pathExists(path.join(homeDir(), '.zshrc')), false);
      if (phase === 'smoke') {
        await writeFile(bashProfile, `${bashSetting}\n`, { flag: 'wx' });
      }
    }
    if (process.platform === 'linux') {
      assert.equal((await readFile('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8')).trim(), '1');
    }

    if (upgrading) {
      assert.equal(
        (await getEngineSettings()).resourceSaverTimeout,
        137,
        'The previous build’s setting should survive.'
      );
      await dockerManager.startEmbeddedEngine();
    } else if (macos && phase === 'seed') {
      await seedMacosEngine({ dockerManager, engineManager, runCommand, logger });
    } else {
      await dockerManager.installEmbeddedEngine();
    }
    const manifest = await engineManager.getManifest();
    assert.equal(manifest?.backend, expectedBackend);
    if (pinnedLimaVersion) {
      assert.equal(
        manifest.components?.lima,
        pinnedLimaVersion,
        'Expected the Lima version selected by the CI cache key.'
      );
    }
    assert.equal(dockerManager.isEmbeddedEngineReady, true, 'The built-in Docker runtime should be ready.');
    await ensureHostDockerCli();

    const connection = engineManager.activeConnection;
    assert.ok(connection, 'Expected a CatBee engine endpoint.');
    const runDocker = (args, timeoutMs = 30_000) => runCommand(cli, args, { env: dockerCliEnv(), timeoutMs });
    const checkPersistedData = async () => {
      const { stdout } = await runDocker([
        ...context,
        'run',
        '--pull',
        'never',
        '--rm',
        ...mount,
        image,
        'cat',
        '/data/marker'
      ]);
      assert.equal(stdout.trim(), marker, 'The named volume must retain data across engine restarts.');
      await runDocker([...context, 'container', 'inspect', 'catbee-ci-writer']);
    };
    const { stdout: contextJson } = await runDocker([
      'context',
      'inspect',
      CATBEE_CONTEXT_NAME,
      '--format',
      '{{json .}}'
    ]);
    const installedContext = JSON.parse(contextJson);
    assert.equal(installedContext.Endpoints.docker.Host, connectionToUri(connection));
    contextMetadataPath = installedContext.Storage.MetadataPath;
    assert.ok(path.isAbsolute(contextMetadataPath), 'Expected the CatBee context to be stored on disk.');

    if (windows) {
      // This is a new shell using its normal profile. Its inherited PATH predates installation.
      assert.equal(await findDockerInPowerShell(), cli.toLowerCase());
      assert.ok((await readWindowsUserPath()).includes(getEngineBinDir().toLowerCase()));
      if (phase === 'smoke') {
        const downloads = getEngineDownloadsDir();
        const rootfs = (await readdir(downloads)).find(file => /^alpine-minirootfs-.*\.tar\.gz$/.test(file));
        assert.ok(rootfs, 'Expected the Alpine root filesystem downloaded during installation.');
        const location = await mkdtemp(path.join(tmpdir(), 'catbee-ci-wsl-'));
        await runWsl(['--import', controlDistro, location, path.join(downloads, rootfs), '--version', '2'], 180_000);
        controlDistroImported = true;
        await runControlDistro(['sh', '-c', 'echo preserved >/catbee-ci-marker']);
      }
    } else if (macos) {
      const { stdout } = await runCommand('/bin/zsh', ['-lic', 'command -v docker']);
      assert.equal(stdout.trim(), cli);
    }

    if (!upgrading) {
      // Stage both images in the old engine for the upgrade, or up front for a fresh smoke test.
      const pull = fixtureImage => runDocker([...context, 'pull', fixtureImage], 120_000);
      await pullFixtureImage(pull, image, logger);
      await pullFixtureImage(pull, REGISTRY_IMAGE, logger);
      await runDocker(
        [
          ...context,
          'run',
          '--pull',
          'never',
          '--name',
          'catbee-ci-writer',
          ...mount,
          image,
          'sh',
          '-c',
          'printf %s "$1" > /data/marker',
          'catbee-ci',
          marker
        ],
        180_000
      );
    }
    await checkPersistedData();
    if (phase !== 'seed') {
      await checkDockerCliTools({
        cli,
        dockerCliEnv,
        endpoint: connectionToUri(connection),
        image,
        binDir: getEngineBinDir(),
        runCommand,
        logger
      });
    }
    if (phase === 'seed') await saveEngineSettings({ resourceSaverTimeout: 137 });
    await dockerManager.stopEmbeddedEngine();
    assert.equal(await pingDockerEndpoint(connection), false, 'The CatBee endpoint should stop responding.');
    if (phase === 'seed') {
      logger.info('Seeded the previous release with test images, a container, volume data, and a saved setting');
      return;
    }
    if (process.platform === 'linux' && phase === 'smoke') {
      const profile = process.env.CATBEE_TEST_APPARMOR_PROFILE;
      assert.ok(profile, 'Expected the runner’s RootlessKit profile.');
      const original = await readFile(profile, 'utf8');
      const denyNamespace = original.replace('flags=(unconfined)', '').replace('  userns,', '  file,\n  deny userns,');
      assert.notEqual(denyNamespace, original);
      logger.info('Blocking RootlessKit temporarily to verify the expected AppArmor startup error');
      try {
        await runCommand('sudo', ['apparmor_parser', '-r'], { input: denyNamespace, timeoutMs: 15_000 });
        await assert.rejects(() => dockerManager.startEmbeddedEngine(), {
          message: /RootlessKit could not create a user namespace[\s\S]*Allow rootlesskit/
        });
      } finally {
        await runCommand('sudo', ['apparmor_parser', '-r', profile], { timeoutMs: 15_000 });
      }
    }
    await dockerManager.startEmbeddedEngine();
    assert.equal(dockerManager.isEmbeddedEngineReady, true, 'The built-in runtime should recover after a restart.');
    const { stdout: version } = await runDocker([...context, 'version', '--format', '{{.Server.Version}}']);
    assert.ok(version.trim(), 'The restarted CatBee engine should report its Docker version.');
    await checkPersistedData();
    logger.info('Verified the container and named-volume data survived the restart');
    if (windows) {
      const entries = await readWindowsUserPath();
      assert.equal(entries.filter(entry => entry === getEngineBinDir().toLowerCase()).length, 1);
    }
    if (upgrading && !windows) {
      let configuredProfiles = 0;
      for (const name of SHELL_PROFILE_TARGETS) {
        const profile = path.join(homeDir(), name);
        if (!(await pathExists(profile))) continue;
        const entries = (await readFile(profile, 'utf8')).split('\n').filter(line => line.includes('.catbee/bin'));
        assert.ok(entries.length <= 1, `The upgrade should not duplicate the PATH entry in ${name}.`);
        configuredProfiles += entries.length;
      }
      assert.ok(configuredProfiles > 0, 'The upgrade should retain the shell PATH configuration.');
    }
  } catch (error) {
    testFailure = error;
    hasTestFailure = true;
  }

  const teardownErrors = [];
  try {
    logger.info('Tearing down the built-in engine');
    await dockerManager.factoryResetTeardown();
    assert.equal(await engineManager.isInstalled(), false, 'The engine should be removed.');
    assert.equal(await pathExists(cli), false, 'The CatBee CLI should be removed.');
    if (contextMetadataPath) {
      assert.equal(await pathExists(contextMetadataPath), false, 'The CatBee context should be removed.');
    }
    if (windows) {
      assert.ok(!(await readWindowsUserPath()).includes(getEngineBinDir().toLowerCase()));
    } else if (macos) {
      const profile = path.join(process.env.HOME, '.zshrc');
      assert.doesNotMatch(
        await readFile(profile, 'utf8').catch(error => {
          if (error.code === 'ENOENT') return '';
          throw error;
        }),
        /\.catbee\/bin/
      );
      if (phase === 'smoke') {
        const bashContent = await readFile(bashProfile, 'utf8');
        assert.ok(bashContent.includes(bashSetting));
        assert.doesNotMatch(bashContent, /\.catbee\/bin/);
      }
    }
    if (controlDistroImported) {
      const { stdout } = await runControlDistro(['cat', '/catbee-ci-marker']);
      assert.equal(stdout.trim(), 'preserved', 'The unrelated WSL distro should survive CatBee teardown.');
    }
  } catch (error) {
    teardownErrors.push(error);
  }
  if (controlDistroImported) {
    try {
      await runWsl(['--unregister', controlDistro]);
    } catch (error) {
      teardownErrors.push(error);
    }
  }

  if (hasTestFailure && teardownErrors.length) {
    throw new AggregateError([testFailure, ...teardownErrors], 'Engine checks and teardown both failed');
  }
  if (hasTestFailure) throw testFailure;
  if (teardownErrors.length === 1) throw teardownErrors[0];
  if (teardownErrors.length > 1) {
    throw new AggregateError(teardownErrors, 'Engine teardown failed');
  }
}

let testLogger;

app
  .whenReady()
  .then(async () => {
    assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Run this test on a disposable GitHub Actions runner.');
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'This test requires a clean GitHub-hosted runner.');
    const { logger } = require('../dist/main/logger.js');
    testLogger = logger.child({}, { msgPrefix: '[TEST SCRIPT] ' });
    const pinnedLimaVersion = process.platform === 'darwin' ? process.env.CATBEE_TEST_LIMA_VERSION : undefined;
    const restoreFetch = pinnedLimaVersion ? pinLimaRelease(pinnedLimaVersion) : undefined;
    try {
      await testEngine(testLogger, pinnedLimaVersion);
    } finally {
      restoreFetch?.();
    }
    testLogger.info('Engine checks passed');
  })
  .then(
    () => testLogger.flush(() => app.quit()),
    error => {
      if (testLogger) {
        testLogger.error({ err: error }, 'Engine checks failed');
        testLogger.flush(() => app.exit(1));
      } else {
        process.stderr.write(`[TEST SCRIPT] ${error.stack ?? error}\n`, () => app.exit(1));
      }
    }
  );
