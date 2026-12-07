import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterEveryRender,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import { injectVirtualizer } from '@tanstack/angular-virtual';
import { DockerApiService } from '@core/docker-api.service';
import { MenuComponent } from '@components/menu/menu';
import { SearchInputComponent } from '@components/search-input/search-input';
import { DockerLogChannel, DockerStreamEventEnvelope } from '@shared/types/docker-api.types';
import { LOGS_STORAGE_DEFAULTS, LOGS_STORAGE_KEYS } from '@utils/storage.utils';
import { LocalStorageService, SessionStorageService } from '@ng-catbee/storage';
import { EmptyStateComponent } from '@components/empty-state/empty-state';
import { LOG_TAIL_OPTIONS } from '@shared/types';
import { ElectronApiService } from '@core/electron-api.service';
import { CatbeeTooltip } from '@components/tooltip/tooltip.directive';
import {
  escapeSearchHtml,
  getSearchNavigationDirection,
  normalizeSearchMatchIndex
} from '@utils/search-navigation.utils';
import { TableCheckboxComponent } from '@components/table-checkbox/table-checkbox';
import { SwitchInputComponent } from '@components/switch-input/switch-input';
import { DropdownComponent } from '@components/dropdown/dropdown';
import { formatStructuredLog, getLogSeverity, LogSeverity } from '@utils/structured-logs.utils';

export interface LogsSearchMode {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  filterToMatchesOnly: boolean;
}

export interface LogsDisplayOptions {
  showTimestamps: boolean;
  wrapLines: boolean;
  localDates: boolean;
  structuredLogs: boolean;
  severityColors: boolean;
}

export interface ContainerLogEntry {
  raw: string;
  channel: DockerLogChannel;
  timestamp: string;
  containerId?: string;
  containerName?: string;
  containerColor?: string;
}

interface DisplayLogLine {
  key: string;
  prefix: string;
  timestampPrefix: string;
  containerPrefix: string;
  containerColorClass?: string;
  plainWithPrefix: string;
  htmlWithPrefix: string;
  segments: StyledTextSegment[];
  severitySource: string;
  severity?: LogSeverity | null;
}

interface StyledTextSegment {
  text: string;
  fgClass: string | null;
  fgColorHex: string | null;
  bold: boolean;
  extraClass?: string | null;
}

interface LogMatch {
  logIndex: number;
  start: number;
  end: number;
}

interface LogScrollAnchor {
  key: string;
  offset: number;
}

@Component({
  selector: 'catbee-container-studio-container-logs-tab',
  imports: [
    CommonModule,
    SearchInputComponent,
    DropdownComponent,
    MenuComponent,
    EmptyStateComponent,
    CatbeeTooltip,
    TableCheckboxComponent,
    SwitchInputComponent
  ],
  templateUrl: './logs-tab.html',
  styleUrl: './logs-tab.scss',
  host: {
    '(window:pointerup)': 'onPanelPointerUp()',
    '(window:pointercancel)': 'onPanelPointerUp()',
    '(window:blur)': 'onPanelPointerUp()'
  }
})
export class LogsTabComponent implements AfterViewInit {
  // private static readonly MAX_RECONNECT_ATTEMPTS = 10;
  private static readonly LOGS_BOOTSTRAP_SETTLE_MS = 500;
  private static readonly EXTERNAL_INITIAL_FOLLOW_MS = 1_200;

  private static readonly ESC = String.fromCharCode(27);

  private readonly dockerApi = inject(DockerApiService);
  private readonly electronApi = inject(ElectronApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly localStorage = inject(LocalStorageService);
  private readonly sessionStorage = inject(SessionStorageService);

  private readonly ansiCodePattern = new RegExp(`${LogsTabComponent.ESC}\\[([0-9;]*)m`, 'g');
  private readonly ansiStripPattern = new RegExp(`${LogsTabComponent.ESC}\\[[0-9;]*m`, 'g');
  private readonly urlPattern = /\bhttps?(?:\\?:\/\/)[^\s<>"'`]+/gi;
  private readonly isoDatePattern =
    /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?\s*(?:Z|UTC|[+-]\d{2}:?\d{2})/g;
  private readonly logEntryKeys = new WeakMap<ContainerLogEntry, string>();
  private displayLogLineCache = new WeakMap<ContainerLogEntry, DisplayLogLine>();
  private cachedDisplayOptions: LogsDisplayOptions | null = null;
  private nextLogEntryKey = 0;

  private readonly logsSearchInput = viewChild<SearchInputComponent>('logsSearchInput');
  private readonly tabScrollArea = viewChild<ElementRef<HTMLElement>>('tabScrollArea');
  readonly virtualizerScrollMargin = computed(() => {
    const panel = this.tabScrollArea()?.nativeElement;
    return panel ? Number.parseFloat(getComputedStyle(panel).paddingTop) : 0;
  });

  readonly tooltipDelay = 300;

  readonly containerId = input.required<string>();
  readonly containerName = input('');
  readonly active = input(false);
  readonly externalLogs = input<ContainerLogEntry[] | null>(null);
  readonly externalLoading = input(false);
  readonly externalTailLines = input<number | null>(null);
  readonly externalMaxLogEntries = input<number | null>(null);
  readonly maxLogEntryOptions = input<readonly number[]>([]);
  readonly tailLineOptions = input<readonly number[]>(LOG_TAIL_OPTIONS);
  readonly externalDisplayOptions = input<LogsDisplayOptions | null>(null);
  readonly externalInitialFollow = input(false);
  readonly externalFollow = input(false);
  readonly externalSearchStorageKey = input<string | null>(null);
  readonly externalSearchModeStorageKeys = input<Partial<Record<keyof LogsSearchMode, string>> | null>(null);
  readonly emptyMessage = input<string | null>(null);
  readonly emptyHint = input<string | null>(null);
  readonly emptyIcon = input<string | null>(null);
  readonly showPopout = input(false);
  private hasActivatedLogs = false;

  readonly unavailable = output<void>();
  readonly streamError = output<string>();
  readonly externalClear = output<void>();
  readonly externalMaxLogEntriesChange = output<number>();
  readonly externalDisplayOptionsChange = output<LogsDisplayOptions>();
  readonly externalInitialFollowComplete = output<void>();
  readonly externalFollowChange = output<boolean>();
  readonly nearBottomChange = output<boolean>();

  readonly logsSearchTerm = signal('');
  readonly logsSearchInputTerm = signal('');
  readonly internalFollow = signal(true);
  readonly logsSearchMode = signal<LogsSearchMode>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
    filterToMatchesOnly: false
  });
  readonly currentMatchIndex = signal(0);

