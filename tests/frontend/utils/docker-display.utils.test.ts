import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatCompactCount,
  formatDockerBytes,
  formatDockerNames,
  formatDockerRelativeTime,
  formatDockerStatus,
  formatMode,
  isKubernetesManagedContainer,
  matchesContainerVisibility,
  parseDockerStatus
} from '../../../frontend/src/app/shared/utils/docker-display.utils';

describe('docker display utils', () => {
  describe('formatDockerNames', () => {
    it('strips leading slashes and joins multiple names', () => {
      expect(formatDockerNames(['/web', '/api', 'worker'])).toBe('web, api, worker');
      expect(formatDockerNames([])).toBe('');
    });
  });

  describe('formatCompactCount', () => {
    it('formats small and large counts compactly', () => {
      expect(formatCompactCount(0)).toBe('0');
      expect(formatCompactCount(999)).toBe('999');
      expect(formatCompactCount(1500)).toBe('1.5K');
    });
  });

  describe('formatDockerBytes', () => {
    it('returns -- for invalid or negative values', () => {
      expect(formatDockerBytes(-1)).toBe('--');
      expect(formatDockerBytes(Number.NaN)).toBe('--');
      expect(formatDockerBytes(Number.POSITIVE_INFINITY)).toBe('--');
    });

    it('formats across byte units with custom precision', () => {
      expect(formatDockerBytes(0)).toBe('0 B');
      expect(formatDockerBytes(512)).toBe('512 B');
      expect(formatDockerBytes(1024)).toBe('1 KB');
      expect(formatDockerBytes(1536, 1)).toBe('1.5 KB');
      expect(formatDockerBytes(1024 ** 2 * 2.25)).toBe('2.25 MB');
      expect(formatDockerBytes(1024 ** 3 * 3.5, 1)).toBe('3.5 GB');
      expect(formatDockerBytes(1024 ** 4 * 2)).toBe('2 TB');
    });
  });

  describe('formatDockerRelativeTime', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('handles missing, invalid, and future dates', () => {
      expect(formatDockerRelativeTime(undefined)).toBe('--');
      expect(formatDockerRelativeTime('')).toBe('--');
      expect(formatDockerRelativeTime('not-a-date')).toBe('--');
      expect(formatDockerRelativeTime('2026-06-01T12:05:00Z')).toBe('just now');
    });

    it('formats seconds, minutes, hours, days, months, and years with singular/plural', () => {
      const now = Date.now();
      expect(formatDockerRelativeTime(new Date(now))).toBe('1 second ago');
      expect(formatDockerRelativeTime(new Date(now - 1000))).toBe('1 second ago');
      expect(formatDockerRelativeTime(new Date(now - 45_000))).toBe('45 seconds ago');
      expect(formatDockerRelativeTime(new Date(now - 60_000))).toBe('1 minute ago');
      expect(formatDockerRelativeTime(new Date(now - 5 * 60_000))).toBe('5 minutes ago');
      expect(formatDockerRelativeTime(new Date(now - 3_600_000))).toBe('1 hour ago');
      expect(formatDockerRelativeTime(new Date(now - 4 * 3_600_000))).toBe('4 hours ago');
      expect(formatDockerRelativeTime(new Date(now - 86_400_000))).toBe('1 day ago');
      expect(formatDockerRelativeTime(new Date(now - 10 * 86_400_000))).toBe('10 days ago');
      expect(formatDockerRelativeTime(new Date(now - 30 * 86_400_000))).toBe('1 month ago');
      expect(formatDockerRelativeTime(new Date(now - 120 * 86_400_000))).toBe('4 months ago');
      expect(formatDockerRelativeTime(new Date(now - 365 * 86_400_000))).toBe('1 year ago');
      expect(formatDockerRelativeTime(new Date(now - 800 * 86_400_000))).toBe('2 years ago');
    });
  });

  describe('formatMode', () => {
    it('converts octal permission modes to rwx strings and falls back for non-octal values', () => {
      expect(formatMode(null)).toBe('--');
      expect(formatMode('')).toBe('--');
      expect(formatMode('invalid')).toBe('invalid');
      expect(formatMode('755')).toBe('rwxr-xr-x');
      expect(formatMode('0644')).toBe('rw-r--r--');
      expect(formatMode('000')).toBe('---------');
    });
  });

  describe('formatDockerStatus & parseDockerStatus', () => {
    it('abbreviates time units, exit codes, pause, and health annotations', () => {
      expect(formatDockerStatus(null)).toBe('--');
      expect(formatDockerStatus('   ')).toBe('--');
      expect(formatDockerStatus('Removal In Progress')).toBe('Removing');
      expect(formatDockerStatus('Exited (143) 2 hours ago')).toBe('Exited(143) 2 hrs ago');
      expect(formatDockerStatus('Restarting (-1) less than a second ago')).toBe('Restarting(-1) < 1 sec ago');
      expect(formatDockerStatus('Up About an hour')).toBe('Up ~1 hr');
      expect(formatDockerStatus('Up About a minute')).toBe('Up ~1 min');
      expect(formatDockerStatus('Up a second')).toBe('Up 1 sec');
      expect(formatDockerStatus('Up 1 day (health: starting)')).toBe('Up 1 day (starting)');
      expect(formatDockerStatus('Up 3 weeks (Paused)')).toBe('Up 3 wks (Paused)');
      expect(formatDockerStatus('Up 2 months')).toBe('Up 2 mons');
      expect(formatDockerStatus('Up 1 year')).toBe('Up 1 yr');
    });

    it('extracts health status and paused flags in parseDockerStatus', () => {
      expect(parseDockerStatus(undefined)).toEqual({ statusText: '--', health: null, paused: false });
      expect(parseDockerStatus('Up 5 minutes (healthy)')).toEqual({
        statusText: 'Up 5 mins',
        health: { status: 'healthy', label: 'Healthy' },
        paused: false
      });
      expect(parseDockerStatus('Up 2 hours (unhealthy)')).toEqual({
        statusText: 'Up 2 hrs',
        health: { status: 'unhealthy', label: 'Unhealthy' },
        paused: false
      });
      expect(parseDockerStatus('Up 10 seconds (health: starting)')).toEqual({
        statusText: 'Up 10 secs',
        health: { status: 'starting', label: 'Health: Starting' },
        paused: false
      });
      expect(parseDockerStatus('Up 4 minutes (Paused)')).toEqual({
        statusText: 'Up 4 mins',
        health: null,
        paused: true
      });
      expect(parseDockerStatus('Paused')).toEqual({
        statusText: 'Paused',
        health: null,
        paused: true
      });
    });
  });

  describe('isKubernetesManagedContainer & matchesContainerVisibility', () => {
    it('detects Kubernetes-managed containers by labels and name prefixes', () => {
      expect(isKubernetesManagedContainer({ Labels: { 'io.kubernetes.pod.name': 'coredns' } })).toBe(true);
      expect(isKubernetesManagedContainer({ Labels: { 'io.x-k8s.kind.cluster': 'catbee' } })).toBe(true);
      expect(isKubernetesManagedContainer({ Labels: { 'io.kubernetes.custom': '1' } })).toBe(true);
      expect(isKubernetesManagedContainer({ Names: ['/k8s_POD_nginx'] })).toBe(true);
      expect(isKubernetesManagedContainer({ Names: ['k8s_web'] })).toBe(true);
      expect(isKubernetesManagedContainer({ Labels: { 'com.docker.compose.project': 'app' }, Names: ['/web'] })).toBe(
        false
      );
    });

    it('evaluates visibility filters accurately', () => {
      const runningApp = { State: 'running', Labels: {}, Names: ['/app'] };
      const exitedApp = { State: 'exited', Labels: {}, Names: ['/app-old'] };
      const runningK8s = { State: 'running', Labels: { 'io.kubernetes.pod.name': 'pod' }, Names: ['/k8s_pod'] };

      expect(matchesContainerVisibility(runningApp, { runningOnly: true, showK8sManaged: false })).toBe(true);
      expect(matchesContainerVisibility(exitedApp, { runningOnly: true, showK8sManaged: true })).toBe(false);
      expect(matchesContainerVisibility(exitedApp, { runningOnly: false, showK8sManaged: false })).toBe(true);
      expect(matchesContainerVisibility(runningK8s, { runningOnly: false, showK8sManaged: false })).toBe(false);
      expect(matchesContainerVisibility(runningK8s, { runningOnly: true, showK8sManaged: true })).toBe(true);
    });
  });
});
