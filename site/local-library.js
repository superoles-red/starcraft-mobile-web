import { writeGameZip } from './game-zip.mjs';
import { bonusFolder } from './bonus-campaigns.js';

// Read a user-selected ZIP in the page. No request is made with the file or its contents.
const scope = new URL('./', import.meta.url).href;
const prefix = 'starcraft-web:' + encodeURIComponent(scope) + ':';
const catalogKey = new URL('_offline/library-v1', scope).href;
const partsRoot = new URL('_offline/sha256/', scope).href;
const partSize = 1024 * 1024;
const maxBytes = 1024 * 1024 * 1024;
// Game build 1.0 has no version field in its ZIP. Maps and additional MPQs are optional.
const archiveName = /^(?:koprulu-[a-z0-9-]+\.mpq|starcraft-ui(?:\.kpd|-eurostile(?:-extended)?\.ttf))$/;
const required = ['koprulu-core.mpq', 'koprulu-music.mpq', 'koprulu-terran-tutorial.mpq', 'koprulu-expzerg-bonus.mpq'];
// The original campaigns contain skipped numbers and alternate branches.
for (const [campaign, levels] of Object.entries({
  terran: '01 02 03 04 05 06 08 09 11 12',
  zerg: '01 02 03 04 05 06 07 08 09 10',
  protoss: '01 02 03 04 05 06 07 08 09 10',
  expterran: '01 02 03 04 05a 05b 06 07 08',
  expzerg: '01 02 03 04a 04b 04c 04d 04e 04f 05 06 07 08 09 10',
  expprotoss: '01 02 03 04 05 06 07 08',
})) {
  for (const level of levels.split(' ')) {
    required.push('koprulu-' + campaign + '-' + campaign.replace(/^exp/, '') + level + '.mpq');
  }
}

async function complete(library, cache) {
  if (library?.version !== 1 || !Array.isArray(library.archives) || !Array.isArray(library.maps)) return false;
  const names = new Set(library.archives.map(a => a.name));
  if (names.size !== library.archives.length || required.some(name => !names.has(name))) return false;
  const held = new Set((await cache.keys()).map(request => request.url));
  return [...library.archives, ...library.maps].every(file => Array.isArray(file.parts) && file.size > 0 &&
    file.parts.every(p => /^[a-f0-9]{64}$/.test(p.hash) && p.size > 0 && held.has(partsRoot + p.hash)) &&
    file.parts.reduce((size, p) => size + p.size, 0) === file.size);
}

export async function getLibrary() {
  const response = await (await caches.open(prefix + 'metadata')).match(catalogKey);
  if (!response) return null;
  const library = await response.json().catch(() => null);
  return await complete(library, await caches.open(prefix + 'parts')) ? library : null;
}

function check(value, message = 'Не удалось прочитать ZIP. Проверьте, что файл скачан целиком.') {
  if (!value) throw new Error(message);
}

async function read(file, offset, size) {
  check(offset >= 0 && offset + size <= file.size);
  return new DataView(await file.slice(offset, offset + size).arrayBuffer());
}

const u16 = (view, pos) => view.getUint16(pos, true);
const u32 = (view, pos) => view.getUint32(pos, true);
const decoder = new TextDecoder('utf-8', {fatal: true});
function filename(view, offset, length) {
  check(offset + length <= view.byteLength);
  return decoder.decode(new Uint8Array(view.buffer, offset, length));
}

