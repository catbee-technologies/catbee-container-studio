import { Injectable } from '@angular/core';
import type Docker from 'dockerode';
import {
  DockerActionResult,
  DockerContainerInfo,
  DockerContainerInspectInfo,
  DockerContainerStats,
  DockerExecSessionCreateResult,
  DockerFileEntry,
  DockerImageHistoryInfo,
  DockerImageInfo,
  DockerImageInspectInfo,
  DockerNetworkInfo,
  DockerStreamEventEnvelope,
  DockerVolumeInfo,
  DockerVolumeUsage,
  RecreateContainerOptions,
  StreamStartResult
} from '@shared/types/docker-api.types';
import { LOGS_STORAGE_DEFAULTS } from '@utils/storage.utils';
import { ElectronBaseService } from './electron-base.service';

@Injectable({ providedIn: 'root' })
export class DockerApiService extends ElectronBaseService {
  async containerProcesses(id: string) {
    return this.unwrapResult<{ Titles: string[]; Processes: string[][] }>(await this.bridge.docker.containers.top(id));
  }

  async changeNetworkMembership(network: string, container: string, connected: boolean): Promise<void> {
    const networks = this.bridge.docker.networks;
    this.unwrapResult(
      connected ? await networks.connect(network, container) : await networks.disconnect(network, container)
    );
  }

  async pingDockerEngine(): Promise<boolean> {
    const response = await this.bridge.docker.engine.ping();
    return this.unwrapResult<boolean>(response);
  }

  async getDockerEngineInfo(): Promise<unknown> {
    const response = await this.bridge.docker.engine.info();
    return this.unwrapResult<unknown>(response);
  }

  async getDockerEngineDiskUsage(): Promise<unknown> {
    const response = await this.bridge.docker.engine.diskUsage();
    return this.unwrapResult<unknown>(response);
  }

  async getDockerEngineVersion(): Promise<unknown> {
    const response = await this.bridge.docker.engine.version();
    return this.unwrapResult<unknown>(response);
  }

  async getDockerEngineEvents(options?: Docker.GetEventsOptions): Promise<unknown> {
    const response = await this.bridge.docker.engine.events(options);
    return this.unwrapResult<unknown>(response);
  }

  async pruneDockerSystem(): Promise<unknown> {
    const response = await this.bridge.docker.engine.pruneSystem();
    return this.unwrapResult<unknown>(response);
  }

  async pruneBuildCache(): Promise<unknown> {
    const response = await this.bridge.docker.system.pruneBuildCache();
    return this.unwrapResult<unknown>(response);
  }

  async listContainers(options?: Docker.ContainerListOptions): Promise<DockerContainerInfo[]> {
    const response = await this.bridge.docker.containers.list(options);
    return this.unwrapResult<DockerContainerInfo[]>(response);
  }

  async listImages(options?: Docker.ListImagesOptions): Promise<DockerImageInfo[]> {
    const response = await this.bridge.docker.images.list(options);
    return this.unwrapResult<DockerImageInfo[]>(response);
  }

  async inspectImage(imageId: string): Promise<DockerImageInspectInfo> {
    const response = await this.bridge.docker.images.inspect(imageId);
    return this.unwrapResult<DockerImageInspectInfo>(response);
  }

  async historyImage(imageId: string): Promise<DockerImageHistoryInfo[]> {
    const response = await this.bridge.docker.images.history(imageId);
    return this.unwrapResult<DockerImageHistoryInfo[]>(response);
  }

  async removeImage(imageId: string, force = false): Promise<void> {
    const response = await this.bridge.docker.images.remove(imageId, force, false);
    this.unwrapResult<unknown>(response);
  }

  async pruneImages(filters?: Record<string, string[]>): Promise<void> {
    const response = await this.bridge.docker.images.prune(filters);
    this.unwrapResult<unknown>(response);
  }

  async listNetworks(options?: Docker.NetworkListOptions): Promise<DockerNetworkInfo[]> {
    const response = await this.bridge.docker.networks.list(options);
    return this.unwrapResult<DockerNetworkInfo[]>(response);
  }

  async inspectNetwork(networkId: string): Promise<DockerNetworkInfo> {
    const response = await this.bridge.docker.networks.inspect(networkId);
    return this.unwrapResult<DockerNetworkInfo>(response);
  }