  readonly showLogOptions = signal(false);
  readonly logTailLines = signal(
    Number.parseInt(
      this.localStorage.getEnumWithDefault(
        LOGS_STORAGE_KEYS.TAIL_LINES,
        String(LOGS_STORAGE_DEFAULTS.TAIL_LINES),
        LOG_TAIL_OPTIONS.map(String)
      ),
      10
    )
  );
  readonly tailLineDropdownOptions = computed(() =>
    this.tailLineOptions().map(value => ({ value, label: String(value) }))
  );
  readonly maxLogEntryDropdownOptions = computed(() =>
    this.maxLogEntryOptions().map(value => ({ value, label: String(value) }))
  );
  readonly selectedTailLines = computed(() => this.externalTailLines() ?? this.logTailLines());
  readonly showLogTimestamps = signal(
    this.localStorage.getBooleanWithDefault(LOGS_STORAGE_KEYS.SHOW_TIMESTAMPS, LOGS_STORAGE_DEFAULTS.SHOW_TIMESTAMPS)
  );
  readonly wrapLogLines = signal(
    this.localStorage.getBooleanWithDefault(LOGS_STORAGE_KEYS.WRAP_LINES, LOGS_STORAGE_DEFAULTS.WRAP_LINES)
  );
  readonly convertDatesToLocal = signal(
    this.localStorage.getBooleanWithDefault(LOGS_STORAGE_KEYS.LOCAL_DATES, LOGS_STORAGE_DEFAULTS.LOCAL_DATES)
  );
  readonly structuredLogs = signal(
    this.localStorage.getBooleanWithDefault(LOGS_STORAGE_KEYS.STRUCTURED_LOGS, LOGS_STORAGE_DEFAULTS.STRUCTURED_LOGS)
  );
  readonly severityColors = signal(
    this.localStorage.getBooleanWithDefault(LOGS_STORAGE_KEYS.SEVERITY_COLORS, LOGS_STORAGE_DEFAULTS.SEVERITY_COLORS)
  );
  readonly displayOptions = computed<LogsDisplayOptions>(
    () =>
      this.externalDisplayOptions() ?? {
        showTimestamps: this.showLogTimestamps(),
        wrapLines: this.wrapLogLines(),
        localDates: this.convertDatesToLocal(),
        structuredLogs: this.structuredLogs(),
        severityColors: this.severityColors()
      }
  );
  private readonly lineFormatOptions = computed(() => this.displayOptions(), {
    equal: (a, b) =>
      a.showTimestamps === b.showTimestamps && a.localDates === b.localDates && a.structuredLogs === b.structuredLogs
  });
  readonly isNearBottom = signal(true);
  readonly scrollAnchorCorrection = signal(0);
  readonly logs = signal<ContainerLogEntry[]>([]);
  readonly isLoading = signal(false);
  readonly logEntries = computed(() => this.externalLogs() ?? this.logs());

  readonly copyButtonLabel = signal('Copy');
  readonly clearButtonLabel = signal('Clear Logs');

  readonly logsStreamId = signal<string | null>(null);

  private readonly chunkBufferByChannel: Record<'stdout' | 'stderr' | 'unknown', string> = {
    stdout: '',
    stderr: '',
    unknown: ''
  };

  private reconnectLogsTimer: ReturnType<typeof setTimeout> | null = null;
  private logsBootstrapTimer: ReturnType<typeof setTimeout> | null = null;
  private isDisposed = false;
  private reconnectAttempts = 0;
  private forceScrollToBottomOnNextBatch = true;
  private isBootstrappingLogs = false;
  private currentContainerId: string | null = null;

  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private clearResetTimer: ReturnType<typeof setTimeout> | null = null;
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private externalInitialFollowTimer: ReturnType<typeof setTimeout> | null = null;
  private isSearchNavigationPrimed = false;
  private searchStorageInitialized = false;
  private autoScrollFrame: number | null = null;
  private autoScrollReleaseFrame: number | null = null;
  private isProgrammaticScrolling = false;
  private isPointerScrolling = false;
  private followChangeVersion = 0;
  // External follow arrives via an input that only updates on the next change detection pass.
  private pendingExternalFollow: boolean | null = null;

  constructor() {
    const streamUnsubscribe = this.dockerApi.onStreamEvent(event => this.onStreamEvent(event));
    this.destroyRef.onDestroy(() => {
      this.isDisposed = true;
      streamUnsubscribe();
      this.clearReconnectTimer();
      this.clearLogsBootstrapTimer();
      this.clearActionTimers();
      this.clearSearchDebounceTimer();
      this.clearExternalInitialFollowTimer();
      this.cancelAutoScroll();
      void this.stopLogsStream();
    });

    effect(() => {
      const storageKey = this.externalSearchStorageKey();
      if (storageKey && !this.searchStorageInitialized) {
        const savedSearch = this.localStorage.getWithDefault(storageKey, '');
        this.logsSearchTerm.set(savedSearch);
        this.logsSearchInputTerm.set(savedSearch);
        const savedMode = this.externalSearchModeStorageKeys();
        if (savedMode) {
          this.logsSearchMode.set({
            caseSensitive: savedMode.caseSensitive
              ? this.sessionStorage.getBooleanWithDefault(savedMode.caseSensitive, false)
              : false,
            wholeWord: savedMode.wholeWord
              ? this.sessionStorage.getBooleanWithDefault(savedMode.wholeWord, false)
              : false,
            regex: savedMode.regex ? this.sessionStorage.getBooleanWithDefault(savedMode.regex, false) : false,
            filterToMatchesOnly: savedMode.filterToMatchesOnly
              ? this.sessionStorage.getBooleanWithDefault(savedMode.filterToMatchesOnly, false)
              : false
          });
        }
        this.searchStorageInitialized = true;
      }
    });

    effect(() => {
      if (this.externalLogs() !== null) {
        return;
      }

      const containerId = this.containerId();
      if (!containerId) {
        return;
      }

      queueMicrotask(() => {
        void this.bindContainer(containerId);
      });
    });

    effect(() => {
      if (!this.active()) {
        return;
      }

      const firstActivation = !this.hasActivatedLogs;
      this.hasActivatedLogs = true;

      requestAnimationFrame(() => {
        if (this.isDisposed || !this.active()) {
          return;
        }
        if (firstActivation) {
          this.scrollToBottom();
        } else {
          this.onPanelScroll();
        }
      });
    });

    effect(() => {
      if (!this.active() || this.logEntries().length === 0) {
        return;
      }

      const forceInitialFollow = this.externalInitialFollow() || this.followEnabled();
      if (!forceInitialFollow) {
        return;
      }

      const followChangeVersion = this.followChangeVersion;
      requestAnimationFrame(() => {
        if (this.isDisposed || !this.active() || followChangeVersion !== this.followChangeVersion) {
          return;
        }

        requestAnimationFrame(() => {
          if (this.isDisposed || !this.active() || followChangeVersion !== this.followChangeVersion) {
            return;
          }
          this.scrollToBottom();
          if (forceInitialFollow) {
            this.scheduleExternalInitialFollowComplete();
          }
        });
      });
    });

    effect(() => {
      this.externalFollow();
      this.pendingExternalFollow = null;
    });

    afterEveryRender(() => this.measureRenderedLogLines(), { injector: this.injector });
  }

  readonly displayLogLines = computed<DisplayLogLine[]>(() => {
    const options = this.lineFormatOptions();
    const localDates = options.localDates;
    if (this.cachedDisplayOptions !== options) {
      this.displayLogLineCache = new WeakMap();
      this.cachedDisplayOptions = options;
    }

    return this.logEntries().map(entry => {
      const cached = this.displayLogLineCache.get(entry);
      if (cached) {
        return cached;
      }

      const timestampPrefix = options.showTimestamps ? `[${new Date(entry.timestamp).toLocaleTimeString()}] ` : '';
      const containerPrefix = entry.containerName ? `[${entry.containerName}] ` : '';
      const prefix = `${timestampPrefix}${containerPrefix}`;
      const strippedRaw = this.stripDockerTimestampPrefix(entry.raw);
      const sanitizedRaw = localDates ? this.convertIsoDatesToLocal(strippedRaw) : strippedRaw;
      const severitySource = options.structuredLogs ? this.stripAnsi(strippedRaw) : strippedRaw;
      const structured = options.structuredLogs ? formatStructuredLog(severitySource) : null;
      const segments: StyledTextSegment[] = structured
        ? structured.segments.map(segment => ({
            text: localDates && segment.kind === 'value' ? this.convertIsoDatesToLocal(segment.text) : segment.text,
            fgClass: null,
            fgColorHex: null,
            bold: segment.kind === 'value',
            extraClass: `structured-log-${segment.kind}`
          }))
        : this.ansiToStyledSegments(sanitizedRaw);
      const plain = segments.map(segment => segment.text).join('');

      const line: DisplayLogLine = {
        key: this.logEntryKey(entry),
        prefix,
        timestampPrefix,
        containerPrefix,
        containerColorClass: entry.containerColor,
        plainWithPrefix: `${prefix}${plain}`,
        segments,
        severitySource,
        severity: structured?.severity,
        htmlWithPrefix: `${this.renderPrefixHtml(timestampPrefix)}${this.renderContainerPrefixHtml(containerPrefix, entry.containerColor)}${segments.map(segment => this.renderStyledText(segment.text, segment)).join('')}`
      };
      this.displayLogLineCache.set(entry, line);
      return line;
    });
  });

