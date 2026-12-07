import { CommonModule } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { DockerApiService } from '@core/docker-api.service';
import { DockerContainerInfo, DockerStreamEventEnvelope } from '@shared/types/docker-api.types';
import { ConfirmDialogComponent } from '@components/dialog/confirm-dialog';
import { LocalStorageService, SessionStorageService } from '@ng-catbee/storage';
import { MenuComponent } from '@components/menu/menu';
import { PortListComponent } from '@components/port-list/port-list';
import { SearchInputComponent } from '@components/search-input/search-input';
import { TableCheckboxComponent } from '@components/table-checkbox/table-checkbox';
import { TableSortHeaderComponent } from '@components/table-sort-header/table-sort-header';
import {
  formatDockerBytes,
  formatDockerNames,
  formatDockerStatus,
  isKubernetesManagedContainer,
  matchesContainerVisibility,
  parseDockerStatus
} from '@utils/docker-display.utils';
import {
  PinnedContainerRef,
  addPinnedContainers,
  getPrimaryContainerName,
  isContainerPinned,
  normalizePinnedContainers,
  reconcilePinnedContainers,
  removePinnedContainers
} from '@utils/container-pins.utils';
import { SettingsService } from '@features/settings/services/settings.service';
import {
  LOGS_STORAGE_KEYS,
  removeStalePrefixedStorageEntries,
  UI_STORAGE_DEFAULTS,
  UI_STORAGE_KEYS
} from '@utils/storage.utils';
import { SwitchInputComponent } from '@components/switch-input/switch-input';
import { EmptyStateComponent } from '@components/empty-state/empty-state';
import { ErrorBannerComponent } from '@components/error-banner/error-banner';
import { CONTAINER_SORT_KEYS, ContainerSortKey, SORT_DIRECTIONS, SortDirection } from '@shared/types';
import { CatbeeTooltip } from '@components/tooltip/tooltip.directive';
import { CopyButtonComponent } from '@components/copy-button/copy-button';
import {
  ColumnOption,
  TableColumnActionsMenuComponent
} from '@components/table-column-actions-menu/table-column-actions-menu';
import { CatbeeLoader } from '@ng-catbee/loader';
import { TableColumnResizerComponent } from '@components/table-column-resizer/table-column-resizer';
import { HintTooltipComponent } from '@components/hint-tooltip/hint-tooltip';

export type ContainerColumn =
  'name' | 'id' | 'image' | 'ports' | 'state' | 'status' | 'cpu' | 'memory' | 'disk' | 'network' | 'pids';
export type ContainerAction = 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'remove' | 'recreate';

export const DEFAULT_CONTAINER_COLUMN_WIDTHS: Record<ContainerColumn, number | null> = {
  name: null,
  id: 140,
  image: 220,
  ports: 220,
  state: 110,
  status: 180,
  cpu: 100,
  memory: 160,
  disk: 160,
  network: 160,
  pids: 80
};

export const MIN_CONTAINER_COLUMN_WIDTHS: Record<ContainerColumn, number> = {
  name: 130,
  id: 128,
  image: 120,
  ports: 140,
  state: 80,
  status: 110,
  cpu: 70,
  memory: 90,
  disk: 90,
  network: 90,
  pids: 60
};

interface ContainerGroup {
  id: string;
  name: string;
  folder: string | null;
  workingDir: string | null;
  configFiles: string | null;
  containers: DockerContainerInfo[];
}

@Component({
  selector: 'catbee-container-studio-containers-page',
  imports: [
    CommonModule,
    SearchInputComponent,
    ConfirmDialogComponent,
    PortListComponent,
    MenuComponent,
    TableCheckboxComponent,
    TableSortHeaderComponent,
    SwitchInputComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    CatbeeTooltip,
    CopyButtonComponent,
    TableColumnActionsMenuComponent,
    CatbeeLoader,
    TableColumnResizerComponent,
    HintTooltipComponent
  ],
  templateUrl: './containers-list.html',
  styleUrl: './containers-list.scss'
})
export class ContainersPage {
  private static readonly STATS_POLL_MS = 10_000;

  readonly UI_STORAGE_KEYS = UI_STORAGE_KEYS;

