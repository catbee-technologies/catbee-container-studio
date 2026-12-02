import { describe, expect, it } from 'vitest';
import { formatErrorMessage } from '../../../frontend/src/app/shared/utils/error-message.utils';

describe('error message utils', () => {
  it('translates port allocation and address-in-use errors with and without explicit port', () => {
    expect(formatErrorMessage('Bind for 0.0.0.0:8080 failed: port is already allocated')).toEqual({
      message: 'Host port 8080 is already in use. Choose another port.',
      details: 'Bind for 0.0.0.0:8080 failed: port is already allocated'
    });

    expect(formatErrorMessage('listen tcp4 127.0.0.1:5432: address already in use')).toEqual({
      message: 'Host port 5432 is already in use. Choose another port.',
      details: 'listen tcp4 127.0.0.1:5432: address already in use'
    });

    expect(formatErrorMessage('port is already allocated')).toEqual({
      message: 'A host port is already in use. Choose another port.',
      details: 'port is already allocated'
    });
  });

  it('translates protocol, mount, name conflict, and resource-not-found errors', () => {
    expect(formatErrorMessage('bind for 0.0.0.0:5000/sctp failed: protocol not supported').message).toBe(
      'This Docker host does not support SCTP port publishing. Use a supported protocol.'
    );
    expect(formatErrorMessage('protocol not supported').message).toBe(
      'The requested networking protocol is not supported by this host.'
    );
    expect(formatErrorMessage('Duplicate mount point: /app').message).toBe(
      'Multiple mounts use the same container path. Use a unique destination for each mount.'
    );
    expect(
      formatErrorMessage('Conflict. The container name "/my-web" is already in use by container 123').message
    ).toBe('Container name "my-web" is already in use. Choose another name.');
    expect(formatErrorMessage('No such image: alpine:missing').message).toBe(
      'The container image is unavailable. Check the image name and tag, then pull it and try again.'
    );
    expect(formatErrorMessage('manifest unknown: manifest unknown').message).toBe(
      'The container image is unavailable. Check the image name and tag, then pull it and try again.'
    );
    expect(formatErrorMessage('No such container: abc').message).toBe(
      'The container no longer exists. Refresh and try again.'
    );
    expect(formatErrorMessage('No such volume: data').message).toBe(
      'The volume no longer exists. Refresh and try again.'
    );
    expect(formatErrorMessage('No such network: net1').message).toBe(
      'The network no longer exists. Refresh and try again.'
    );
  });

  it('translates registry auth, resource-in-use, filesystem, daemon, and network errors', () => {
    expect(formatErrorMessage('pull access denied for private/repo').message).toBe(
      'Cannot access this image. Check the image name and registry sign-in.'
    );
    expect(formatErrorMessage('unauthorized: authentication required').message).toBe(
      'Cannot access this image. Check the image name and registry sign-in.'
    );
    expect(formatErrorMessage('no basic auth credentials').message).toBe(
      'Cannot access this image. Check the image name and registry sign-in.'
    );
    expect(formatErrorMessage('volume is in use - [abc]').message).toBe(
      'This volume is used by a container. Remove the container or its volume attachment before deleting the volume.'
    );
    expect(formatErrorMessage('network foo has active endpoints').message).toBe(
      'This network still has connected containers. Disconnect them before deleting the network.'
    );
    expect(
      formatErrorMessage('conflict: unable to delete - image is being used by running container abc').message
    ).toBe('This image is used by a container. Remove the container before deleting the image.');
    expect(formatErrorMessage('invalid mount config: bind source path does not exist: /missing').message).toBe(
      'The host mount path does not exist. Choose an existing file or folder.'
    );
    expect(formatErrorMessage('Cannot connect to the Docker daemon at unix:///var/run/docker.sock').message).toBe(
      'Cannot connect to Docker Engine. Make sure Docker is running and try again.'
    );
    expect(formatErrorMessage('EACCES: permission denied').message).toBe(
      'Permission denied. Check access permissions for the requested resource.'
    );
    expect(formatErrorMessage('write failed: no space left on device (ENOSPC)').message).toBe(
      'There is not enough disk space. Free up space and try again.'
    );
    expect(formatErrorMessage('mkdir /ro: read-only file system').message).toBe(
      'The filesystem is read-only. Use a writable location or change the mount permissions.'
    );
    expect(formatErrorMessage('connect ECONNREFUSED 127.0.0.1:2375').message).toBe(
      'The connection was refused. Check that the service is running and the address is correct.'
    );
    expect(formatErrorMessage('request failed: ETIMEDOUT').message).toBe(
      'The connection timed out. Check your network connection and try again.'
    );
    expect(formatErrorMessage('getaddrinfo ENOTFOUND registry.invalid').message).toBe(
      'The server address could not be resolved. Check the address and your network connection.'
    );
  });

  it('appends rollback warning when Rollback failures exist and falls back cleanly for unknown errors', () => {
    const withRollback =
      'Bind for 0.0.0.0:80 failed: port is already allocated. Rollback failures: failed to restore old container';
    expect(formatErrorMessage(withRollback)).toEqual({
      message:
        'Host port 80 is already in use. Choose another port. Automatic recovery also failed. See Details before retrying.',
      details: withRollback
    });

    expect(formatErrorMessage('Some unexpected custom error')).toEqual({
      message: 'Some unexpected custom error',
      details: null
    });
  });
});
