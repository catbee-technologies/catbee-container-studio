export type LogSeverity = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface StructuredLogSegment {
  text: string;
  kind: 'key' | 'value' | 'separator';
}

export interface StructuredLog {
  segments: StructuredLogSegment[];
  severity: LogSeverity | null;
}

const LOG_LEVEL_KEYS = ['level', 'severity', 'log.level'] as const;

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

function parseLogObject(raw: string): object | null {
  const source = raw.trim();
  if (!source.startsWith('{') || !source.endsWith('}')) {
    return null;
  }

  let record: unknown;
  try {
    record = JSON.parse(source);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return null;
  }
  return record;
}

export function getLogSeverity(raw: string): LogSeverity | null {
  const record = parseLogObject(raw);
  if (record) {
    return getStructuredLogSeverity(record);
  }

  const field = raw.match(/(?:^|\s)(?:level|severity|log\.level)=["']?(\w+)(?=["'\s]|$)/i);
  if (field) {
    return normalizeLogSeverity(field[1]);
  }
  const bracket = raw.match(/\[(trace|debug|info|information|warn|warning|error|fatal|critical)\]/i);
  const prefix = raw.match(
    /^\s*(?:\d{4}[-/]\d{2}[-/]\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\s+)?(trace|debug|info|information|warn|warning|error|fatal|critical)(?=\s|:|$)/i
  );
  return normalizeLogSeverity(bracket?.[1] ?? prefix?.[1]);
}

export function formatStructuredLog(raw: string): StructuredLog | null {
  const record = parseLogObject(raw);
  if (!record) {
    return null;
  }
  const source = raw.trim();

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