  private readonly dockerApi = inject(DockerApiService);
  private readonly router = inject(Router);
  private readonly localStorage = inject(LocalStorageService);
  private readonly sessionStorage = inject(SessionStorageService);
  private readonly settings = inject(SettingsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly maxPinnedContainers = this.settings.containerMaxPinned;
  private isRuntimeSummaryUpdating = false;
  private eventsStreamId: string | null = null;
  private autoRefreshDebounce: ReturnType<typeof setTimeout> | null = null;
  private statsPollTimer: ReturnType<typeof setInterval> | null = null;

  private readonly containerSearchInput = viewChild<SearchInputComponent>('containerSearchInput');

  readonly tooltipDelay = 300;

  readonly containers = signal<DockerContainerInfo[]>([]);
  readonly searchTerm = signal(this.sessionStorage.getWithDefault(UI_STORAGE_KEYS.CONTAINERS_SEARCH_QUERY, ''));
  readonly showRunningOnly = signal(
    this.localStorage.getBooleanWithDefault(
      UI_STORAGE_KEYS.CONTAINERS_RUNNING_ONLY,
      UI_STORAGE_DEFAULTS.CONTAINERS_RUNNING_ONLY
    )
  );
  readonly showK8sManaged = signal(
    this.localStorage.getBooleanWithDefault(
      UI_STORAGE_KEYS.CONTAINERS_SHOW_K8S,
      UI_STORAGE_DEFAULTS.CONTAINERS_SHOW_K8S
    )
  );
  readonly showPinnedOnly = signal(
    this.localStorage.getBooleanWithDefault(
      UI_STORAGE_KEYS.CONTAINERS_PINNED_ONLY,
      UI_STORAGE_DEFAULTS.CONTAINERS_PINNED_ONLY
    )
  );
  readonly sortKey = signal<ContainerSortKey>(
    this.localStorage.getEnumWithDefault<ContainerSortKey>(
      UI_STORAGE_KEYS.CONTAINERS_SORT_KEY,
      UI_STORAGE_DEFAULTS.CONTAINERS_SORT_KEY,
      CONTAINER_SORT_KEYS
    )
  );
  readonly sortDirection = signal<SortDirection>(
    this.localStorage.getEnumWithDefault<SortDirection>(
      UI_STORAGE_KEYS.CONTAINERS_SORT_DIRECTION,
      UI_STORAGE_DEFAULTS.CONTAINERS_SORT_DIRECTION,
      SORT_DIRECTIONS
    )
  );

  readonly isLoading = signal(false);
  readonly isRefreshing = signal(false);
  readonly error = signal<string | null>(null);
  readonly activeBulkAction = signal<ContainerAction | null>(null);

  readonly pendingDeleteContainerId = signal<string | null>(null);
  readonly pendingDeleteSelection = signal(false);
  readonly pendingRecreateContainerId = signal<string | null>(null);
  readonly pendingRecreateGroup = signal<ContainerGroup | null>(null);
  readonly pendingRecreateSelection = signal(false);
  readonly pendingPinContainers = signal<DockerContainerInfo[]>([]);
  private clearSelectionAfterPinConfirm = false;

  readonly pinnedContainers = signal<PinnedContainerRef[]>(
    normalizePinnedContainers(this.localStorage.getJsonWithDefault<unknown>(UI_STORAGE_KEYS.CONTAINERS_PINNED, []))
  );
  readonly pinnedCount = computed(() => this.pinnedContainers().length);
  readonly isPinLimitReached = computed(() => this.pinnedCount() >= this.maxPinnedContainers());
  readonly isPinOverLimit = computed(() => this.pinnedCount() > this.maxPinnedContainers());
  readonly pinOverLimitTooltip = computed(
    () =>
      `Pinned containers exceed the current limit (${this.pinnedCount()}/${this.maxPinnedContainers()}). Unpin extra containers or increase the limit in Settings > General.`
  );
  readonly pinLimitReachedTooltip = computed(
    () =>
      `Pin limit reached (${this.pinnedCount()}/${this.maxPinnedContainers()}). Unpin a container or increase the limit in Settings > General.`
  );
  readonly pinHeaderHintTooltip = computed(() =>
    this.isPinOverLimit() ? this.pinOverLimitTooltip() : this.pinLimitReachedTooltip()
  );

  readonly collapsedGroupIds = signal<Set<string>>(
    new Set<string>(this.sessionStorage.getArrayWithDefault<string>(UI_STORAGE_KEYS.CONTAINERS_COLLAPSED_GROUPS, []))
  );

  readonly selectedContainerIds = signal<Set<string>>(new Set<string>());
  readonly openContainerActionsMenuId = signal<string | null>(null);
  readonly openGroupActionsMenuId = signal<string | null>(null);
  readonly pendingDeleteGroup = signal<ContainerGroup | null>(null);
  readonly showBulkActionsMenu = signal(false);

  readonly runningCount = computed(
    () =>
      this.containers().filter(
        item => (this.showK8sManaged() || !this.isKubernetesManaged(item)) && item.State === 'running'
      ).length
  );
  readonly stoppedCount = computed(
    () =>
      this.containers().filter(
        item => (this.showK8sManaged() || !this.isKubernetesManaged(item)) && item.State !== 'running'
      ).length
  );

  readonly cpuUsageSummary = signal('--');
  readonly memoryUsageSummary = signal('--');
  readonly cpuUsagePercent = signal<number | null>(null);
  readonly memoryUsagePercent = signal<number | null>(null);
  private readonly previousContainerIoStats = new Map<
    string,
    {
      timestamp: number;
      diskReadBytes: number;
      diskWriteBytes: number;
      networkRxBytes: number;
      networkTxBytes: number;
    }
  >();
  readonly containerRuntimeStats = signal<
    Map<
      string,
      {
        cpuPercent: number;
        memoryUsage: number;
        memoryLimit: number;
        diskReadBytesPerSecond: number;
        diskWriteBytesPerSecond: number;
        networkRxBytesPerSecond: number;
        networkTxBytesPerSecond: number;
        pids: number;
      }
    >
  >(new Map());
  readonly activeContainerActions = signal<Map<string, ContainerAction>>(new Map());

  readonly allGroups = computed<ContainerGroup[]>(() => this.groupContainersByCompose(this.containers()));

  readonly visibleContainers = computed(() => {
    const query = this.searchTerm().trim().toLowerCase();
    const visibility = { runningOnly: this.showRunningOnly(), showK8sManaged: this.showK8sManaged() };
    const pinnedOnly = this.showPinnedOnly();
    const pins = this.pinnedContainers();

    return this.containers().filter(container => {
      if (!matchesContainerVisibility(container, visibility)) {
        return false;
      }

      if (pinnedOnly && !isContainerPinned(container, pins)) {
        return false;
      }

      if (!query) {
        return true;
      }

      const name = this.primaryName(container).toLowerCase();
      const id = container.Id;
      const image = container.Image.toLowerCase();

      return name.includes(query) || id.toLowerCase().includes(query) || image.includes(query);
    });
  });

  readonly groupedContainers = computed<ContainerGroup[]>(() =>
    this.groupContainersByCompose(this.sortedContainers(this.visibleContainers()))
  );

  readonly groupColspan = computed(() => {
    const visible = this.visibleColumns();
    let metricsCount = 0;
    if (visible.has('cpu')) metricsCount++;
    if (visible.has('memory')) metricsCount++;
    if (visible.has('disk')) metricsCount++;
    if (visible.has('network')) metricsCount++;
    if (visible.has('pids')) metricsCount++;
    return visible.size + 1 - metricsCount;
  });

  readonly groupRuntimeStats = computed(() => {
    const statsMap = this.containerRuntimeStats();
    const result = new Map<
      string,
      {
        cpuPercent: number;
        memoryUsage: number;
        memoryLimit: number;
        diskReadBytesPerSecond: number;
        diskWriteBytesPerSecond: number;
        networkRxBytesPerSecond: number;
        networkTxBytesPerSecond: number;
      }
    >();

    for (const group of this.groupedContainers()) {
      let hasStats = false;
      let cpuPercent = 0;
      let memoryUsage = 0;
      let memoryLimit = 0;
      let diskReadBytesPerSecond = 0;
      let diskWriteBytesPerSecond = 0;
      let networkRxBytesPerSecond = 0;
      let networkTxBytesPerSecond = 0;

      for (const container of group.containers) {
        const stats = statsMap.get(container.Id);
        if (stats) {
          hasStats = true;
          cpuPercent += stats.cpuPercent;
          memoryUsage += stats.memoryUsage;
          if (stats.memoryLimit > memoryLimit) {
            memoryLimit = stats.memoryLimit;
          }
          diskReadBytesPerSecond += stats.diskReadBytesPerSecond;
          diskWriteBytesPerSecond += stats.diskWriteBytesPerSecond;
          networkRxBytesPerSecond += stats.networkRxBytesPerSecond;
          networkTxBytesPerSecond += stats.networkTxBytesPerSecond;
        }
      }

      if (hasStats) {
        result.set(group.id, {
          cpuPercent,
          memoryUsage,
          memoryLimit,
          diskReadBytesPerSecond,
          diskWriteBytesPerSecond,
          networkRxBytesPerSecond,
          networkTxBytesPerSecond
        });
      }
    }

    return result;
  });

  readonly selectedContainers = computed(() => {
    const ids = this.selectedContainerIds();
    if (ids.size === 0) {
      return [];
    }

    return this.containers().filter(container => ids.has(container.Id));
  });

  readonly selectedRunningCount = computed(
    () => this.selectedContainers().filter(container => container.State === 'running').length
  );

  readonly selectedPausedCount = computed(
    () => this.selectedContainers().filter(container => container.State === 'paused').length
  );

  readonly selectedStoppedCount = computed(
    () =>
      this.selectedContainers().filter(container => container.State !== 'running' && container.State !== 'paused')
        .length
  );

  readonly isSelectionPartiallyPaused = computed(
    () => this.selectedPausedCount() > 0 && this.selectedRunningCount() > 0
  );

  readonly selectedUnpinnedContainers = computed(() =>
    this.selectedContainers().filter(container => !this.isPinned(container))
  );

  readonly selectedPinnedCount = computed(
    () => this.selectedContainers().filter(container => this.isPinned(container)).length
  );

  readonly canPinSelected = computed(() => {
    const unpinnedCount = this.selectedUnpinnedContainers().length;
    return unpinnedCount > 0 && this.pinnedCount() + unpinnedCount <= this.maxPinnedContainers();
  });

  readonly pinSelectedTooltip = computed(() => {
    const unpinnedCount = this.selectedUnpinnedContainers().length;
    const limit = this.maxPinnedContainers();
    if (unpinnedCount === 0) {
      return 'Selected containers are already pinned';
    }
    if (this.pinnedCount() + unpinnedCount > limit) {
      return `Pin limit is ${limit} (${this.pinnedCount()}/${limit} used). You can increase it in Settings > General.`;
    }
    return '';
  });

  readonly allVisibleSelected = computed(() => {
    const visible = this.visibleContainers();
    if (visible.length === 0) {
      return false;
    }

    const selected = this.selectedContainerIds();
    return visible.every(container => selected.has(container.Id));
  });

  readonly partiallyVisibleSelected = computed(() => {
    const visible = this.visibleContainers();
    if (visible.length === 0) {
      return false;
    }

    const selected = this.selectedContainerIds();
    const selectedCount = visible.filter(container => selected.has(container.Id)).length;
    return selectedCount > 0 && selectedCount < visible.length;
  });

  readonly pendingDeleteContainer = computed(() => {
    const pendingId = this.pendingDeleteContainerId();
    if (!pendingId) {
      return null;
    }

    return this.containers().find(container => container.Id === pendingId) ?? null;
  });

  readonly pendingRecreateContainer = computed(() => {
    const pendingId = this.pendingRecreateContainerId();
    if (!pendingId) {
      return null;
    }

    return this.containers().find(container => container.Id === pendingId) ?? null;
  });

  readonly columnOptions: ColumnOption<ContainerColumn>[] = [
    { key: 'id', label: 'ID' },
    { key: 'image', label: 'Image' },
    { key: 'ports', label: 'Ports' },
    { key: 'state', label: 'State' },
    { key: 'status', label: 'Status' },
    { key: 'cpu', label: 'CPU' },
    { key: 'memory', label: 'Memory' },
    { key: 'disk', label: 'Disk R/W' },
    { key: 'network', label: 'Network I/O' },
    { key: 'pids', label: 'PIDs' }
  ];

  readonly defaultVisibleColumns: ContainerColumn[] = ['name', 'id', 'image', 'ports', 'state', 'cpu', 'memory'];

  readonly visibleColumns = signal<Set<ContainerColumn>>(
    new Set([
      'name',
      ...this.localStorage.getArrayWithDefault<ContainerColumn>(
        UI_STORAGE_KEYS.CONTAINERS_VISIBLE_COLUMNS,
        this.defaultVisibleColumns
      )
    ])
  );

  readonly defaultColumnWidths = DEFAULT_CONTAINER_COLUMN_WIDTHS;
  readonly minColumnWidths = MIN_CONTAINER_COLUMN_WIDTHS;

  private getInitialColumnWidths(): Record<ContainerColumn, number | null> {
    const saved = this.localStorage.getJsonWithDefault<Partial<Record<ContainerColumn, number | null>>>(
      UI_STORAGE_KEYS.CONTAINERS_COLUMN_WIDTHS,
      {}
    );
    if (saved.name === 240) {
      saved.name = null;
    }
    return {
      ...DEFAULT_CONTAINER_COLUMN_WIDTHS,
      ...saved
    };
  }

  readonly columnWidths = signal<Record<ContainerColumn, number | null>>(this.getInitialColumnWidths());

  readonly tableMinWidth = computed(() => {
    let total = 48 + 32 + 135;
    const nameWidth = this.columnWidths().name ?? 180;
    total += nameWidth;

    const visible = this.visibleColumns();
    const widths = this.columnWidths();

    for (const col of visible) {
      if (col === 'name') {
        continue;
      }
      const w = widths[col] ?? DEFAULT_CONTAINER_COLUMN_WIDTHS[col] ?? MIN_CONTAINER_COLUMN_WIDTHS[col];
      total += w;
    }

    return total;
  });

  onColumnResize(column: ContainerColumn, width: number): void {
    this.columnWidths.update(widths => {
      const next = { ...widths, [column]: width };
      if (column !== 'name' && widths.name === null) {
        const nameTh = document.querySelector('table.catbee-table th.col-name') as HTMLElement | null;
        if (nameTh) {
          const currentWidth = Math.round(nameTh.getBoundingClientRect().width);
          if (currentWidth > 0) {
            next.name = currentWidth;
          }
        }
      }
      return next;
    });
  }

  onColumnResizeEnd(column: ContainerColumn, width: number): void {
    this.onColumnResize(column, width);
    this.localStorage.setJson(UI_STORAGE_KEYS.CONTAINERS_COLUMN_WIDTHS, this.columnWidths());
  }

  resetColumnWidth(column: ContainerColumn): void {
    const defaultWidth = DEFAULT_CONTAINER_COLUMN_WIDTHS[column];
    this.columnWidths.update(widths => ({
      ...widths,
      [column]: defaultWidth
    }));
    this.localStorage.setJson(UI_STORAGE_KEYS.CONTAINERS_COLUMN_WIDTHS, this.columnWidths());
  }

  resetAllColumnWidths(): void {
    this.columnWidths.set({ ...DEFAULT_CONTAINER_COLUMN_WIDTHS });
    this.localStorage.delete(UI_STORAGE_KEYS.CONTAINERS_COLUMN_WIDTHS);
  }

  constructor() {
    void this.loadContainers(true);
    void this.startEventStream();

    const unsubscribe = this.dockerApi.onStreamEvent(event => this.onDockerEvent(event));

    effect(() => {
      this.showK8sManaged();
      const containers = this.containers();
      if (containers.length > 0) {
        void this.updateRuntimeSummaries(containers);
      }
    });

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void this.loadContainers();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    this.statsPollTimer = setInterval(() => {
      if (document.hidden) {
        return;
      }
      void this.loadContainers();
    }, ContainersPage.STATS_POLL_MS);

    this.destroyRef.onDestroy(() => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (this.autoRefreshDebounce) {
        clearTimeout(this.autoRefreshDebounce);
      }
      if (this.statsPollTimer) {
        clearInterval(this.statsPollTimer);
        this.statsPollTimer = null;
      }
      if (this.eventsStreamId) {
        void this.dockerApi.stopStream(this.eventsStreamId);
      }
    });
  }

