import type {
  ContainerSortKey,
  ImageSortKey,
  ImageUsageFilter,
  LogTailOption,
  NetworkSortKey,
  NetworkUsageFilter,
  SortDirection,
  VolumeSortKey,
  VolumeUsageFilter
} from '../types/index';

export const APP_PREFIX = 'catbee.app.';
export const APP_UI_STORAGE_PREFIX = `${APP_PREFIX}ui.`;
export const LOGS_STORAGE_PREFIX = 'catbee.docker.logs.';
export const DOCKER_UI_STORAGE_PREFIX = 'catbee.docker.ui.';

export const LOGS_STORAGE_KEYS = {
  TAIL_LINES: `${LOGS_STORAGE_PREFIX}tail-lines`,
  SHOW_TIMESTAMPS: `${LOGS_STORAGE_PREFIX}show-timestamps`,
  WRAP_LINES: `${LOGS_STORAGE_PREFIX}wrap-lines`,
  LOCAL_DATES: `${LOGS_STORAGE_PREFIX}local-dates`,
  STRUCTURED_LOGS: `${LOGS_STORAGE_PREFIX}structured-logs`,
  SEVERITY_COLORS: `${LOGS_STORAGE_PREFIX}severity-colors`,
  CLEARED_SINCE_PREFIX: `${LOGS_STORAGE_PREFIX}cleared-since.`,
  GLOBAL_CLEARED_SINCE_PREFIX: `${LOGS_STORAGE_PREFIX}global-cleared-since.`,
  GLOBAL_SELECTED_CONTAINERS: `${LOGS_STORAGE_PREFIX}global-selected-containers`,
  GLOBAL_SELECTION_INITIALIZED: `${LOGS_STORAGE_PREFIX}global-selection-initialized`,
  GLOBAL_MAX_LOG_ENTRIES: `${LOGS_STORAGE_PREFIX}global-max-log-entries`,
  GLOBAL_SHOW_TIMESTAMPS: `${LOGS_STORAGE_PREFIX}global-show-timestamps`,
  GLOBAL_WRAP_LINES: `${LOGS_STORAGE_PREFIX}global-wrap-lines`,
  GLOBAL_LOCAL_DATES: `${LOGS_STORAGE_PREFIX}global-local-dates`,
  GLOBAL_STRUCTURED_LOGS: `${LOGS_STORAGE_PREFIX}global-structured-logs`,
  GLOBAL_SEVERITY_COLORS: `${LOGS_STORAGE_PREFIX}global-severity-colors`,
  GLOBAL_SEARCH_QUERY: `${LOGS_STORAGE_PREFIX}global-search-query`,
  GLOBAL_SEARCH_CASE_SENSITIVE: `${LOGS_STORAGE_PREFIX}global-search-case-sensitive`,
  GLOBAL_SEARCH_WHOLE_WORD: `${LOGS_STORAGE_PREFIX}global-search-whole-word`,
  GLOBAL_SEARCH_REGEX: `${LOGS_STORAGE_PREFIX}global-search-regex`,
  GLOBAL_FILTER_TO_MATCHES_ONLY: `${LOGS_STORAGE_PREFIX}global-filter-to-matches-only`
} as const;

export const LOGS_STORAGE_DEFAULTS = {
  TAIL_LINES: 500 as LogTailOption,
  SHOW_TIMESTAMPS: false,
  WRAP_LINES: true,
  LOCAL_DATES: false,
  STRUCTURED_LOGS: false,
  SEVERITY_COLORS: true
} as const;

export function removeStalePrefixedStorageEntries(prefix: string, existingIds: Iterable<string>): void {
  const validIds = new Set(existingIds);
  const staleKeys: string[] = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(prefix) && !validIds.has(key.slice(prefix.length))) {
      staleKeys.push(key);
    }
  }

  for (const key of staleKeys) {
    localStorage.removeItem(key);
  }
}