async function directory(file) {
  check(file.size >= 22 && file.size <= maxBytes + 4 * partSize + 65557, 'Выберите обычный ZIP с игровыми данными до 1 ГБ.');
  const tailSize = Math.min(file.size, 22 + 65535);
  const end = await read(file, file.size - tailSize, tailSize);
  let pos = tailSize - 22;
  while (pos >= 0 && (u32(end, pos) !== 0x06054b50 || pos + 22 + u16(end, pos + 20) !== tailSize)) pos--;
  check(pos >= 0);
  const entries = u16(end, pos + 10), size = u32(end, pos + 12), offset = u32(end, pos + 16);
  check(!u32(end, pos + 4) && entries === u16(end, pos + 8) && entries <= 4096 && size <= 4 * partSize &&
    offset + size === file.size - tailSize + pos, 'Нужен ZIP без разбиения на тома и без ZIP64.');
  const index = await read(file, offset, size);
  const files = [], names = new Set(), mapNames = new Set();
  let total = 0;
  pos = 0;
  for (let i = 0; i < entries; i++) {
    check(pos + 46 <= size && u32(index, pos) === 0x02014b50);
    const length = u16(index, pos + 28);
    const path = filename(index, pos + 46, length);
    const flags = u16(index, pos + 8), method = u16(index, pos + 10);
    const crc = u32(index, pos + 16), packed = u32(index, pos + 20), bytes = u32(index, pos + 24);
    const start = u32(index, pos + 42);
    const mode = u32(index, pos + 38) >>> 28;
    const disk = u16(index, pos + 34);
    pos += 46 + length + u16(index, pos + 30) + u16(index, pos + 32);
    check(pos <= size);
    const segments = path.split('/');
    const base = segments.pop();
    if (!base || base.startsWith('._') || segments.includes('__MACOSX')) continue;
    const map = /\.sc[mx]$/i.test(base) && segments.some(folder => /^maps$/i.test(folder));
    let name = map ? base.normalize('NFC') : base.toLowerCase();
    if (!map && !archiveName.test(name)) continue;
    check(!/[\\\x00-\x1f]/.test(path) && !segments.some(folder => !folder || folder === '.' || folder === '..') &&
      !/^[a-z]:/i.test(path) && mode !== 10 && !disk, 'Недопустимый путь в ZIP.');
    check(!(flags & ~0x080e) && (method === 0 || method === 8), 'Нужен ZIP без пароля, с методом Store или Deflate.');
    check(bytes >= 32 && packed > 0 && start + 30 + packed <= offset && (method !== 0 || packed === bytes));
    const key = map ? path.normalize('NFC').toLowerCase() : name;
    check(!names.has(key), 'В ZIP дважды встречается ' + name);
    names.add(key);
    if (map) {
      // Save slots refer to display names. Preserve distinct maps in nested folders.
      if (mapNames.has(name.toLowerCase())) name = path.normalize('NFC');
      mapNames.add(name.toLowerCase());
    }
    total += bytes;
    check(total <= maxBytes, 'Распакованные файлы превышают 1 ГБ.');
    files.push({path, name, map, crc, method, packed, bytes, flags, start});
  }
  check(pos === size);
  const missing = required.find(name => !names.has(name));
  check(!missing, 'Выберите ZIP с полной папкой repack. Не найден ' + missing);
  return {files, total, offset};
}

async function openEntry(file, entry, limit) {
  const {start, path, method, flags, crc, packed, bytes} = entry;
  const header = await read(file, start, 30);
  check(u32(header, 0) === 0x04034b50 && u16(header, 6) === flags && u16(header, 8) === method);
  if (!(flags & 8)) check(u32(header, 14) === crc && u32(header, 18) === packed && u32(header, 22) === bytes);
  const length = u16(header, 26);
  const offset = start + 30 + length + u16(header, 28);
  check(offset + packed <= limit && filename(await read(file, start + 30, length), 0, length) === path);
  const raw = file.slice(offset, offset + packed).stream();
  if (!method) return raw;
  let inflate;
  try {
    inflate = new DecompressionStream('deflate-raw');
  } catch {
    throw new Error('Этот браузер не поддерживает Deflate. Используйте ZIP без сжатия или обновите браузер.');
  }
  return raw.pipeThrough(inflate);
}

