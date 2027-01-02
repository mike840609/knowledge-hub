import { crc32 } from "node:zlib";
import { DomainError } from "@/shared/domain/errors";

type ZipFile = { path: string; content: string | Uint8Array };
const LOCAL_HEADER = 30;
const DIRECTORY_ENTRY = 46;
const END_RECORD = 22;
const MAX_FILES = 10_000;
const MAX_BYTES = 64 * 1024 * 1024;

/** Uncompressed UTF-8 ZIP. Check the complete cost of each entry before reading the next batch. */
export class ExportZip {
  private readonly paths = new Set<string>();
  private readonly chunks: Uint8Array[] = [];
  private readonly directory: Uint8Array[] = [];
  private offset = 0;
  private size = END_RECORD;

  get remainingBytes() { return MAX_BYTES - this.size; }

  add({ path, content }: ZipFile) {
    if (/[\x00-\x1f\x7f\\:]/.test(path) || path.split("/").some(part => !part || part === ".." || part === ".")) {
      throw new DomainError("VALIDATION_ERROR", "Unsafe export path.");
    }
    if (this.paths.has(path)) throw new DomainError("VALIDATION_ERROR", "Duplicate export path.");
    const name = Buffer.from(path);
    if (name.length > 65535) throw new DomainError("VALIDATION_ERROR", "Export path is too long. Shorten the folder path and try again.");
    const length = typeof content === "string" ? Buffer.byteLength(content) : content.byteLength;
    const size = this.size + LOCAL_HEADER + DIRECTORY_ENTRY + 2 * name.length + length;
    if (size > MAX_BYTES || this.paths.size >= MAX_FILES) {
      throw new DomainError("VALIDATION_ERROR", "Workspace export exceeds 64 MiB or 10,000 files. Choose Export without images or download individual notes.");
    }

    const data = typeof content === "string" ? Buffer.from(content) : content;
    const header = Buffer.alloc(LOCAL_HEADER);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x800, 6); // UTF-8 names
    header.writeUInt16LE(33, 12); // 1980-01-01
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(length, 18);
    header.writeUInt32LE(length, 22);
    header.writeUInt16LE(name.length, 26);
    this.chunks.push(header, name, data);

    const entry = Buffer.alloc(DIRECTORY_ENTRY);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    header.copy(entry, 6, 4); // identical fields from version-needed to extra-field length
    entry.writeUInt32LE(this.offset, 42);
    this.directory.push(entry, name);
    this.paths.add(path);
    this.offset += header.length + name.length + length;
    this.size = size;
  }

  finish(): Uint8Array<ArrayBuffer> {
    const end = Buffer.alloc(END_RECORD);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(this.paths.size, 8);
    end.writeUInt16LE(this.paths.size, 10);
    end.writeUInt32LE(this.size - this.offset - END_RECORD, 12);
    end.writeUInt32LE(this.offset, 16);
    return Buffer.concat([...this.chunks, ...this.directory, end], this.size);
  }
}

export function exportZip(files: readonly ZipFile[]): Uint8Array<ArrayBuffer> {
  const zip = new ExportZip();
  for (const file of files) zip.add(file);
  return zip.finish();
}

/** Validate the whole archive first, then let the HTTP consumer pull bounded chunks without copying it. */
export function streamZip(zip: Uint8Array<ArrayBuffer>) {
  let offset = 0;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const chunk = zip.subarray(offset, offset + 64 * 1024);
      if (chunk.length) controller.enqueue(chunk);
      offset += chunk.length;
      if (offset === zip.length) controller.close();
    },
  });
}