  async createNetwork(options: Docker.NetworkCreateOptions): Promise<DockerNetworkInfo> {
    const response = await this.bridge.docker.networks.create(options);
    return this.unwrapResult<DockerNetworkInfo>(response);
  }

  async removeNetwork(networkId: string): Promise<void> {
    const response = await this.bridge.docker.networks.remove(networkId);
    this.unwrapResult<void>(response);
  }

  async pruneNetworks(): Promise<void> {
    const response = await this.bridge.docker.networks.prune();
    this.unwrapResult<void>(response);
  }

  async listVolumes(options?: Docker.VolumeListOptions): Promise<DockerVolumeInfo[]> {
    const response = await this.bridge.docker.volumes.list(options);
    const data = this.unwrapResult<{ Volumes?: DockerVolumeInfo[] }>(response);
    return data.Volumes ?? [];
  }

  async inspectVolume(name: string): Promise<DockerVolumeInfo> {
    const response = await this.bridge.docker.volumes.inspect(name);
    return this.unwrapResult<DockerVolumeInfo>(response);
  }

  async getVolumeUsage(name?: string): Promise<Record<string, DockerVolumeUsage>> {
    const response = await this.bridge.docker.volumes.usage(name);
    return this.unwrapResult<Record<string, DockerVolumeUsage>>(response);
  }

  async createVolume(options: Docker.VolumeCreateOptions): Promise<DockerVolumeInfo> {
    const response = await this.bridge.docker.volumes.create(options);
    return this.unwrapResult<DockerVolumeInfo>(response);
  }

  async removeVolume(name: string, force = false): Promise<void> {
    const response = await this.bridge.docker.volumes.remove(name, force);
    this.unwrapResult<unknown>(response);
  }

  async pruneVolumes(filters?: Docker.VolumePruneOptions['filters']): Promise<void> {
    const response = await this.bridge.docker.volumes.prune(filters);
    this.unwrapResult<unknown>(response);
  }

  async listVolumeFiles(name: string, path = '/'): Promise<DockerFileEntry[]> {
    const response = await this.bridge.docker.volumes.files.list(name, path);
    return this.unwrapResult<DockerFileEntry[]>(response);
  }

  async readVolumeFile(name: string, path: string): Promise<Uint8Array> {
    const response = await this.bridge.docker.volumes.files.read(name, path);
    return this.unwrapResult<Uint8Array>(response);
  }

  async writeVolumeFile(name: string, path: string, data: Uint8Array): Promise<void> {
    const response = await this.bridge.docker.volumes.files.write(name, path, data);
    this.unwrapResult<void>(response);
  }

  async deleteVolumeFile(name: string, path: string): Promise<void> {
    const response = await this.bridge.docker.volumes.files.delete(name, path);
    this.unwrapResult<void>(response);
  }

  async inspectContainer(containerId: string): Promise<DockerContainerInspectInfo> {
    const response = await this.bridge.docker.containers.inspect(containerId);
    return this.unwrapResult<DockerContainerInspectInfo>(response);
  }

  async createContainer(options: Docker.ContainerCreateOptions): Promise<DockerContainerInspectInfo> {
    const response = await this.bridge.docker.containers.create(options);
    return this.unwrapResult<DockerContainerInspectInfo>(response);
  }

  async startContainer(containerId: string): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.start(containerId);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async stopContainer(containerId: string): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.stop(containerId);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async restartContainer(containerId: string): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.restart(containerId);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async recreateContainer(containerId: string, options?: RecreateContainerOptions): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.recreate(containerId, options);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async updateContainer(containerId: string, options: { restartPolicy?: string }): Promise<void> {
    const response = await this.bridge.docker.containers.update(containerId, options);
    return this.unwrapResult<void>(response);
  }

  async recreateComposeGroup(options: {
    workingDir: string;
    configFiles?: string[];
    projectName?: string;
    service?: string;
    services?: string[];
  }): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.recreateComposeGroup(options);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async pauseContainer(containerId: string): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.pause(containerId);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async unpauseContainer(containerId: string): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.unpause(containerId);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async runExec(containerId: string, command: string[]): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.exec(containerId, command);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async removeContainer(containerId: string, force = false): Promise<DockerActionResult> {
    const response = await this.bridge.docker.containers.remove(containerId, force);
    return this.unwrapResult<DockerActionResult>(response);
  }