const crcTable = Uint32Array.from({length: 256}, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function checkHeader(bytes, entry) {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  // A scenario can have an introductory block. Repacked game archives always start at byte zero.
  const {name, bytes: size} = entry;
  if (name === 'starcraft-ui.kpd') {
    check(bytes.length >= 128 && u32(header, 0) === 0x4652504b &&
      u32(header, 4) === 0x49554448 && u32(header, 108) === size, 'Повреждён пакет оформления Remastered.');
    return;
  }
  if (name.endsWith('.ttf')) {
    check(u32(header, 0) === 0x00000100 && size <= 2 * 1024 * 1024, 'Повреждён шрифт Remastered.');
    return;
  }
  const valid = entry.map
    ? [0, 512, 1024].some(p => p + 32 <= bytes.length && u32(header, p) === 0x1a51504d)
    : u32(header, 0) === 0x1a51504d && u32(header, 4) === 32 && u32(header, 8) === entry.bytes &&
      u16(header, 12) === 0 && u32(header, 20) + u32(header, 28) * 16 <= entry.bytes;
  check(valid, 'Повреждён заголовок ' + entry.name);
}

async function unpack(stream, entry, cache, progress) {
  const reader = stream.getReader();
  const parts = [];
  let left = entry.bytes, crc = 0xffffffff;
  let buffer = new Uint8Array(Math.min(left, partSize)), used = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      check(value.length <= left, 'Превышен размер ' + entry.name);
      let offset = 0;
      while (offset < value.length) {
        const length = Math.min(value.length - offset, buffer.length - used);
        buffer.set(value.subarray(offset, offset + length), used);
        used += length;
        offset += length;
        left -= length;
        if (used < buffer.length) continue;
        if (!parts.length) checkHeader(buffer, entry);
        for (let i = 0; i < used; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ buffer[i]) & 255];
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
        const hash = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
        const headers = {'Content-Type': 'application/octet-stream', 'Content-Length': String(used)};
        await cache.put(partsRoot + hash, new Response(buffer, {headers}));
        parts.push({hash, size: used});
        progress(used);
        buffer = new Uint8Array(Math.min(left, partSize));
        used = 0;
      }
    }
    check(left === 0 && (~crc >>> 0) === entry.crc, 'Не совпала контрольная сумма ' + entry.name);
    return {name: entry.name, size: entry.bytes, parts};
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function importLibrary(file, onProgress = () => {}) {
  const {files, total, offset} = await directory(file);
  const cache = await caches.open(prefix + 'parts');
  const library = {version: 1, archives: [], maps: []};
  let done = 0;
  for (const entry of files) {
    const stream = await openEntry(file, entry, offset);
    const record = await unpack(stream, entry, cache, bytes => {
      done += bytes;
      onProgress(done / total);
    });
    if (entry.map) {
      record.path = 'generated/maps/' + library.maps.length + entry.name.slice(-4).toLowerCase();
      record.zipPath = entry.path;
      const folder = bonusFolder(entry.path);
      if (folder) record.bonus = folder;
      library.maps.push(record);
    } else {
      library.archives.push(record);
    }
  }
  // Only the final metadata write switches libraries. A failed import leaves the previous one usable.
  check(await complete(library, cache), 'Браузер не сохранил все файлы. Проверьте свободное место.');
  const meta = await caches.open(prefix + 'metadata');
  await meta.put(catalogKey, new Response(JSON.stringify(library), {headers: {'Content-Type': 'application/json'}}));
  // Wait for the active worker to forget any previous catalog before the first launch.
  const worker = navigator.serviceWorker.controller;
  if (worker) await new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(finish, 3000);
    function finish() {
      clearTimeout(timer);
      channel.port1.close();
      resolve();
    }
    channel.port1.onmessage = finish;
    worker.postMessage({type: 'library-changed'}, [channel.port2]);
  });
  return library;
}

function mapZipPaths(maps) {
  // Older caches omitted the original path for uniquely named maps.
  // Keep known paths and bonus campaign folders before filling in the rest.
  const savedPath = file => file.zipPath || (file.name.includes('/') ? file.name : null);
  const reserved = new Set(maps.map(savedPath).filter(Boolean).map(name => name.toLowerCase()));
  return maps.map(file => {
    const saved = savedPath(file);
    if (saved) return saved;
    const path = file.bonus ? 'maps/bonus/' + file.bonus + '/' + file.name : 'maps/' + file.name;
    let unique = path;
    for (let index = 1; reserved.has(unique.toLowerCase()); index++) unique = 'group-' + index + '/' + path;
    reserved.add(unique.toLowerCase());
    return unique;
  });
}

export async function exportGameZip(options) {
  const library = await getLibrary();
  if (!library) return null;
  const cache = await caches.open(prefix + 'parts');
  function entry(file, path) {
    return {
      path, size: file.size,
      async *parts() {
        for (const part of file.parts) {
          const response = await cache.match(partsRoot + part.hash);
          if (!response) throw new Error('Missing local file segment');
          const blob = await response.blob();
          if (blob.size !== part.size) throw new Error('Incomplete local file segment');
          yield blob;
        }
      },
    };
  }
  const paths = mapZipPaths(library.maps);
  const entries = [
    ...library.archives.map(file => entry(file, file.name)),
    ...library.maps.map((file, index) => entry(file, paths[index])),
  ];
  return writeGameZip('StarCraft Mobile - 1.0.zip', entries, {...options, useDisk: true});
}
