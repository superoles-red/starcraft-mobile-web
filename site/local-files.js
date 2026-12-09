// The release exporter supplies SC_RELEASE, SC_SHELL and SC_SHELL_HASHES here.
'use strict';

const scope = self.registration.scope;
const release = self.SC_RELEASE || '';
const prefix = 'starcraft-web:' + encodeURIComponent(scope) + ':';
const shellPrefix = prefix + 'shell:';
const shellName = shellPrefix + release;
const partsName = prefix + 'parts';
const metadataName = prefix + 'metadata';
const catalogKey = new URL('_offline/library-v1', scope).href;
const partsRoot = new URL('_offline/sha256/', scope).href;
const packsRoot = new URL('generated/repack/', scope).href;
const mapsRoot = new URL('generated/maps/', scope).href;
const oldManifest = new URL('library/index.json', scope).href;
const indexUrl = new URL('index.html', scope).href;
const shellUrls = new Map((self.SC_SHELL || []).map(path => [new URL(path, scope).href, path]));
const filePattern = /^(?:koprulu-[a-z0-9-]+\.mpq|starcraft-ui(?:\.kpd|-eurostile(?:-extended)?\.ttf))$/;
const shaPattern = /^[a-f0-9]{64}$/;
const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);
let catalogPromise;
const legacyWindows = new Set();

function shellRequest(url) {
  const path = shellUrls.get(url);
  const hash = self.SC_SHELL_HASHES?.[path];
  if (!shaPattern.test(hash || '')) throw new Error('Нет контрольной суммы файла оболочки ' + path);
  const binary = hash.match(/../g).map(pair => String.fromCharCode(parseInt(pair, 16))).join('');
  return new Request(url, {cache: 'reload', integrity: 'sha256-' + btoa(binary)});
}

async function downloadShell() {
  const shell = await caches.open(shellName);
  await shell.addAll([...shellUrls.keys()].map(shellRequest));
}

async function repairShell() {
  const shell = await caches.open(shellName);
  const damaged = [];
  for (const [url, path] of shellUrls) {
    const response = await shell.match(url);
    if (response?.ok) {
      const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (hash === self.SC_SHELL_HASHES[path]) continue;
    }
    damaged.push(shellRequest(url));
  }
  if (!damaged.length) return 'current';
  await shell.addAll(damaged);
  return 'repaired';
}

function parseCatalog(json) {
  const archives = new Map();
  for (const {name, path, size, parts} of [...json.archives, ...(json.maps || [])]) {
    const key = path ? new URL(path, scope).href : packsRoot + name;
    if ((path ? !/^generated\/maps\/\d+\.sc[mx]$/.test(path) : !filePattern.test(name)) ||
        archives.has(key) || !Number.isSafeInteger(size) || size <= 0 || !Array.isArray(parts)) {
      throw new Error('Некорректное описание игрового файла.');
    }
    let offset = 0;
    const segments = [];
    for (const part of parts) {
      if (!shaPattern.test(part.hash) || !Number.isSafeInteger(part.size) || part.size <= 0) {
        throw new Error('Некорректная часть архива ' + name);
      }
      segments.push({offset, part});
      offset += part.size;
    }
    if (offset !== size) throw new Error('Не совпал полный размер ' + name);
    archives.set(key, {size, segments});
  }
  return archives;
}

async function catalog() {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const response = await (await caches.open(metadataName)).match(catalogKey);
      return response ? parseCatalog(await response.json()) : new Map();
    })().catch(error => { catalogPromise = null; throw error; });
  }
  return catalogPromise;
}

// Earlier releases kept the catalog in the shell cache. Keep only local part references.
// Never request the old catalog or incomplete parts from the network.
async function migrate(retired) {
  const meta = await caches.open(metadataName);
  if (await meta.match(catalogKey)) return;
  const cache = await caches.open(partsName);
  const held = new Set((await cache.keys()).map(request => request.url));
  for (const name of [...retired].reverse()) {
    const old = await (await caches.open(name)).match(oldManifest);
    if (!old) continue;
    let json;
    try {
      const data = await old.json();
      if (data.version !== 1 || !data.archives?.length) continue;
      json = {version: 1, maps: [], archives: data.archives.map(({name, size, parts}) =>
        ({name, size, parts: parts.map(({hash, size}) => ({hash, size}))}))};
      parseCatalog(json);
      if (json.archives.some(a => a.parts.some(p => !held.has(partsRoot + p.hash)))) continue;
    } catch {
      continue;
    }
    await meta.put(catalogKey, new Response(JSON.stringify(json), {headers: {'Content-Type': 'application/json'}}));
    break;
  }
}

self.addEventListener('install', event => {
  if (!release) return;
  event.waitUntil((async () => {
    const older = (await caches.keys()).some(name => name.startsWith(shellPrefix) && name !== shellName);
    try {
      await downloadShell();
    } catch (error) {
      // A failed first migration must not look like a previous installed release on retry.
      await caches.delete(shellName);
      throw error;
    }
    if (older) await updateLegacyWindows();
    else await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    if (release) {
      const retired = (await caches.keys()).filter(name => name.startsWith(shellPrefix) && name !== shellName);
      await migrate(retired);
      for (const name of retired) await caches.delete(name);
    }
    await self.clients.claim();
    for (const id of legacyWindows) {
      const client = await self.clients.get(id);
      if (client?.url.startsWith(scope) && await updateReadiness(client) === true) {
        // A legacy launcher needs a navigation to load the new shell after the controller changes.
        client.navigate(client.url).catch(() => {});
      }
    }
  })());
});

