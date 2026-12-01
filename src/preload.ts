import { contextBridge, ipcRenderer } from 'electron';

/**
 * Keep IPC channel definitions local to the sandboxed preload.
 * Sandboxed preload scripts cannot reliably load local CommonJS modules
 * when compiled with plain TypeScript (tsc), so importing from ipc/channels.ts
 * would cause the preload script to fail at runtime.
 */
const IPC_CHANNELS = {
  App: {
    Platform: {
      Get: 'app:platform:get',
      GetInfo: 'app:platform:get-info',
      OpenLogs: 'app:platform:open-logs',
      OpenEngineDir: 'app:platform:open-engine-dir',
      GetStartAtLogin: 'app:platform:get-start-at-login',
      SetStartAtLogin: 'app:platform:set-start-at-login'
    },
    External: {
      Open: 'app:external:open'
    },
    Shell: {
      ShowItem: 'app:shell:show-item'
    },
    Dialog: {
      SelectDirectory: 'app:dialog:select-directory'
    },
    Window: {
      Minimize: 'app:window:minimize',
      GetState: 'app:window:get-state',
      ToggleMaximize: 'app:window:toggle-maximize',
      Close: 'app:window:close',
      OpenContainerLogs: 'app:window:open-container-logs'
    },
    Quit: 'app:quit',
    QuitConfirmation: {
      Request: 'app:quit-confirmation:request',
      Response: 'app:quit-confirmation:response'
    },
    Quitting: 'app:quitting',
    Navigate: 'app:navigate',
    Menu: {
      Show: 'app:menu:show',
      ShowSubmenu: 'app:menu:show-submenu'
    },
    Initialization: {
      Docker: {
        Status: 'app:initialization:docker:status'
      },
      RendererReady: 'app:initialization:renderer-ready'
    },
    Engine: {
      Install: 'app:engine:install',
      Start: 'app:engine:start',
      Stop: 'app:engine:stop',
      Restart: 'app:engine:restart',
      Pause: 'app:engine:pause',
      Resume: 'app:engine:resume',
      GetPauseStatus: 'app:engine:get-pause-status',
      Status: 'app:engine:status',
      CheckPrerequisites: 'app:engine:check-prerequisites',
      GetContextInfo: 'app:engine:get-context-info',
      UseContext: 'app:engine:use-context',
      SetupCatBeeContext: 'app:engine:setup-catbee-context',
      GetSettings: 'app:engine:get-settings',
      SaveSettings: 'app:engine:save-settings',
      ValidateFileSharingPath: 'app:engine:validate-file-sharing-path',
      GetWslDistros: 'app:engine:get-wsl-distros',
      ApplyWslDistroIntegration: 'app:engine:apply-wsl-distro-integration',
      Uninstall: 'app:engine:uninstall',
      Progress: 'app:engine:progress',
      ApplySettings: 'app:engine:apply-settings',
      ResetSettings: 'app:engine:reset-settings',
      GetDaemonConfig: 'app:engine:get-daemon-config',
      GetBuilderInfo: 'app:engine:get-builder-info',
      FactoryResetTeardown: 'app:engine:factory-reset-teardown',
      PurgeData: 'app:engine:purge-data'
    },
    Updater: {
      CheckForUpdates: 'app:updater:check-for-updates',
      DownloadUpdate: 'app:updater:download-update',
      RestartAndInstallUpdate: 'app:updater:restart-and-install-update',
      Status: 'app:updater:status',
      IsMicrosoftStore: 'app:updater:is-microsoft-store',
      GetReleaseNotes: 'app:updater:get-release-notes'
    },
    K8s: {
      GetStatus: 'app:k8s:get-status',
      GetProgress: 'app:k8s:get-progress',
      StartCluster: 'app:k8s:start-cluster',
      StopCluster: 'app:k8s:stop-cluster',
      ResetCluster: 'app:k8s:reset-cluster',
      CancelOperation: 'app:k8s:cancel-operation',
      GetVersions: 'app:k8s:get-versions',
      InstallRuntime: 'app:k8s:install-runtime',
      UninstallRuntime: 'app:k8s:uninstall-runtime',
      Progress: 'app:k8s:progress'
    }
  },
  Docker: {
    Engine: {
      Ping: 'docker:engine:ping',
      Info: 'docker:engine:info',
      Version: 'docker:engine:version',
      DiskUsage: 'docker:engine:disk-usage',
      Events: 'docker:engine:events',
      PruneSystem: 'docker:engine:prune-system'
    },
    Containers: {
      List: 'docker:containers:list',
      Inspect: 'docker:containers:inspect',
      Create: 'docker:containers:create',
      Start: 'docker:containers:start',
      Stop: 'docker:containers:stop',
      Restart: 'docker:containers:restart',
      Recreate: 'docker:containers:recreate',
      RecreateComposeGroup: 'docker:containers:recreate-compose-group',
      Update: 'docker:containers:update',
      Pause: 'docker:containers:pause',
      Unpause: 'docker:containers:unpause',
      Kill: 'docker:containers:kill',
      Remove: 'docker:containers:remove',
      Rename: 'docker:containers:rename',
      Wait: 'docker:containers:wait',
      Logs: 'docker:containers:logs',
      Stats: 'docker:containers:stats',
      Top: 'docker:containers:top',
      Exec: 'docker:containers:exec',
      Ports: 'docker:containers:ports',
      Env: 'docker:containers:env',
      Mounts: 'docker:containers:mounts',
      Networks: 'docker:containers:networks',
      Files: {
        List: 'docker:containers:files:list',
        Read: 'docker:containers:files:read',
        Upload: 'docker:containers:files:upload',
        CreateDirectory: 'docker:containers:files:create-directory',
        Delete: 'docker:containers:files:delete',
        Rename: 'docker:containers:files:rename'
      }
    },
    Images: {
      List: 'docker:images:list',
      Inspect: 'docker:images:inspect',
      Pull: 'docker:images:pull',
      Push: 'docker:images:push',
      Tag: 'docker:images:tag',
      Remove: 'docker:images:remove',
      History: 'docker:images:history',
      Prune: 'docker:images:prune'
    },
    Volumes: {
      List: 'docker:volumes:list',
      Inspect: 'docker:volumes:inspect',
      Usage: 'docker:volumes:usage',
      Create: 'docker:volumes:create',
      Remove: 'docker:volumes:remove',
      Prune: 'docker:volumes:prune',
      Files: {
        List: 'docker:volumes:files:list',
        Read: 'docker:volumes:files:read',
        Write: 'docker:volumes:files:write',
        Delete: 'docker:volumes:files:delete'
      }
    },
    Networks: {
      List: 'docker:networks:list',
      Inspect: 'docker:networks:inspect',
      Create: 'docker:networks:create',
      Remove: 'docker:networks:remove',
      Connect: 'docker:networks:connect',
      Disconnect: 'docker:networks:disconnect',
      Prune: 'docker:networks:prune'
    },
    System: {
      PruneContainers: 'docker:system:prune-containers',
      PruneImages: 'docker:system:prune-images',
      PruneVolumes: 'docker:system:prune-volumes',
      PruneNetworks: 'docker:system:prune-networks',
      PruneBuildCache: 'docker:system:prune-build-cache'
    },
    Streams: {
      Event: 'docker:streams:event',
      StartLogs: 'docker:streams:start-logs',
      StartStats: 'docker:streams:start-stats',
      StartEvents: 'docker:streams:start-events',
      StartPull: 'docker:streams:start-pull',
      StartPush: 'docker:streams:start-push',
      Stop: 'docker:streams:stop'
    },
    ExecSession: {
      Create: 'docker:exec-session:create',
      Write: 'docker:exec-session:write',
      Resize: 'docker:exec-session:resize',
      Close: 'docker:exec-session:close'
    }
  }
} as const;

