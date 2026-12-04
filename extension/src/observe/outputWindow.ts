// Captured program output with bounded memory: everything up to 8000 characters, after that the first 4000 and the
// last 4000 plus the total count, which is exactly what get_process_output returns (Eclipse's TextWindow rule).
// Pure: no VS Code imports.

import { HEAD, TAIL, marker } from '../bridge/protocol';

export class OutputWindow {
  private head = '';
  private tail = '';
  private total = 0;

  append(text: string): void {
    if (!text) return;
    this.total += text.length;
    if (this.head.length < HEAD) {
      const room = HEAD - this.head.length;
      this.head += text.substring(0, room);
      text = text.substring(room);
    }
    if (text) {
      this.tail = (this.tail + text);
      if (this.tail.length > TAIL + HEAD) this.tail = this.tail.substring(this.tail.length - TAIL - HEAD);
    }
  }

  /** Characters received so far. */
  get length(): number {
    return this.total;
  }

  /** Full text up to HEAD + TAIL characters, otherwise head, omission marker and tail. */
  text(): string {
    if (this.total <= HEAD + TAIL) return this.head + this.tail;
    const end = this.tail.substring(this.tail.length - TAIL);
    return this.head + marker(this.total - HEAD - TAIL) + end;
  }
}
