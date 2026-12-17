// Excel and Word files are zip archives.
import { inflateRawSync } from 'node:zlib';

/** The files in a zip archive: name → a function that reads it. */
export function unzip(zip, what = 'an Excel file') {
  // The directory is at the end, and where it starts is in the last 22 bytes before any comment.
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error(`the file isn't ${what}`);
  const files = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const [packed, nameLength, extra, comment, local] = [
      zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42),
    ];
    const isPacked = zip.readUInt16LE(at + 10) === 8;
    files.set(zip.toString('utf8', at + 46, at + 46 + nameLength), () => {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + packed);
      return (isPacked ? inflateRawSync(data) : data).toString('utf8');
    });
    at += 46 + nameLength + extra + comment;
  }
  return files;
}
