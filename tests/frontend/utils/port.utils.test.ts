import { describe, expect, it } from 'vitest';
import {
  arePortMappingsEqual,
  dockerPortsToRows,
  findDuplicateHostPorts,
  hostPortKey,
  hostPortsConflict,
  isValidHostPort,
  isValidPort,
  rowsToDockerPortBindings
} from '../../../frontend/src/app/shared/utils/port.utils';

describe('port utils', () => {
  it('validates container and host port numbers', () => {
    expect(isValidPort('1')).toBe(true);
    expect(isValidPort(' 65535 ')).toBe(true);
    expect(isValidPort('0')).toBe(false);
    expect(isValidPort('65536')).toBe(false);
    expect(isValidPort('abc')).toBe(false);
    expect(isValidPort('80.5')).toBe(false);

    expect(isValidHostPort('')).toBe(true);
    expect(isValidHostPort('   ')).toBe(true);
    expect(isValidHostPort('0')).toBe(true);
    expect(isValidHostPort('8080')).toBe(true);
    expect(isValidHostPort('70000')).toBe(false);
  });

  describe('dockerPortsToRows', () => {
    it('merges exposed, configured, network, and listed ports and resolves dynamic port 0', () => {
      const rows = dockerPortsToRows(
        { '443/tcp': {}, '9090/sctp': {} },
        {
          '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '0' }],
          '53/udp': [{ HostPort: '5353' }]
        },
        {
          '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '32123' }],
          '3000/tcp': [{ HostIp: '0.0.0.0', HostPort: '3000' }]
        },
        [{ PrivatePort: 8000, PublicPort: 8000, Type: 'tcp', IP: '0.0.0.0' }]
      );

      expect(rows).toEqual([
        { containerPort: '53', protocol: 'udp', hostPort: '5353' },
        { containerPort: '80', protocol: 'tcp', hostPort: '32123', hostIp: '127.0.0.1' },
        { containerPort: '443', protocol: 'tcp', hostPort: '' },
        { containerPort: '3000', protocol: 'tcp', hostPort: '3000', hostIp: '0.0.0.0' },
        { containerPort: '8000', protocol: 'tcp', hostPort: '8000', hostIp: '0.0.0.0' },
        { containerPort: '9090', protocol: 'sctp', hostPort: '' }
      ]);
    });

    it('falls back to 0 when configured host port is 0 without runtime port, and rejects unsupported protocols', () => {
      expect(dockerPortsToRows(null, { '80/tcp': [{ HostPort: '0' }] }, null, null)).toEqual([
        { containerPort: '80', protocol: 'tcp', hostPort: '0' }
      ]);
      expect(() => dockerPortsToRows({ '80/icmp': {} })).toThrow('Unsupported port protocol: icmp');
    });
  });

  describe('rowsToDockerPortBindings', () => {
    it('builds exposedPorts and portBindings, converting ephemeral 0 to empty HostPort', () => {
      const result = rowsToDockerPortBindings([
        { containerPort: ' 80 ', protocol: 'tcp', hostPort: ' 8080 ', hostIp: '127.0.0.1' },
        { containerPort: '443', protocol: 'tcp', hostPort: '' },
        { containerPort: '3000', protocol: 'tcp', hostPort: '0' },
        { containerPort: '   ', protocol: 'tcp', hostPort: '9999' }
      ]);

      expect(result).toEqual({
        exposedPorts: { '80/tcp': {}, '443/tcp': {}, '3000/tcp': {} },
        portBindings: {
          '80/tcp': [{ HostPort: '8080', HostIp: '127.0.0.1' }],
          '3000/tcp': [{ HostPort: '' }]
        }
      });
    });
  });

  describe('hostPortsConflict & findDuplicateHostPorts', () => {
    it('detects conflicts across wildcard and matching IPs while allowing distinct IPs or protocols', () => {
      const a = { containerPort: '80', protocol: 'tcp' as const, hostPort: '8080', hostIp: '0.0.0.0' };
      const b = { containerPort: '81', protocol: 'tcp' as const, hostPort: '8080', hostIp: '127.0.0.1' };
      const c = { containerPort: '82', protocol: 'tcp' as const, hostPort: '8080', hostIp: '192.168.1.5' };
      const d = { containerPort: '83', protocol: 'udp' as const, hostPort: '8080', hostIp: '0.0.0.0' };
      const ephemeral = { containerPort: '84', protocol: 'tcp' as const, hostPort: '0' };
      const ipv6Wildcard = { containerPort: '85', protocol: 'tcp' as const, hostPort: '8080', hostIp: '::' };

      expect(hostPortsConflict(a, b)).toBe(true);
      expect(hostPortsConflict(b, c)).toBe(false);
      expect(hostPortsConflict(a, d)).toBe(false);
      expect(hostPortsConflict(a, ephemeral)).toBe(false);
      expect(hostPortsConflict(b, ipv6Wildcard)).toBe(false);

      const duplicates = findDuplicateHostPorts([a, b, d, ephemeral]);
      expect(duplicates.has(hostPortKey(a))).toBe(true);
      expect(duplicates.has(hostPortKey(b))).toBe(true);
      expect(duplicates.has(hostPortKey(d))).toBe(false);
      expect(findDuplicateHostPorts([b, c, d, ephemeral]).size).toBe(0);
    });
  });

  describe('arePortMappingsEqual', () => {
    it('ignores row order, whitespace, and blank containerPort entries', () => {
      const left = [
        { containerPort: ' 80 ', protocol: 'tcp' as const, hostPort: ' 8080 ' },
        { containerPort: '', protocol: 'udp' as const, hostPort: '53' },
        { containerPort: '443', protocol: 'tcp' as const, hostPort: '8443', hostIp: '127.0.0.1' }
      ];
      const right = [
        { containerPort: '443', protocol: 'tcp' as const, hostPort: '8443', hostIp: '127.0.0.1' },
        { containerPort: '80', protocol: 'tcp' as const, hostPort: '8080' }
      ];

      expect(arePortMappingsEqual(left, right)).toBe(true);
      expect(arePortMappingsEqual(left, [{ containerPort: '80', protocol: 'tcp', hostPort: '8081' }])).toBe(false);
    });
  });
});
