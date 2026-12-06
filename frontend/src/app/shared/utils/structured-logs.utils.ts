export type LogSeverity = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface StructuredLogSegment {
  text: string;
  kind: 'key' | 'value' | 'separator';
}

export interface StructuredLog {
  segments: StructuredLogSegment[];
  severity: LogSeverity | null;
}

const LOG_LEVEL_KEYS: readonly string[] = ['level', 'severity', 'log.level', 'lvl'];

const LOG_SEVERITIES: Record<string, LogSeverity> = {
  '10': 'trace',
  '20': 'debug',
  '30': 'info',
  '40': 'warn',
  '50': 'error',
  '60': 'fatal',
  trace: 'trace',
  debug: 'debug',
  info: 'info',
  information: 'info',
  warn: 'warn',
  warning: 'warn',
  err: 'error',
  error: 'error',
  fatal: 'fatal',
  critical: 'fatal'
};

function normalizeLogSeverity(level: unknown): LogSeverity | null {
  const levelKey = typeof level === 'string' || typeof level === 'number' ? String(level).toLowerCase() : '';
  return Object.hasOwn(LOG_SEVERITIES, levelKey) ? LOG_SEVERITIES[levelKey]! : null;
}

function getStructuredLogSeverity(record: object): LogSeverity | null {
  const fields = record as Record<string, unknown>;
  const matchedKey = LOG_LEVEL_KEYS.find(key => Object.hasOwn(fields, key));
  return normalizeLogSeverity(matchedKey ? fields[matchedKey] : null);
}

function parseLogContainer(source: string): object | null {
  let record: unknown;
  try {
    record = JSON.parse(source);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
  return typeof record === 'object' ? record : null;
}

function parseLogObject(source: string): object | null {
  return source.startsWith('{') && source.endsWith('}') ? parseLogContainer(source) : null;
}

const NEST_PREFIX = /^\[Nest\]\s+\d+\s+-\s+\d{1,2}\/\d{1,2}\/\d{4},\s+/;
const DATE_PREFIX = /^\d{4}[-/]\d{2}[-/]\d{2}[T ]/;
const CLOCK_PREFIX = /^\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?/;
const CLOCK_SUFFIX = /^(?:Z|[+-]\d{2}:?\d{2}| ?[AP]M)?\]?\s+/i;

function stripLogTimestamp(text: string): string {
  const start = text.startsWith('[') ? text.slice(1) : text;
  const time = start.replace(DATE_PREFIX, '');
  const clock = CLOCK_PREFIX.exec(time);
  if (!clock) return text;
  const rest = time.slice(clock[0].length);
  const suffix = CLOCK_SUFFIX.exec(rest);
  return suffix ? rest.slice(suffix[0].length).replace(/^(?:UTC|GMT)\s+/, '') : text;
}

const QUOTED_VALUES = new Map([
  ['"', /"((?:[^"\\]|\\.)*)"(?=[\s,;]|$)/y],
  ["'", /'((?:[^'\\]|\\.)*)'(?=[\s,;]|$)/y]
]);

// Scan whole tokens so markers inside a quoted message are never interpreted as fields.
function getMarkerSeverity(text: string): LogSeverity | null {
  if (!text.includes('=') && !text.includes('[')) return null;
  const tokenStart = /(?:^|[\s,;])(?=[^\s,;])(?:([\w.-]+)=)?/g;
  const bareValue = /([^\s,;]*)/y;
  let bracket: LogSeverity | null = null;
  let token: RegExpExecArray | null;
  while ((token = tokenStart.exec(text))) {
    const start = tokenStart.lastIndex;
    const pattern = QUOTED_VALUES.get(text.charAt(start)) ?? bareValue;
    pattern.lastIndex = start;
    const value = pattern.exec(text);
    if (!value) break;
    tokenStart.lastIndex = pattern.lastIndex;
    if (token[1] && LOG_LEVEL_KEYS.includes(token[1].toLowerCase())) {
      return normalizeLogSeverity(value[1]);
    }
    if (!token[1] && pattern === bareValue && !bracket) {
      bracket = normalizeLogSeverity(/^\[([a-z]+)\]$/i.exec(value[0])?.[1]);
    }
  }
  return bracket;
}

