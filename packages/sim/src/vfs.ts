/** Jupiter 3 virtual file system: fds 0-2 are the standard streams, 3..34 are host files. */
import type { HostFS } from './host.ts';

export const MAX_FILES = 32;
export const O_RDONLY = 0b0000001;
export const O_WRONLY = 0b0000010;
export const O_RDWR = 0b0000100;
export const O_APPEND = 0b0001000;
export const O_TRUNC = 0b0010000;
export const O_CREAT = 0b0100000;
export const O_EXCL = 0b1000000;
export const O_MASK = 0b1111111;
export const SEEK_SET = 0;
export const SEEK_CUR = 1;
export const SEEK_END = 2;

interface OpenFile {
  handle: number;
  flags: number;
}

export class VirtualFS {
  private files = new Map<number, OpenFile>();

  constructor(private readonly host: HostFS | undefined) {}

  reset(): void {
    for (const f of this.files.values()) this.host?.close(f.handle);
    this.files.clear();
  }

  open(path: string, flags: number): number {
    if (this.host === undefined) return -1;
    if ((flags & ~O_MASK) !== 0 || flags === 0) return -1;
    if (this.files.size >= MAX_FILES) return -1;
    const handle = this.host.open(path, flags);
    if (handle < 0) return -1;
    let fd = 3;
    while (this.files.has(fd)) fd++;
    this.files.set(fd, { handle, flags });
    return fd;
  }

  read(fd: number, n: number): Uint8Array | null {
    const f = this.files.get(fd);
    if (f === undefined || this.host === undefined) return null;
    if ((f.flags & (O_RDONLY | O_RDWR)) === 0) return null;
    return this.host.read(f.handle, n);
  }

  write(fd: number, data: Uint8Array): number {
    const f = this.files.get(fd);
    if (f === undefined || this.host === undefined) return -1;
    if ((f.flags & (O_WRONLY | O_RDWR)) === 0) return -1;
    return this.host.write(f.handle, data);
  }

  lseek(fd: number, offset: number, whence: number): number {
    const f = this.files.get(fd);
    if (f === undefined || this.host === undefined) return -1;
    if (whence !== SEEK_SET && whence !== SEEK_CUR && whence !== SEEK_END) return -1;
    return this.host.seek(f.handle, offset, whence);
  }

  close(fd: number): number {
    const f = this.files.get(fd);
    if (f === undefined) return -1;
    this.host?.close(f.handle);
    this.files.delete(fd);
    return 0;
  }
}
