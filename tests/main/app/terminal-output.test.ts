import { PassThrough, Writable } from 'node:stream';
import { expect, it } from 'vitest';
import { guardTerminalOutput } from '../../../src/main/app/terminal-output';

it.each(['EIO', 'EPIPE'])('handles a disconnected terminal write (%s)', async code => {
  const error = Object.assign(new Error(`write ${code}`), { code, syscall: 'write' });
  const stream = new Writable({
    write(_chunk, _encoding, callback) {
      callback(error);
    }
  });
  guardTerminalOutput(stream);

  const closed = new Promise<void>(resolve => stream.once('close', resolve));
  stream.write('shutdown warning');
  await closed;
  expect(stream.errored).toBe(error);
});

it.each([{ code: 'ENOSPC', syscall: 'write' }, { code: 'EIO', syscall: 'read' }, {}])(
  'does not suppress unrelated stream errors (%j)',
  details => {
    const stream = new PassThrough();
    guardTerminalOutput(stream);
    const error = Object.assign(new Error('Unexpected stream error'), details);

    expect(() => stream.emit('error', error)).toThrow(error);
    stream.destroy();
  }
);