  private async startEventStream(): Promise<void> {
    try {
      const result = await this.dockerApi.startEventsStream();
      this.eventsStreamId = result.streamId;
    } catch {
      // Docker events unavailable; auto-refresh won't work but the page still functions.
    }
  }

  private onDockerEvent(event: DockerStreamEventEnvelope): void {
    if (event.kind !== 'events' || event.type !== 'data') {
      return;
    }

    const data = event.data as Record<string, unknown> | null | undefined;
    if (!data || data['Type'] !== 'container') {
      return;
    }

    const action = String(data['Action'] ?? '');
    const triggers = ['start', 'stop', 'die', 'pause', 'unpause', 'create', 'destroy', 'rename', 'kill'];
    if (!triggers.includes(action)) {
      return;
    }

    if (this.autoRefreshDebounce) {
      clearTimeout(this.autoRefreshDebounce);
    }

    this.autoRefreshDebounce = setTimeout(() => {
      void this.loadContainers();
    }, 400);
  }

  async loadContainers(firstLoad = false): Promise<void> {
    this.error.set(null);

    if (firstLoad) {
      this.isLoading.set(true);
    } else {
      this.isRefreshing.set(true);
    }

    try {
      const containers = await this.dockerApi.listContainers();
      const reconciledPins = reconcilePinnedContainers(containers, this.pinnedContainers());
      if (reconciledPins.changed) {
        this.setPinnedContainers(reconciledPins.pins);
      }
      this.containers.set(containers);
      const containerIds = containers.map(container => container.Id);
      removeStalePrefixedStorageEntries(UI_STORAGE_KEYS.CONTAINERS_SELECTED_TAB_PREFIX, containerIds);
      removeStalePrefixedStorageEntries(UI_STORAGE_KEYS.CONTAINERS_FILES_PATH_PREFIX, containerIds);
      removeStalePrefixedStorageEntries(LOGS_STORAGE_KEYS.CLEARED_SINCE_PREFIX, containerIds);
      removeStalePrefixedStorageEntries(LOGS_STORAGE_KEYS.GLOBAL_CLEARED_SINCE_PREFIX, containerIds);
      this.syncCollapsedGroups(this.groupContainersByCompose(containers));
      this.syncSelectedContainers(containers);
      this.updateRuntimeSummaries(containers);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Failed to load containers.');
      this.resetRuntimeSummaries();
    } finally {
      this.isLoading.set(false);
      this.isRefreshing.set(false);
    }
  }

  setSearchTerm(value: string): void {
    this.searchTerm.set(value);
    this.sessionStorage.set(UI_STORAGE_KEYS.CONTAINERS_SEARCH_QUERY, value ?? '');
  }

  toggleRunningOnly(): void {
    this.showRunningOnly.update(value => {
      const next = !value;
      this.localStorage.set(UI_STORAGE_KEYS.CONTAINERS_RUNNING_ONLY, next ? 'true' : 'false');
      return next;
    });
  }

  toggleK8sManaged(): void {
    this.showK8sManaged.update(value => {
      const next = !value;
      this.localStorage.set(UI_STORAGE_KEYS.CONTAINERS_SHOW_K8S, next ? 'true' : 'false');
      return next;
    });
  }

