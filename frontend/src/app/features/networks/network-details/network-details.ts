import { CommonModule, DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest } from 'rxjs';
import { DetailsSummaryComponent, DetailsSummaryItem } from '@components/details-summary/details-summary';
import { EmptyStateComponent } from '@components/empty-state/empty-state';
import { ErrorBannerComponent } from '@components/error-banner/error-banner';
import { TabsComponent, TabItem } from '@components/tabs/tabs';
import { DockerApiService } from '@core/docker-api.service';
import { LocalStorageService } from '@ng-catbee/storage';
import { DockerContainerInfo, DockerNetworkInfo } from '@shared/types/docker-api.types';
import { DATE_FORMAT } from '@utils/docker-display.utils';
import { UI_STORAGE_KEYS } from '@utils/storage.utils';
import { NetworkDetailsPrefetch } from './network-details.resolver';
import { CatbeeTooltip } from '@components/tooltip/tooltip.directive';
import { DropdownComponent } from '@components/dropdown/dropdown';
import { ConfirmDialogComponent } from '@components/dialog/confirm-dialog';
import { ConnectedContainersTableComponent } from '@components/connected-containers-table/connected-containers-table';

enum NetworkDetailsTab {
  Containers = 'containers',
  Configuration = 'configuration'
}

@Component({
  selector: 'catbee-container-studio-network-details-page',
  imports: [
    CommonModule,
    DetailsSummaryComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    TabsComponent,
    DropdownComponent,
    CatbeeTooltip,
    ConfirmDialogComponent,
    ConnectedContainersTableComponent
  ],
  templateUrl: './network-details.html',
  styleUrl: './network-details.scss'
})
export class NetworkDetailsPage {
  private readonly dockerApi = inject(DockerApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly datePipe = inject(DatePipe);
  private readonly localStorage = inject(LocalStorageService);

  readonly networkId = signal('');
  readonly network = signal<DockerNetworkInfo | null>(null);
  readonly containers = signal<DockerContainerInfo[]>([]);
  readonly changing = signal(false);
  readonly selected = signal('');
  readonly connectedIds = computed(() => new Set(this.connectedContainers().map(c => c.Id)));
  readonly membershipLocked = computed(() => {
    const network = this.network();
    return !network || network.ConfigOnly || network.Driver === 'host' || network.Driver === 'null';
  });
  readonly containerOptions = computed(() =>
    this.containers()
      .filter(c => !this.connectedIds().has(c.Id))
      .map(c => ({ value: c.Id, label: c.Names[0]?.replace(/^\//, '') || c.Id }))
  );
  readonly disconnectTarget = signal<DockerContainerInfo | null>(null);

  isProtectedKindContainer(container: DockerContainerInfo): boolean {
    if (this.network()?.Name !== 'kind') return false;
    const labels = container.Labels ?? {};
    const names = container.Names ?? [];
    return (
      labels['io.x-k8s.kind.cluster'] === 'catbee-desktop' ||
      names.some(name => name === '/catbee-desktop-control-plane' || name === '/catbee-kind-cloud-provider')
    );
  }

  async changeMembership(connect: boolean): Promise<void> {
    const target = this.disconnectTarget();
    const selected = connect ? this.selected() : target?.Id;
    this.disconnectTarget.set(null);
    const id = this.networkId();
    if (!selected || this.changing() || this.membershipLocked()) return;
    if (!connect && target && this.isProtectedKindContainer(target)) return;
    if (connect === this.connectedIds().has(selected)) return;
    this.changing.set(true);
    try {
      await this.dockerApi.changeNetworkMembership(id, selected, connect);
      if (this.networkId() === id) {
        if (connect) this.selected.set('');
        await this.load(null);
      }
    } catch (err) {
      if (this.networkId() === id) this.error.set(err instanceof Error ? err.message : 'Network update failed.');
    } finally {
      this.changing.set(false);
    }
  }
  readonly connectedContainers = signal<DockerContainerInfo[]>([]);
  readonly isLoading = signal(false);
  readonly error = signal<string | null>(null);
  readonly activeTab = signal<NetworkDetailsTab>(NetworkDetailsTab.Containers);
  readonly tabs: readonly TabItem[] = [
    { id: NetworkDetailsTab.Containers, label: 'Connected containers', icon: 'deployed_code' },
    { id: NetworkDetailsTab.Configuration, label: 'Configuration', icon: 'settings_ethernet' }
  ];

  readonly summaryItems = computed<readonly DetailsSummaryItem[]>(() => {
    const network = this.network();
    if (!network) return [];
    return [
      { label: 'Driver', value: network.Driver, badge: true },
      {
        label: 'Created',
        value: network.Created ? (this.datePipe.transform(network.Created, DATE_FORMAT) ?? '--') : '--'
      },
      { label: 'Containers', value: String(this.connectedContainers().length) },
      { label: 'Internal', value: network.Internal ? 'Yes' : 'No' },
      { label: 'Attachable', value: network.Attachable ? 'Yes' : 'No' }
    ];
  });
  readonly ipamConfig = computed(() => this.network()?.IPAM?.Config ?? []);
  readonly labels = computed(() => Object.entries(this.network()?.Labels ?? {}));
  readonly options = computed(() => Object.entries(this.network()?.Options ?? {}));
  readonly networkSettings = computed(() => {
    const network = this.network();
    if (!network) {
      return [] as { label: string; value: string }[];
    }

    return [
      { label: 'Scope', value: network.Scope },
      { label: 'Internal', value: network.Internal ? 'Enabled' : 'Disabled' },
      { label: 'Attachable', value: network.Attachable ? 'Enabled' : 'Disabled' },
      { label: 'Ingress', value: network.Ingress ? 'Enabled' : 'Disabled' },
      { label: 'IPv4', value: network.EnableIPv4 === false ? 'Disabled' : 'Enabled' },
      { label: 'IPv6', value: network.EnableIPv6 ? 'Enabled' : 'Disabled' },
      { label: 'Config only', value: network.ConfigOnly ? 'Yes' : 'No' },
      { label: 'Config from', value: network.ConfigFrom?.Network || '--' }
    ];
  });

  constructor() {
    const routeSub = combineLatest([this.route.paramMap, this.route.data]).subscribe(([params, data]) => {
      const networkId = params.get('id') ?? '';
      if (!networkId) {
        return;
      }

      if (this.networkId() !== networkId) {
        this.disconnectTarget.set(null);
        this.networkId.set(networkId);
        this.selected.set('');
        this.network.set(null);
        this.connectedContainers.set([]);
        this.error.set(null);
      }

      this.activeTab.set(
        this.localStorage.getEnumWithDefault(
          `${UI_STORAGE_KEYS.NETWORKS_SELECTED_TAB_PREFIX}${networkId}`,
          NetworkDetailsTab.Containers,
          Object.values(NetworkDetailsTab)
        )
      );
      void this.load((data['preloadedNetworkDetails'] ?? null) as NetworkDetailsPrefetch | null);
    });
    this.destroyRef.onDestroy(() => routeSub.unsubscribe());
  }

  backToNetworks(): void {
    void this.router.navigateByUrl(this.getReturnTo('/networks'));
  }
  endpointAddress(containerId: string): string {
    const endpoint = Object.entries(this.network()?.Containers ?? {}).find(
      ([id]) => id === containerId || id.startsWith(containerId)
    )?.[1];
    return endpoint?.IPv4Address || endpoint?.IPv6Address || '--';
  }

  readonly getEndpointAddress = (id: string): string => this.endpointAddress(id);

  setActiveTab(tab: string): void {
    if (!Object.values(NetworkDetailsTab).includes(tab as NetworkDetailsTab)) return;
    this.activeTab.set(tab as NetworkDetailsTab);
    this.localStorage.set(`${UI_STORAGE_KEYS.NETWORKS_SELECTED_TAB_PREFIX}${this.networkId()}`, tab);
  }

  private getReturnTo(fallback: string): string {
    const state = window.history.state as { returnTo?: string } | null;
    return typeof state?.returnTo === 'string' && state.returnTo.length > 0 ? state.returnTo : fallback;
  }

  private async load(preloaded: NetworkDetailsPrefetch | null): Promise<void> {
    if (!this.networkId()) {
      this.error.set('Invalid network id.');
      return;
    }
    const isValidPreloaded =
      preloaded !== null &&
      (preloaded.networkId === this.networkId() ||
        preloaded.network?.Id === this.networkId() ||
        preloaded.network?.Name === this.networkId());

    this.isLoading.set(!isValidPreloaded);
    this.error.set(null);
    try {
      if (isValidPreloaded && preloaded) {
        this.containers.set(preloaded.containers);
        this.network.set(preloaded.network);
        this.connectedContainers.set(preloaded.connectedContainers);
        this.error.set(preloaded.error);
        return;
      }
      const requestedId = this.networkId();
      const [network, containers] = await Promise.all([
        this.dockerApi.inspectNetwork(this.networkId()),
        this.dockerApi.listContainers()
      ]);
      if (requestedId !== this.networkId()) return;
      this.containers.set(containers);
      const attachedIds = Object.keys(network.Containers ?? {});
      this.network.set(network);
      this.connectedContainers.set(
        containers.filter(container => attachedIds.some(id => id === container.Id || id.startsWith(container.Id)))
      );
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Failed to load network details.');
    } finally {
      this.isLoading.set(false);
    }
  }
}
