/**
 * Reads the text file inside an IRS bulk-download zip as a stream, so that the
 * whole file is never in memory.
 * @module teos-refresh/irs-file
 */

const LOCAL_HEADER_BYTES = 30;
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const DEFLATE = 8;
const SIZE_IN_DESCRIPTOR_FLAG = 0x08;
const NEWLINE = 10;

export interface TextChunk {
  /** Whole lines only */
  text: string;
  /** Position in the unzipped file right after these lines */
  nextOffset: number;
  isLast: boolean;
}

/**
 * Join byte arrays
 * @param parts - Arrays to join
 * @returns One array
 */
function concat(parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let position = 0;
  for (const part of parts) {
    joined.set(part, position);
    position += part.length;
  }
  return joined;
}

/**
 * Yield the compressed bytes of the zip's first file
 * @param zip - Bytes of the zip
 * @returns Raw deflate data, without the zip's own headers
 * @throws When the zip is not laid out as expected or ends early
 */
async function* deflatedBytes(
  zip: AsyncIterable<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  let header: Uint8Array | null = new Uint8Array(0);
  let remaining = 0;
  for await (const bytes of zip) {
    let body = bytes;
    if (header) {
      header = concat([header, bytes]);
      if (header.length < LOCAL_HEADER_BYTES) continue;
      const view = new DataView(header.buffer);
      if (
        view.getUint32(0, true) !== LOCAL_HEADER_SIGNATURE ||
        view.getUint16(8, true) !== DEFLATE ||
        (view.getUint16(6, true) & SIZE_IN_DESCRIPTOR_FLAG) !== 0
      ) {
        throw new Error("The IRS download is not a zip of the expected kind");
      }
      const start =
        LOCAL_HEADER_BYTES +
        view.getUint16(26, true) +
        view.getUint16(28, true);
      if (header.length < start) continue;
      remaining = view.getUint32(18, true);
      body = header.subarray(start);
      header = null;
    }
    yield body.subarray(0, remaining);
    remaining -= Math.min(remaining, body.length);
    if (remaining === 0) return;
  }
  throw new Error("The IRS download ended early");
}

/**
 * Unzip the zip's first file
 * @param zip - Bytes of the zip
 * @returns Bytes of the file
 */
export function unzipFirstFile(
  zip: AsyncIterable<Uint8Array>,
): ReadableStream<Uint8Array> {
  return ReadableStream.from(deflatedBytes(zip)).pipeThrough(
    new DecompressionStream("deflate-raw") as ReadableWritablePair<
      Uint8Array,
      Uint8Array
    >,
  );
}

/**
 * Cut a file into chunks that end at a line break
 * @param file - Bytes of the file
 * @param from - Position to start at; must be the start of a line
 * @param chunkBytes - Smallest chunk to yield, except for the last one
 * @returns Chunks in order; the last one has isLast set
 */
export async function* readLines(
  file: AsyncIterable<Uint8Array>,
  from: number,
  chunkBytes: number,
): AsyncGenerator<TextChunk> {
  const decoder = new TextDecoder();
  let toSkip = from;
  let offset = from;
  let parts: Uint8Array[] = [];
  let size = 0;
  for await (const bytes of file) {
    if (toSkip >= bytes.length) {
      toSkip -= bytes.length;
      continue;
    }
    const wanted = bytes.subarray(toSkip);
    toSkip = 0;
    const lineEnd =
      size + wanted.length >= chunkBytes ? wanted.lastIndexOf(NEWLINE) + 1 : 0;
    if (lineEnd === 0) {
      parts.push(wanted);
      size += wanted.length;
      continue;
    }
    const chunk = concat([...parts, wanted.subarray(0, lineEnd)]);
    parts = [wanted.subarray(lineEnd)];
    size = wanted.length - lineEnd;
    offset += chunk.length;
    yield {
      text: decoder.decode(chunk),
      nextOffset: offset,
      isLast: false,
    };
  }
  const rest = concat(parts);
  yield {
    text: decoder.decode(rest),
    nextOffset: offset + rest.length,
    isLast: true,
  };
}
