import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ipcMain } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IPC_CHANNELS } from '../../../../src/ipc/channels';
import { registerDockerStreamHandlers, stopAllStreamSessions } from '../../../../src/ipc/docker/streams.ipc';
import { dockerManager } from '../../../../src/main/docker/services/docker.manager';

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() }
}));
vi.mock('../../../../src/main/docker/services/docker.manager', () => ({
  dockerManager: {
    containers: {
      inspectContainer: vi.fn(),
      streamLogs: vi.fn()
    }
  }
}));

describe('Container log stream lifecycle', () => {
  let stream: PassThrough;
  let sender: EventEmitter & { id: number; isDestroyed: () => boolean; send: ReturnType<typeof vi.fn> };
  let senderId = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    stream = new PassThrough();
    sender = Object.assign(new EventEmitter(), {
      id: ++senderId,
      isDestroyed: () => false,
      send: vi.fn()
    });
    vi.mocked(dockerManager.containers.inspectContainer).mockResolvedValue({
      Config: { Tty: true }
    } as Awaited<ReturnType<typeof dockerManager.containers.inspectContainer>>);
    vi.mocked(dockerManager.containers.streamLogs).mockResolvedValue(stream);
    registerDockerStreamHandlers();
  });

  afterEach(() => {
    stopAllStreamSessions();
    sender.emit('destroyed');
    stream.destroy();
  });

  async function startLogs(): Promise<void> {
    const handler = vi
      .mocked(ipcMain.handle)
      .mock.calls.find(([channel]) => channel === IPC_CHANNELS.Docker.Streams.StartLogs)?.[1];
    expect(handler).toBeDefined();
    const result = await handler!({ sender } as unknown as Electron.IpcMainInvokeEvent, 'container-under-test');
    expect(result).toEqual({ ok: true, data: { streamId: expect.any(String) } });
  }

  it('notifies the renderer when a connection closes without ending, so it can reconnect', async () => {
    await startLogs();
    stream.destroy();
    await new Promise<void>(resolve => setImmediate(resolve));

    expect(sender.send).toHaveBeenCalledExactlyOnceWith(
      IPC_CHANNELS.Docker.Streams.Event,
      expect.objectContaining({ kind: 'logs', type: 'end', streamId: expect.any(String) })
    );
    expect(stream.listenerCount('data')).toBe(0);

    stream = new PassThrough();
    vi.mocked(dockerManager.containers.streamLogs).mockResolvedValue(stream);
    await startLogs();
    stream.write('Log output after restart\n');

    expect(sender.send).toHaveBeenLastCalledWith(
      IPC_CHANNELS.Docker.Streams.Event,
      expect.objectContaining({ kind: 'logs', type: 'data', data: 'Log output after restart\n' })
    );
  });

  it('sends only one end event when a normal end is followed by close', async () => {
    await startLogs();
    stream.end();
    await new Promise<void>(resolve => setImmediate(resolve));

    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.send).toHaveBeenCalledWith(
      IPC_CHANNELS.Docker.Streams.Event,
      expect.objectContaining({ type: 'end' })
    );
  });

  it('does not request reconnection when the stream is intentionally stopped', async () => {
    await startLogs();
    stopAllStreamSessions(sender.id);
    await new Promise<void>(resolve => setImmediate(resolve));

    expect(sender.send).not.toHaveBeenCalled();
  });

  it('reports an error without an additional end notification', async () => {
    await startLogs();
    stream.destroy(new Error('Connection reset'));
    await new Promise<void>(resolve => setImmediate(resolve));

    expect(sender.send).toHaveBeenCalledExactlyOnceWith(
      IPC_CHANNELS.Docker.Streams.Event,
      expect.objectContaining({ type: 'error', error: 'Connection reset' })
    );
  });
});
