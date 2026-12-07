import type Docker from 'dockerode';
import { describe, expect, it, vi } from 'vitest';
import { CATBEE_K8S_CLUSTER_NAME, KIND_CLOUD_PROVIDER_CONTAINER } from '../../../../src/constants.docker';
import { DockerNetworkService } from '../../../../src/main/docker/services/docker.network.service';

function createNetworkClient(networkName: string, container: { name: string; labels?: Record<string, string> }) {
  const disconnect = vi.fn().mockResolvedValue(undefined);
  const client = {
    getNetwork: vi.fn(() => ({
      inspect: vi.fn().mockResolvedValue({ Name: networkName }),
      disconnect
    })),
    getContainer: vi.fn(() => ({
      inspect: vi.fn().mockResolvedValue({
        Name: `/${container.name}`,
        Config: { Labels: container.labels ?? {} }
      })
    }))
  } as unknown as Docker;

  return { client, disconnect };
}

describe('DockerNetworkService.disconnectNetwork', () => {
  it.each([
    [
      `${CATBEE_K8S_CLUSTER_NAME}-control-plane`,
      { 'io.x-k8s.kind.cluster': CATBEE_K8S_CLUSTER_NAME, 'io.x-k8s.kind.role': 'control-plane' }
    ],
    [
      KIND_CLOUD_PROVIDER_CONTAINER,
      { 'io.x-k8s.kind.cluster': CATBEE_K8S_CLUSTER_NAME, 'io.kubernetes.pod.namespace': 'kube-system' }
    ]
  ])('blocks disconnecting managed Kubernetes container %s from kind network', async (name, labels) => {
    const { client, disconnect } = createNetworkClient('kind', { name, labels });
    const service = new DockerNetworkService(client);

    await expect(service.disconnectNetwork('kind', name)).rejects.toThrow(
      'CatBee-managed Kubernetes containers cannot be disconnected from the "kind" network.'
    );
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('allows disconnecting non-Kubernetes containers from the kind network', async () => {
    const { client, disconnect } = createNetworkClient('kind', { name: 'my-app', labels: {} });
    const service = new DockerNetworkService(client);

    await service.disconnectNetwork('kind', 'my-app');
    expect(disconnect).toHaveBeenCalledExactlyOnceWith({ Container: 'my-app', Force: false });
  });

  it('allows disconnecting containers from non-kind networks', async () => {
    const { client, disconnect } = createNetworkClient('bridge', {
      name: `${CATBEE_K8S_CLUSTER_NAME}-control-plane`,
      labels: { 'io.x-k8s.kind.cluster': CATBEE_K8S_CLUSTER_NAME }
    });
    const service = new DockerNetworkService(client);

    await service.disconnectNetwork('bridge', `${CATBEE_K8S_CLUSTER_NAME}-control-plane`);
    expect(disconnect).toHaveBeenCalledExactlyOnceWith({
      Container: `${CATBEE_K8S_CLUSTER_NAME}-control-plane`,
      Force: false
    });
  });
});
