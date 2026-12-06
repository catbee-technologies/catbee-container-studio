# CatBee Container Studio

[![Build](https://github.com/catbee-technologies/catbee-container-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/catbee-technologies/catbee-container-studio/actions/workflows/ci.yml)
[![Release](https://github.com/catbee-technologies/catbee-container-studio/actions/workflows/release.yml/badge.svg)](https://github.com/catbee-technologies/catbee-container-studio/actions/workflows/release.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=catbee-technologies_catbee-container-studio&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=catbee-technologies_catbee-container-studio)
[![Latest Release](https://img.shields.io/github/v/release/catbee-technologies/catbee-container-studio)](https://github.com/catbee-technologies/catbee-container-studio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/catbee-technologies/catbee-container-studio/total)](https://github.com/catbee-technologies/catbee-container-studio/releases)
[![License](https://img.shields.io/github/license/catbee-technologies/catbee-container-studio)](https://github.com/catbee-technologies/catbee-container-studio/blob/main/LICENSE)
[![Website](https://img.shields.io/badge/website-catbee.in-blue)](https://catbee.in/catbee-container-studio)

**CatBee Container Studio** is a cross-platform desktop application for managing and monitoring Docker resources through a clean, native desktop interface.

Built with **Electron, TypeScript, and Angular**, CatBee Container Studio provides a focused graphical interface for working with Docker containers, images, volumes, networks, logs, and files without relying exclusively on the command line.

---

## Download

Visit the **[Official Website](https://catbee.in/catbee-container-studio)** or download the latest release from **[GitHub Releases](https://github.com/catbee-technologies/catbee-container-studio/releases/latest)**.

### Microsoft Store

CatBee Container Studio is also available directly from the **Microsoft Store** for Windows:

<a href="https://apps.microsoft.com/detail/9NX6H3J2RNX2?referrer=appbadge&mode=full" target="_blank" rel="noopener noreferrer">
  <img src="https://get.microsoft.com/images/en-us%20dark.svg" width="200" alt="Download from Microsoft Store"/>
</a>

### Supported Platforms

- **Windows** — `.exe` installer, portable `.zip`, and Microsoft Store (`.msix`)
- **macOS** — `.dmg` disk image and `.zip` (Intel and Apple Silicon)
- **Linux** — `.AppImage`, `.deb`, `.rpm`, and `.tar.gz`

> See the latest GitHub Release for available installers and assets.

---

## Features

### Containers

- **Lifecycle Management**: Start, stop, restart, pause, unpause, and delete containers individually or in bulk.
- **Force Recreate**: Recreate individual containers, selected containers, or Compose groups, with confirmation before proceeding. Compose-aware recreation uses the project configuration when it is available on the host.
- **Docker Compose Grouping**: Automatically group containers by Compose project with collective status summaries.
- **Pinned Containers**: Pin standalone or Compose containers (with confirmation when moving a container out of a Compose group) into a dedicated top **Pinned** section with bulk pin/unpin, `Unpin all`, recreate-safe persistence, quick switcher priority, and a configurable limit (`1–50`, default `10`) in **Settings → General**.
- **Aggregate Group Metrics**: Live CPU, Memory, Disk I/O, and Network I/O metrics summarized across all containers in each Compose group.
- **Group Actions**: Coordinated start, stop, restart, force recreate, pause, unpause, and delete operations across entire Compose projects.
- **Search & Filtering**: Filter containers by name, ID, or image, with quick toggles for running, Kubernetes-managed, and pinned containers.
- **Status & Health**: Visual indicators for container state, health status (healthy, unhealthy, starting), and compact uptimes.
- **Container Details & Inspection**:
  - **Quick Switcher Sidebar**: Collapsible sidebar in container details with search and status indicators (respecting list filters and search, with pinned containers prioritized at the top; toggleable in **Settings → General**).
  - **Summary**: Compact header with the container image, copyable ID, state, published ports, restart policy, and live CPU and memory usage.
  - **Restart Policy**: Change the restart policy directly from the container summary.
  - **Metrics & Charts**: Real-time streaming charts for CPU, Memory usage with limit thresholds, Network I/O, and Block I/O.
  - **Streaming Logs**: Live container log output with virtualized scrolling, keyword/regex search, case matching, timestamps toggle, and smart auto-scroll (pauses on scroll-up and resumes at the bottom). Pop out container logs into separate windows with `Ctrl/Cmd + F` search, existing-window focus reuse, and direct container restart.
  - **Interactive Terminal**: Built-in shell powered by **xterm.js** with full TTY emulation and terminal search.
  - **Files Browser**: Explore the container filesystem; view, edit with **Monaco Editor**, and delete files.
  - **Environment Variables**: Inspect, search, copy, add, edit, or remove variables, including pasting `.env` contents. Save changes by recreating the container.
  - **Mounts**: View source-to-destination cards with mount type, read/write access, and propagation details. Open host locations or volume details, and edit host-path or volume mappings.
  - **Port Mappings**: Add TCP/UDP mappings, change published host ports, or remove mappings and recreate the container. Port range and duplicate-binding errors appear while editing; existing host IPs and multiple bindings are retained.
  - **Raw JSON**: Inspect full Docker container configuration with syntax highlighting.

#### Configuration Editing & Recreation Safety

- Reset environment variables, mounts, or ports to the last configured values before saving.
- Confirm before clearing configured environment variables or mounts, or discarding unsaved edits when cancelling, switching tabs, or navigating away.
- Engine-based configuration edits retain the original image reference, unchanged named and anonymous volume sources, and unrelated port bindings.
- Engine recreation keeps the original container until replacement setup and, for running containers, startup succeed. On failure, it attempts to restore the original name, network connections, and running/paused state; recovery failures are reported explicitly.
- Running auto-remove containers and containers sharing another container's network namespace are blocked from Engine recreation to avoid unsafe replacement.

> Editing a Compose container's environment, mounts, or ports uses the Docker Engine API and does not update the Compose files. A later `docker compose up` can replace those edits with the Compose configuration.

### Run Containers

CatBee Container Studio allows containers to be created and started directly from available Docker images.

When creating a container, supported configuration options include:

- Container name (optional)
- Port mappings (host port to container port; use `0` for a randomly assigned host port or leave blank to keep the port unpublished)
- Volume mappings (host path picker, container path, and read-only toggle)
- Environment variables (key-value pairs, with direct `.env` file paste support)

This provides a graphical alternative to manually constructing `docker run` commands.

Unsaved drafts require confirmation before closing the container creation dialog or navigating away, including Back/Forward navigation.

### Files Browser

The **Files Browser** allows you to explore files and directories inside both Docker containers and volumes directly from the application.

You can:

- Browse directories inside containers and volumes
- Navigate paths with breadcrumbs
- View and preview file contents
- Edit and save files in-app using the integrated **Monaco Editor**
- Delete files and directories
- Sort entries by name, size, permissions, and modified date
- Open a mount destination directly in the container's Files tab; file mounts are selected and scrolled into view for preview
- Identify symbolic links without following them for preview or editing

This makes it easier to inspect application data, configuration files, logs, and other files stored inside containers and volumes without opening a terminal.

### Images

- List available Docker images with tags, size, and creation dates
- Pull images from Docker registries
- Inspect image information, layers history, and containers in use
- Delete individual images or bulk delete selected images
- Prune dangling images
- Run containers directly from any image

### Volumes

- List available Docker volumes with total size calculation
- Create named volumes with a configurable driver and an optional existing host directory
- Filter volumes by usage (All, In Use, Unused)
- Inspect volume details, driver, mountpoint, and containers in use
- Browse, view, edit, and delete files inside volumes via the Files Browser
- Delete volumes individually or in bulk
- Prune unused volumes

### Networks

- List available Docker networks
- Filter networks by usage (All, In Use, Unused)
- Inspect network settings (driver, scope, IPv6, internal, attachable, ingress)
- Inspect IPAM configuration (subnet, gateway, IP range)
- View connected containers with assigned IP addresses and MAC addresses
- Create custom networks
- Delete individual networks, delete selected networks, and prune unused networks

### Logs Hub

- Centralized multi-container log aggregation page
- Select and filter containers to stream logs concurrently
- Color-coded container indicators
- Advanced search with case sensitivity, whole word, regex, and match isolation
- High-performance virtualized scrolling through large log buffers
- Auto-scroll / follow toggle, timestamps toggle, and log clearing
- **Severity colors** (on by default in **Log options**) adds a left indicator and highlights error and fatal lines in container details, pop-outs, and the Logs Hub. It recognizes JSON level fields and common text markers such as `ERROR`, `Warning:`, `[debug]`, and `lvl=warn`. The Logs Hub saves this preference separately from container views.
- Optional **Structured logs** display (off by default). JSON objects appear as readable fields with indented nested values; other lines remain unchanged. Search uses the displayed text, while Copy preserves the original log lines in structured mode.

### Resource Details & Feedback

- Consistent, responsive detail summaries for containers, images, networks, and volumes, with copyable IDs and resource-specific actions and metadata
- Unsaved network and volume creation drafts require confirmation before closing their dialogs or navigating away
- Recreation progress is shown in the container details action button, and port-save failures appear inside the port editor
- Known failures, such as port conflicts or duplicate mount destinations, show actionable messages throughout the app, including file operations and updates. The original error remains available under **Details**
- Unknown errors remain unchanged, and automatic recovery failures stay prominently visible

### Themes

- Curated **Dark Theme** and **Light Theme** with instant switching.

### Software Updates

- Built-in update checker in **Settings → Software updates** matching your stable or pre-release channel, with download progress and graceful built-in engine/Kubernetes shutdown before restarting to install.
- In-app GitHub release notes viewer supporting GitHub alerts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`), tables, task lists, nested blockquotes, clickable links, `Compare changes`, and contributor credits.

### Built-in Engine & Kubernetes

- **macOS**: Lima VM using Apple Virtualization.framework; requires macOS 13 or later and hardware virtualization.
- **Windows**: An isolated Alpine Linux WSL 2 distribution; WSL 2 must be installed and ready before engine installation.
- **Linux**: Native rootless Docker; requires a regular user, `newuidmap`, `newgidmap`, subordinate UID/GID ranges, user namespaces, and `iptables`. Kubernetes also requires cgroup v2 and the host prerequisites documented by [kind](https://kind.sigs.k8s.io/docs/user/rootless/).
- **External engines**: Docker contexts can be used without installing the built-in engine. Explicit context switches fail if the selected context is unreachable or unsupported. Startup detection can try the platform-default Docker endpoint if the current context is unavailable.
- **Kubernetes**: Installing kind and managing clusters require a running CatBee built-in engine. Starting or recreating a cluster saves only Kubernetes settings.

CatBee installs Docker's Keychain helper on macOS and Credential Manager helper on Windows alongside its host Docker CLI. On Linux it installs `pass` and `secretservice` helpers when selected in Docker's `credsStore` or `credHelpers` settings. The Linux helper still needs an initialized password store or a running Secret Service, respectively. If you run the Linux Docker CLI inside a separate WSL distribution, configure its credential helper in that distribution.

CatBee also installs missing Compose and Buildx plugins in Docker's user plugin directory when it starts, including after an upgrade. It reuses working plugins and can replace a broken symlink left by an uninstalled Docker distribution. These plugins are available to any Docker CLI using the same Docker configuration.

Docker checks directories listed in `cliPluginsExtraDirs` before its user plugin directory. If a broken plugin in one of those directories blocks Docker's discovery, CatBee can recreate Compose projects using its verified Compose download directly. Repair the broken plugin or remove its directory from `cliPluginsExtraDirs` to restore the affected command in your terminal.

If Docker is configured to use a missing custom credential helper, install that helper on the Docker client's PATH. For a missing `docker-credential-desktop`, restore access to the Docker Desktop helper or select a native store and sign in again with `docker login`. Docker keeps the current credential settings until you change them.

#### Cleanup & Uninstallation

Use **Settings → Troubleshoot → Factory Reset & Teardown** before removing the application, including Microsoft Store uninstallation. Ordinary OS uninstallation does not necessarily remove the built-in VM/WSL distribution or files outside the application package.

Teardown removes the CatBee-managed cluster on the built-in engine, the engine and its data, and CatBee CLI configuration. Other engines and unrelated Kubernetes clusters are preserved. Engine files are not deleted if shutdown or VM/distribution removal fails; errors are reported so remaining data can be recovered.

The application also accepts `--factory-reset` and `--uninstall` for headless engine teardown. Close all CatBee instances first. These commands exit nonzero on failure and keep the desktop application package installed.

For development reset testing:

```bash
npm run build
npm run reset:env -- --dry-run
# Destructive: removes the built-in engine, its data, and application settings.
npm run reset:env
```

The reset tool uses the same teardown flow rather than killing unrelated Electron applications. `--force` skips the countdown, not the shutdown safety checks.

---

## Tech Stack

| Technology | Purpose |
| --- | --- |
| **Electron** | Cross-platform desktop runtime |
| **Angular** | Modern component-driven frontend with Signals, Signal Forms & Control Flow |
| **TypeScript** | End-to-end typed development |
| **Dockerode** | Docker Engine API integration over local/named pipes and sockets |
| **Monaco Editor** | Integrated code and file editor with syntax highlighting |
| **xterm.js** | Interactive terminal emulation for container shells |
| **Chart.js** | Real-time interactive resource monitoring graphs |
| **TanStack Virtual** | High-performance virtualized log scrolling |
| **Marked** | Release notes Markdown and GitHub alerts rendering |
| **Pino** | Structured high-performance desktop application logging |
| **Electron Builder** | Multi-target packaging, distribution, and auto-updater |
| **ESLint & Prettier** | Code quality, consistency, and automated formatting |

---

## Architecture

CatBee Container Studio uses a layered desktop architecture where the Angular renderer communicates with the Electron main process through IPC.

```text
┌──────────────────────────────────────────────┐
│                  Angular UI                  │
│                                              │
│   Containers  │  Images  │  Volumes  │ ...   │
└──────────────────────┬───────────────────────┘
                       │
                  Electron IPC
                       │
┌──────────────────────▼───────────────────────┐
│             Electron Main Process            │
│                                              │
│       IPC  │  Runtime  │  Window  │  Logs    │
└──────────────────────┬───────────────────────┘
                       │
                    Dockerode
                       │
┌──────────────────────▼───────────────────────┐
│                Docker Engine                 │
│                                              │
│   Containers  │  Images  │  Volumes  │ ...   │
└──────────────────────────────────────────────┘
```

The Angular frontend is responsible for the user interface, while the Electron main process handles Docker and other system-level operations.

Docker communication is performed through **Dockerode**, keeping Docker access outside the renderer process.

---

## Project Structure

```text
catbee-container-studio/
├── frontend/                     # Angular frontend application
│   ├── src/
│   │   ├── app/
│   │   │   ├── features/         # Domain feature pages
│   │   │   │   ├── containers/   # Container list, details, stats, shell, files
│   │   │   │   ├── images/       # Image repository & inspection
│   │   │   │   ├── logs/         # Centralized multi-container log hub
│   │   │   │   ├── networks/     # Network list, details, connected containers
│   │   │   │   └── volumes/      # Volume list & volume file browser
│   │   │   └── shared/           # Reusable UI components, dialogs, pipes, utils
│   │   └── styles/               # Global SCSS themes, design tokens, mixins
│   ├── package.json
│   └── tsconfig.json
├── src/                          # Electron main process source
│   ├── ipc/                      # IPC channel contracts & domain handlers
│   │   ├── docker/               # Containers, images, networks, volumes, streams
│   │   └── app/                  # Window, platform, shell, updater handlers
│   ├── main/                     # App lifecycle, window management, logger
│   └── preload.ts                # Context bridge exposing typed API to renderer
├── scripts/                      # Build, docs screenshot capture, logo generation, and release scripts
├── tests/                        # Vitest main and frontend unit tests
├── electron-builder.config.mjs   # Electron Builder distribution config
├── package.json
├── tsconfig.json
└── README.md
```

---

## Prerequisites

Before running CatBee Container Studio locally, ensure you have:

- **Node.js** (v22 or newer recommended)
- **npm** (v10 or newer)
- **Docker Engine** / **Docker Desktop** installed and accessible when using an external engine; alternatively, install CatBee's built-in engine from Settings
- **Docker CLI with the Compose plugin** (`docker compose`) and accessible project files for Compose-based recreation

Verify your Docker daemon is accessible:

```bash
docker version
```

---

## Getting Started

1. **Clone the repository**:
   ```bash
   git clone https://github.com/catbee-technologies/catbee-container-studio.git
   cd catbee-container-studio
   ```

2. **Install root dependencies**:
   ```bash
   npm install
   ```

3. **Install frontend dependencies**:
   ```bash
   cd frontend
   npm install
   cd ..
   ```

---

## Development

Start the Angular development server and Electron desktop application concurrently:

```bash
npm run app:serve
```

- The Angular dev server launches at `http://localhost:4281`.
- Electron automatically waits for the dev server and launches the desktop window with hot reloading.

### Individual Build Tasks

- **Watch Electron main process TypeScript**:
  ```bash
  npm run build:watch
  ```

- **Build Angular frontend**:
  ```bash
  npm run build:ui
  ```

- **Build Electron main process**:
  ```bash
  npm run build
  ```

### Documentation screenshots

With Chrome or Chromium installed, run the capture command. It builds the renderer and preload automatically.

```bash
npm run screenshots:docs
```

The script writes 32 numbered PNGs to `__screenshots__/docs` at 1920 × 1200 and 109.54% zoom. The captures use the current renderer, a fixed clock, and seeded Docker and Kubernetes data. The Resources screenshots cover macOS, Windows, and Linux from one machine.

- Run `npm run screenshots:docs -- 3 12 21` to refresh specific screenshots.
- Set `DOCS_CHROME` to the executable path for a custom Chrome or Chromium installation.
- The renderer loads its fonts from Google Fonts during capture.
- Set `DOCS_CHROME_NO_SANDBOX=1` when running inside an isolated development environment that prevents Chrome's own sandbox from starting.

---

## Code Quality & Linting

- **Run unit tests**
  ```bash
  npm test
  ```

- **Lint Electron main process**:
  ```bash
  npm run lint
  npm run lint:fix
  ```

- **Lint Angular frontend**:
  ```bash
  npm run lint:ui
  npm run lint:ui:fix
  ```

- **Format frontend code with Prettier**:
  ```bash
  cd frontend && npm run format
  ```

---

## Production Builds & Packaging

To compile both frontend and main process bundles:

```bash
npm run package
```

To create platform-specific distributables:

```bash
# Current platform
npm run dist

# Windows (.exe installer)
npm run dist:win

# Windows Store package (.msix)
npm run dist:win:store

# macOS (.dmg and .zip)
npm run dist:mac

# Linux (.AppImage, .deb, .rpm, .tar.gz)
npm run dist:linux
```

All generated distributables are output to the `build/` directory.

---

## License

MIT © Catbee Technologies

See the [`LICENSE`](LICENSE) file included in the repository for the full license text.
