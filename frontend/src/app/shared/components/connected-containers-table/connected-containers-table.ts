import { CommonModule } from '@angular/common';
import { Component, TemplateRef, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { SearchInputComponent } from '@components/search-input/search-input';
import { CopyButtonComponent } from '@components/copy-button/copy-button';
import { EmptyStateComponent } from '@components/empty-state/empty-state';
import { CatbeeTooltip } from '@components/tooltip/tooltip.directive';
import { DockerContainerInfo } from '@shared/types/docker-api.types';
import { formatDockerNames, formatDockerStatus, parseDockerStatus } from '@utils/docker-display.utils';

@Component({
  selector: 'catbee-container-studio-connected-containers-table',
  imports: [CommonModule, EmptyStateComponent, CopyButtonComponent, SearchInputComponent, CatbeeTooltip],
  templateUrl: './connected-containers-table.html',
  styleUrl: './connected-containers-table.scss'
})
export class ConnectedContainersTableComponent {
  private readonly router = inject(Router);

  readonly containers = input.required<DockerContainerInfo[]>();
  readonly emptyMessage = input<string>('No containers found.');
  readonly emptyHint = input<string>('');
  readonly emptyIcon = input<string>('storage');
  readonly addressProvider = input<((containerId: string) => string) | null>(null);
  readonly currentImageId = input<string | null>(null);

  readonly rowActions = input<TemplateRef<{ $implicit: DockerContainerInfo }> | null>(null);

  readonly searchQuery = signal('');
  private readonly nameOrder = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  readonly sortedContainers = computed(() =>
    [...this.containers()].sort((a, b) =>
      this.nameOrder.compare(this.formatContainerName(a), this.formatContainerName(b))
    )
  );
  readonly visibleContainers = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    if (!query) return this.sortedContainers();
    return this.sortedContainers().filter(container =>
      [this.formatContainerName(container), container.Id, container.Image, container.State].some(value =>
        value.toLowerCase().includes(query)
      )
    );
  });

  readonly tooltipDelay = 300;

  openContainer(containerId: string): void {
    void this.router.navigate(['/containers', containerId], {
      state: { returnTo: this.router.url, containerSearchQuery: this.searchQuery() }
    });
  }

  openImageDetails(imageRef: string): void {
    void this.router.navigate(['/images', imageRef], {
      state: { returnTo: this.router.url }
    });
  }

  formatContainerName(container: DockerContainerInfo): string {
    return formatDockerNames(container.Names);
  }

  formatDockerStatus(status: string | null | undefined): string {
    return formatDockerStatus(status);
  }

  parseDockerStatus(status: string | null | undefined) {
    return parseDockerStatus(status);
  }

  shortId(id: string): string {
    return id.replace('sha256:', '').slice(0, 12);
  }
}