  private computeMatches(lines: DisplayLogLine[]): LogMatch[] {
    const term = this.logsSearchTerm().trim();
    if (!term) {
      return [];
    }

    const plainLines = lines.map(line => line.plainWithPrefix);
    const mode = this.logsSearchMode();

    if (mode.regex) {
      try {
        const regex = new RegExp(term, mode.caseSensitive ? 'g' : 'gi');
        const matches: LogMatch[] = [];

        for (let lineIndex = 0; lineIndex < plainLines.length; lineIndex += 1) {
          const line = plainLines[lineIndex] ?? '';
          regex.lastIndex = 0;
          let result = regex.exec(line);

          while (result) {
            const text = result[0] ?? '';
            if (text.length === 0) {
              regex.lastIndex += 1;
              result = regex.exec(line);
              continue;
            }

            matches.push({
              logIndex: lineIndex,
              start: result.index,
              end: result.index + text.length
            });

            result = regex.exec(line);
          }
        }

        return matches;
      } catch {
        return [];
      }
    }

    const sourceNeedle = mode.caseSensitive ? term : term.toLowerCase();
    const matches: LogMatch[] = [];

    for (let lineIndex = 0; lineIndex < plainLines.length; lineIndex += 1) {
      const line = plainLines[lineIndex] ?? '';
      const source = mode.caseSensitive ? line : line.toLowerCase();

      let fromIndex = 0;
      while (fromIndex <= source.length - sourceNeedle.length) {
        const found = source.indexOf(sourceNeedle, fromIndex);
        if (found < 0) {
          break;
        }

        const start = found;
        const end = found + sourceNeedle.length;
        if (mode.wholeWord && !this.isWholeWordBoundary(line, start, end)) {
          fromIndex = start + 1;
          continue;
        }

        matches.push({ logIndex: lineIndex, start, end });
        fromIndex = end;
      }
    }

    return matches;
  }

  readonly hasRegexError = computed(() => {
    if (!this.logsSearchMode().regex) {
      return false;
    }

    const term = this.logsSearchTerm().trim();
    if (!term) {
      return false;
    }

    try {
      void new RegExp(term, this.logsSearchMode().caseSensitive ? 'g' : 'gi');
      return false;
    } catch {
      return true;
    }
  });

  /** Lines to search/render; only the matching lines when "filter to matches only" is on. */
  readonly visibleLogLines = computed<DisplayLogLine[]>(() => {
    const lines = this.displayLogLines();
    const term = this.logsSearchTerm().trim();
    const hasActiveSearch = term.length > 0 && !this.hasRegexError();
    if (!this.logsSearchMode().filterToMatchesOnly || !hasActiveSearch) {
      return lines;
    }

    const matchedIndices = new Set(this.computeMatches(lines).map(match => match.logIndex));
    return lines.filter((_, index) => matchedIndices.has(index));
  });

  readonly logMatches = computed<LogMatch[]>(() => this.computeMatches(this.visibleLogLines()));

  readonly currentMatch = computed<LogMatch | null>(() => {
    const matches = this.logMatches();
    if (matches.length === 0) {
      return null;
    }

    const idx = normalizeSearchMatchIndex(this.currentMatchIndex(), matches.length);
    return matches[idx] ?? null;
  });

  readonly renderedLogLines = computed(() => {
    const lines = this.visibleLogLines();
    const term = this.logsSearchTerm().trim();
    const hasSearch = term.length > 0 && !this.hasRegexError();
    const current = this.currentMatch();

    if (!hasSearch) {
      return lines.map(line => ({ key: line.key, html: line.htmlWithPrefix }));
    }

    const byLine = new Map<number, { start: number; end: number; current: boolean }[]>();
    for (const match of this.logMatches()) {
      const list = byLine.get(match.logIndex) ?? [];
      const isCurrent =
        current !== null &&
        match.logIndex === current.logIndex &&
        match.start === current.start &&
        match.end === current.end;
      list.push({ start: match.start, end: match.end, current: isCurrent });
      byLine.set(match.logIndex, list);
    }

    return lines.map((line, index) => {
      const marks = byLine.get(index) ?? [];
      return { key: line.key, html: this.renderHighlightedAnsiLine(line, marks) };
    });
  });

  severityForRow(index: number): LogSeverity | null {
    const line = this.visibleLogLines()[index];
    if (!line || !this.displayOptions().severityColors) return null;
    // The virtualizer requests only mounted rows. Cache null as well as recognized levels.
    if (line.severity === undefined) {
      const source = line.severitySource;
      line.severity = getLogSeverity(source.includes(LogsTabComponent.ESC) ? this.stripAnsi(source) : source);
    }
    return line.severity;
  }

  readonly matchSummary = computed(() => {
    const total = this.logMatches().length;
    if (total === 0) {
      return '0/0';
    }

    return `${normalizeSearchMatchIndex(this.currentMatchIndex(), total) + 1}/${total}`;
  });

  readonly hasMatches = computed(() => this.logMatches().length > 0);

  readonly isScrollable = signal(false);

  readonly virtualizer = injectVirtualizer(() => ({
    scrollElement: this.tabScrollArea()?.nativeElement,
    count: this.renderedLogLines().length,
    estimateSize: () => 22,
    overscan: 15,
    // Keep row measurements synchronous instead of deferring them to another animation frame.
    useAnimationFrameWithResizeObserver: false,
    scrollMargin: this.virtualizerScrollMargin(),
    getItemKey: (index: number) => this.renderedLogLines()[index]?.key ?? index
  }));

  ngAfterViewInit(): void {
    this.onPanelScroll();
  }

  private measureRenderedLogLines(): void {
    const area = this.getScrollAreaElement();
    if (!area) {
      return;
    }

    const rows = area.querySelectorAll<HTMLElement>('.log-line[data-index]');
    rows.forEach(row => this.virtualizer.measureElement(row));
    if (this.isFollowing() && !this.isPointerScrolling && area.scrollHeight - area.clientHeight - area.scrollTop > 1) {
      this.requestScrollToBottom();
    }
  }

  focusAndSelectSearch(): void {
    this.logsSearchInput()?.focusAndSelect();
  }

  setSearch(value: string): void {
    this.logsSearchInputTerm.set(value);
    const storageKey = this.externalSearchStorageKey();
    if (storageKey) {
      this.localStorage.set(storageKey, value);
    }
    this.clearSearchDebounceTimer();
    this.searchDebounceTimer = setTimeout(() => {
      this.searchDebounceTimer = null;
      this.logsSearchTerm.set(value);
      this.selectNearestMatchFromViewport();
    }, 180);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    const direction = getSearchNavigationDirection(event);
    if (direction === null) {
      return;
    }

    event.preventDefault();
    if (direction < 0) {
      this.prevMatch();
      return;
    }

    this.nextMatch();
  }

  toggleCaseSensitive(): void {
    this.logsSearchMode.update(mode => {
      const next = { ...mode, caseSensitive: !mode.caseSensitive };
      this.persistSearchMode(next);
      return next;
    });
    this.selectNearestMatchFromViewport();
  }

  toggleWholeWord(): void {
    this.logsSearchMode.update(mode => {
      const next = { ...mode, wholeWord: !mode.wholeWord };
      this.persistSearchMode(next);
      return next;
    });
    this.selectNearestMatchFromViewport();
  }

  toggleRegex(): void {
    this.logsSearchMode.update(mode => {
      const next = { ...mode, regex: !mode.regex };
      this.persistSearchMode(next);
      return next;
    });
    this.selectNearestMatchFromViewport();
  }

