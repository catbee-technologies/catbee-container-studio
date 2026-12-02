import { describe, expect, it } from 'vitest';
import {
  formatDockerPort,
  normalizeDockerPorts,
  resolveDockerPortHref
} from '../../../frontend/src/app/shared/utils/docker-port.utils';
import type { DockerPortInfo } from '../../../frontend/src/app/shared/types/docker-api.types';

describe('docker port utils', () => {
  it('formats exposed and published ports', () => {
    expect(formatDockerPort({ PrivatePort: 80, Type: 'tcp' })).toBe('80/tcp');
    expect(formatDockerPort({ PrivatePort: 80, PublicPort: 8080, Type: 'tcp' })).toBe('8080:80/tcp');
    expect(formatDockerPort({ PrivatePort: 53, PublicPort: 5353, Type: 'udp' })).toBe('5353:53/udp');
  });

  it('resolves clickable URLs only for running containers with published ports', () => {
    expect(resolveDockerPortHref({ PrivatePort: 80, Type: 'tcp' }, 'running')).toBeNull();
    expect(resolveDockerPortHref({ PrivatePort: 80, PublicPort: 8080, Type: 'tcp' }, 'exited')).toBeNull();
    expect(resolveDockerPortHref({ PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '0.0.0.0' }, 'running')).toBe(
      'http://localhost:8080'
    );
    expect(resolveDockerPortHref({ PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '::' }, 'running')).toBe(
      'http://localhost:8080'
    );
    expect(resolveDockerPortHref({ PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '127.0.0.1' }, 'running')).toBe(
      'http://127.0.0.1:8080'
    );
  });

  it('deduplicates and sorts normalized ports by public port, private port, then protocol', () => {
    expect(normalizeDockerPorts(null as unknown as DockerPortInfo[])).toEqual([]);

    const ports: DockerPortInfo[] = [
      { PrivatePort: 8080, Type: 'tcp' },
      { PrivatePort: 80, PublicPort: 8080, Type: 'udp', IP: '0.0.0.0' },
      { PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '0.0.0.0' },
      { PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '::' },
      { PrivatePort: 443, PublicPort: 8443, Type: 'tcp' },
      { PrivatePort: 80, PublicPort: 80, Type: 'tcp' },
      { PrivatePort: 22, Type: 'tcp' }
    ];

    expect(normalizeDockerPorts(ports)).toEqual([
      { PrivatePort: 80, PublicPort: 80, Type: 'tcp' },
      { PrivatePort: 80, PublicPort: 8080, Type: 'tcp', IP: '0.0.0.0' },
      { PrivatePort: 80, PublicPort: 8080, Type: 'udp', IP: '0.0.0.0' },
      { PrivatePort: 443, PublicPort: 8443, Type: 'tcp' },
      { PrivatePort: 22, Type: 'tcp' },
      { PrivatePort: 8080, Type: 'tcp' }
    ]);
  });
});
