// Ordinary, single-volume ZIP with stored entries. These headers also work
// with importers that reject data descriptors and extra fields.
const signature = { local: 0x04034b50, central: 0x02014b50, end: 0x06054b50 };
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

export function updateZipCrc(crc, bytes) {
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return crc;
}

function header({ name, flags, size, crc, offset }, central = false) {
  const bytes = new Uint8Array((central ? 46 : 30) + name.length);
  const view = new DataView(bytes.buffer);
  const version = central ? 6 : 4;
  view.setUint32(0, central ? signature.central : signature.local, true);
  if (central) {
    view.setUint16(4, 20, true);
    view.setUint32(42, offset, true);
  }
  view.setUint16(version, 20, true);
  view.setUint16(version + 2, flags, true);
  view.setUint16(version + 8, 33, true); // 1980-01-01, independent of local time
  view.setUint32(version + 10, crc, true);
  view.setUint32(version + 14, size, true);
  view.setUint32(version + 18, size, true);
  view.setUint16(version + 22, name.length, true);
  bytes.set(name, central ? 46 : 30);
  return bytes;
}

const exportLock = 'game-zip-exports';
const pendingName = 'pending.zip';

async function exportDirectory(create = false) {
  const root = await navigator.storage?.getDirectory?.();
  return root?.getDirectoryHandle(exportLock, { create });
}

async function clearExportDirectory(directory) {
  await directory.removeEntry(pendingName).catch(() => {});
  // Older releases kept unclaimed temporary files for one day.
  const expires = Date.now() - 24 * 60 * 60 * 1000;
  for await (const [name, entry] of directory.entries()) {
    if (entry.kind === 'file' && /^export-[0-9a-f-]+\.zip$/.test(name) &&
        (await entry.getFile()).lastModified < expires) {
      await directory.removeEntry(name).catch(() => {});
    }
  }
}

export async function cleanGameZipExports() {
  await navigator.locks?.request(exportLock, { ifAvailable: true }, async lock => {
    if (!lock) return;
    const directory = await exportDirectory();
    if (directory) await clearExportDirectory(directory);
  }).catch(() => {});
}

async function temporaryArchive() {
  if (!navigator.locks) return null;
  return new Promise(resolve => {
    // Hold the lock through native sharing so another tab cannot delete the
    // file. A terminated document releases its lock automatically.
    const lease = navigator.locks.request(exportLock, { ifAvailable: true }, async lock => {
      if (!lock) {
        resolve(null);
        return;
      }
      const directory = await exportDirectory(true);
      if (!directory) {
        resolve(null);
        return;
      }
      await clearExportDirectory(directory);
      try {
        const handle = await directory.getFileHandle(pendingName, { create: true });
        const out = await handle.createWritable();
        await new Promise(release => {
          resolve({
            handle, out,
            remove: async () => {
              await directory.removeEntry(pendingName).catch(() => {});
              release();
              await lease;
            },
          });
        });
      } catch {
        await directory.removeEntry(pendingName).catch(() => {});
        resolve(null);
      }
    });
    lease.catch(() => resolve(null));
  });
}

export async function writeGameZip(filename, entries, { signal, onProgress, useDisk = false } = {}) {
  if (!entries.length || entries.length >= 0xffff) throw new Error('Unsupported ZIP entry count');
  const temporary = useDisk ? await temporaryArchive() : null;
  const chunks = [];
  const directory = [];
  const paths = new Set();
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  let offset = 0, written = 0, lastReport = 0;

  async function append(chunk) {
    const length = chunk instanceof Blob ? chunk.size : chunk.byteLength;
    if (offset + length >= 0xffffffff) throw new Error('ZIP too large');
    if (temporary) await temporary.out.write(chunk);
    else chunks.push(chunk);
    offset += length;
  }

  try {
    for (const entry of entries) {
      signal?.throwIfAborted();
      const name = encoder.encode(entry.path);
      if (!name.length || name.length > 0xffff || paths.has(entry.path) ||
          !Number.isSafeInteger(entry.size) || entry.size < 0) throw new Error('Invalid ZIP entry');
      paths.add(entry.path);
      const flags = /[^\x00-\x7f]/.test(entry.path) ? 0x800 : 0;
      const record = { name, flags, size: entry.size, crc: 0, offset };
      const headerIndex = chunks.length;
      await append(header(record));
      let crc = 0xffffffff, size = 0;
      for await (const part of entry.parts()) {
        signal?.throwIfAborted();
        const bytes = part instanceof Blob ? new Uint8Array(await part.arrayBuffer()) : part;
        size += bytes.byteLength;
        if (size > entry.size) throw new Error('Unexpected local file length');
        crc = updateZipCrc(crc, bytes);
        await append(part);
        written += bytes.byteLength;
        if (onProgress && Date.now() - lastReport >= 100) {
          lastReport = Date.now();
          onProgress(written, total);
        }
      }
      if (size !== entry.size) throw new Error('Incomplete local file');
      record.crc = (crc ^ 0xffffffff) >>> 0;
      const local = header(record);
      if (temporary) {
        await temporary.out.write({ type: 'write', position: record.offset, data: local });
        await temporary.out.seek(offset);
      } else chunks[headerIndex] = local;
      directory.push(header(record, true));
    }
    signal?.throwIfAborted();
    const start = offset;
    await append(new Blob(directory));
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, signature.end, true);
    view.setUint16(8, entries.length, true);
    view.setUint16(10, entries.length, true);
    view.setUint32(12, offset - start, true);
    view.setUint32(16, start, true);
    await append(end);
    if (temporary) await temporary.out.close();
    onProgress?.(total, total);
    const file = new File(temporary ? [await temporary.handle.getFile()] : chunks, filename,
      { type: 'application/zip' });
    // Keep the disk copy only while the share dialog or the OS needs it.
    if (temporary) Object.defineProperty(file, 'discardTemporaryCopy', { value: temporary.remove });
    return file;
  } catch (error) {
    if (temporary) {
      await temporary.out.abort().catch(() => {});
      await temporary.remove();
    }
    throw error;
  }
}

export function cachedZipEntry(cache, url, path, size) {
  return {
    path, size,
    async *parts() {
      const response = await cache.match(url);
      if (!response?.body) throw new Error('Missing local game file');
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          yield value;
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
  };
}