const KLOG_HEADER = /^([IWEF])\d{4}\s+\d{2}:\d{2}:\d{2}\.\d+\s+\d+\s+\S+:\d+\]/;
const REDIS_HEADER = /^\d+:[CMSX]\s+\d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2}\.\d+ ([.*#-]) /;
const LOGRUS_HEADER = /^([A-Z]{4})\[\d+\](?=\s|$)/;
const KLOG_LEVELS: Record<string, LogSeverity> = { I: 'info', W: 'warn', E: 'error', F: 'fatal' };
const REDIS_LEVELS: Record<string, LogSeverity> = { '.': 'debug', '-': 'debug', '*': 'info', '#': 'warn' };
const LOGRUS_LEVELS: Record<string, LogSeverity> = {
  TRAC: 'trace',
  DEBU: 'debug',
  INFO: 'info',
  WARN: 'warn',
  ERRO: 'error',
  FATA: 'fatal',
  PANI: 'fatal'
};

function getCompactLogSeverity(header: string): LogSeverity | null {
  const klog = KLOG_HEADER.exec(header);
  if (klog) return KLOG_LEVELS[klog[1]];
  const redis = REDIS_HEADER.exec(header);
  if (redis) return REDIS_LEVELS[redis[1]];
  const logrus = LOGRUS_HEADER.exec(header);
  return logrus ? (LOGRUS_LEVELS[logrus[1]] ?? null) : null;
}

function getLabelSeverity(header: string): LogSeverity | null {
  const pipe = /^\|\s*([a-z]+)\s*\|/i.exec(header);
  if (pipe) return normalizeLogSeverity(pipe[1]);
  if (/^[A-Z]\w*Error:(?=\s|$)/.test(header)) return 'error';
  const label = /^([a-z]+)(:?)(?=\s|$)/i.exec(header);
  if (!label) return null;
  const [, word, colon] = label;
  return colon || word === word.toUpperCase() ? normalizeLogSeverity(word) : null;
}

function getTextLogSeverity(text: string): LogSeverity | null {
  const nest = NEST_PREFIX.exec(text);
  let header = stripLogTimestamp(nest ? text.slice(nest[0].length) : text);
  if (nest && /^LOG\b/.test(header)) return 'info';
  const tag = /^\[([\w.-]+)\]\s*/.exec(header);
  if (tag) {
    // Numeric tags are PIDs, even when they coincide with numeric JSON levels.
    const severity = /^[a-z]+$/i.test(tag[1]) ? normalizeLogSeverity(tag[1]) : null;
    if (severity) return severity;
    header = header.slice(tag[0].length);
  }
  return getLabelSeverity(header) ?? getCompactLogSeverity(header) ?? getMarkerSeverity(header);
}

export function getLogSeverity(raw: string): LogSeverity | null {
  const source = raw.trim();
  // A JSON array can contain level markers inside messages. A bare [ERROR] is a text header.
  if (source.startsWith('[') && source.endsWith(']') && parseLogContainer(source)) return null;
  const record = parseLogObject(source);
  return record ? getStructuredLogSeverity(record) : getTextLogSeverity(source);
}

export function formatStructuredLog(raw: string): StructuredLog | null {
  const source = raw.trim();
  const record = parseLogObject(source);
  if (!record) {
    return null;
  }

  // Format the original tokens so large numeric IDs and duplicate fields are not rewritten.
  // JSON.parse above has already validated syntax, so primitives only need non-separator runs.
  const tokens = source.match(/"(?:[^"\\]|\\.)*"|[^\s"{}[\]:,]+|[{}[\]:,]/g) ?? [];
  const segments: StructuredLogSegment[] = [];
  let depth = 1;
  const separator = (text: string): void => {
    segments.push({ text, kind: 'separator' });
  };
  const newline = (): void => separator(`\n${'  '.repeat(Math.min(depth - 1, 8))}`);

  for (let index = 1; index < tokens.length - 1; index += 1) {
    const token = tokens[index]!;
    const previous = tokens[index - 1];
    const next = tokens[index + 1];
    if (token === ',') {
      if (depth > 1) {
        separator(',');
        newline();
      } else {
        separator(previous === '}' || previous === ']' ? '\n' : ' ');
      }
    } else if (token === ':') {
      separator(depth === 1 ? '=' : ': ');
    } else if (token === '{' || token === '[') {
      segments.push({ text: token, kind: 'value' });
      depth += 1;
      if (next !== '}' && next !== ']') {
        newline();
      }
    } else if (token === '}' || token === ']') {
      depth -= 1;
      if (previous !== '{' && previous !== '[') {
        newline();
      }
      segments.push({ text: token, kind: 'value' });
    } else {
      const isKey = next === ':';
      const key: unknown = isKey && depth === 1 ? JSON.parse(token) : null;
      const text = typeof key === 'string' && /^[\w.-]+$/.test(key) ? key : token;
      segments.push({ text, kind: isKey ? 'key' : 'value' });
    }
  }
  if (segments.length === 0) {
    segments.push({ text: '{}', kind: 'value' });
  }

  return { segments, severity: getStructuredLogSeverity(record) };
}
