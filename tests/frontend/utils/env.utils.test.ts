import { describe, expect, it } from 'vitest';
import {
  areEnvVarsEqual,
  dockerEnvToRows,
  getEnvVarError,
  parseEnvFileContent,
  rowsToDockerEnv
} from '../../../frontend/src/app/shared/utils/env.utils';

describe('env utils', () => {
  it('validates missing variable name only when value is present', () => {
    expect(getEnvVarError({ key: '', value: '' })).toBeNull();
    expect(getEnvVarError({ key: '  ', value: 'abc' })).toBe('Variable name is required when a value is provided.');
    expect(getEnvVarError({ key: 'PORT', value: '3000' })).toBeNull();
  });

  it('parses .env content with CRLF, comments, quotes, and equals signs inside values', () => {
    const content = [
      '# comment line',
      '',
      '  PORT = 3000  ',
      'DOUBLE_QUOTED="hello world"',
      "SINGLE_QUOTED='single=value'",
      'MISMATCHED="keep-quote\'',
      '=missing_key',
      'NO_EQUALS_LINE',
      'EMPTY='
    ].join('\r\n');

    expect(parseEnvFileContent(content)).toEqual([
      { key: 'PORT', value: '3000' },
      { key: 'DOUBLE_QUOTED', value: 'hello world' },
      { key: 'SINGLE_QUOTED', value: 'single=value' },
      { key: 'MISMATCHED', value: '"keep-quote\'' },
      { key: 'EMPTY', value: '' }
    ]);
  });

  it('converts Docker env arrays to sorted rows and back', () => {
    expect(dockerEnvToRows(null)).toEqual([]);
    expect(dockerEnvToRows(undefined)).toEqual([]);

    const rows = dockerEnvToRows(['Z_VAR=a=b=c', 'A_VAR=1', 'NO_VALUE']);
    expect(rows).toEqual([
      { key: 'A_VAR', value: '1' },
      { key: 'NO_VALUE', value: '' },
      { key: 'Z_VAR', value: 'a=b=c' }
    ]);

    expect(
      rowsToDockerEnv([
        { key: '  FOO ', value: 'bar' },
        { key: '   ', value: 'ignored' }
      ])
    ).toEqual(['FOO=bar']);
  });

  it('compares env var lists regardless of row order or empty keys', () => {
    const a = [
      { key: 'B', value: '2' },
      { key: '', value: 'ignored' },
      { key: ' A ', value: '1' }
    ];
    const b = [
      { key: 'A', value: '1' },
      { key: 'B', value: '2' }
    ];

    expect(areEnvVarsEqual(a, b)).toBe(true);
    expect(areEnvVarsEqual(a, [{ key: 'A', value: '1' }])).toBe(false);
    expect(
      areEnvVarsEqual(b, [
        { key: 'A', value: '1' },
        { key: 'B', value: '3' }
      ])
    ).toBe(false);
  });
});
