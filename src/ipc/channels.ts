export const IPC_CHANNELS = {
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