  toggleFilterToMatchesOnly(): void {
    this.logsSearchMode.update(mode => {
      const next = { ...mode, filterToMatchesOnly: !mode.filterToMatchesOnly };
      this.persistSearchMode(next);
      return next;
    });

    if (!this.isFollowing()) {
      return;
    }

    // Wait for the virtualizer to pick up the new (filtered/unfiltered) line count before snapping down.
    afterNextRender(() => this.scrollToBottom(), { injector: this.injector });
  }

  nextMatch(): void {
    const total = this.logMatches().length;
    if (total === 0) {
      return;
    }

    if (!this.isSearchNavigationPrimed) {
      this.isSearchNavigationPrimed = true;
      this.currentMatchIndex.set(normalizeSearchMatchIndex(this.currentMatchIndex(), total));
      this.scrollCurrentMatchIntoView();
      return;
    }

    this.currentMatchIndex.set(normalizeSearchMatchIndex(this.currentMatchIndex() + 1, total));
    this.scrollCurrentMatchIntoView();
  }

  prevMatch(): void {
    const total = this.logMatches().length;
    if (total === 0) {
      return;
    }

    if (!this.isSearchNavigationPrimed) {
      this.isSearchNavigationPrimed = true;
      this.currentMatchIndex.set(normalizeSearchMatchIndex(this.currentMatchIndex(), total));
      this.scrollCurrentMatchIntoView();
      return;
    }

    this.currentMatchIndex.set(normalizeSearchMatchIndex(this.currentMatchIndex() - 1, total));
    this.scrollCurrentMatchIntoView();
  }

  toggleLogOptions(event?: MouseEvent): void {
    event?.stopPropagation();
    this.showLogOptions.update(value => !value);
  }

  setFollowLogs(value: boolean): void {
    this.followChangeVersion += 1;
    if (!value) {
      this.forceScrollToBottomOnNextBatch = false;
      this.cancelAutoScroll();
    }
    if (this.externalLogs() !== null) {
      this.pendingExternalFollow = value;
      this.externalFollowChange.emit(value);
      return;
    }

    this.internalFollow.set(value);
  }

  closeLogOptions(): void {
    this.showLogOptions.set(false);
  }

  toggleLogTimestamps(): void {
    if (this.externalDisplayOptions() !== null) {
      this.updateExternalDisplayOptions({ showTimestamps: !this.displayOptions().showTimestamps });
      return;
    }
    this.showLogTimestamps.update(value => {
      const next = !value;
      this.localStorage.set(LOGS_STORAGE_KEYS.SHOW_TIMESTAMPS, next ? 'true' : 'false');
      return next;
    });
  }

  toggleWrapLines(): void {
    if (this.externalDisplayOptions() !== null) {
      this.updateExternalDisplayOptions({ wrapLines: !this.displayOptions().wrapLines });
      return;
    }
    this.wrapLogLines.update(value => {
      const next = !value;
      this.localStorage.set(LOGS_STORAGE_KEYS.WRAP_LINES, next ? 'true' : 'false');
      return next;
    });
  }

  toggleConvertDatesToLocal(): void {
    if (this.externalDisplayOptions() !== null) {
      this.updateExternalDisplayOptions({ localDates: !this.displayOptions().localDates });
      this.selectNearestMatchFromViewport();
      return;
    }

    this.convertDatesToLocal.update(value => {
      const next = !value;
      this.localStorage.set(LOGS_STORAGE_KEYS.LOCAL_DATES, next ? 'true' : 'false');
      return next;
    });

    this.selectNearestMatchFromViewport();
  }

  toggleStructuredLogs(): void {
    if (this.externalDisplayOptions() !== null) {
      this.updateExternalDisplayOptions({ structuredLogs: !this.displayOptions().structuredLogs });
      return;
    }
    this.structuredLogs.update(value => {
      this.localStorage.set(LOGS_STORAGE_KEYS.STRUCTURED_LOGS, value ? 'false' : 'true');
      return !value;
    });
  }

  toggleSeverityColors(): void {
    const next = !this.displayOptions().severityColors;
    if (this.externalDisplayOptions() !== null) {
      this.updateExternalDisplayOptions({ severityColors: next });
      return;
    }
    this.severityColors.set(next);
    this.localStorage.set(LOGS_STORAGE_KEYS.SEVERITY_COLORS, String(next));
  }

  async onTailLinesChange(nextValue: number): Promise<void> {
    if (!this.tailLineOptions().includes(nextValue) || nextValue === this.selectedTailLines()) {
      return;
    }

    this.logTailLines.set(nextValue);
    this.localStorage.set(LOGS_STORAGE_KEYS.TAIL_LINES, String(nextValue));
    this.logs.set([]);
    this.currentMatchIndex.set(0);
    this.isSearchNavigationPrimed = false;
    this.clearChannelBuffers();

    const id = this.currentContainerId;
    if (!id) {
      return;
    }

    this.clearReconnectTimer();
    await this.restartLogsStream(id, this.getClearedSince(id));
  }

  onMaxLogEntriesChange(nextValue: number): void {
    if (!this.maxLogEntryOptions().includes(nextValue)) {
      return;
    }

    this.externalMaxLogEntriesChange.emit(nextValue);
  }

  async openInNewWindow(): Promise<void> {
    try {
      await this.electronApi.openContainerLogsWindow(this.containerId());
    } catch (error) {
      this.streamError.emit(error instanceof Error ? error.message : 'Could not open logs window.');
    }
  }

  readonly exportMatchIndices = computed(() =>
    this.logsSearchTerm().trim() ? new Set(this.logMatches().map(match => match.logIndex)) : null
  );
  readonly exportCount = computed(() => this.exportMatchIndices()?.size ?? this.visibleLogLines().length);

