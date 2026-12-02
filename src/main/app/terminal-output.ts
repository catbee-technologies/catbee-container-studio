export function guardTerminalOutput(stream: NodeJS.WritableStream): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    // Ctrl+C can disconnect the dev runner's terminal before Electron finishes writing warnings.
    if (error.syscall === 'write' && (error.code === 'EIO' || error.code === 'EPIPE')) {
      return;
    }
    throw error;
  });
}
