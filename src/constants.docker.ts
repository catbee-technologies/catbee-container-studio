/** Primary application and runtime identifier (Docker context, pipe name, cluster name). */
export const CATBEE_APP_ID = 'catbee-desktop';

/** Embedded WSL distribution identifier for CatBee container engine. */
export const CATBEE_ENGINE_DISTRO = 'catbee-container-engine';

/** Embedded Lima VM instance identifier on macOS. */
export const CATBEE_LIMA_INSTANCE = 'catbee';

/** Docker context name for CatBee built-in engine. */
export const CATBEE_CONTEXT_NAME = CATBEE_APP_ID;

/** Named pipe identifier for Docker engine on Windows. */
export const CATBEE_WINDOWS_PIPE_NAME = CATBEE_APP_ID;

/** Windows named pipe path. */
export const CATBEE_WINDOWS_PIPE_PATH = `//./pipe/${CATBEE_WINDOWS_PIPE_NAME}`;

/** Default Kubernetes cluster name provisioned by CatBee. */
export const CATBEE_K8S_CLUSTER_NAME = CATBEE_APP_ID;

/** WSL distribution name alias. */
export const CATBEE_WSL_DISTRO = CATBEE_ENGINE_DISTRO;

/** Port the daemon is exposed on when "Expose daemon on TCP" is enabled (Docker Desktop parity). */
export const CATBEE_EXPOSED_TCP_PORT = 2375;

/** Loopback TCP port dockerd listens on inside WSL 2 (accessible via localhost forwarding on Windows). */
export const CATBEE_WSL_DOCKER_TCP_PORT = 23750;

/** Default Kubernetes runtime tool binary version (kind). */
export const KIND_RELEASE_VERSION = 'v0.33.0';
export const KIND_DOWNLOAD_URL = `https://github.com/kubernetes-sigs/kind/releases/download/${KIND_RELEASE_VERSION}`;

/** Official standalone host Docker CLI release version. */
export const DOCKER_CLI_RELEASE_VERSION = '29.10.0';
export const DOCKER_STATIC_DOWNLOAD_URLS = {
  darwin: 'https://download.docker.com/mac/static/stable',
  linux: 'https://download.docker.com/linux/static/stable',
  win32: 'https://download.docker.com/win/static/stable'
};

/** Fallbacks when upstream release discovery is unavailable. */
export const FALLBACK_DOCKER_ENGINE_VERSION = '29.10.0';
export const FALLBACK_LIMA_VERSION = '2.3.0';
export const FALLBACK_ALPINE_VERSION = '3.24.4';

export const LIMA_LATEST_RELEASE_URL = 'https://api.github.com/repos/lima-vm/lima/releases/latest';
export const LIMA_RELEASE_DOWNLOAD_URL = 'https://github.com/lima-vm/lima/releases/download';
export const ALPINE_DOWNLOAD_URL = 'https://dl-cdn.alpinelinux.org/alpine';

// Digests of the platform binaries published with the upstream GitHub releases.
export const DOCKER_CLI_PLUGINS = {
  compose: {
    version: 'v5.8.1',
    downloadUrl: 'https://github.com/docker/compose/releases/download',
    sha256: {
      darwin: {
        x64: '59ddcb7f6a077b2b11b361fca4c62a1de20fd44054ec6c98188c9bb993db4fbb',
        arm64: '775ddf9cfad37b21a29dd83707481d3806c2a83ed2139bc5f19543857d341d81'
      },
      linux: {
        x64: 'cf2713394ca63900da5d00e0be12045634cea93a504e1ab2f2ae24eed7f2d359',
        arm64: 'e169103deb35aa6633a78eca0a2a0658275d573dd689a33c839c71badfa00cce'
      },
      win32: {
        x64: '7a0e8c884521adfb5dbf7c6250f89172cd7f5cb68ce284c401cc3fe1a116f988',
        arm64: 'b20430bda14878cee26410c1aadd6e0282a44c26f81bad540d7c8c101b4b9139'
      }
    }
  },
  buildx: {
    version: 'v0.39.1',
    downloadUrl: 'https://github.com/docker/buildx/releases/download',
    sha256: {
      darwin: {
        x64: '52f6c18ba57d1d103aaaecd9c38087af124909c83aa8aa66fd6f130fc6c0619d',
        arm64: '7a7f10602f0826d36b046e8db012b4cbfaa4ba56f9d2a5d374fe5bb7ae864fc4'
      },
      linux: {
        x64: '903090816da68f8bc1a2ff5346dd163a5adacfce4548d003c75df42cd47a9bf4',
        arm64: '05c88e0f9152825e609a1cdb391faf14d5f94d23d071eaecb87bae69d98da8b8'
      },
      win32: {
        x64: '4a665d2c71f6f87a42313cb8847b8e834e2dfb1626a1b57fcdbaacf41a6c8387',
        arm64: '2edf4093a6eefc56c140a00b781c332e0654591e5952d7f13a8dd8353a9a57e1'
      }
    }
  }
};