  exportLogs(): void {
    const indices = this.exportMatchIndices();
    const visible = new Set(
      this.visibleLogLines()
        .filter((_, index) => !indices || indices.has(index))
        .map(line => line.key)
    );
    const rows = this.logEntries().filter(entry => visible.has(this.logEntryKey(entry)));
    if (!rows.length) return;
    const text = rows
      .map(entry => {
        const message = this.stripDockerTimestampPrefix(entry.raw);
        const timestamp =
          message === entry.raw ? entry.timestamp : entry.raw.slice(0, entry.raw.length - message.length).trim();
        return [
          timestamp,
          entry.containerName ?? (this.containerName() || this.containerId()),
          this.stripAnsi(message)
        ].join(' ');
      })
      .join('\n');
    const url = URL.createObjectURL(new Blob([text, '\n'], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    const name = (this.containerName() || this.containerId()).replace(/[^a-zA-Z0-9_.-]/g, '_');
    const timestamp = new Date().toISOString().replaceAll(':', '-');
    link.download = this.externalLogs() === null ? `${name}-${timestamp}.txt` : 'container-logs.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async copyLogs(): Promise<void> {
    // Copy the currently visible (filtered, when enabled) log lines to the clipboard.
    const visibleKeys = new Set(this.visibleLogLines().map(line => line.key));
    const content = this.displayOptions().structuredLogs
      ? this.logEntries()
          .filter(entry => visibleKeys.has(this.logEntryKey(entry)))
          .map(entry => entry.raw)
          .join('\n')
      : this.visibleLogLines()
          .map(line => line.plainWithPrefix)
          .join('\n');
    if (!content) {
      this.copyButtonLabel.set('No Logs');
      this.scheduleCopyButtonReset();
      return;
    }

    try {
      await navigator.clipboard.writeText(content);
      this.copyButtonLabel.set('Copied');
    } catch {
      this.copyButtonLabel.set('Copy Failed');
    }

    this.scheduleCopyButtonReset();
  }

  clearLogs(): void {
    if (this.logEntries().length === 0) {
      this.clearButtonLabel.set('No Logs');
      this.scheduleClearButtonReset();
      return;
    }

    if (this.externalLogs() !== null) {
      this.externalClear.emit();
      return;
    }

    this.logs.set([]);
    this.clearChannelBuffers();

    const id = this.containerId();
    if (id) {
      const since = Math.floor(Date.now() / 1000);
      this.localStorage.set(`${LOGS_STORAGE_KEYS.CLEARED_SINCE_PREFIX}${id}`, String(since));
      this.clearReconnectTimer();
      void this.restartLogsStream(id, since);
    }

    this.notifyLogsCleared();
  }

  notifyLogsCleared(): void {
    this.currentMatchIndex.set(0);
    this.isSearchNavigationPrimed = false;
    this.clearButtonLabel.set('Cleared');
    this.scheduleClearButtonReset();
  }

  onPanelScroll(): void {
    const area = this.tabScrollArea()?.nativeElement;
    if (!area || this.logEntries().length === 0) {
      this.isScrollable.set(false);
      return;
    }
    this.isScrollable.set(area.scrollHeight > area.clientHeight);
    if (this.isProgrammaticScrolling || this.isBootstrappingLogs) {
      return;
    }
    const nearBottom = this.isPanelNearBottom();
    // Virtualized row measurements and log replay can move the viewport without user input.
    if (this.isFollowing() && !nearBottom && !this.isPointerScrolling) {
      this.requestScrollToBottom();
      return;
    }
    if (!nearBottom && this.isPointerScrolling) {
      this.setFollowLogs(false);
    }
    this.setNearBottom(nearBottom);
  }

  onPanelPointerDown(): void {
    this.isPointerScrolling = true;
  }

  onPanelPointerUp(): void {
    this.isPointerScrolling = false;
  }

  onPanelKeydown(event: KeyboardEvent): void {
    if (['ArrowUp', 'PageUp', 'Home'].includes(event.key) || (event.key === ' ' && event.shiftKey)) {
      this.setFollowLogs(false);
    }
  }

  onUserWheel(event: WheelEvent): void {
    if (event.deltaY >= 0 || !this.isFollowing()) {
      return;
    }

    this.cancelAutoScroll();
    this.setFollowLogs(false);
  }

  scrollToTop(): void {
    const area = this.tabScrollArea()?.nativeElement;
    if (!area) {
      return;
    }

    this.setFollowLogs(false);
    area.scrollTop = 0;
    this.setNearBottom(false);
  }

  getScrollAreaElement(): HTMLElement | null {
    return this.tabScrollArea()?.nativeElement ?? null;
  }

  captureScrollAnchor(): LogScrollAnchor | null {
    const area = this.getScrollAreaElement();
    if (!area) {
      return null;
    }

    const scrollTop = area.scrollTop - this.scrollAnchorCorrection();
    const item = this.virtualizer.getVirtualItemForOffset(scrollTop);
    const key = item ? this.renderedLogLines()[item.index]?.key : undefined;
    return item && key ? { key, offset: scrollTop - item.start } : null;
  }

  restoreScrollAnchor(anchor: LogScrollAnchor): void {
    if (!anchor.key) {
      return;
    }

    afterNextRender(
      () => {
        const area = this.getScrollAreaElement();
        if (!area) {
          return;
        }

        // Rows are virtualized, so resolve the anchor from measurements instead of rendered DOM rows.
        const index = this.renderedLogLines().findIndex(line => line.key === anchor.key);
        const start = index >= 0 ? this.virtualizer.getOffsetForIndex(index, 'start')?.[0] : undefined;
        const target = start === undefined ? 0 : Math.max(start + anchor.offset, 0);
        const shouldScroll = area.scrollTop !== target;
        if (shouldScroll) {
          area.scrollTop = target;
        }
        // Browsers quantize scrollTop, so shift rows by the remainder to keep them visually still.
        const remainder = area.scrollTop - target;
        this.scrollAnchorCorrection.set(Math.abs(remainder) < 1 ? remainder : 0);
        if (shouldScroll) {
          // Sync the virtualizer now; the native scroll event arrives a frame later and leaves a blank frame.
          area.dispatchEvent(new Event('scroll'));
          return;
        }
        this.onPanelScroll();
      },
      { injector: this.injector }
    );
  }

  scrollToBottom(): void {
    const area = this.tabScrollArea()?.nativeElement;
    if (!area) {
      return;
    }

    this.scrollAnchorCorrection.set(0);
    area.scrollTop = area.scrollHeight;
    this.setNearBottom(true);

    if (this.externalLogs() !== null) {
      this.pendingExternalFollow = true;
      this.externalFollowChange.emit(true);
    }
  }

  private scrollCurrentMatchIntoView(): void {
    const panel = this.tabScrollArea()?.nativeElement;
    const current = this.currentMatch();
    if (!panel || !current) {
      return;
    }

    // Jumping to a match is user navigation; Follow resumes if the match lands at the bottom.
    const resumeFollow = this.isFollowing();
    if (resumeFollow) {
      this.setFollowLogs(false);
    }
    const settle = (): void => {
      this.onPanelScroll();
      if (resumeFollow && this.isPanelNearBottom()) {
        this.setFollowLogs(true);
      }
    };

    // Wait for the render that moves the current-match highlight before measuring it.
    afterNextRender(() => this.revealMatch(current.logIndex, settle, true), { injector: this.injector });
  }

  private revealMatch(logIndex: number, settle: () => void, allowIndexScroll: boolean): void {
    const panel = this.tabScrollArea()?.nativeElement;
    if (!panel || this.isDisposed) {
      return;
    }

    const row = panel.querySelector<HTMLElement>(`.log-line[data-index="${logIndex}"]`);
    if (!row) {
      if (!allowIndexScroll) {
        settle();
        return;
      }
      // Off-screen rows are not rendered; the virtualizer keeps correcting until their measured size settles.
      this.virtualizer.scrollToIndex(logIndex, { align: 'center' });
      requestAnimationFrame(() => requestAnimationFrame(() => this.revealMatch(logIndex, settle, false)));
      return;
    }

    this.virtualizer.cancelScroll();
    // Target the match itself so it stays visible even when its row is taller than the viewport.
    const target = row.querySelector<HTMLElement>('mark.search-match.current') ?? row;
    const panelRect = panel.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    // Like browser find: keep the viewport still while the next match is already fully visible.
    if (targetRect.top < panelRect.top || targetRect.bottom > panelRect.bottom) {
      const offsetInPanel = targetRect.top - panelRect.top + panel.scrollTop;
      const targetTop = offsetInPanel - panel.clientHeight / 2 + targetRect.height / 2;
      const maxTop = Math.max(panel.scrollHeight - panel.clientHeight, 0);
      panel.scrollTop = Math.max(0, Math.min(targetTop, maxTop));
    }
    requestAnimationFrame(settle);
  }

  private selectNearestMatchFromViewport(scrollIfNotVisible = true): void {
    const matches = this.logMatches();
    const panel = this.tabScrollArea()?.nativeElement;
    if (matches.length === 0 || !panel) {
      this.currentMatchIndex.set(0);
      this.isSearchNavigationPrimed = false;
      return;
    }

    const panelRect = panel.getBoundingClientRect();
    const renderedRows = new Map<number, HTMLElement>();
    panel.querySelectorAll<HTMLElement>('.log-line[data-index]').forEach(row => {
      const index = Number(row.dataset['index']);
      if (Number.isFinite(index)) {
        renderedRows.set(index, row);
      }
    });

    const visibleMatch = matches.findIndex(match => {
      const row = renderedRows.get(match.logIndex);
      if (!row) {
        return false;
      }
      const rect = row.getBoundingClientRect();
      return rect.bottom > panelRect.top && rect.top < panelRect.bottom;
    });

    this.currentMatchIndex.set(Math.max(visibleMatch, 0));
    this.isSearchNavigationPrimed = true;
    if (visibleMatch < 0 && scrollIfNotVisible) {
      this.scrollCurrentMatchIntoView();
    }
  }

  private isPanelNearBottom(): boolean {
    const element = this.tabScrollArea()?.nativeElement;
    if (!element) {
      return this.isNearBottom();
    }

    const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
    // Once paused, resume only at the bottom, not inside the Follow tolerance.
    return this.isFollowing() ? distanceFromBottom < 28 : distanceFromBottom <= 1;
  }

  private renderHighlightedAnsiLine(
    line: DisplayLogLine,
    marks: { start: number; end: number; current: boolean }[]
  ): string {
    if (marks.length === 0) {
      return line.htmlWithPrefix;
    }

    const timestampPrefixSegment: StyledTextSegment = {
      text: line.timestampPrefix,
      fgClass: null,
      fgColorHex: null,
      bold: false,
      extraClass: 'log-timestamp'
    };
    const containerPrefixSegment: StyledTextSegment = {
      text: line.containerPrefix,
      fgClass: null,
      fgColorHex: null,
      bold: true,
      extraClass: `log-container-prefix${line.containerColorClass ? ` ${line.containerColorClass}` : ''}`
    };

    const styledSegments: StyledTextSegment[] = [timestampPrefixSegment, containerPrefixSegment, ...line.segments];

    const normalizedMarks = [...marks].sort((a, b) => a.start - b.start);
    let markIndex = 0;
    let globalOffset = 0;
    let html = '';

    for (const segment of styledSegments) {
      const segmentLength = segment.text.length;
      if (segmentLength === 0) {
        continue;
      }

      const segmentStart = globalOffset;
      const segmentEnd = segmentStart + segmentLength;
      let localCursor = 0;

      while (localCursor < segmentLength) {
        const absoluteCursor = segmentStart + localCursor;

        while (markIndex < normalizedMarks.length && normalizedMarks[markIndex]!.end <= absoluteCursor) {
          markIndex += 1;
        }

        const activeMark = normalizedMarks[markIndex];
        if (!activeMark || activeMark.start >= segmentEnd) {
          html += this.renderStyledText(segment.text.slice(localCursor), segment);
          break;
        }

        if (activeMark.start > absoluteCursor) {
          const nextLocal = Math.min(segmentLength, activeMark.start - segmentStart);
          html += this.renderStyledText(segment.text.slice(localCursor, nextLocal), segment);
          localCursor = nextLocal;
          continue;
        }

        const markedEndLocal = Math.min(segmentLength, activeMark.end - segmentStart);
        if (absoluteCursor === activeMark.start) {
          const markedClass = activeMark.current ? 'search-match current' : 'search-match';
          html += `<mark class="${markedClass}">`;
        }
        html += this.renderStyledText(segment.text.slice(localCursor, markedEndLocal), segment, false);
        localCursor = markedEndLocal;

        if (segmentStart + localCursor >= activeMark.end) {
          html += '</mark>';
          markIndex += 1;
        }
      }

      globalOffset = segmentEnd;
    }

    return html;
  }

  private renderPrefixHtml(prefix: string): string {
    if (!prefix) {
      return '';
    }

    return `<span class="log-timestamp">${escapeSearchHtml(prefix)}</span>`;
  }

  private renderContainerPrefixHtml(prefix: string, colorClass: string | undefined): string {
    if (!prefix) {
      return '';
    }

    const classes = `log-container-prefix${colorClass ? ` ${colorClass}` : ''}`;
    return `<span class="${classes}">${escapeSearchHtml(prefix)}</span>`;
  }

  private renderStyledText(segmentText: string, style: StyledTextSegment, linkify = true): string {
    if (!segmentText) {
      return '';
    }

    const classes: string[] = ['ansi'];
    if (style.fgClass) {
      classes.push(style.fgClass);
    }
    if (style.bold) {
      classes.push('ansi-bold');
    }
    if (style.extraClass) {
      classes.push(style.extraClass);
    }

    const hasStyle = style.fgClass !== null || style.fgColorHex !== null || style.bold || Boolean(style.extraClass);
    const styleAttribute = style.fgColorHex ? ` style="color:${style.fgColorHex}"` : '';

    const renderPart = (text: string): string => {
      if (!text) {
        return '';
      }

      const escaped = escapeSearchHtml(text);

      return hasStyle ? `<span class="${classes.join(' ')}"${styleAttribute}>${escaped}</span>` : escaped;
    };

    return linkify ? this.renderUrls(segmentText, renderPart) : renderPart(segmentText);
  }

  private renderUrls(text: string, renderText: (text: string) => string): string {
    this.urlPattern.lastIndex = 0;

    let html = '';
    let lastIndex = 0;
    let match = this.urlPattern.exec(text);

    while (match) {
      const rawUrl = match[0];
      const urlStart = match.index;

      let url = rawUrl.replace(/\\:\/\//, '://');

      // Remove punctuation that is usually not part of the URL.
      const trailingMatch = /[.,;:!?)}\]]+$/.exec(url);
      const trailing = trailingMatch?.[0] ?? '';

      if (trailing) {
        url = url.slice(0, -trailing.length);
      }

      html += renderText(text.slice(lastIndex, urlStart));

      if (url) {
        const escapedUrl = escapeSearchHtml(url);

        html += `<a class="log-url" href="${escapedUrl}">${escapedUrl}<span class="mat-icon-filled" aria-hidden="true">open_in_new</span></a>`;
      }

      if (trailing) {
        html += renderText(trailing);
      }

      lastIndex = urlStart + rawUrl.length;
      match = this.urlPattern.exec(text);
    }

    html += renderText(text.slice(lastIndex));

    return html;
  }