  isKubernetesManaged(container: DockerContainerInfo): boolean {
    return isKubernetesManagedContainer(container);
  }

  toggleSort(key: ContainerSortKey): void {
    if (this.sortKey() === key) {
      this.sortDirection.update(direction => {
        const nextDirection: SortDirection = direction === 'asc' ? 'desc' : 'asc';
        this.localStorage.set(UI_STORAGE_KEYS.CONTAINERS_SORT_DIRECTION, nextDirection);
        return nextDirection;
      });
      return;
    }

    const nextDirection: SortDirection = 'asc';
    this.sortKey.set(key);
    this.sortDirection.set(nextDirection);
    this.localStorage.set(UI_STORAGE_KEYS.CONTAINERS_SORT_KEY, key);
    this.localStorage.set(UI_STORAGE_KEYS.CONTAINERS_SORT_DIRECTION, nextDirection);
  }

  isSortActive(key: ContainerSortKey): boolean {
    return this.sortKey() === key;
  }

  sortIndicator(key: ContainerSortKey): string {
    if (this.sortKey() !== key) {
      return 'unfold_more';
    }

    return this.sortDirection() === 'asc' ? 'north' : 'south';
  }

  openHealth(id: string): void {
    void this.router.navigate(['/containers', id], {
      queryParams: { tab: 'diagnostics' },
      state: { returnTo: this.router.url, containerSearchQuery: this.searchTerm() }
    });
  }

  openContainer(containerId: string): void {
    void this.router.navigate(['/containers', containerId], {
      state: { returnTo: this.router.url, containerSearchQuery: this.searchTerm() }
    });
  }

