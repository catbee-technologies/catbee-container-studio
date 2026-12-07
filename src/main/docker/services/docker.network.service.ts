import type Docker from 'dockerode';
import { CATBEE_K8S_CLUSTER_NAME, KIND_CLOUD_PROVIDER_CONTAINER } from '../../../constants.docker';
import { DockerBaseService } from './docker.base.service';

const KIND_NETWORK_NAME = 'kind';
const KIND_CLUSTER_LABEL = 'io.x-k8s.kind.cluster';

function isManagedKindContainer(info: Docker.ContainerInspectInfo): boolean {
  const labels = info.Config?.Labels ?? {};
  const name = info.Name?.replace(/^\//, '') ?? '';
  return (
    labels[KIND_CLUSTER_LABEL] === CATBEE_K8S_CLUSTER_NAME ||
    name === `${CATBEE_K8S_CLUSTER_NAME}-control-plane` ||
    name === KIND_CLOUD_PROVIDER_CONTAINER
  );
}

export class DockerNetworkService extends DockerBaseService {
  async listNetworks(options?: Docker.NetworkListOptions): Promise<Docker.NetworkInspectInfo[]> {
    return this.client.listNetworks(options ?? {});
  }

  async inspectNetwork(networkId: string): Promise<Docker.NetworkInspectInfo> {
    const id = this.normalizeId(networkId, 'Network id');
    return this.client.getNetwork(id).inspect();
  }

  async createNetwork(options: Docker.NetworkCreateOptions): Promise<Docker.NetworkInspectInfo> {
    const network = await this.client.createNetwork(options);
    return this.client.getNetwork(network.id).inspect();
  }

  async removeNetwork(networkId: string): Promise<void> {
    const id = this.normalizeId(networkId, 'Network id');
    await this.client.getNetwork(id).remove();
  }

  async connectNetwork(networkId: string, containerId: string): Promise<void> {
    const network = this.normalizeId(networkId, 'Network id');
    const container = this.normalizeId(containerId, 'Container id');
    await this.client.getNetwork(network).connect({ Container: container });
  }

  async disconnectNetwork(networkId: string, containerId: string, force = false): Promise<void> {
    const network = this.normalizeId(networkId, 'Network id');
    const container = this.normalizeId(containerId, 'Container id');
    const networkInfo = await this.client.getNetwork(network).inspect();
    if (networkInfo.Name === KIND_NETWORK_NAME) {
      const containerInfo = await this.client.getContainer(container).inspect();
      if (isManagedKindContainer(containerInfo)) {
        throw new Error('CatBee-managed Kubernetes containers cannot be disconnected from the "kind" network.');
      }
    }
    await this.client.getNetwork(network).disconnect({ Container: container, Force: force });
  }
}