  onLogClick(event: MouseEvent): void {
    const target = event.target;

    if (!(target instanceof HTMLElement)) {
      return;
    }

    const link = target.closest<HTMLAnchorElement>('a.log-url');
    if (!link) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const url = link.getAttribute('href');
    if (!url) {
      return;
    }

    this.electronApi.openExternalUrl(url);
  }

  private ansiToStyledSegments(value: string): StyledTextSegment[] {
    const pattern = this.ansiCodePattern;
    let fgClass: string | null = null;
    let fgColorHex: string | null = null;
    let bold = false;
    let lastIndex = 0;
    const segments: StyledTextSegment[] = [];

    const pushText = (text: string): void => {
      if (!text) {
        return;
      }

      segments.push({ text, fgClass, fgColorHex, bold });
    };

    let match = pattern.exec(value);
    while (match) {
      pushText(value.slice(lastIndex, match.index));

      const codes = (match[1] ?? '0')
        .split(';')
        .filter(part => part.length > 0)
        .map(part => Number.parseInt(part, 10))
        .filter(code => Number.isFinite(code));

      const normalizedCodes = codes.length === 0 ? [0] : codes;
      for (let idx = 0; idx < normalizedCodes.length; idx += 1) {
        const code = normalizedCodes[idx] ?? 0;
        if (code === 0) {
          fgClass = null;
          fgColorHex = null;
          bold = false;
          continue;
        }

        if (code === 1) {
          bold = true;
          continue;
        }

        if (code === 22) {
          bold = false;
          continue;
        }

        if (code === 39) {
          fgClass = null;
          fgColorHex = null;
          continue;
        }

        if (code === 38) {
          const mode = normalizedCodes[idx + 1];
          if (mode === 5) {
            const colorIndex = normalizedCodes[idx + 2];
            if (Number.isFinite(colorIndex)) {
              fgClass = `ansi-fg-xterm-${colorIndex}`;
              fgColorHex = null;
            }

            idx += 2;
            continue;
          }

          if (mode === 2) {
            const r = normalizedCodes[idx + 2];
            const g = normalizedCodes[idx + 3];
            const b = normalizedCodes[idx + 4];
            if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
              fgClass = null;
              fgColorHex = this.rgbToHex(r, g, b);
            }

            idx += 4;
          }

          continue;
        }

        if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
          fgClass = `ansi-fg-${code}`;
          fgColorHex = null;
        }
      }

