import { describe, expect, it } from 'vitest';
import { formatStructuredLog } from '../../../frontend/src/app/shared/utils/structured-logs.utils';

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
