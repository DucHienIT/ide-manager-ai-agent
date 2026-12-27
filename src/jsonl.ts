// Follows a JSON-lines file that another program keeps appending to, handing over each complete
// line once. Growth is judged by size alone: on NTFS the modification time stands still for as
// long as the writer keeps the file open (Codex does, for hours).

import fsp from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';

const CHUNK_BYTES = 1 << 20;

export class JsonlTail {
  readonly file: string;
  private readonly onLine: (line: string) => void;
  /** The file was cut short or replaced: whatever was read from it no longer holds. */
  private readonly onReset: () => void;
  private offset = 0;
  private carry = '';
  private decoder = new StringDecoder('utf8');
  private reading = false;

  constructor(file: string, onLine: (line: string) => void, onReset: () => void) {
    this.file = file;
    this.onLine = onLine;
    this.onReset = onReset;
  }

  /** Reads whatever was appended since the last call. Resolves to true when there was something new. */
  async poll(): Promise<boolean> {
    if (this.reading) return false;
    this.reading = true;
    try {
      const stat = await fsp.stat(this.file).catch(() => null);
      if (!stat) return false;
      if (stat.size < this.offset) this.reset();
      if (stat.size === this.offset) return false;
      const handle = await fsp.open(this.file, 'r');
      try {
        const buffer = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, stat.size - this.offset));
        while (this.offset < stat.size) {
          const want = Math.min(buffer.length, stat.size - this.offset);
          const { bytesRead } = await handle.read(buffer, 0, want, this.offset);
          if (bytesRead === 0) break;
          this.offset += bytesRead;
          this.feed(this.decoder.write(buffer.subarray(0, bytesRead)));
        }
      } finally {
        await handle.close();
      }
      return true;
    } finally {
      this.reading = false;
    }
  }

  private reset(): void {
    this.offset = 0;
    this.carry = '';
    this.decoder = new StringDecoder('utf8');
    this.onReset();
  }

  private feed(text: string): void {
    const data = this.carry + text;
    let start = 0;
    for (let end = data.indexOf('\n', start); end !== -1; end = data.indexOf('\n', start)) {
      if (end - start > 1) this.onLine(data.slice(start, end));
      start = end + 1;
    }
    // A writer may be mid-line: keep the tail until its newline arrives.
    this.carry = data.slice(start);
  }
}
