import { crc32 } from "node:zlib";
import { DomainError } from "@/shared/domain/errors";

/** `read` is called when it is the file's turn, and its bytes are let go before the next one is read. */
export type ExportFile = { path: string } & ({ content: string } | { size: number; read: () => Promise<Uint8Array> });

// The classic ZIP's own limits. The highest value of each field says "see ZIP64", which this does not write.
const MOST_FILES = 0xfffe;
const MOST_BYTES = 0xffff_fffe;
const MOST_NAME_BYTES = 0xffff;
const HEADER = 30;
const ENTRY = 46;
const END = 22;

/**
 * A standard ZIP of uncompressed files with UTF-8 names, written while it is sent. What the format cannot hold is
 * refused here, before the first byte. If a file cannot be read after that, the stream fails: what has been sent has no
 * directory, and no unpacker takes it for a whole ZIP.
 */
export function exportZip(files: readonly ExportFile[]): ReadableStream<Uint8Array<ArrayBuffer>> {
  let size = END;
  for (const file of files) {
    const name = Buffer.byteLength(file.path);
    if (file.path.startsWith("/") || file.path.includes("\\") || file.path.split("/").some(part => part === ".." || part === ".") || name > MOST_NAME_BYTES) throw new Error("Unsafe export path.");
    size += HEADER + ENTRY + 2 * name + ("content" in file ? Buffer.byteLength(file.content) : file.size);
  }
  if (files.length > MOST_FILES || size > MOST_BYTES) {
    throw new DomainError("VALIDATION_ERROR", "A ZIP file holds up to 4 GB and 65,534 files, and this export needs more. Download documents one at a time instead.");
  }
  const parts = records(files);
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await parts.next();
      if (done) controller.close();
      else controller.enqueue(new Uint8Array(value.buffer as ArrayBuffer, value.byteOffset, value.byteLength));
    },
    async cancel() { await parts.return(); },
    // Nothing is read ahead, so at most one picture is in memory.
  }, { highWaterMark: 0 });
}

async function* records(files: readonly ExportFile[]): AsyncGenerator<Uint8Array, void, void> {
  const directory: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path);
    const data = "content" in file ? Buffer.from(file.content) : await file.read();
    const crc = crc32(data);
    const header = Buffer.alloc(HEADER);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6); header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.byteLength, 18); header.writeUInt32LE(data.byteLength, 22); header.writeUInt16LE(name.length, 26);
    yield Buffer.concat([header, name]);
    if (data.byteLength) yield data;
    const entry = Buffer.alloc(ENTRY);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x800, 8); entry.writeUInt16LE(33, 14);
    entry.writeUInt32LE(crc, 16); entry.writeUInt32LE(data.byteLength, 20); entry.writeUInt32LE(data.byteLength, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    directory.push(entry, name);
    offset += HEADER + name.length + data.byteLength;
  }
  const entries = Buffer.concat(directory);
  const end = Buffer.alloc(END);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(entries.length, 12); end.writeUInt32LE(offset, 16);
  yield Buffer.concat([entries, end]);
}
