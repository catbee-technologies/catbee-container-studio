import { describe, expect, it } from 'vitest';
import { formatStructuredLog, getLogSeverity } from '../../../frontend/src/app/shared/utils/structured-logs.utils';

describe('log severity without structured formatting', () => {
  it.each([
    ['{"level":50,"msg":"Failed"}', 'error'],
    ['{"severity":"WARNING","msg":"Retrying"}', 'warn'],
    ['{"log.level":"CRITICAL"}', 'fatal'],
    ['[TRACE] request started', 'trace'],
    ['[DEBUG] request details', 'debug'],
    ['[ERROR]', 'error'],
    ['INFO server listening', 'info'],
    ['warning: retrying', 'warn'],
    ['2026-12-03T10:16:31.170+05:30 ERROR request failed', 'error'],
    ['2026/12/03 10:16:31 [error] connection refused', 'error'],
    ['time=2026-12-03T10:16:31Z level=error msg="request failed"', 'error'],
    ['severity="WARNING" message="retrying"', 'warn'],
    ["log.level='critical' message='stopping'", 'fatal'],
    ['Error: request failed', 'error'],
    ['2026-12-03 10:00:00 INFO Handling [error] response', 'info'],
    ['INFO received payload level=error', 'info'],
    ['level=error, msg="failed"', 'error'],
    ['app=api;lvl=warn;msg="retry"', 'warn'],
    ['app= level=info msg=listening', 'info'],
    ['{"lvl":"warn"}', 'warn'],
    ['msg="received level=error from upstream" level=info', 'info'],
    [String.raw`msg="upstream said \"retry level=fatal now\"" level=debug`, 'debug'],
    ['[10:00:00.123] INFO listening', 'info'],
    ['10:00AM ERR request failed', 'error'],
    ['2026-12-03 10:00:00.123 UTC [1] FATAL: shutting down', 'fatal'],
    ['2026-12-03 10:00:00 UTC [50] INFO listening', 'info'],
    ['proxy: [warn] retrying upstream', 'warn'],
    ['worker ready; lvl=debug; msg=started', 'debug'],
    ['2026-12-03 10:00:00,123 [main] ERROR request failed', 'error'],
    ['[Nest] 123 - 12/03/2026, 10:00:00 AM   ERROR [Http] request failed', 'error'],
    ['[Nest] 123 - 12/3/2026, 10:00:00 AM   LOG [App] listening', 'info'],
    ['1:M 03 Dec 2026 10:00:00.123 # WARNING memory is low', 'warn'],
    ['1:M 03 Dec 2026 10:00:00.123 * Ready to accept connections', 'info'],
    ['2026-12-03 10:00:00.123 | INFO     | app:run:42 - message', 'info'],
    ['ERRO[0004] request failed', 'error'],
    ['E1203 10:00:00.123456   12345 worker.go:42] request failed', 'error'],
    ['TypeError: invalid argument', 'error'],
    ['ValueError: invalid literal', 'error']
  ])('detects severity in %s', (raw, severity) => {
    expect(getLogSeverity(raw)).toBe(severity);
  });

  it.each([
    'ordinary output',
    'debugger attached',
    'request completed without error',
    '{"level":"custom","msg":"[ERROR] is part of the message"}',
    '{"msg":"ERROR request failed"}',
    '["upstream replied level=error today"]',
    '[{"msg":"status [fatal] in payload"}]',
    '{"level":"__proto__"}',
    '{"broken":',
    'level=custom msg="[ERROR] is part of the message"',
    'Error handling is enabled',
    'Warning threshold reached',
    'Info about this container',
    '2026-12-03 10:00:00 Error handling is enabled',
    'info:8080 is listening',
    'info://service',
    'arr[error] is empty',
    'config[info]',
    'msg="upstream returned [error] with level=fatal today"',
    'level="errorish"; message="failed"',
    'level="error"suffix',
    'level= [ERROR] missing field value',
    'ERRO[worker] is a key',
    'E1203 is a product code',
    '50 requests completed'
  ])('does not infer severity from unknown levels or message contents: %s', raw => {
    expect(getLogSeverity(raw)).toBeNull();
  });
});

describe('structured logs', () => {
  it('formats fields and nested values without changing numeric literals', () => {
    const log = formatStructuredLog(
      '{"level":50,"id":9007199254740993,"context":{"items":[true,null]},"msg":"Failed"}'
    );
    expect(log?.severity).toBe('error');
    expect(log?.segments.map(segment => segment.text).join('')).toBe(
      'level=50 id=9007199254740993 context={\n  "items": [\n    true,\n    null\n  ]\n}\nmsg="Failed"'
    );
  });

  it.each(['plain output', '{"broken":', '[1,2]', 'null', 'prefix {"level":30}'])(
    'leaves non-object or invalid log lines unchanged: %s',
    raw => expect(formatStructuredLog(raw)).toBeNull()
  );

  it('preserves escaped strings, duplicate keys, and empty values', () => {
    const log = formatStructuredLog('{"msg":"one\\ntwo","context":{},"list":[],"msg":"<script>"}');
    expect(log?.segments.map(segment => segment.text).join('')).toBe(
      'msg="one\\ntwo" context={}\nlist=[]\nmsg="<script>"'
    );
  });

  it('recognizes string severity, fallback level keys, and safely handles unknown levels', () => {
    expect(formatStructuredLog('{"severity":"WARNING"}')?.severity).toBe('warn');
    expect(formatStructuredLog('{"log.level":"CRITICAL"}')?.severity).toBe('fatal');
    expect(formatStructuredLog('{"level":"info","severity":"error"}')?.severity).toBe('info');
    expect(
      formatStructuredLog('{"delta":-1.25e+4,"ok":false}')
        ?.segments.map(s => s.text)
        .join('')
    ).toBe('delta=-1.25e+4 ok=false');
    expect(formatStructuredLog('{"level":"custom"}')?.severity).toBeNull();
    expect(formatStructuredLog('{"level":"__proto__"}')?.severity).toBeNull();
    expect(formatStructuredLog('{}')?.segments).toEqual([{ text: '{}', kind: 'value' }]);
  });
});
