import { crc32 } from "node:zlib";

/** The files of a ZIP, found as an unpacker finds them: through the directory at its end. Throws for one that is not whole. */
export function unzip(data: Uint8Array): Map<string, Buffer> {
  const zip = Buffer.from(data);
  const end = zip.length - 22;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error("No end of a ZIP directory.");
  const files = new Map<string, Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("No directory entry.");
    const [crc, size, offset] = [zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 42)];
    const name = zip.toString("utf8", at + 46, at + 46 + zip.readUInt16LE(at + 28));
    if (zip.readUInt32LE(offset) !== 0x04034b50 || zip.toString("utf8", offset + 30, offset + 30 + zip.readUInt16LE(offset + 26)) !== name) throw new Error(`No file at the place of ${name}.`);
    const start = offset + 30 + zip.readUInt16LE(offset + 26) + zip.readUInt16LE(offset + 28);
    const content = zip.subarray(start, start + size);
    if (content.length !== size || crc32(content) !== crc || zip.readUInt32LE(offset + 14) !== crc) throw new Error(`${name} is damaged.`);
    if (files.has(name)) throw new Error(`${name} is there twice.`);
    files.set(name, content);
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  if (at !== end) throw new Error("The directory has another length.");
  return files;
}