export const UI_STORAGE_KEYS = {
  SIDEBAR_COLLAPSED: `${APP_UI_STORAGE_PREFIX}sidebar-collapsed`,
  THEME: `${APP_UI_STORAGE_PREFIX}theme`,
  IS_DEFAULT_THEME: `${APP_UI_STORAGE_PREFIX}default`,

  CONTAINERS_SORT_KEY: `${DOCKER_UI_STORAGE_PREFIX}containers.sort-key`,
  CONTAINERS_SORT_DIRECTION: `${DOCKER_UI_STORAGE_PREFIX}containers.sort-direction`,
  CONTAINERS_RUNNING_ONLY: `${DOCKER_UI_STORAGE_PREFIX}containers.running-only`,
  CONTAINERS_SHOW_K8S: `${DOCKER_UI_STORAGE_PREFIX}containers.show-k8s`,
  CONTAINERS_PINNED: `${DOCKER_UI_STORAGE_PREFIX}containers.pinned`,
  CONTAINERS_PINNED_ONLY: `${DOCKER_UI_STORAGE_PREFIX}containers.pinned-only`,
  CONTAINERS_VISIBLE_COLUMNS: `${DOCKER_UI_STORAGE_PREFIX}containers.visible-columns`,
  CONTAINERS_COLUMN_WIDTHS: `${DOCKER_UI_STORAGE_PREFIX}containers.column-widths`,
  IMAGES_SORT_KEY: `${DOCKER_UI_STORAGE_PREFIX}images.sort-key`,
  IMAGES_SORT_DIRECTION: `${DOCKER_UI_STORAGE_PREFIX}images.sort-direction`,
  IMAGES_USAGE_FILTER: `${DOCKER_UI_STORAGE_PREFIX}images.usage-filter`,
  IMAGES_VISIBLE_COLUMNS: `${DOCKER_UI_STORAGE_PREFIX}images.visible-columns`,
  IMAGES_COLUMN_WIDTHS: `${DOCKER_UI_STORAGE_PREFIX}images.column-widths`,
  VOLUMES_SORT_KEY: `${DOCKER_UI_STORAGE_PREFIX}volumes.sort-key`,
  VOLUMES_SORT_DIRECTION: `${DOCKER_UI_STORAGE_PREFIX}volumes.sort-direction`,
  VOLUMES_USAGE_FILTER: `${DOCKER_UI_STORAGE_PREFIX}volumes.usage-filter`,
  VOLUMES_VISIBLE_COLUMNS: `${DOCKER_UI_STORAGE_PREFIX}volumes.visible-columns`,
  VOLUMES_COLUMN_WIDTHS: `${DOCKER_UI_STORAGE_PREFIX}volumes.column-widths`,
  NETWORKS_SORT_KEY: `${DOCKER_UI_STORAGE_PREFIX}networks.sort-key`,
  NETWORKS_SORT_DIRECTION: `${DOCKER_UI_STORAGE_PREFIX}networks.sort-direction`,
  NETWORKS_USAGE_FILTER: `${DOCKER_UI_STORAGE_PREFIX}networks.usage-filter`,
  NETWORKS_VISIBLE_COLUMNS: `${DOCKER_UI_STORAGE_PREFIX}networks.visible-columns`,
  NETWORKS_COLUMN_WIDTHS: `${DOCKER_UI_STORAGE_PREFIX}networks.column-widths`,

  // Settings keys
  SETTINGS_ENGINE_MODE: `${APP_UI_STORAGE_PREFIX}settings.engine-mode`,
  SETTINGS_START_AT_LOGIN: `${APP_UI_STORAGE_PREFIX}settings.start-at-login`,
  SETTINGS_EXPOSE_TCP: `${APP_UI_STORAGE_PREFIX}settings.expose-tcp`,
  SETTINGS_RESOURCE_SAVER_ENABLED: `${APP_UI_STORAGE_PREFIX}settings.resource-saver-enabled`,
  SETTINGS_RESOURCE_SAVER_TIMEOUT: `${APP_UI_STORAGE_PREFIX}settings.resource-saver-timeout`,
  SETTINGS_WSL_INTEGRATION_ENABLED: `${APP_UI_STORAGE_PREFIX}settings.wsl-integration-enabled`,
  SETTINGS_CONTAINER_QUICK_SWITCHER_ENABLED: `${APP_UI_STORAGE_PREFIX}settings.container-quick-switcher-enabled`,
  SETTINGS_CONTAINER_MAX_PINNED: `${APP_UI_STORAGE_PREFIX}settings.container-max-pinned`,

  // Session storage keys
  CONTAINERS_SEARCH_QUERY: `${DOCKER_UI_STORAGE_PREFIX}containers.search-query`,
  CONTAINER_DETAILS_SIDEBAR_COLLAPSED: `${DOCKER_UI_STORAGE_PREFIX}container-details.sidebar-collapsed`,
  CONTAINERS_SELECTED_TAB_PREFIX: `${DOCKER_UI_STORAGE_PREFIX}containers.selected-tab.`,
  CONTAINERS_FILES_PATH_PREFIX: `${DOCKER_UI_STORAGE_PREFIX}containers.files-path.`,
  CONTAINERS_COLLAPSED_GROUPS: `${DOCKER_UI_STORAGE_PREFIX}containers.collapsed-groups`,
  IMAGES_SEARCH_QUERY: `${DOCKER_UI_STORAGE_PREFIX}images.search-query`,
  IMAGES_SELECTED_TAB_PREFIX: `${DOCKER_UI_STORAGE_PREFIX}images.selected-tab.`,
  VOLUMES_SEARCH_QUERY: `${DOCKER_UI_STORAGE_PREFIX}volumes.search-query`,
  VOLUMES_SELECTED_TAB_PREFIX: `${DOCKER_UI_STORAGE_PREFIX}volumes.selected-tab.`,
  VOLUMES_FILES_PATH_PREFIX: `${DOCKER_UI_STORAGE_PREFIX}volumes.files-path.`,
  NETWORKS_SEARCH_QUERY: `${DOCKER_UI_STORAGE_PREFIX}networks.search-query`,
  NETWORKS_SELECTED_TAB_PREFIX: `${DOCKER_UI_STORAGE_PREFIX}networks.selected-tab.`,
  DOCKER_INIT_STATUS: `${DOCKER_UI_STORAGE_PREFIX}docker-init-status`
} as const;