export const DOCKER_CREDENTIAL_HELPERS_VERSION = 'v0.9.13';
export const DOCKER_CREDENTIAL_HELPERS_DOWNLOAD_URL = `https://github.com/docker/docker-credential-helpers/releases/download/${DOCKER_CREDENTIAL_HELPERS_VERSION}`;
// SHA-256 digests published with the official Docker credential helpers release.
export const DOCKER_CREDENTIAL_HELPERS = {
  darwin: {
    osxkeychain: {
      amd64: '6609c5ca7117b2863c59470e662bd055772ec682efbc5383b87b4093ebf47a42',
      arm64: '72512a79a6f1757a0b104548614dedc9de26825efcb6a4ee3e719be25578ccc2'
    }
  },
  linux: {
    pass: {
      amd64: '511951c3f27b3bf4f80e50c44558ca406bbbfc048e58d8c17a088c9add1913d4',
      arm64: '3d10c2a8100b8c279bd3114cf627575adf3e59acba660137ee56a171a682a44f'
    },
    secretservice: {
      amd64: '66e48d8e318afa2cda54c2d3e51d42ee78ed06834b5b931abe4f88df640e11ae',
      arm64: '3ad619667bc886e30df7d3d4d1c453cacd6b9eeda3e168749921c9c09e0013dc'
    }
  },
  win32: {
    wincred: {
      amd64: '5d22527531c4234f8a0bca7f803cb4f8a0834a6a7913042f7bc6f462f0af2ac2',
      arm64: 'b74a94ac8d1a92211ece2f546274f0e12cd968330b755d7e3112343047f9a705'
    }
  }
};

/** Container image used to browse and transfer files in Docker volumes. */
export const VOLUME_FILE_HELPER_IMAGE = 'alpine:3.20';

export const KIND_NODE_IMAGE = 'kindest/node';
export const KIND_NODE_TAGS_URL = `https://registry.hub.docker.com/v2/repositories/${KIND_NODE_IMAGE}/tags?page_size=100`;

/** Companion container image for Kind Cloud Controller Manager (type: LoadBalancer support). */
export const KIND_CLOUD_PROVIDER_IMAGE = 'docker.io/docker/desktop-cloud-provider-kind:v0.6.0';

/** Companion container name for Kind Cloud Controller Manager. */
export const KIND_CLOUD_PROVIDER_CONTAINER = 'catbee-kind-cloud-provider';

export const DEFAULT_K8S_VERSION = 'v1.37.0';

/** Curated stable Kubernetes release versions for kind. */
export const DEFAULT_K8S_VERSIONS: readonly string[] = [
  DEFAULT_K8S_VERSION,
  'v1.36.4',
  'v1.36.1',
  'v1.35.8',
  'v1.35.5',
  'v1.35.1',
  'v1.35.0',
  'v1.34.11',
  'v1.34.8',
  'v1.33.12',
  'v1.32.2',
  'v1.31.4',
  'v1.31.2',
  'v1.30.8',
  'v1.29.12'
];