      lastIndex = match.index + match[0].length;
      match = pattern.exec(value);
    }

    pushText(value.slice(lastIndex));
    return segments;
  }

  private isWholeWordBoundary(line: string, start: number, end: number): boolean {
    const before = start > 0 ? (line[start - 1] ?? '') : '';
    const after = end < line.length ? (line[end] ?? '') : '';

    const wordChar = /[A-Za-z0-9_]/;
    const leftOk = before === '' || !wordChar.test(before);
    const rightOk = after === '' || !wordChar.test(after);

    return leftOk && rightOk;
  }

  private stripAnsi(value: string): string {
    return value.replace(this.ansiStripPattern, '');
  }

  private stripDockerTimestampPrefix(value: string): string {
    return value.replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\s+/, '');
  }

  private convertIsoDatesToLocal(value: string): string {
    this.isoDatePattern.lastIndex = 0;

    return value.replace(this.isoDatePattern, match => {
      const normalized = match
        .replace(/\s+UTC$/, 'Z')
        .replace(/\s+([+-]\d{2}:?\d{2})$/, '$1')
        .replace(' ', 'T');

      const parsed = new Date(normalized);

      if (Number.isNaN(parsed.getTime())) {
        return match;
      }

      return this.formatLocalDate(parsed, match.includes('.'));
    });
  }

  private formatLocalDate(date: Date, withMilliseconds: boolean): string {
    const pad = (value: number, size = 2) => String(value).padStart(size, '0');

    const offsetMinutes = -date.getTimezoneOffset();
    const offsetSign = offsetMinutes < 0 ? '-' : '+';
    const absoluteOffset = Math.abs(offsetMinutes);
    const offset = `${offsetSign}${pad(Math.floor(absoluteOffset / 60))}:${pad(absoluteOffset % 60)}`;
    const fraction = withMilliseconds ? `.${pad(date.getMilliseconds(), 3)}` : '';

    return (
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
      ` ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${fraction} (${offset})`
    );
  }

  private rgbToHex(r: number, g: number, b: number): string {
    const clamp = (value: number) => Math.max(0, Math.min(255, Math.trunc(value)));
    const toHex = (value: number) => clamp(value).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  private async bindContainer(containerId: string): Promise<void> {
    if (this.currentContainerId === containerId) {
      return;
    }

    this.currentContainerId = containerId;
    this.resetLogsBootstrapState();
    this.logs.set([]);
    this.currentMatchIndex.set(0);
    this.isSearchNavigationPrimed = false;
    this.clearChannelBuffers();
    this.forceScrollToBottomOnNextBatch = true;
    this.clearReconnectTimer();
    this.reconnectAttempts = 0;
    this.isLoading.set(true);

    try {
      await this.stopLogsStream();
      await this.startLogsStreamForContainer(containerId);
    } catch {
      this.isLoading.set(false);
      this.scheduleLogsReconnect();
    }
  }

  private onStreamEvent(event: DockerStreamEventEnvelope): void {
    if (event.kind !== 'logs') {
      return;
    }

    this.handleLogsEvent(event);
  }

  private handleLogsEvent(event: DockerStreamEventEnvelope): void {
    const expectedStreamId = this.logsStreamId();
    if (!expectedStreamId || event.streamId !== expectedStreamId) {
      return;
    }

    if (event.type === 'error') {
      this.isLoading.set(false);
      if (this.isContainerUnavailableMessage(event.error)) {
        this.unavailable.emit();
        return;
      }

      this.streamError.emit(event.error ?? 'Log stream error.');
      this.logsStreamId.set(null);
      this.resetLogsBootstrapState();
      this.scheduleLogsReconnect();
      return;
    }

    if (event.type === 'end') {
      this.isLoading.set(false);
      this.flushChannelBuffer('stdout', event.timestamp, this.shouldStickBottom());
      this.flushChannelBuffer('stderr', event.timestamp, this.shouldStickBottom());
      this.flushChannelBuffer('unknown', event.timestamp, this.shouldStickBottom());
      this.logsStreamId.set(null);
      if (this.isBootstrappingLogs) {
        this.scheduleLogsBootstrapSettle();
      }
      this.scheduleLogsReconnect();
      return;
    }

    if (event.type !== 'data') {
      return;
    }

    const text = typeof event.data === 'string' ? event.data : '';
    if (text.length === 0) {
      return;
    }

    this.isLoading.set(false);
    if (this.isBootstrappingLogs) {
      this.scheduleLogsBootstrapSettle();
    }
    const channel = event.channel ?? 'stdout';
    this.appendLogChunk(channel, text, event.timestamp);
  }

  private appendLogChunk(channel: DockerLogChannel, chunk: string, timestamp: string): void {
    const key = channel === 'stderr' ? 'stderr' : 'stdout';
    const combined = `${this.chunkBufferByChannel[key]}${chunk}`;
    const lines = combined.split(/\r?\n/);
    this.chunkBufferByChannel[key] = lines.pop() ?? '';

    const shouldStickBottom = this.shouldStickBottom();
    const entries: ContainerLogEntry[] = lines.map(line => ({
      raw: line,
      channel,
      timestamp
    }));

    if (entries.length > 0) {
      this.appendLogEntries(entries, shouldStickBottom);
    }
  }

  private flushChannelBuffer(
    key: 'stdout' | 'stderr' | 'unknown',
    timestamp: string,
    shouldStickBottom: boolean
  ): void {
    const pending = this.chunkBufferByChannel[key];
    if (!pending) {
      return;
    }

    this.chunkBufferByChannel[key] = '';
    const channel: DockerLogChannel = key === 'stderr' ? 'stderr' : 'stdout';
    this.appendLogEntries([{ raw: pending, channel, timestamp }], shouldStickBottom);
  }

  private shouldStickBottom(): boolean {
    return this.isFollowing() || this.forceScrollToBottomOnNextBatch;
  }

  private appendLogEntries(entries: ContainerLogEntry[], shouldStickBottom: boolean): void {
    const currentLogs = this.logs();
    const maxLines = Math.max(this.logTailLines(), 1);
    const removedLineCount = Math.max(currentLogs.length + entries.length - maxLines, 0);
    const anchor = !shouldStickBottom && removedLineCount > 0 ? this.captureScrollAnchor() : null;

    this.logs.update(current => {
      const merged = [...current, ...entries];
      return merged.slice(Math.max(merged.length - maxLines, 0));
    });

    if (anchor) {
      this.restoreScrollAnchor(anchor);
    }

    if (!this.isSearchNavigationPrimed && this.logsSearchTerm().trim().length > 0) {
      queueMicrotask(() => this.selectNearestMatchFromViewport(!this.isFollowing()));
    }

    if (shouldStickBottom) {
      this.requestScrollToBottom();
    }
  }

  private requestScrollToBottom(): void {
    const element = this.getScrollAreaElement();
    if (!element) {
      this.forceScrollToBottomOnNextBatch = true;
      return;
    }

    this.forceScrollToBottomOnNextBatch = false;
    this.cancelAutoScroll();
    this.isProgrammaticScrolling = true;
    this.autoScrollFrame = requestAnimationFrame(() => {
      this.autoScrollFrame = requestAnimationFrame(() => {
        this.autoScrollFrame = null;
        if (this.isDisposed || !this.isProgrammaticScrolling) {
          return;
        }
        this.scrollAnchorCorrection.set(0);
        element.scrollTop = element.scrollHeight;
        this.setNearBottom(true);
        this.autoScrollReleaseFrame = requestAnimationFrame(() => {
          this.autoScrollReleaseFrame = null;
          this.isProgrammaticScrolling = false;
        });
      });
    });
  }

  private cancelAutoScroll(): void {
    if (this.autoScrollFrame !== null) {
      cancelAnimationFrame(this.autoScrollFrame);
      this.autoScrollFrame = null;
    }
    if (this.autoScrollReleaseFrame !== null) {
      cancelAnimationFrame(this.autoScrollReleaseFrame);
      this.autoScrollReleaseFrame = null;
    }
    this.isProgrammaticScrolling = false;
  }

  private setNearBottom(value: boolean): void {
    if (this.externalLogs() === null && this.internalFollow() !== value) {
      this.internalFollow.set(value);
    }

    if (this.isNearBottom() === value) {
      return;
    }

    this.isNearBottom.set(value);
    if (this.externalLogs() !== null) {
      this.pendingExternalFollow = value;
    }
    this.nearBottomChange.emit(value);
  }

  readonly followEnabled = computed(() =>
    this.externalLogs() !== null ? this.externalFollow() : this.internalFollow()
  );

  private isFollowing(): boolean {
    return this.pendingExternalFollow ?? this.followEnabled();
  }

  private persistSearchMode(mode: LogsSearchMode): void {
    const storageKeys = this.externalSearchModeStorageKeys();
    if (!storageKeys) {
      return;
    }

    if (storageKeys.caseSensitive) {
      this.sessionStorage.set(storageKeys.caseSensitive, mode.caseSensitive ? 'true' : 'false');
    }
    if (storageKeys.wholeWord) {
      this.sessionStorage.set(storageKeys.wholeWord, mode.wholeWord ? 'true' : 'false');
    }
    if (storageKeys.regex) {
      this.sessionStorage.set(storageKeys.regex, mode.regex ? 'true' : 'false');
    }
    if (storageKeys.filterToMatchesOnly) {
      this.sessionStorage.set(storageKeys.filterToMatchesOnly, mode.filterToMatchesOnly ? 'true' : 'false');
    }
  }

  private logEntryKey(entry: ContainerLogEntry): string {
    const existingKey = this.logEntryKeys.get(entry);
    if (existingKey) {
      return existingKey;
    }

    const key = String(this.nextLogEntryKey);
    this.nextLogEntryKey += 1;
    this.logEntryKeys.set(entry, key);
    return key;
  }

  private clearChannelBuffers(): void {
    this.chunkBufferByChannel['stdout'] = '';
    this.chunkBufferByChannel['stderr'] = '';
    this.chunkBufferByChannel['unknown'] = '';
  }

  private scheduleLogsReconnect(): void {
    if (this.isDisposed) {
      return;
    }

    if (this.logsStreamId()) {
      return;
    }

    // if(this.reconnectAttempts >= LogsTabComponent.MAX_RECONNECT_ATTEMPTS) {
    //   this.streamError.emit('Log stream lost after multiple attempts. Please refresh the page or restart the container.');
    //   return;
    // }

    this.reconnectAttempts += 1;
    this.clearReconnectTimer();
    this.reconnectLogsTimer = setTimeout(() => {
      void this.tryReconnectLogsStream();
    }, 1200);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectLogsTimer) {
      clearTimeout(this.reconnectLogsTimer);
      this.reconnectLogsTimer = null;
    }
  }

  private beginLogsBootstrap(): void {
    this.isBootstrappingLogs = true;
    this.forceScrollToBottomOnNextBatch = true;
    this.scheduleLogsBootstrapSettle();
  }

  private scheduleLogsBootstrapSettle(): void {
    if (this.isDisposed) {
      return;
    }
    this.clearLogsBootstrapTimer();
    this.logsBootstrapTimer = setTimeout(() => {
      this.logsBootstrapTimer = null;
      this.isLoading.set(false);

      if (this.isDisposed) {
        return;
      }

      if (this.isFollowing() || this.forceScrollToBottomOnNextBatch) {
        this.scrollToBottom();
      }
      this.isBootstrappingLogs = false;
      this.onPanelScroll();
    }, LogsTabComponent.LOGS_BOOTSTRAP_SETTLE_MS);
  }

  private clearLogsBootstrapTimer(): void {
    if (!this.logsBootstrapTimer) {
      return;
    }

    clearTimeout(this.logsBootstrapTimer);
    this.logsBootstrapTimer = null;
  }

  private resetLogsBootstrapState(): void {
    this.clearLogsBootstrapTimer();
    this.isBootstrappingLogs = false;
  }

  private async startLogsStreamForContainer(containerId: string): Promise<void> {
    if (this.logsStreamId()) {
      return;
    }

    this.beginLogsBootstrap();
    const since = this.getClearedSince(containerId);
    const logs = await this.dockerApi.startLogsStream(containerId, since, this.logTailLines());
    this.logsStreamId.set(logs.streamId);
    this.reconnectAttempts = 0;
  }

  private async stopLogsStream(): Promise<void> {
    const logsStreamId = this.logsStreamId();
    this.logsStreamId.set(null);
    this.resetLogsBootstrapState();

    if (logsStreamId) {
      await this.dockerApi.stopStream(logsStreamId);
    }
  }

  private async restartLogsStream(containerId: string, since?: number): Promise<void> {
    try {
      const currentStream = this.logsStreamId();
      if (currentStream) {
        await this.dockerApi.stopStream(currentStream);
      }

      this.logsStreamId.set(null);
      this.beginLogsBootstrap();

      const logs = await this.dockerApi.startLogsStream(containerId, since, this.logTailLines());
      this.logsStreamId.set(logs.streamId);
      this.clearChannelBuffers();
      this.reconnectAttempts = 0;
    } catch {
      this.scheduleLogsReconnect();
    }
  }

  private async tryReconnectLogsStream(): Promise<void> {
    if (this.isDisposed || this.logsStreamId()) {
      return;
    }

    const id = this.currentContainerId;
    if (!id) {
      return;
    }

    try {
      const containers = await this.dockerApi.listContainers();
      const current = containers.find(item => item.Id === id);

      if (!current) {
        this.unavailable.emit();
        return;
      }

      if (current.State !== 'running') {
        this.scheduleLogsReconnect();
        return;
      }

      const since = this.getClearedSince(id);
      const logs = await this.dockerApi.startLogsStream(id, since, this.logTailLines());
      this.logsStreamId.set(logs.streamId);
      this.clearChannelBuffers();
      this.reconnectAttempts = 0;
    } catch {
      this.scheduleLogsReconnect();
    }
  }

  private isContainerUnavailableMessage(message: string | null | undefined): boolean {
    if (!message) {
      return false;
    }

    return /no such container|container not found|not found|removed/i.test(message);
  }

  private getClearedSince(containerId: string): number | undefined {
    const key = `${LOGS_STORAGE_KEYS.CLEARED_SINCE_PREFIX}${containerId}`;
    const raw = this.localStorage.getNumber(key);
    if (!raw) {
      return undefined;
    }
    const parsed = Number.parseInt(String(raw), 10);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  private scheduleCopyButtonReset(): void {
    if (this.copyResetTimer) {
      clearTimeout(this.copyResetTimer);
    }

    this.copyResetTimer = setTimeout(() => {
      this.copyButtonLabel.set('Copy');
    }, 1200);
  }

  private scheduleClearButtonReset(): void {
    if (this.clearResetTimer) {
      clearTimeout(this.clearResetTimer);
    }

    this.clearResetTimer = setTimeout(() => {
      this.clearButtonLabel.set('Clear Logs');
    }, 1200);
  }

  private clearActionTimers(): void {
    if (this.copyResetTimer) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }

    if (this.clearResetTimer) {
      clearTimeout(this.clearResetTimer);
      this.clearResetTimer = null;
    }
  }

  private clearSearchDebounceTimer(): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }
  }

  private scheduleExternalInitialFollowComplete(): void {
    if (this.externalInitialFollowTimer) {
      return;
    }

    this.externalInitialFollowTimer = setTimeout(() => {
      this.externalInitialFollowTimer = null;
      this.externalInitialFollowComplete.emit();
    }, LogsTabComponent.EXTERNAL_INITIAL_FOLLOW_MS);
  }

  private clearExternalInitialFollowTimer(): void {
    if (this.externalInitialFollowTimer) {
      clearTimeout(this.externalInitialFollowTimer);
      this.externalInitialFollowTimer = null;
    }
  }

  private updateExternalDisplayOptions(update: Partial<LogsDisplayOptions>): void {
    this.externalDisplayOptionsChange.emit({ ...this.displayOptions(), ...update });
  }
}