export const UI_STORAGE_DEFAULTS = {
  SIDEBAR_COLLAPSED: false,
  SETTINGS_ENGINE_MODE: 'auto' as 'auto' | 'embedded' | 'external',
  SETTINGS_START_AT_LOGIN: false,
  SETTINGS_EXPOSE_TCP: true,
  SETTINGS_RESOURCE_SAVER_ENABLED: true,
  SETTINGS_RESOURCE_SAVER_TIMEOUT: 300, // 5 min
  SETTINGS_WSL_INTEGRATION_ENABLED: true,
  SETTINGS_CONTAINER_QUICK_SWITCHER_ENABLED: true,
  SETTINGS_CONTAINER_MAX_PINNED: 10,
  CONTAINERS_RUNNING_ONLY: false,
  CONTAINERS_SHOW_K8S: false,
  CONTAINERS_PINNED_ONLY: false,
  CONTAINERS_SORT_KEY: 'name' as ContainerSortKey,
  CONTAINERS_SORT_DIRECTION: 'asc' as SortDirection,
  IMAGES_SORT_KEY: 'used' as ImageSortKey,
  IMAGES_SORT_DIRECTION: 'desc' as SortDirection,
  IMAGES_USAGE_FILTER: 'all' as ImageUsageFilter,
  VOLUMES_SORT_KEY: 'used' as VolumeSortKey,
  VOLUMES_SORT_DIRECTION: 'desc' as SortDirection,
  VOLUMES_USAGE_FILTER: 'all' as VolumeUsageFilter,
  NETWORKS_SORT_KEY: 'used' as NetworkSortKey,
  NETWORKS_SORT_DIRECTION: 'desc' as SortDirection,
  NETWORKS_USAGE_FILTER: 'all' as NetworkUsageFilter
} as const;
