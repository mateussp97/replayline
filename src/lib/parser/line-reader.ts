const NEWLINE = 10;
const CARRIAGE_RETURN = 13;

export interface LineVisitor {
  /** Called once per non-empty line. `offset` and `length` locate its bytes in the file. */
  (bytes: Uint8Array, offset: number, length: number, lineNumber: number): void;
}

export interface ReadLinesOptions {
  signal?: AbortSignal;
  /** Called after each chunk, with the bytes read so far. */
  onProgress?: (bytesRead: number) => void | Promise<void>;
}

function joinBytes(parts: Uint8Array[], size: number): Uint8Array {
  const joined = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

/**
 * Splits a file into lines by byte, without ever holding more than one chunk and one unfinished line.
 * Offsets stay in bytes, so any line can be read again later with `File.slice`.
 */
export async function readLines(source: Blob, visit: LineVisitor, options: ReadLinesOptions = {}): Promise<void> {
  const reader = source.stream().getReader();
  let pending: Uint8Array[] = [];
  let pendingSize = 0;
  let position = 0;
  let lineNumber = 0;

  const emit = (bytes: Uint8Array, offset: number) => {
    lineNumber += 1;
    let length = bytes.length;
    if (length > 0 && bytes[length - 1] === CARRIAGE_RETURN) length -= 1;
    if (length === 0) return;
    visit(length === bytes.length ? bytes : bytes.subarray(0, length), offset, length, lineNumber);
  };

  try {
    for (;;) {
      options.signal?.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      let start = 0;
      let end = value.indexOf(NEWLINE, start);
      while (end !== -1) {
        if (pendingSize > 0) {
          pending.push(value.subarray(start, end));
          const size = pendingSize + (end - start);
          const offset = position + start - pendingSize;
          emit(joinBytes(pending, size), offset);
          pending = [];
          pendingSize = 0;
        } else {
          emit(value.subarray(start, end), position + start);
        }
        start = end + 1;
        end = value.indexOf(NEWLINE, start);
      }
      if (start < value.length) {
        // Copy the tail: the stream may reuse its buffer for the next chunk.
        pending.push(value.slice(start));
        pendingSize += value.length - start;
      }
      position += value.length;
      await options.onProgress?.(position);
    }
    if (pendingSize > 0) emit(joinBytes(pending, pendingSize), position - pendingSize);
  } finally {
    reader.releaseLock();
  }
}