const electronBridge = {
  app: {
    platform: {
      get: () => ipcRenderer.invoke(IPC_CHANNELS.App.Platform.Get),
      getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.App.Platform.GetInfo),
      openLogs: () => ipcRenderer.invoke(IPC_CHANNELS.App.Platform.OpenLogs),
      openEngineDir: () => ipcRenderer.invoke(IPC_CHANNELS.App.Platform.OpenEngineDir),
      getStartAtLogin: () => ipcRenderer.invoke(IPC_CHANNELS.App.Platform.GetStartAtLogin),
      setStartAtLogin: (enabled: boolean) => ipcRenderer.invoke(IPC_CHANNELS.App.Platform.SetStartAtLogin, enabled)
    },
    external: {
      open: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.App.External.Open, url)
    },
    shell: {
      showItem: (path: string) => ipcRenderer.invoke(IPC_CHANNELS.App.Shell.ShowItem, path)
    },
    dialog: {
      selectDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.App.Dialog.SelectDirectory)
    },
    window: {
      minimize: () => ipcRenderer.invoke(IPC_CHANNELS.App.Window.Minimize),
      getState: () => ipcRenderer.invoke(IPC_CHANNELS.App.Window.GetState),
      toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.App.Window.ToggleMaximize),
      close: () => ipcRenderer.invoke(IPC_CHANNELS.App.Window.Close),
      openContainerLogs: (containerId: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.App.Window.OpenContainerLogs, containerId)
    },
    quit: () => ipcRenderer.invoke(IPC_CHANNELS.App.Quit),
    onQuitConfirmation: (callback: (requestId: string | null) => void) => {
      const { Request, Response } = IPC_CHANNELS.App.QuitConfirmation;
      const listener = (_event: Electron.IpcRendererEvent, requestId: string | null): void => {
        callback(requestId);
        if (requestId !== null) ipcRenderer.send(Response, requestId, 'shown');
      };
      ipcRenderer.on(Request, listener);
      return () => ipcRenderer.removeListener(Request, listener);
    },
    respondToQuitConfirmation: (requestId: string, confirmed: boolean) =>
      ipcRenderer.send(IPC_CHANNELS.App.QuitConfirmation.Response, requestId, confirmed),
    onNavigate: (callback: (payload: { path: string; queryParams?: Record<string, string> }) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        payload: { path: string; queryParams?: Record<string, string> }
      ): void => {
        callback(payload);
      };
      ipcRenderer.on(IPC_CHANNELS.App.Navigate, listener);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.App.Navigate, listener);
      };
    },
    onQuitting: (callback: () => void) => {
      const listener = (): void => {
        callback();
      };
      ipcRenderer.on(IPC_CHANNELS.App.Quitting, listener);
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.App.Quitting, listener);
      };
    },
    menu: {
      show: () => ipcRenderer.invoke(IPC_CHANNELS.App.Menu.Show),
      showSubmenu: (label: string) => ipcRenderer.invoke(IPC_CHANNELS.App.Menu.ShowSubmenu, label)
    },
    initialization: {
      docker: {
        onStatus: (callback: (status: unknown) => void) => {
          const listener = (_event: Electron.IpcRendererEvent, status: unknown): void => {
            callback(status);
          };
          ipcRenderer.on(IPC_CHANNELS.App.Initialization.Docker.Status, listener);
          return () => {
            ipcRenderer.removeListener(IPC_CHANNELS.App.Initialization.Docker.Status, listener);
          };
        }
      },
      rendererReady: () => {
        ipcRenderer.send(IPC_CHANNELS.App.Initialization.RendererReady);
      }
    },
    engine: {
      install: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Install),
      start: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Start),
      stop: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Stop),
      restart: (mode?: string) => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Restart, mode),
      pause: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Pause),
      resume: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Resume),
      getPauseStatus: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.GetPauseStatus),
      getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Status),
      checkPrerequisites: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.CheckPrerequisites),
      getContextInfo: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.GetContextInfo),
      useContext: (contextName: string) => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.UseContext, contextName),
      setupCatBeeContext: (setAsActive?: boolean, customEndpoint?: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.App.Engine.SetupCatBeeContext, setAsActive, customEndpoint),
      getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.GetSettings),
      saveSettings: (settings: unknown) => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.SaveSettings, settings),
      validateFileSharingPath: (path: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.App.Engine.ValidateFileSharingPath, path),
      resetSettings: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.ResetSettings),
      getWslDistros: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.GetWslDistros),
      applyWslDistroIntegration: (distroName: string, enabled: boolean) =>
        ipcRenderer.invoke(IPC_CHANNELS.App.Engine.ApplyWslDistroIntegration, distroName, enabled),
      uninstall: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.Uninstall),
      onProgress: (callback: (progress: unknown) => void) => {
        const listener = (_event: Electron.IpcRendererEvent, progress: unknown): void => {
          callback(progress);
        };
        ipcRenderer.on(IPC_CHANNELS.App.Engine.Progress, listener);
        return () => {
          ipcRenderer.removeListener(IPC_CHANNELS.App.Engine.Progress, listener);
        };
      },
      applySettings: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.ApplySettings),
      getDaemonConfig: (settings?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.GetDaemonConfig, settings),
      getBuilderInfo: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.GetBuilderInfo),
      purgeData: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.PurgeData),
      factoryResetTeardown: () => ipcRenderer.invoke(IPC_CHANNELS.App.Engine.FactoryResetTeardown)
    },
    updater: {
      checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.App.Updater.CheckForUpdates),
      downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.App.Updater.DownloadUpdate),
      restartAndInstallUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.App.Updater.RestartAndInstallUpdate),
      onStatus: (callback: (status: unknown) => void) => {
        const listener = (_event: Electron.IpcRendererEvent, status: unknown): void => {
          callback(status);
        };
        ipcRenderer.on(IPC_CHANNELS.App.Updater.Status, listener);
        return () => {
          ipcRenderer.removeListener(IPC_CHANNELS.App.Updater.Status, listener);
        };
      },
      isMicrosoftStore: () => ipcRenderer.invoke(IPC_CHANNELS.App.Updater.IsMicrosoftStore),
      getReleaseNotes: (version?: string) => ipcRenderer.invoke(IPC_CHANNELS.App.Updater.GetReleaseNotes, version)
    },
    k8s: {
      getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.GetStatus),
      getProgress: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.GetProgress),
      startCluster: (config?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.StartCluster, config),
      stopCluster: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.StopCluster),
      resetCluster: (config?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.ResetCluster, config),
      cancelOperation: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.CancelOperation),
      getVersions: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.GetVersions),
      installRuntime: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.InstallRuntime),
      uninstallRuntime: () => ipcRenderer.invoke(IPC_CHANNELS.App.K8s.UninstallRuntime),
      onProgress: (callback: (progress: unknown) => void) => {
        const listener = (_event: Electron.IpcRendererEvent, progress: unknown): void => {
          callback(progress);
        };
        ipcRenderer.on(IPC_CHANNELS.App.K8s.Progress, listener);
        return () => {
          ipcRenderer.removeListener(IPC_CHANNELS.App.K8s.Progress, listener);
        };
      }
    }
  },
  docker: {
    engine: {
      ping: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.Engine.Ping),
      info: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.Engine.Info),
      version: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.Engine.Version),
      diskUsage: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.Engine.DiskUsage),
      events: (options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Engine.Events, options),
      pruneSystem: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.Engine.PruneSystem)
    },
    containers: {
      list: (options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.List, options),
      inspect: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Inspect, containerId),
      create: (options: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Create, options),
      start: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Start, containerId),
      stop: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Stop, containerId),
      restart: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Restart, containerId),
      recreate: (containerId: string, options?: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Recreate, containerId, options),
      recreateComposeGroup: (options: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.RecreateComposeGroup, options),
      update: (containerId: string, options: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Update, containerId, options),
      pause: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Pause, containerId),
      unpause: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Unpause, containerId),
      kill: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Kill, containerId),
      remove: (containerId: string, force?: boolean) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Remove, containerId, force),
      rename: (containerId: string, newName: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Rename, containerId, newName),
      wait: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Wait, containerId),
      logs: (containerId: string, options?: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Logs, containerId, options),
      stats: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Stats, containerId),
      top: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Top, containerId),
      exec: (containerId: string, command: string[]) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Exec, containerId, command),
      ports: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Ports, containerId),
      env: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Env, containerId),
      mounts: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Mounts, containerId),
      networks: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Networks, containerId),
      files: {
        list: (containerId: string, path?: string) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Files.List, containerId, path),
        read: (containerId: string, path: string) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Files.Read, containerId, path),
        upload: (containerId: string, path: string, data: Uint8Array) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Files.Upload, containerId, path, data),
        createDirectory: (containerId: string, path: string) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Files.CreateDirectory, containerId, path),
        delete: (containerId: string, path: string) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Files.Delete, containerId, path),
        rename: (containerId: string, path: string, newPath: string) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Containers.Files.Rename, containerId, path, newPath)
      }
    },
    images: {
      list: (options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.List, options),
      inspect: (imageId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.Inspect, imageId),
      pull: (image: string, options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.Pull, image, options),
      push: (repoTag: string, options?: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.Push, repoTag, options),
      tag: (imageId: string, repo: string, tag: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.Tag, imageId, repo, tag),
      remove: (imageId: string, force?: boolean, pruneChildren?: boolean) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.Remove, imageId, force, pruneChildren),
      history: (imageId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.History, imageId),
      prune: (filters?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Images.Prune, filters)
    },
    volumes: {
      list: (options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.List, options),
      inspect: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Inspect, name),
      usage: (name?: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Usage, name),
      create: (options: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Create, options),
      remove: (name: string, force?: boolean) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Remove, name, force),
      prune: (filters?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Prune, filters),
      files: {
        list: (name: string, path?: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Files.List, name, path),
        read: (name: string, path: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Files.Read, name, path),
        write: (name: string, path: string, data: Uint8Array) =>
          ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Files.Write, name, path, data),
        delete: (name: string, path: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Volumes.Files.Delete, name, path)
      }
    },
    networks: {
      list: (options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.List, options),
      inspect: (networkId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.Inspect, networkId),
      create: (options: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.Create, options),
      remove: (networkId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.Remove, networkId),
      connect: (networkId: string, containerId: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.Connect, networkId, containerId),
      disconnect: (networkId: string, containerId: string, force?: boolean) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.Disconnect, networkId, containerId, force),
      prune: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.Networks.Prune)
    },
    system: {
      pruneContainers: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.System.PruneContainers),
      pruneImages: (filters?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.System.PruneImages, filters),
      pruneVolumes: (filters?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.System.PruneVolumes, filters),
      pruneNetworks: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.System.PruneNetworks),
      pruneBuildCache: () => ipcRenderer.invoke(IPC_CHANNELS.Docker.System.PruneBuildCache)
    },
    streams: {
      startLogs: (containerId: string, options?: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Streams.StartLogs, containerId, options),
      startStats: (containerId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Streams.StartStats, containerId),
      startEvents: (options?: unknown) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Streams.StartEvents, options),
      startPull: (image: string, options?: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Streams.StartPull, image, options),
      startPush: (repoTag: string, options?: unknown) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.Streams.StartPush, repoTag, options),
      stop: (streamId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.Streams.Stop, streamId),
      onEvent: (callback: (payload: unknown) => void) => {
        const listener = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
          callback(payload);
        };

        ipcRenderer.on(IPC_CHANNELS.Docker.Streams.Event, listener);

        return () => {
          ipcRenderer.removeListener(IPC_CHANNELS.Docker.Streams.Event, listener);
        };
      }
    },
    execSession: {
      create: (containerId: string, command: string[], tty = true) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.ExecSession.Create, containerId, command, tty),
      write: (sessionId: string, data: string) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.ExecSession.Write, sessionId, data),
      resize: (sessionId: string, cols: number, rows: number) =>
        ipcRenderer.invoke(IPC_CHANNELS.Docker.ExecSession.Resize, sessionId, cols, rows),
      close: (sessionId: string) => ipcRenderer.invoke(IPC_CHANNELS.Docker.ExecSession.Close, sessionId)
    }
  }
};

contextBridge.exposeInMainWorld('electron', electronBridge);
