import { Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, exhaustMap, from, map, of, timer } from 'rxjs';
import { DockerApiService } from '@core/docker-api.service';
import { WindowHeaderComponent } from '@components/window-header/window-header';
import { EmptyStateComponent } from '@components/empty-state/empty-state';
import { ErrorBannerComponent } from '@components/error-banner/error-banner';
import { LogsTabComponent } from '@docker-containers/container-details/components/logs-tab/logs-tab';
import { DockerContainerInspectInfo } from '@shared/types/docker-api.types';

type InspectResult = { info: DockerContainerInspectInfo } | { missing: true } | null;

@Component({
  selector: 'catbee-container-studio-container-logs-popout',
  imports: [WindowHeaderComponent, EmptyStateComponent, ErrorBannerComponent, LogsTabComponent],
  templateUrl: './container-logs-popout.html',
  styleUrl: './container-logs-popout.scss',
  host: {
    '(window:keydown)': 'onWindowKeydown($event)'
  }
})
export class ContainerLogsPopoutPage {
  private static readonly STATE_REFRESH_MS = 5000;

  private readonly dockerApi = inject(DockerApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly logsTab = viewChild(LogsTabComponent);

  readonly id = inject(ActivatedRoute).snapshot.paramMap.get('id') ?? '';

  readonly inspect = signal<DockerContainerInspectInfo | null>(null);
  readonly unavailable = signal(false);
  readonly error = signal<string | null>(null);
  readonly isRestarting = signal(false);
  readonly canRestart = computed(() => this.inspect() !== null && !this.unavailable() && !this.isRestarting());

  readonly containerName = computed(() => {
    const name = this.inspect()?.Name?.replace(/^\//, '');
    return name || this.id.slice(0, 12);
  });
  readonly state = computed(() => (this.unavailable() ? 'removed' : (this.inspect()?.State?.Status ?? null)));
  readonly windowTitle = computed(() => `${this.containerName()} - Logs`);

  constructor() {
    timer(0, ContainerLogsPopoutPage.STATE_REFRESH_MS)
      .pipe(
        exhaustMap(() =>
          from(this.dockerApi.inspectContainer(this.id)).pipe(
            map((info): InspectResult => ({ info })),
            catchError((error: unknown) => of<InspectResult>(this.isNotFoundError(error) ? { missing: true } : null))
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(result => {
        // Transient failures (e.g. engine restarting) keep the last known state.
        if (!result) {
          return;
        }
        if ('missing' in result) {
          this.unavailable.set(true);
          return;
        }
        this.inspect.set(result.info);
        this.unavailable.set(false);
        document.title = this.windowTitle();
      });
  }

  onUnavailable(): void {
    this.unavailable.set(true);
  }

  async restart(): Promise<void> {
    if (!this.canRestart()) {
      return;
    }

    this.isRestarting.set(true);
    this.error.set(null);
    try {
      await this.dockerApi.restartContainer(this.id);
      this.inspect.set(await this.dockerApi.inspectContainer(this.id));
      this.unavailable.set(false);
    } catch (error) {
      if (this.isNotFoundError(error)) {
        this.onUnavailable();
      }
      this.error.set(error instanceof Error ? error.message : 'Failed to restart container.');
    } finally {
      this.isRestarting.set(false);
    }
  }

  onWindowKeydown(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f' || !this.logsTab()) {
      return;
    }

    event.preventDefault();
    queueMicrotask(() => this.logsTab()?.focusAndSelectSearch());
  }

  private isNotFoundError(error: unknown): boolean {
    return error instanceof Error && /no such container|container not found|not found/i.test(error.message);
  }
}
