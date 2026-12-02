import { captureTime } from './docker-fixtures.mjs';

export const platforms = {
  macos: {
    platform: 'darwin',
    navigator: 'MacIntel',
    arch: 'arm64',
    backend: 'lima',
    label: 'Lima VM (Apple Virtualization.framework)',
    dataLocation: '/Users/catbee/.catbee/lima/catbee/disk',
    resourcesNote: 'The virtual disk can only grow. Shrinking it requires resetting the engine.'
  },
  windows: {
    platform: 'win32',
    navigator: 'Win32',
    arch: 'x64',
    backend: 'wsl2',
    label: 'WSL 2 (Alpine Linux)',
    dataLocation: String.raw`C:\Users\catbee\AppData\Local\CatBee\engine\wsl\ext4.vhdx`,
    resourcesNote: String.raw`WSL 2 shares CPU, memory and swap across all distributions. Configure limits in %UserProfile%\.wslconfig and run "wsl --shutdown" to apply them.`
  },
  linux: {
    platform: 'linux',
    navigator: 'Linux x86_64',
    arch: 'x64',
    backend: 'rootless',
    label: 'Rootless Docker Engine (native)',
    dataLocation: '/home/catbee/.local/share/catbee/engine/data',
    resourcesNote:
      'Containers run natively on this machine and share its CPU, memory and disk. Use per-container limits (--cpus, --memory) instead.'
  }
};

export function settingsFixture(profile, appVersion) {
  const mac = profile.platform === 'darwin';
  const windows = profile.platform === 'win32';
  const name = 'catbee-desktop';
  const endpoint = windows ? 'npipe:////./pipe/catbee-desktop' : 'unix:///home/catbee/.catbee/docker.sock';
  const kubernetes = {
    enabled: true,
    provisioner: 'kind',
    version: 'v1.37.0',
    nodeCount: 1,
    showSystemContainers: false
  };
  const capabilities = {
    backend: profile.backend,
    backendLabel: profile.label,
    managesVmResources: mac,
    resources: { cpus: mac, memory: mac, swap: mac, disk: mac, rosetta: mac },
    resourcesNote: profile.resourcesNote,
    fileSharing: mac,
    fileSharingNote: 'Only shared directories can be bind-mounted into containers (shared via virtiofs).',
    wslIntegration: windows,
    resourceChangesRequireRestart: mac,
    resourceSaver: windows
  };

  return {
    'app:platform:get': profile.platform,
    'app:platform:get-info': {
      platform: profile.platform,
      arch: profile.arch,
      appVersion,
      cpuCount: 10,
      totalMemory: 16,
      freeDiskGb: 156
    },
    'app:platform:get-start-at-login': false,
    'app:window:get-state': { maximized: false, fullscreen: true },
    'app:engine:get-settings': {
      engineMode: 'embedded',
      exposeTcp: false,
      resources: { cpus: 4, memoryGb: 8, swapGb: 1, diskGb: 64, rosetta: false },
      resourceSaverEnabled: windows,
      resourceSaverTimeout: 300,
      fileSharingPaths: mac ? ['/Users/catbee', '/var/folders'] : [],
      forwardHostFileChanges: false,
      wslIntegrationEnabled: true,
      wslAdditionalDistros: windows ? ['Ubuntu-24.04'] : [],
      desktopProxy: { mode: 'system' },
      containersProxy: { mode: 'same-as-host' },
      network: { dockerSubnet: '192.168.65.0/24', portBindingBehavior: 'open', defaultNetworkingMode: 'ipv4' },
      kubernetes
    },
    'app:engine:status': {
      state: 'running',
      isInstalled: true,
      runtime: { source: 'embedded', runtimeName: 'CatBee Built-in Container Engine' },
      manifest: { engineVersion: '29.9.3', architecture: profile.arch, distribution: 'catbee-container-engine' },
      cliVersion: '29.10.0',
      endpoint,
      lastError: null,
      info: {
        capabilities,
        dataLocation: profile.dataLocation,
        distribution: 'catbee-container-engine',
        daemonConfigLocation: windows
          ? String.raw`\\wsl.localhost\catbee-container-engine\etc\docker\daemon.json`
          : '/etc/docker/daemon.json'
      }
    },
    'app:engine:get-pause-status': { isPaused: false, pausedCount: 0 },
    'app:engine:get-wsl-distros': ['Ubuntu-24.04', 'Debian'],
    'app:engine:get-context-info': null,
    'app:engine:get-builder-info': {
      currentBuilder: name,
      builders: [
        {
          name,
          driver: 'docker',
          status: 'running',
          isCurrent: true,
          storageLimit: '28 GB',
          endpoint,
          usedBytes: 0,
          sharedBytes: 0,
          platforms: [
            'linux/amd64',
            'linux/arm64',
            'linux/riscv64',
            'linux/ppc64le',
            'linux/s390x',
            'linux/arm/v7',
            'linux/arm/v6'
          ]
        }
      ]
    },
    'app:updater:is-microsoft-store': false,
    'app:updater:get-release-notes': {
      version: appVersion,
      releaseName: 'CatBee Container Studio v' + appVersion,
      publishedAt: '2026-11-29T06:00:00Z',
      htmlUrl: 'https://github.com/catbee-technologies/catbee-container-studio/releases/tag/v' + appVersion,
      notes: [
        '## CatBee Container Studio v1.x.x',
        '',
        'This release introduces a built-in Docker engine, integrated Kubernetes management, a new Settings experience, and improvements to the overall user experience.',
        '',
        '> [!IMPORTANT]',
        '> The desktop app checks for updates from the Software updates page.',
        '',
        '### ✨ Features',
        '',
        '#### Built-in Docker Engine',
        '',
        '- Includes a built-in Docker engine with native platform integration for Windows, macOS, and Linux.',
        '- Manage containers without requiring an externally installed Docker engine.',
        '- Start, stop, restart, and configure the engine directly from the application.',
        '',
        '#### Kubernetes',
        '',
        '- Run a local Kubernetes cluster inside CatBee Container Studio.',
        '',
        '**📋 Full Changelog**: https://github.com/catbee-technologies/catbee-container-studio/compare/v1.0.1...v' +
          appVersion
      ].join('\n')
    },
    'app:k8s:get-status': {
      status: 'running',
      name,
      provisioner: 'kind',
      version: kubernetes.version,
      nodeCount: 1,
      isKindInstalled: true,
      runtimeVersion: '0.31.0',
      startedAt: Date.parse(captureTime) - 59 * 60 * 1000,
      apiEndpoint: 'https://127.0.0.1:6443',
      kubeconfigPath: '%USERPROFILE%/.kube/config'
    },
    'app:k8s:get-progress': null,
    'app:k8s:get-versions': ['1.37.0', '1.36.0', '1.35.0']
  };
}
