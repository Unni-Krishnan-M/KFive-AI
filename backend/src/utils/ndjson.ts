import { StringDecoder } from 'node:string_decoder';

export class NdjsonParser<T> {
  private buffer = '';
  private readonly decoder = new StringDecoder('utf8');

  push(chunk: Buffer | string): T[] {
    this.buffer += typeof chunk === 'string' ? this.decoder.end() + chunk : this.decoder.write(chunk);
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    return this.parseLines(lines);
  }

  finish(): T[] {
    const remainder = this.buffer + this.decoder.end();
    this.buffer = '';
    return this.parseLines([remainder]);
  }

  private parseLines(lines: string[]): T[] {
    return lines
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  }
}