  async getContainerStats(containerId: string): Promise<DockerContainerStats> {
    const response = await this.bridge.docker.containers.stats(containerId);
    return this.unwrapResult<DockerContainerStats>(response);
  }

  async listContainerFiles(containerId: string, path = '/'): Promise<DockerFileEntry[]> {
    const response = await this.bridge.docker.containers.files.list(containerId, path);
    return this.unwrapResult<DockerFileEntry[]>(response);
  }

  async readContainerFile(containerId: string, path: string): Promise<Uint8Array> {
    const response = await this.bridge.docker.containers.files.read(containerId, path);
    return this.unwrapResult<Uint8Array>(response);
  }

  async uploadContainerFile(containerId: string, path: string, data: Uint8Array): Promise<void> {
    const response = await this.bridge.docker.containers.files.upload(containerId, path, data);
    this.unwrapResult<void>(response);
  }

  async createContainerDirectory(containerId: string, path: string): Promise<void> {
    const response = await this.bridge.docker.containers.files.createDirectory(containerId, path);
    this.unwrapResult<void>(response);
  }

  async deleteContainerFile(containerId: string, path: string): Promise<void> {
    const response = await this.bridge.docker.containers.files.delete(containerId, path);
    this.unwrapResult<void>(response);
  }

  async renameContainerFile(containerId: string, path: string, newPath: string): Promise<void> {
    const response = await this.bridge.docker.containers.files.rename(containerId, path, newPath);
    this.unwrapResult<void>(response);
  }

  async startLogsStream(
    containerId: string,
    since?: number,
    tailLines: number = LOGS_STORAGE_DEFAULTS.TAIL_LINES
  ): Promise<StreamStartResult> {
    const response = await this.bridge.docker.streams.startLogs(containerId, {
      tail: tailLines,
      timestamps: false,
      stdout: true,
      stderr: true,
      ...(since ? { since } : {})
    });

    return this.unwrapResult<StreamStartResult>(response);
  }

  async startStatsStream(containerId: string): Promise<StreamStartResult> {
    const response = await this.bridge.docker.streams.startStats(containerId);
    return this.unwrapResult<StreamStartResult>(response);
  }

  async startEventsStream(): Promise<StreamStartResult> {
    const response = await this.bridge.docker.streams.startEvents();
    return this.unwrapResult<StreamStartResult>(response);
  }

  async startPullStream(image: string, options?: Record<string, never>): Promise<StreamStartResult> {
    const response = await this.bridge.docker.streams.startPull(image, options);
    return this.unwrapResult<StreamStartResult>(response);
  }

  async stopStream(streamId: string): Promise<boolean> {
    const response = await this.bridge.docker.streams.stop(streamId);
    const data = this.unwrapResult<{ stopped: boolean }>(response);
    return data.stopped;
  }

  onStreamEvent(callback: (event: DockerStreamEventEnvelope) => void): () => void {
    return this.bridge.docker.streams.onEvent((payload: unknown) => {
      if (!this.isStreamEventEnvelope(payload)) {
        return;
      }

      callback(payload);
    });
  }

  async createExecSession(containerId: string, command: string[], tty = true): Promise<DockerExecSessionCreateResult> {
    const response = await this.bridge.docker.execSession.create(containerId, command, tty);
    return this.unwrapResult<DockerExecSessionCreateResult>(response);
  }

  async writeExecSession(sessionId: string, data: string): Promise<boolean> {
    const response = await this.bridge.docker.execSession.write(sessionId, data);
    const dataResult = this.unwrapResult<{ written: boolean }>(response);
    return dataResult.written;
  }

  async resizeExecSession(sessionId: string, cols: number, rows: number): Promise<boolean> {
    const response = await this.bridge.docker.execSession.resize(sessionId, cols, rows);
    const data = this.unwrapResult<{ resized: boolean }>(response);
    return data.resized;
  }

  async closeExecSession(sessionId: string): Promise<boolean> {
    const response = await this.bridge.docker.execSession.close(sessionId);
    const data = this.unwrapResult<{ closed: boolean }>(response);
    return data.closed;
  }

  private isStreamEventEnvelope(value: unknown): value is DockerStreamEventEnvelope {
    if (!this.isRecord(value)) {
      return false;
    }

    return (
      typeof value['streamId'] === 'string' &&
      typeof value['kind'] === 'string' &&
      typeof value['type'] === 'string' &&
      typeof value['timestamp'] === 'string'
    );
  }
}