function updateReadiness(client) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => finish(false), 1800);
    function finish(ready) {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ready);
    }
    channel.port1.onmessage = event => finish(event.data);
    try { client.postMessage({type: 'can-apply-update'}, [channel.port2]); }
    catch { finish(false); }
  });
}

async function gameWindows() {
  const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  return windows.filter(client => client.url.startsWith(scope));
}

// Previous launchers only answer with a boolean and start the engine before installing an update.
// Give them time to enter the main menu, where they can safely switch themselves over.
async function updateLegacyWindows() {
  const deadline = Date.now() + 20000;
  let ready = [];
  do {
    const windows = await gameWindows();
    if (!windows.length) return;
    const states = await Promise.all(windows.map(updateReadiness));
    if (states.some(state => state?.automatic)) return;
    const confirmed = states.every(state => state === true) ? windows.map(client => client.id) : [];
    // The legacy document can be replaced while the browser is starting the update check.
    if (confirmed.length && confirmed.length === ready.length && confirmed.every(id => ready.includes(id))) {
      for (const id of confirmed) legacyWindows.add(id);
      await self.skipWaiting();
      return;
    }
    ready = confirmed;
    await new Promise(resolve => setTimeout(resolve, 500));
  } while (Date.now() < deadline);
}

async function applyUpdate(client, port) {
  const otherWindows = (await gameWindows()).filter(other => other.id !== client.id);
  const states = await Promise.all(otherWindows.map(updateReadiness));
  if (!states.every(state => state === true || state?.ready === true)) {
    port.postMessage('deferred');
    return;
  }
  for (const [index, other] of otherWindows.entries()) {
    if (states[index] === true) legacyWindows.add(other.id);
  }
  port.postMessage('accepted');
  await self.skipWaiting();
}

self.addEventListener('message', event => {
  if (event.data?.type === 'library-changed') {
    catalogPromise = null;
    event.ports[0]?.postMessage('ready');
  } else if (release && event.source?.url?.startsWith(scope) && event.ports[0]) {
    if (event.data?.type === 'apply-update') event.waitUntil(applyUpdate(event.source, event.ports[0]));
    if (event.data?.type === 'repair-shell') {
      const port = event.ports[0];
      event.waitUntil(repairShell().then(result => port.postMessage(result), () => port.postMessage('failed')));
    }
  }
});

function rangeFor(header, size) {
  if (header === null) return [0, size - 1];
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? [start, end] : null;
}

function bytesResponse(request, size, makeBody) {
  const range = request.headers.get('Range');
  const interval = rangeFor(range, size);
  const headers = {'Accept-Ranges': 'bytes', 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store'};
  if (!interval) return new Response(null, {status: 416, headers: {...headers, 'Content-Range': 'bytes */' + size}});
  const [start, end] = interval;
  if (range !== null) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  headers['Content-Length'] = String(end - start + 1);
  return new Response(request.method === 'HEAD' ? null : makeBody(start, end), {status: range === null ? 200 : 206, headers});
}

function streamParts(archive, cache, start, end) {
  let index = archive.segments.findIndex(s => s.offset + s.part.size > start);
  return new ReadableStream({
    async pull(controller) {
      const {part, offset} = archive.segments[index++];
      const response = await cache.match(partsRoot + part.hash);
      if (!response) throw new Error('Часть игрового файла отсутствует. Повторите импорт ZIP.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length !== part.size) throw new Error('Размер игровой части не совпал.');
      controller.enqueue(bytes.subarray(Math.max(0, start - offset), Math.min(bytes.length, end - offset + 1)));
      if (offset + part.size > end) controller.close();
    }
  });
}

async function storedResponse(request, path) {
  const archive = (await catalog()).get(path);
  if (!archive) return new Response('Local file unavailable', {status: 404});
  const cache = await caches.open(partsName);
  return bytesResponse(request, archive.size, (start, end) => streamParts(archive, cache, start, end));
}

async function archiveResponse(event, name) {
  if (isLocal && event.clientId) {
    const client = await self.clients.get(event.clientId);
    const query = client && new URL(client.url).searchParams;
    if (query?.has('local') || (!release && !query?.has('zip'))) return fetch(event.request);
  }
  return storedResponse(event.request, packsRoot + name);
}

async function shellResponse(request, url) {
  const shell = await caches.open(shellName);
  let response = await shell.match(url);
  if (!response) {
    response = await fetch(shellRequest(url));
    if (!response.ok) throw new Error('Shell unavailable');
    await shell.put(url, response.clone());
  }
  if (request.method === 'HEAD') return new Response(null, {headers: response.headers, status: response.status});
  return response;
}

self.addEventListener('fetch', event => {
  if (!['GET', 'HEAD'].includes(event.request.method)) return;
  const url = new URL(event.request.url);
  const path = url.origin + url.pathname;
  if (path.startsWith(mapsRoot)) {
    event.respondWith(storedResponse(event.request, path));
    return;
  }
  if (path.startsWith(packsRoot)) {
    const name = path.slice(packsRoot.length);
    if (filePattern.test(name)) event.respondWith(archiveResponse(event, name));
    return;
  }
  if (!release) return;
  const key = path === scope ? indexUrl : path;
  if (shellUrls.has(key)) event.respondWith(shellResponse(event.request, key));
});
