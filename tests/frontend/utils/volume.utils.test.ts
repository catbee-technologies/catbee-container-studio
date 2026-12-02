import { describe, expect, it } from 'vitest';
import {
  areVolumeMappingsEqual,
  dockerBindsToRows,
  getVolumeMappingError,
  rowsToDockerBinds
} from '../../../frontend/src/app/shared/utils/volume.utils';

describe('volume utils', () => {
  it('validates hostPath, containerPath, and readOnly combinations', () => {
    expect(getVolumeMappingError({ hostPath: '', containerPath: '', readOnly: false })).toBeNull();
    expect(getVolumeMappingError({ hostPath: '', containerPath: '', readOnly: true })).toBe(
      'Host path or volume and container path are required.'
    );
    expect(getVolumeMappingError({ hostPath: '  ', containerPath: '/data', readOnly: false })).toBe(
      'Host path or volume is required.'
    );
    expect(getVolumeMappingError({ hostPath: '/host', containerPath: '', readOnly: false })).toBe(
      'Container path is required.'
    );
    expect(getVolumeMappingError({ hostPath: '/host', containerPath: '/data', readOnly: true })).toBeNull();
  });

  it('parses POSIX and Windows drive-letter Docker binds and skips malformed entries', () => {
    expect(dockerBindsToRows(undefined)).toEqual([]);

    const rows = dockerBindsToRows([
      '   ',
      'invalid-without-colon',
      '/var/log:/app/logs',
      'my_vol:/data:ro',
      'C:\\Users\\app:/workspace',
      'D:\\data:/mnt/data:RO,Z'
    ]);

    expect(rows).toEqual([
      { hostPath: '/var/log', containerPath: '/app/logs', readOnly: false },
      { hostPath: 'my_vol', containerPath: '/data', readOnly: true },
      { hostPath: 'C:\\Users\\app', containerPath: '/workspace', readOnly: false },
      { hostPath: 'D:\\data', containerPath: '/mnt/data', readOnly: true }
    ]);
  });

  it('serializes rows to Docker binds and compares mappings ignoring order and incomplete rows', () => {
    const rows = [
      { hostPath: ' /a ', containerPath: ' /b ', readOnly: false },
      { hostPath: 'vol', containerPath: '/data', readOnly: true },
      { hostPath: '', containerPath: '/ignored', readOnly: false }
    ];

    expect(rowsToDockerBinds(rows)).toEqual(['/a:/b', 'vol:/data:ro']);

    expect(
      areVolumeMappingsEqual(rows, [
        { hostPath: 'vol', containerPath: '/data', readOnly: true },
        { hostPath: '/a', containerPath: '/b', readOnly: false }
      ])
    ).toBe(true);

    expect(
      areVolumeMappingsEqual(rows, [
        { hostPath: 'vol', containerPath: '/data', readOnly: false },
        { hostPath: '/a', containerPath: '/b', readOnly: false }
      ])
    ).toBe(false);
  });
});
