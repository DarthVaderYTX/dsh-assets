/**
 * Minimal ZIP (stored/deflated) reader and writer for workspace bundles.
 * No external dependencies; ZIP64 archives are rejected with a clear error.
 */
import { inflateRawSync } from 'node:zlib';

import { MAX_IMPORT_BYTES } from './constants.js';

const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP_UTF8_FLAG = 0x0800;
const ZIP_MAX_ENTRIES = 65_535;
const MAX_ZIP_ENTRIES = 20_000;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let value = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    value = CRC_TABLE[(value ^ buffer[index]) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

export function zipDateTime(milliseconds) {
  const date = new Date(milliseconds);
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

/** Build a ZIP archive from `{ name, data, mtime }` entries. */
export function storeZip(entries) {
  if (entries.length > ZIP_MAX_ENTRIES) {
    throw new Error(`A workspace bundle can contain at most ${ZIP_MAX_ENTRIES} files.`);
  }
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    if (name.length > 0xffff) throw new Error(`ZIP entry name is too long: ${entry.name}`);
    if (data.length > 0xffffffff || localOffset > 0xffffffff) {
      throw new Error('Workspace is too large to export as a ZIP archive.');
    }
    const checksum = crc32(data);
    const { dosTime, dosDate } = zipDateTime(entry.mtime);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(ZIP_LOCAL_SIGNATURE, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(ZIP_UTF8_FLAG, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(ZIP_CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(ZIP_UTF8_FLAG, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    centralChunks.push(central, name);
    localOffset += local.length + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralChunks);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(ZIP_END_SIGNATURE, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localChunks, centralDirectory, end]);
}

function zipError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

/**
 * Read a ZIP archive into `{ name, data }` entries. Verifies the central
 * directory, decompression bounds and per-entry CRC so corrupt bundles are
 * rejected instead of half-imported.
 */
export function readZipEntries(buffer, options = {}) {
  const maxTotalBytes = options.maxTotalBytes ?? MAX_IMPORT_BYTES;
  const maxEntries = options.maxEntries ?? MAX_ZIP_ENTRIES;
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw zipError('ZIP file is too small.');
  let end = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 65_557); index -= 1) {
    if (buffer.readUInt32LE(index) === ZIP_END_SIGNATURE) {
      end = index;
      break;
    }
  }
  if (end < 0) throw zipError('ZIP end-of-central-directory record not found.');
  try {
    const count = buffer.readUInt16LE(end + 10);
    const centralSize = buffer.readUInt32LE(end + 12);
    const centralOffset = buffer.readUInt32LE(end + 16);
    if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
      throw zipError('ZIP64 archives are not supported.');
    }
    if (count > maxEntries) {
      throw zipError(`Workspace bundle contains too many entries (${count}); the limit is ${maxEntries}.`, 413);
    }
    if (centralOffset + centralSize > end || centralOffset > buffer.length) {
      throw zipError('Invalid ZIP central directory.');
    }
    const entries = [];
    let total = 0;
    let cursor = centralOffset;
    for (let index = 0; index < count; index += 1) {
      if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== ZIP_CENTRAL_SIGNATURE) {
        throw zipError('Invalid ZIP central directory.');
      }
      const flags = buffer.readUInt16LE(cursor + 8);
      const method = buffer.readUInt16LE(cursor + 10);
      const checksum = buffer.readUInt32LE(cursor + 16);
      const compressedSize = buffer.readUInt32LE(cursor + 20);
      const nameLength = buffer.readUInt16LE(cursor + 28);
      const extraLength = buffer.readUInt16LE(cursor + 30);
      const commentLength = buffer.readUInt16LE(cursor + 32);
      const localOffset = buffer.readUInt32LE(cursor + 42);
      if (compressedSize === 0xffffffff || localOffset === 0xffffffff) {
        throw zipError('ZIP64 archives are not supported.');
      }
      const name = buffer.slice(cursor + 46, cursor + 46 + nameLength).toString('utf8');
      cursor += 46 + nameLength + extraLength + commentLength;
      if (cursor > buffer.length) throw zipError('Invalid ZIP central directory.');
      if (!name || name.endsWith('/')) continue;
      if (flags & 0x1) throw zipError(`Encrypted ZIP entry is not supported: ${name}`);
      if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== ZIP_LOCAL_SIGNATURE) {
        throw zipError(`Invalid ZIP local header: ${name}`);
      }
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) throw zipError(`Truncated ZIP entry: ${name}`);
      const compressed = buffer.slice(dataStart, dataEnd);
      let data;
      if (method === 0) {
        data = compressed;
      } else if (method === 8) {
        const remaining = maxTotalBytes - total;
        if (remaining < 0) throw zipError('Workspace bundle is too large to extract.', 413);
        try {
          data = inflateRawSync(compressed, { maxOutputLength: Math.max(1, remaining) });
        } catch (error) {
          if (error && (error.code === 'ERR_BUFFER_TOO_LARGE' || error.code === 'Z_BUF_ERROR')) {
            throw zipError('Workspace bundle is too large to extract.', 413);
          }
          throw zipError(`Invalid compressed ZIP entry: ${name}`);
        }
      } else {
        throw zipError(`Unsupported ZIP compression method ${method}: ${name}`);
      }
      total += data.length;
      if (total > maxTotalBytes) throw zipError('Workspace bundle is too large to extract.', 413);
      if (crc32(data) !== checksum) throw zipError(`ZIP entry checksum mismatch: ${name}`);
      entries.push({ name, data });
    }
    return entries;
  } catch (error) {
    if (error && error.status) throw error;
    throw zipError(`Invalid ZIP archive: ${error instanceof Error ? error.message : String(error)}`);
  }
}