  toggleGroupCollapse(groupId: string): void {
    this.collapsedGroupIds.update(current => {
      const next = new Set(current);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }

      this.sessionStorage.setArray(UI_STORAGE_KEYS.CONTAINERS_COLLAPSED_GROUPS, [...next]);
      return next;
    });
  }

  isGroupCollapsed(groupId: string): boolean {
    return this.collapsedGroupIds().has(groupId);
  }

  toggleGroupSelection(group: ContainerGroup): void {
    const ids = group.containers.map(container => container.Id);
    const current = this.selectedContainerIds();
    const allSelected = ids.length > 0 && ids.every(id => current.has(id));

    this.selectedContainerIds.update(existing => {
      const next = new Set(existing);
      for (const id of ids) {
        if (allSelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }

      return next;
    });
  }

  isGroupSelected(group: ContainerGroup): boolean {
    if (group.containers.length === 0) {
      return false;
    }

    const selected = this.selectedContainerIds();
    return group.containers.every(container => selected.has(container.Id));
  }

  isGroupPartiallySelected(group: ContainerGroup): boolean {
    const selected = this.selectedContainerIds();
    const selectedCount = group.containers.filter(container => selected.has(container.Id)).length;
    return selectedCount > 0 && selectedCount < group.containers.length;
  }

  private lastSelectedContainerId: string | null = null;

  private getVisibleOrderedContainers(): DockerContainerInfo[] {
    const list: DockerContainerInfo[] = [];
    for (const group of this.groupedContainers()) {
      if (!this.isGroupCollapsed(group.id)) {
        list.push(...group.containers);
      }
    }
    return list;
  }

  toggleContainerSelection(containerId: string, shiftKey = false): void {
    if (shiftKey && this.lastSelectedContainerId) {
      const ordered = this.getVisibleOrderedContainers();
      const prevIndex = ordered.findIndex(c => c.Id === this.lastSelectedContainerId);
      const currIndex = ordered.findIndex(c => c.Id === containerId);

      if (prevIndex !== -1 && currIndex !== -1) {
        const start = Math.min(prevIndex, currIndex);
        const end = Math.max(prevIndex, currIndex);
        const range = ordered.slice(start, end + 1);

        this.selectedContainerIds.update(current => {
          const next = new Set(current);
          for (const item of range) {
            next.add(item.Id);
          }
          return next;
        });
        this.lastSelectedContainerId = containerId;
        return;
      }
    }

    this.selectedContainerIds.update(current => {
      const next = new Set(current);
      if (next.has(containerId)) {
        next.delete(containerId);
      } else {
        next.add(containerId);
      }

      return next;
    });
    this.lastSelectedContainerId = containerId;
  }

  isContainerSelected(containerId: string): boolean {
    return this.selectedContainerIds().has(containerId);
  }

  toggleSelectAllVisible(): void {
    this.lastSelectedContainerId = null;
    const visibleIds = this.visibleContainers().map(container => container.Id);
    if (visibleIds.length === 0) {
      return;
    }

    const allSelected = this.allVisibleSelected();
    this.selectedContainerIds.update(current => {
      const next = new Set(current);
      for (const id of visibleIds) {
        if (allSelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }

      return next;
    });
  }

  toggleContainerActionsMenu(event: MouseEvent, containerId: string): void {
    event.stopPropagation();
    this.openContainerActionsMenuId.update(current => (current === containerId ? null : containerId));
  }

  closeContainerActionsMenu(): void {
    this.openContainerActionsMenuId.set(null);
  }

  toggleGroupActionsMenu(event: MouseEvent, groupId: string): void {
    event.stopPropagation();
    this.openGroupActionsMenuId.update(current => (current === groupId ? null : groupId));
  }

  closeGroupActionsMenu(): void {
    this.openGroupActionsMenuId.set(null);
  }

  toggleBulkActionsMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.showBulkActionsMenu.update(value => !value);
  }

  closeBulkActionsMenu(): void {
    this.showBulkActionsMenu.set(false);
  }

  clearSelection(): void {
    this.selectedContainerIds.set(new Set());
    this.lastSelectedContainerId = null;
  }

  async startContainer(containerId: string): Promise<void> {
    await this.runContainerAction(containerId, 'start', async () => {
      await this.dockerApi.startContainer(containerId);
      await this.loadContainers();
    });
  }

  async stopContainer(containerId: string): Promise<void> {
    await this.runContainerAction(containerId, 'stop', async () => {
      await this.dockerApi.stopContainer(containerId);
      await this.loadContainers();
    });
  }

  async restartContainer(containerId: string): Promise<void> {
    await this.runContainerAction(containerId, 'restart', async () => {
      await this.dockerApi.restartContainer(containerId);
      await this.loadContainers();
    });
  }

  async pauseContainer(containerId: string): Promise<void> {
    await this.runContainerAction(containerId, 'pause', async () => {
      await this.dockerApi.pauseContainer(containerId);
      await this.loadContainers();
    });
  }

  async unpauseContainer(containerId: string): Promise<void> {
    await this.runContainerAction(containerId, 'unpause', async () => {
      await this.dockerApi.unpauseContainer(containerId);
      await this.loadContainers();
    });
  }

  requestDeleteContainer(containerId: string): void {
    this.pendingDeleteContainerId.set(containerId);
  }

  cancelDeleteContainer(): void {
    this.pendingDeleteContainerId.set(null);
  }

  confirmDeleteContainer(): void {
    const pending = this.pendingDeleteContainer();
    if (!pending) {
      return;
    }

    void this.removeContainer(pending.Id);
  }

  async removeContainer(containerId: string): Promise<void> {
    this.pendingDeleteContainerId.set(null);
    await this.runContainerAction(containerId, 'remove', async () => {
      await this.dockerApi.removeContainer(containerId, true);
      await this.loadContainers();
    });
  }

  requestRecreateContainer(containerId: string): void {
    this.pendingRecreateContainerId.set(containerId);
  }

  cancelRecreateContainer(): void {
    this.pendingRecreateContainerId.set(null);
  }

  confirmRecreateContainer(): void {
    const pending = this.pendingRecreateContainer();
    if (!pending) {
      return;
    }

    void this.recreateContainer(pending.Id);
  }

  async recreateContainer(containerId: string): Promise<void> {
    this.pendingRecreateContainerId.set(null);
    await this.runContainerAction(containerId, 'recreate', async () => {
      await this.dockerApi.recreateContainer(containerId);
      await this.loadContainers();
    });
  }

  requestDeleteSelected(): void {
    if (this.selectedContainers().length === 0) {
      return;
    }

    this.pendingDeleteSelection.set(true);
  }

  cancelDeleteSelected(): void {
    this.pendingDeleteSelection.set(false);
  }

  async removeSelectedContainers(): Promise<void> {
    this.pendingDeleteSelection.set(false);
    await this.runBulkAction(
      'remove',
      async container => {
        await this.dockerApi.removeContainer(container.Id, true);
      },
      () => true
    );
  }

  async startSelectedContainers(): Promise<void> {
    await this.runBulkAction(
      'start',
      async container => {
        await this.dockerApi.startContainer(container.Id);
      },
      container => container.State !== 'running' && container.State !== 'paused'
    );
  }

  async stopSelectedContainers(): Promise<void> {
    await this.runBulkAction(
      'stop',
      async container => {
        await this.dockerApi.stopContainer(container.Id);
      },
      container => container.State === 'running' || container.State === 'paused'
    );
  }

  async restartSelectedContainers(): Promise<void> {
    await this.runBulkAction(
      'restart',
      async container => {
        await this.dockerApi.restartContainer(container.Id);
      },
      () => true
    );
  }

  requestRecreateSelected(): void {
    if (this.selectedContainers().length === 0) {
      return;
    }

    this.pendingRecreateSelection.set(true);
  }

  cancelRecreateSelected(): void {
    this.pendingRecreateSelection.set(false);
  }

  async confirmRecreateSelected(): Promise<void> {
    this.pendingRecreateSelection.set(false);
    await this.recreateSelectedContainers();
  }

  async recreateSelectedContainers(): Promise<void> {
    await this.runBulkAction(
      'recreate',
      async container => {
        await this.dockerApi.recreateContainer(container.Id);
      },
      () => true
    );
  }

  async pauseSelectedContainers(): Promise<void> {
    await this.runBulkAction(
      'pause',
      async container => {
        await this.dockerApi.pauseContainer(container.Id);
      },
      container => container.State === 'running'
    );
  }

  async unpauseSelectedContainers(): Promise<void> {
    await this.runBulkAction(
      'unpause',
      async container => {
        await this.dockerApi.unpauseContainer(container.Id);
      },
      container => container.State === 'paused'
    );
  }

  formatNames(names: string[]): string {
    return formatDockerNames(names);
  }

  primaryName(container: DockerContainerInfo): string {
    return getPrimaryContainerName(container);
  }

  getComposeProject(container: DockerContainerInfo): string | null {
    const project = container.Labels?.['com.docker.compose.project']?.trim();
    return project || null;
  }

  isPinned(container: DockerContainerInfo): boolean {
    return isContainerPinned(container, this.pinnedContainers());
  }

  canPinContainer(container: DockerContainerInfo): boolean {
    return !this.isPinned(container) && !this.isPinLimitReached();
  }

  pinTooltip(container: DockerContainerInfo): string {
    if (this.isPinned(container)) {
      return 'Unpin';
    }
    if (this.isPinLimitReached()) {
      return this.pinLimitReachedTooltip();
    }
    return 'Pin';
  }

  togglePinContainer(container: DockerContainerInfo): void {
    if (this.isPinned(container)) {
      this.setPinnedContainers(removePinnedContainers([container], this.pinnedContainers()));
      return;
    }
    if (this.isPinLimitReached()) {
      return;
    }
    if (this.getComposeProject(container)) {
      this.clearSelectionAfterPinConfirm = false;
      this.pendingPinContainers.set([container]);
      return;
    }
    this.setPinnedContainers(addPinnedContainers([container], this.pinnedContainers(), this.maxPinnedContainers()));
  }

  pinSelectedContainers(): void {
    const targets = this.selectedUnpinnedContainers();
    if (targets.length === 0 || this.pinnedCount() + targets.length > this.maxPinnedContainers()) {
      return;
    }
    if (targets.some(container => this.getComposeProject(container) !== null)) {
      this.clearSelectionAfterPinConfirm = true;
      this.pendingPinContainers.set(targets);
      return;
    }
    this.setPinnedContainers(addPinnedContainers(targets, this.pinnedContainers(), this.maxPinnedContainers()));
    this.clearSelection();
  }

  unpinSelectedContainers(): void {
    const targets = this.selectedContainers().filter(container => this.isPinned(container));
    if (targets.length === 0) {
      return;
    }
    this.setPinnedContainers(removePinnedContainers(targets, this.pinnedContainers()));
    this.clearSelection();
  }

  unpinAllContainers(): void {
    this.setPinnedContainers([]);
  }

  cancelPinContainers(): void {
    this.clearSelectionAfterPinConfirm = false;
    this.pendingPinContainers.set([]);
  }

  confirmPinContainers(): void {
    const targets = this.pendingPinContainers();
    const shouldClearSelection = this.clearSelectionAfterPinConfirm;
    this.clearSelectionAfterPinConfirm = false;
    this.pendingPinContainers.set([]);
    if (targets.length === 0) {
      return;
    }
    this.setPinnedContainers(addPinnedContainers(targets, this.pinnedContainers(), this.maxPinnedContainers()));
    if (shouldClearSelection) {
      this.clearSelection();
    }
  }

  pendingPinTitle(): string {
    const targets = this.pendingPinContainers();
    return targets.length > 1 ? 'Pin Compose Containers' : 'Pin Compose Container';
  }

  pendingPinMessage(): string {
    const targets = this.pendingPinContainers();
    if (targets.length === 1) {
      return `Pin "${this.primaryName(targets[0])}" and move it to the Pinned section?`;
    }
    return `Pin ${targets.length} selected containers and move compose containers to the Pinned section?`;
  }

  pendingPinNote(): string {
    const targets = this.pendingPinContainers();
    const projects = Array.from(
      new Set(targets.map(c => this.getComposeProject(c)).filter((project): project is string => Boolean(project)))
    );
    if (targets.length === 1 && projects.length === 1) {
      return `This container will be removed from the "${projects[0]}" Compose group and moved to the Pinned section while pinned.`;
    }
    return `Compose containers from ${projects.map(p => `"${p}"`).join(', ')} will be removed from their Compose groups and moved to the Pinned section while pinned.`;
  }

  private setPinnedContainers(pins: PinnedContainerRef[]): void {
    const normalized = normalizePinnedContainers(pins);
    this.pinnedContainers.set(normalized);
    this.localStorage.setJson(UI_STORAGE_KEYS.CONTAINERS_PINNED, normalized);
  }

  trackByContainerId(_: number, container: DockerContainerInfo): string {
    return container.Id;
  }

  pendingContainerDeleteMessage(): string {
    const pending = this.pendingDeleteContainer();
    if (!pending) {
      return 'Are you sure you want to permanently delete this container?';
    }

    return `Are you sure you want to delete container "${formatDockerNames(pending.Names)}"?`;
  }

  pendingSelectionDeleteMessage(): string {
    return `Are you sure you want to delete ${this.selectedContainers().length} selected containers?`;
  }

  pendingGroupDeleteMessage(): string {
    const group = this.pendingDeleteGroup();
    if (!group) {
      return 'Are you sure you want to delete all containers in this group?';
    }
    return `Are you sure you want to delete all ${group.containers.length} containers in group "${group.name}"?`;
  }

  pendingContainerRecreateMessage(): string {
    const pending = this.pendingRecreateContainer();
    if (!pending) {
      return 'Force recreate this container?';
    }

    const name = formatDockerNames(pending.Names);
    const isCompose = Boolean(pending.Labels?.['com.docker.compose.service']);
    if (isCompose) {
      return `Force recreate compose service container "${name}"?`;
    }
    return `Force recreate container "${name}"?`;
  }

  pendingContainerRecreateNote(): string {
    const pending = this.pendingRecreateContainer();
    if (!pending) {
      return 'This will stop, remove, and recreate the container instance.';
    }

    const isCompose = Boolean(pending.Labels?.['com.docker.compose.service']);
    if (isCompose) {
      return 'This will rebuild and recreate the container instance using Docker Compose.';
    }
    return 'This will stop, remove, and recreate the container with the same configuration.';
  }

  pendingGroupRecreateMessage(): string {
    const group = this.pendingRecreateGroup();
    if (!group) {
      return 'Force recreate all containers in this group?';
    }
    if (group.id === 'pinned') {
      return `Force recreate all ${group.containers.length} pinned containers?`;
    }
    if (group.id === 'standalone') {
      return `Force recreate all ${group.containers.length} standalone containers?`;
    }
    return `Force recreate all ${group.containers.length} containers in compose group "${group.name}"?`;
  }

  pendingGroupRecreateNote(): string {
    const group = this.pendingRecreateGroup();
    if (!group) {
      return 'This will stop, remove, and recreate each container.';
    }
    if (group.id === 'pinned' || group.id === 'standalone') {
      return 'This will stop, remove, and recreate each container instance.';
    }
    return 'This will stop, remove, and recreate all containers in this group using Docker Compose.';
  }

  pendingSelectionRecreateMessage(): string {
    return `Force recreate all ${this.selectedContainers().length} selected containers?`;
  }

  isGroupActionActive(group: ContainerGroup): boolean {
    const active = this.activeContainerActions();
    return group.containers.some(c => active.has(c.Id));
  }

  canStartGroup(group: ContainerGroup): boolean {
    if (this.isGroupActionActive(group) || this.activeBulkAction() !== null) {
      return false;
    }
    return group.containers.some(c => c.State !== 'running' && c.State !== 'paused');
  }

  canStopGroup(group: ContainerGroup): boolean {
    if (this.isGroupActionActive(group) || this.activeBulkAction() !== null) {
      return false;
    }
    return group.containers.some(c => c.State === 'running' || c.State === 'paused');
  }

  canRestartOrDeleteGroup(group: ContainerGroup): boolean {
    if (this.isGroupActionActive(group) || this.activeBulkAction() !== null) {
      return false;
    }
    return group.containers.length > 0;
  }

  canRestartGroup(group: ContainerGroup): boolean {
    return this.canRestartOrDeleteGroup(group);
  }

  canPauseGroup(group: ContainerGroup): boolean {
    if (this.isGroupActionActive(group) || this.activeBulkAction() !== null) {
      return false;
    }
    return group.containers.some(c => c.State === 'running');
  }

  canUnpauseGroup(group: ContainerGroup): boolean {
    if (this.isGroupActionActive(group) || this.activeBulkAction() !== null) {
      return false;
    }
    return group.containers.some(c => c.State === 'paused');
  }

  isGroupStarted(group: ContainerGroup): boolean {
    return group.containers.some(c => c.State === 'running' || c.State === 'paused');
  }

  isGroupPartiallyStarted(group: ContainerGroup): boolean {
    const hasStarted = group.containers.some(c => c.State === 'running' || c.State === 'paused');
    const hasStopped = group.containers.some(c => c.State !== 'running' && c.State !== 'paused');
    return hasStarted && hasStopped;
  }

  isGroupPartiallyPaused(group: ContainerGroup): boolean {
    const hasRunning = group.containers.some(c => c.State === 'running');
    const hasPaused = group.containers.some(c => c.State === 'paused');
    return hasRunning && hasPaused;
  }

  canDeleteGroup(group: ContainerGroup): boolean {
    return this.canRestartOrDeleteGroup(group);
  }

  async startGroup(group: ContainerGroup): Promise<void> {
    await this.runGroupAction(
      group,
      'start',
      async container => {
        await this.dockerApi.startContainer(container.Id);
      },
      container => container.State !== 'running' && container.State !== 'paused'
    );
  }

  async stopGroup(group: ContainerGroup): Promise<void> {
    await this.runGroupAction(
      group,
      'stop',
      async container => {
        await this.dockerApi.stopContainer(container.Id);
      },
      container => container.State === 'running' || container.State === 'paused'
    );
  }

  async restartGroup(group: ContainerGroup): Promise<void> {
    await this.runGroupAction(
      group,
      'restart',
      async container => {
        await this.dockerApi.restartContainer(container.Id);
      },
      () => true
    );
  }

  async pauseGroup(group: ContainerGroup): Promise<void> {
    await this.runGroupAction(
      group,
      'pause',
      async container => {
        await this.dockerApi.pauseContainer(container.Id);
      },
      container => container.State === 'running'
    );
  }

  async unpauseGroup(group: ContainerGroup): Promise<void> {
    await this.runGroupAction(
      group,
      'unpause',
      async container => {
        await this.dockerApi.unpauseContainer(container.Id);
      },
      container => container.State === 'paused'
    );
  }

  requestDeleteGroup(group: ContainerGroup): void {
    this.pendingDeleteGroup.set(group);
  }

  cancelDeleteGroup(): void {
    this.pendingDeleteGroup.set(null);
  }

  async confirmDeleteGroup(): Promise<void> {
    const group = this.pendingDeleteGroup();
    if (!group) {
      return;
    }
    this.pendingDeleteGroup.set(null);
    await this.runGroupAction(
      group,
      'remove',
      async container => {
        await this.dockerApi.removeContainer(container.Id, true);
      },
      () => true
    );
  }

  requestRecreateGroup(group: ContainerGroup): void {
    this.pendingRecreateGroup.set(group);
  }

  cancelRecreateGroup(): void {
    this.pendingRecreateGroup.set(null);
  }

  async confirmRecreateGroup(): Promise<void> {
    const group = this.pendingRecreateGroup();
    if (!group) {
      return;
    }
    this.pendingRecreateGroup.set(null);

    for (const container of group.containers) {
      this.setContainerAction(container.Id, 'recreate');
    }

    this.error.set(null);
    try {
      if (group.id !== 'standalone' && group.workingDir) {
        const services = Array.from(
          new Set(
            group.containers
              .map(c => c.Labels?.['com.docker.compose.service'])
              .filter((s): s is string => Boolean(s && s.trim()))
          )
        );

        const config = {
          workingDir: group.workingDir,
          configFiles: group.configFiles
            ? group.configFiles
                .split(',')
                .map(s => s.trim())
                .filter(Boolean)
            : undefined,
          projectName: group.id,
          services: services.length > 0 ? services : undefined
        };
        await this.dockerApi.recreateComposeGroup(config);
      } else {
        const failedContainers: string[] = [];
        await Promise.all(
          group.containers.map(async container => {
            try {
              await this.dockerApi.recreateContainer(container.Id);
            } catch {
              failedContainers.push(this.primaryName(container));
            }
          })
        );
        if (failedContainers.length > 0) {
          this.error.set(`Failed to recreate containers in group "${group.name}": ${failedContainers.join(', ')}`);
        }
      }
      await this.loadContainers();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Force recreate failed.');
    } finally {
      for (const container of group.containers) {
        this.clearContainerAction(container.Id);
      }
    }
  }

  openImageDetails(imageRef: string): void {
    if (!imageRef) {
      return;
    }
    void this.router.navigate(['/images', imageRef], { state: { returnTo: this.router.url } });
  }

  private async runContainerAction(
    containerId: string,
    actionName: ContainerAction,
    action: () => Promise<void>
  ): Promise<void> {
    this.setContainerAction(containerId, actionName);
    this.error.set(null);

    try {
      await action();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Container action failed.');
    } finally {
      this.clearContainerAction(containerId);
    }
  }

  private async runBulkAction(
    actionName: ContainerAction,
    action: (container: DockerContainerInfo) => Promise<void>,
    predicate: (container: DockerContainerInfo) => boolean
  ): Promise<void> {
    this.error.set(null);
    this.activeBulkAction.set(actionName);

    try {
      const targets = this.selectedContainers().filter(predicate);
      const failedContainers: string[] = [];

      for (const container of targets) {
        this.setContainerAction(container.Id, actionName);
      }

      await Promise.all(
        targets.map(async container => {
          try {
            await action(container);
          } catch {
            failedContainers.push(this.primaryName(container));
          } finally {
            this.clearContainerAction(container.Id);
          }
        })
      );

      await this.loadContainers();

      if (failedContainers.length > 0) {
        this.error.set(
          `Failed to ${actionName} ${
            failedContainers.length === 1 ? 'container' : 'containers'
          }: ${failedContainers.join(', ')}`
        );
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Bulk action failed.');
    } finally {
      this.clearSelection();
      this.activeBulkAction.set(null);
    }
  }

  private async runGroupAction(
    group: ContainerGroup,
    actionName: ContainerAction,
    action: (container: DockerContainerInfo) => Promise<void>,
    predicate: (container: DockerContainerInfo) => boolean
  ): Promise<void> {
    this.error.set(null);

    try {
      const targets = group.containers.filter(predicate);
      if (targets.length === 0) {
        return;
      }

      const failedContainers: string[] = [];

      for (const container of targets) {
        this.setContainerAction(container.Id, actionName);
      }

      await Promise.all(
        targets.map(async container => {
          try {
            await action(container);
          } catch {
            failedContainers.push(this.primaryName(container));
          } finally {
            this.clearContainerAction(container.Id);
          }
        })
      );

      if (actionName === 'remove') {
        const targetIds = new Set(targets.map(t => t.Id));
        this.selectedContainerIds.update(current => {
          const next = new Set(current);
          for (const id of targetIds) {
            next.delete(id);
          }
          return next;
        });
      }

      await this.loadContainers();

      if (failedContainers.length > 0) {
        this.error.set(
          `Failed to ${actionName} ${
            failedContainers.length === 1 ? 'container' : 'containers'
          } in group "${group.name}": ${failedContainers.join(', ')}`
        );
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Group action failed.');
    }
  }

  private groupContainersByCompose(containers: DockerContainerInfo[]): ContainerGroup[] {
    const groups = new Map<string, ContainerGroup>();
    const pins = this.pinnedContainers();

    for (const container of containers) {
      if (isContainerPinned(container, pins)) {
        const pinnedGroup = groups.get('pinned') ?? {
          id: 'pinned',
          name: 'Pinned',
          folder: null,
          workingDir: null,
          configFiles: null,
          containers: []
        };
        pinnedGroup.containers.push(container);
        groups.set('pinned', pinnedGroup);
        continue;
      }

      const composeProject = this.getComposeProject(container);
      const composeFolderRaw = container.Labels?.['com.docker.compose.project.working_dir'] ?? null;
      const composeConfigFiles = container.Labels?.['com.docker.compose.project.config_files'] ?? null;
      const folder = this.extractFolderName(composeFolderRaw);

      const groupId = composeProject ?? 'standalone';
      const group = groups.get(groupId) ?? {
        id: groupId,
        name: composeProject ? `${composeProject}` : 'Standalone Containers',
        folder,
        workingDir: composeFolderRaw,
        configFiles: composeConfigFiles,
        containers: []
      };

      group.containers.push(container);
      groups.set(groupId, group);
    }

    return Array.from(groups.values()).sort((a, b) => {
      if (a.id === 'pinned') {
        return -1;
      }

      if (b.id === 'pinned') {
        return 1;
      }

      if (a.id === 'standalone') {
        return -1;
      }

      if (b.id === 'standalone') {
        return 1;
      }

      return a.name.localeCompare(b.name);
    });
  }

  private sortedContainers(containers: DockerContainerInfo[]): DockerContainerInfo[] {
    const key = this.sortKey();
    const direction = this.sortDirection() === 'asc' ? 1 : -1;

    return [...containers].sort((left, right) => {
      let result = 0;

      if (key === 'name') {
        result = this.primaryName(left).localeCompare(this.primaryName(right));
      } else if (key === 'id') {
        result = left.Id.localeCompare(right.Id);
      } else if (key === 'image') {
        result = left.Image.localeCompare(right.Image);
      } else if (key === 'ports') {
        result = left.Ports.length - right.Ports.length;
      } else if (key === 'state') {
        result = left.State.localeCompare(right.State);
      } else if (key === 'status') {
        result = (left.Status ?? '').localeCompare(right.Status ?? '');
      } else if (key === 'cpu') {
        const leftCpu = this.containerRuntimeStats().get(left.Id)?.cpuPercent ?? 0;
        const rightCpu = this.containerRuntimeStats().get(right.Id)?.cpuPercent ?? 0;
        result = leftCpu - rightCpu;
      } else if (key === 'memory') {
        const leftMemory = this.containerRuntimeStats().get(left.Id)?.memoryUsage ?? 0;
        const rightMemory = this.containerRuntimeStats().get(right.Id)?.memoryUsage ?? 0;
        result = leftMemory - rightMemory;
      } else if (key === 'disk') {
        const leftDisk = this.containerRuntimeStats().get(left.Id)?.diskReadBytesPerSecond ?? 0;
        const rightDisk = this.containerRuntimeStats().get(right.Id)?.diskReadBytesPerSecond ?? 0;
        result = leftDisk - rightDisk;
      } else if (key === 'network') {
        const leftNetwork = this.containerRuntimeStats().get(left.Id)?.networkTxBytesPerSecond ?? 0;
        const rightNetwork = this.containerRuntimeStats().get(right.Id)?.networkTxBytesPerSecond ?? 0;
        result = leftNetwork - rightNetwork;
      } else if (key === 'pids') {
        const leftPids = this.containerRuntimeStats().get(left.Id)?.pids ?? 0;
        const rightPids = this.containerRuntimeStats().get(right.Id)?.pids ?? 0;
        result = leftPids - rightPids;
      }

      if (result === 0) {
        result = this.primaryName(left).localeCompare(this.primaryName(right));
      }

      return result * direction;
    });
  }

  private extractFolderName(rawPath: string | null): string | null {
    if (!rawPath) {
      return null;
    }

    const normalized = rawPath.replace(/\\/g, '/').split('/').filter(Boolean);
    return normalized.length > 0 ? normalized[normalized.length - 1] : null;
  }

  private setContainerAction(containerId: string, action: ContainerAction): void {
    this.activeContainerActions.update(current => {
      const next = new Map(current);
      next.set(containerId, action);
      return next;
    });
  }

  private clearContainerAction(containerId: string): void {
    this.activeContainerActions.update(current => {
      const next = new Map(current);
      next.delete(containerId);
      return next;
    });
  }

  private syncCollapsedGroups(groups: ContainerGroup[]): void {
    const validIds = new Set(groups.map(group => group.id));

    this.collapsedGroupIds.update(current => {
      const next = new Set<string>();
      for (const id of current) {
        if (validIds.has(id)) {
          next.add(id);
        }
      }

      this.sessionStorage.setArray(UI_STORAGE_KEYS.CONTAINERS_COLLAPSED_GROUPS, [...next]);
      return next;
    });
  }

  private syncSelectedContainers(containers: DockerContainerInfo[]): void {
    const validIds = new Set(containers.map(container => container.Id));

    this.selectedContainerIds.update(current => {
      const next = new Set<string>();
      for (const id of current) {
        if (validIds.has(id)) {
          next.add(id);
        }
      }

      return next;
    });
  }

  usageLevel(value: number | null): 'normal' | 'warning' | 'high' | 'critical' {
    if (value === null) {
      return 'normal';
    }
    if (value >= 90) {
      return 'critical';
    }
    if (value >= 80) {
      return 'high';
    }
    if (value >= 60) {
      return 'warning';
    }
    return 'normal';
  }

  private resetRuntimeSummaries(): void {
    this.cpuUsagePercent.set(null);
    this.memoryUsagePercent.set(null);
    this.cpuUsageSummary.set('--');
    this.memoryUsageSummary.set('--');
    this.containerRuntimeStats.set(new Map());
    this.previousContainerIoStats.clear();
  }

  private async updateRuntimeSummaries(containers: DockerContainerInfo[]): Promise<void> {
    if (this.isRuntimeSummaryUpdating) {
      return;
    }

    this.isRuntimeSummaryUpdating = true;

    const running = containers.filter(
      container => (this.showK8sManaged() || !this.isKubernetesManaged(container)) && container.State === 'running'
    );
    const snapshotIds = new Set(containers.map(container => container.Id));

    try {
      if (running.length === 0) {
        this.resetRuntimeSummaries();
        return;
      }

      const statsResults = await Promise.all(
        running.map(async container => {
          if (!this.containers().some(c => c.Id === container.Id)) {
            return null;
          }

          try {
            const stats = await this.dockerApi.getContainerStats(container.Id);

            return {
              containerId: container.Id,
              stats
            };
          } catch {
            return null;
          }
        })
      );

      const currentIds = new Set(this.containers().map(container => container.Id));
      if (currentIds.size !== snapshotIds.size || [...snapshotIds].some(id => !currentIds.has(id))) {
        return;
      }

      const now = Date.now();
      const runtimeStats = new Map<
        string,
        {
          cpuPercent: number;
          memoryUsage: number;
          memoryLimit: number;
          diskReadBytesPerSecond: number;
          diskWriteBytesPerSecond: number;
          networkRxBytesPerSecond: number;
          networkTxBytesPerSecond: number;
          pids: number;
        }
      >();

      let cpuPercentSum = 0;
      let maxAvailableCpus = 1;
      let memoryUsageSum = 0;
      let memoryLimitMax = 0;

      for (const result of statsResults) {
        if (!result) {
          continue;
        }
        const { containerId, stats } = result;
        /* CPU */
        const cpuDelta =
          (stats.cpu_stats?.cpu_usage?.total_usage ?? 0) - (stats.precpu_stats?.cpu_usage?.total_usage ?? 0);
        const systemDelta = (stats.cpu_stats?.system_cpu_usage ?? 0) - (stats.precpu_stats?.system_cpu_usage ?? 0);

        const onlineCpus = stats.cpu_stats?.online_cpus ?? stats.cpu_stats?.cpu_usage?.percpu_usage?.length ?? 1;
        let cpuPercent = 0;

        if (cpuDelta > 0 && systemDelta > 0 && onlineCpus > 0) {
          cpuPercent = (cpuDelta / systemDelta) * onlineCpus * 100;
          cpuPercentSum += cpuPercent;
        }

        if (onlineCpus > maxAvailableCpus) {
          maxAvailableCpus = onlineCpus;
        }

        /* Memory */
        const memoryUsage = stats.memory_stats?.usage ?? 0;
        const memoryLimit = stats.memory_stats?.limit ?? 0;

        memoryUsageSum += memoryUsage;

        if (memoryLimit > memoryLimitMax) {
          memoryLimitMax = memoryLimit;
        }

        /* Disk I/O */
        let diskReadBytes = 0;
        let diskWriteBytes = 0;

        const blkioEntries = stats.blkio_stats?.io_service_bytes_recursive ?? [];

        for (const entry of blkioEntries) {
          const value = Number(entry.value ?? 0);

          if (!Number.isFinite(value) || value < 0) {
            continue;
          }

          if (entry.op?.toLowerCase() === 'read') {
            diskReadBytes += value;
          } else if (entry.op?.toLowerCase() === 'write') {
            diskWriteBytes += value;
          }
        }

        /* Network I/O */
        let networkRxBytes = 0;
        let networkTxBytes = 0;

        for (const network of Object.values(
          (stats.networks ?? {}) as Record<
            string,
            {
              rx_bytes?: number;
              tx_bytes?: number;
            }
          >
        )) {
          networkRxBytes += Number(network.rx_bytes ?? 0);
          networkTxBytes += Number(network.tx_bytes ?? 0);
        }

        /* Calculate I/O rates from the previous cumulative counters. */
        let diskReadBytesPerSecond = 0;
        let diskWriteBytesPerSecond = 0;
        let networkRxBytesPerSecond = 0;
        let networkTxBytesPerSecond = 0;

        const previous = this.previousContainerIoStats.get(containerId);

        if (previous) {
          const elapsedSeconds = (now - previous.timestamp) / 1000;

          if (elapsedSeconds > 0) {
            const diskReadDelta = diskReadBytes - previous.diskReadBytes;
            const diskWriteDelta = diskWriteBytes - previous.diskWriteBytes;
            const networkRxDelta = networkRxBytes - previous.networkRxBytes;
            const networkTxDelta = networkTxBytes - previous.networkTxBytes;

            if (diskReadDelta >= 0) {
              diskReadBytesPerSecond = diskReadDelta / elapsedSeconds;
            }

            if (diskWriteDelta >= 0) {
              diskWriteBytesPerSecond = diskWriteDelta / elapsedSeconds;
            }

            if (networkRxDelta >= 0) {
              networkRxBytesPerSecond = networkRxDelta / elapsedSeconds;
            }

            if (networkTxDelta >= 0) {
              networkTxBytesPerSecond = networkTxDelta / elapsedSeconds;
            }
          }
        }

        this.previousContainerIoStats.set(containerId, {
          timestamp: now,
          diskReadBytes,
          diskWriteBytes,
          networkRxBytes,
          networkTxBytes
        });

        /* PIDs */
        const pids = stats.pids_stats?.current ?? 0;
        runtimeStats.set(containerId, {
          cpuPercent,
          memoryUsage,
          memoryLimit,
          diskReadBytesPerSecond,
          diskWriteBytesPerSecond,
          networkRxBytesPerSecond,
          networkTxBytesPerSecond,
          pids
        });
      }

      /* Remove I/O baselines for containers that no longer exist. */
      for (const containerId of this.previousContainerIoStats.keys()) {
        if (!currentIds.has(containerId)) {
          this.previousContainerIoStats.delete(containerId);
        }
      }

      this.containerRuntimeStats.set(runtimeStats);

      /* CPU summary */
      const cpuCapacityPercent = maxAvailableCpus * 100;
      this.cpuUsagePercent.set(cpuCapacityPercent > 0 ? (cpuPercentSum / cpuCapacityPercent) * 100 : null);

      this.cpuUsageSummary.set(
        `${cpuPercentSum.toFixed(2)}% / ${(maxAvailableCpus * 100).toFixed(0)}% (${maxAvailableCpus} CPUs available)`
      );

      /* Memory summary */
      if (memoryLimitMax > 0) {
        this.memoryUsagePercent.set((memoryUsageSum / memoryLimitMax) * 100);
        this.memoryUsageSummary.set(`${formatDockerBytes(memoryUsageSum)} / ${formatDockerBytes(memoryLimitMax)}`);
      } else {
        this.memoryUsagePercent.set(null);
        this.memoryUsageSummary.set(`${formatDockerBytes(memoryUsageSum)} / --`);
      }
    } finally {
      this.isRuntimeSummaryUpdating = false;
    }
  }

  formatDockerBytes(bytes: number): string {
    return formatDockerBytes(bytes);
  }

  formatDockerStatus(status: string | null | undefined): string {
    return formatDockerStatus(status);
  }

  parseDockerStatus(status: string | null | undefined) {
    return parseDockerStatus(status);
  }

  formatIoRate(bytesPerSecond: number): string {
    if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
      return '0 B/s';
    }
    if (bytesPerSecond < 1024) {
      return `${bytesPerSecond.toFixed(2)} B/s`;
    }
    return `${formatDockerBytes(bytesPerSecond)}/s`;
  }

  metricLevel(percent: number): 'low' | 'medium' | 'high' {
    if (percent > 85) {
      return 'high';
    }
    if (percent >= 60) {
      return 'medium';
    }
    return 'low';
  }

  metricPercent(percent: number): number {
    if (!Number.isFinite(percent) || percent <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(2, percent));
  }

  memoryPercent(usage: number, limit: number): number {
    if (!Number.isFinite(usage) || !Number.isFinite(limit) || limit <= 0 || usage <= 0) {
      return 0;
    }
    const pct = (usage / limit) * 100;
    return Math.min(100, Math.max(2, pct));
  }

  memoryLevel(usage: number, limit: number): 'low' | 'medium' | 'high' {
    if (limit <= 0) {
      return 'low';
    }
    return this.metricLevel((usage / limit) * 100);
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.containerSearchInput()?.focusAndSelect();
    }
  }
}
