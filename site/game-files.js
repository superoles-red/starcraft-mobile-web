import { bonusFolderTitle, bonusTitle, isBonusKey } from './bonus-campaigns.js';
import { russianMap } from './random-maps.js';

const prefs = '/prefs';
const savePath = prefs + '/launcher.kpsave';
const profilePath = prefs + '/profile.kpprof';
const importPath = prefs + '/launcher-import.json';
const signature = 'SCSAVE01';
const backupLimit = 72 * 1024 * 1024;
const shareBackupLimit = Math.ceil(backupLimit / 3) * 4;
const shareBackupKind = 'starcraft-mobile-save';
const binaryFilename = 'StarCraft Save.scsave';
const shareFilename = 'StarCraft Save.json';
const metadataLimit = 64 * 1024;
const sourceUrl = 'https://github.com/superoles-red/starcraft-mobile-web';
const encode = new TextEncoder();
const decode = new TextDecoder('utf-8', {fatal: true});
const ascii = new TextDecoder('ascii');

export const missionPattern = /^(?:exp)?(terran|zerg|protoss)\/(?:\1\d{2}[a-z]?|bonus|tutorial)$/;

const u16 = (view, offset) => view.getUint16(offset, true);
const u32 = (view, offset) => view.getUint32(offset, true);
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const read = (fs, path) => fs.analyzePath(path).exists ? fs.readFile(path) : null;
const validTimestamp = value => Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;
const mapName = value => typeof value === 'string' && value.length <= 512 && /\.sc[mx]$/i.test(value) && !/[\x00-\x1f]/.test(value);

function cleanProgress(value) {
  const cleanList = (list, valid) => [...new Set(Array.isArray(list) ? list.filter(valid).slice(0, 256) : [])];
  const mission = id => typeof id === 'string' && missionPattern.test(id);
  const progress = {
    completed: cleanList(value?.completed, mission),
    unlocked: cleanList(value?.unlocked, mission),
    bonusCompleted: cleanList(value?.bonusCompleted, isBonusKey),
    bonusUnlocked: cleanList(value?.bonusUnlocked, isBonusKey),
  };
  if (mission(value?.nextMission) && progress.unlocked.includes(value.nextMission))
    progress.nextMission = value.nextMission;
  else if (value?.nextMission === null) progress.nextMission = null;
  const slot = value?.save;
  if (typeof slot?.id === 'string' && missionPattern.test(slot.id)) {
    progress.save = {id: slot.id};
  } else if (mapName(slot?.mapName)) {
    progress.save = {
      mapName: slot.mapName,
      ...(mapName(slot.filename) && !/[\\/]/.test(slot.filename) ? {filename: slot.filename} : {}),
    };
  }
  if (progress.save && isBonusKey(slot?.bonus)) progress.save.bonus = slot.bonus;
  if (progress.save && validTimestamp(slot.savedAt)) progress.save.savedAt = slot.savedAt;
  return progress;
}

function requireValid(condition, message = 'Save file is invalid.') {
  if (!condition) throw new Error(message);
}

function checkContainer(bytes, kind, schema, required) {
  requireValid(bytes.length >= 128 && ascii.decode(bytes.subarray(0, 8)) === 'KPRF' + kind);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = u16(view, 14);
  const table = u32(view, 104);
  requireValid(u16(view, 8) === 1 && u16(view, 10) === 128 && u16(view, 12) === 48 &&
    u32(view, 16) >= 1 && u32(view, 16) <= schema && u32(view, 108) === bytes.length &&
    count > 0 && count <= 64 && table >= 128 && table + count * 48 <= bytes.length);
  const names = new Set();
  for (let i = 0; i < count; i++) {
    const entry = table + i * 48;
    const name = ascii.decode(bytes.subarray(entry, entry + 4));
    const start = u32(view, entry + 8);
    requireValid(!names.has(name) && start >= table + count * 48 && !(start % 4) &&
      start + u32(view, entry + 12) <= bytes.length);
    names.add(name);
  }
  requireValid(required.every(name => names.has(name)));
  return {
    profileId: ascii.decode(bytes.subarray(24, 40)).replace(/\0.*$/s, ''),
    sourceHash: hex(bytes.subarray(40, 72)),
    custom: names.has('MAPC'),
  };
}

export function recoverImportedProgress(fs, current) {
  const bytes = read(fs, importPath);
  if (!bytes) return current;
  const record = JSON.parse(decode.decode(bytes));
  if (typeof record.id !== 'string' || record.id === current.importId) return current;
  return {...cleanProgress(record.progress), importId: record.id};
}

// Older releases only recorded the unlock, never a destination for Continue.
// A legacy save of the completed mission may also be a deliberate replay.
// Offer both paths in that case, without altering the file. An explicit null
// means this version already recorded a regular save or an episode ending.
export function campaignDestination(progress) {
  const target = progress.nextMission;
  if (target !== undefined)
    return missionPattern.test(target) && progress.unlocked.includes(target) ? target : '';
  const last = progress.completed.at(-1);
  if (typeof last !== 'string' || (progress.save && progress.save.id !== last)) return '';
  const episode = last.split('/')[0];
  if (!episode) return '';
  const open = progress.unlocked.filter(id => missionPattern.test(id) && id.startsWith(episode + '/') &&
    !progress.completed.includes(id));
  return open.length === 1 ? open[0] : '';
}

export function campaignVictory(progress, id, next) {
  if (!progress.completed.includes(id)) progress.completed.push(id);
  progress.nextMission = null;
  if (missionPattern.test(next) && next !== id) {
    if (!progress.unlocked.includes(next)) progress.unlocked.push(next);
    progress.nextMission = next;
  }
}

export function saveDetails(fs, progress) {
  const nextMission = campaignDestination(progress);
  const save = progress.save;
  if (!save) return {nextMission, saveTitle: '', saveTitleRussian: '', saveTime: '', saveMission: ''};
  const mission = missionPattern.exec(save.id || '');
  const campaign = save.id?.startsWith('exp') ? 'Brood War' : 'StarCraft';
  const [folder, file] = isBonusKey(save.bonus) ? save.bonus.split('/') : [];
  const title = mission ? campaign + ' / ' + mission[1][0].toUpperCase() + mission[1].slice(1) :
    folder ? bonusFolderTitle(folder, false) + ' / ' + bonusTitle(file) : save.mapName;
  const timestamp = save.savedAt ?? (fs?.analyzePath(savePath).exists ? fs.stat(savePath).mtime.getTime() : null);
  // One timestamp is shared across in-game language switches. Keep it numeric.
  const saveTime = validTimestamp(timestamp) ? new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(timestamp) : '';
  return {
    nextMission,
    saveTitle: (title || 'Saved Game').normalize('NFKD').replace(/[^ -~]/g, '').slice(0, 65),
    saveTitleRussian: folder ? bonusFolderTitle(folder, true) + '\n' + bonusTitle(file, true) :
      russianMap(save.filename || save.mapName || '')?.[0] || '',
    saveTime,
    saveMission: mission ? save.id : '',
  };
}

export function saveIdentity(profileId, sourceHash) {
  return {profileId, sourceHash: hex(sourceHash)};
}

async function createBackup(fs, current) {
  const progress = cleanProgress(current);
  const save = progress.save && read(fs, savePath);
  const profile = read(fs, profilePath);
  if (!save) delete progress.save;
  if (!save && !profile && !progress.completed.length && !progress.unlocked.length) throw new Error('No saved progress.');
  if (save && !progress.save.savedAt) progress.save.savedAt = fs.stat(savePath).mtime.getTime();
  const metadata = encode.encode(JSON.stringify({progress, save: save?.length || 0, profile: profile?.length || 0}));
  const header = new Uint8Array(12);
  header.set(encode.encode(signature));
  new DataView(header.buffer).setUint32(8, metadata.length, true);
  const parts = [header, metadata];
  if (save) parts.push(save);
  if (profile) parts.push(profile);
  const payload = new Blob(parts);
  requireValid(payload.size + 32 <= backupLimit, 'Save is too large to export.');
  const digest = await crypto.subtle.digest('SHA-256', await payload.arrayBuffer());
  return new Blob([payload, digest], {type: 'application/octet-stream'});
}

async function readBackup(file) {
  requireValid(file.size >= 46 && file.size <= shareBackupLimit + 100);
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (ascii.decode(header) === signature) {
    requireValid(file.size <= backupLimit);
    return new Uint8Array(await file.arrayBuffer());
  }
  // iOS can share a standard JSON document to Files. The inner save stays byte-for-byte identical.
  try {
    const envelope = JSON.parse(await file.text());
    requireValid(envelope.format === shareBackupKind && typeof envelope.data === 'string' &&
      envelope.data.length <= shareBackupLimit);
    const binary = atob(envelope.data);
    requireValid(binary.length >= 46 && binary.length <= backupLimit);
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch {
    throw new Error('Save file is invalid.');
  }
}

async function shareableBackup(blob) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return new File([JSON.stringify({format: shareBackupKind, data})], shareFilename, {type: 'application/json'});
}

async function reviewBackup(file, expected) {
  const bytes = await readBackup(file);
  requireValid(ascii.decode(bytes.subarray(0, 8)) === signature);
  const length = u32(new DataView(bytes.buffer), 8);
  const end = bytes.length - 32;
  requireValid(length > 0 && length <= metadataLimit && length + 12 <= end);
  const metadata = JSON.parse(decode.decode(bytes.subarray(12, 12 + length)));
  const {save, profile} = metadata;
  requireValid(Number.isSafeInteger(save) && save >= 0 && Number.isSafeInteger(profile) &&
    profile >= 0 && profile <= 1024 * 1024 && 12 + length + save + profile === end);
  const digest = await crypto.subtle.digest('SHA-256', bytes.subarray(0, end));
  requireValid(hex(new Uint8Array(digest)) === hex(bytes.subarray(end)));
  const progress = cleanProgress(metadata.progress);
  requireValid(Boolean(progress.save) === Boolean(save));
  const game = save ? bytes.subarray(12 + length, 12 + length + save) : null;
  const nativeProfile = profile ? bytes.subarray(end - profile, end) : null;
  if (game) {
    const identity = checkContainer(game, 'SAVE', 2, ['CORE', 'CMDS', 'CAMP', 'PRES']);
    requireValid(identity.profileId === expected?.profileId && identity.sourceHash === expected?.sourceHash,
      'This save needs a different game ZIP.');
    requireValid(identity.custom === Boolean(progress.save.mapName));
  }
  if (nativeProfile) checkContainer(nativeProfile, 'PROF', 11, ['NAME', 'SAVE']);
  return {progress, game, profile: nativeProfile};
}

async function storeImport(fs, record) {
  const driver = fs.filesystems.IDBFS;
  const db = await new Promise((resolve, reject) => {
    driver.getDB(prefs, (error, database) => error ? reject(error) : resolve(database));
  });
  // Commit the slot, optional profile and progress marker together. IDBFS rereads them on restart.
  const timestamp = new Date();
  const mode = 0o100666;
  const operation = {id: crypto.randomUUID(), progress: record.progress};
  await new Promise((resolve, reject) => {
    const tx = db.transaction(driver.DB_STORE_NAME, 'readwrite');
    const store = tx.objectStore(driver.DB_STORE_NAME);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Import canceled.'));
    try {
      if (record.game) store.put({timestamp, mode, contents: record.game.slice()}, savePath);
      else store.delete(savePath);
      if (record.profile) store.put({timestamp, mode, contents: record.profile.slice()}, profilePath);
      store.put({timestamp, mode, contents: encode.encode(JSON.stringify(operation))}, importPath);
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

function saveFile(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = binaryFilename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function pickBackup(onFile) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.scsave,.json,application/json,application/octet-stream';
  input.hidden = true;
  input.addEventListener('change', () => {
    input.remove();
    if (input.files[0]) onFile(input.files[0]);
  }, {once: true});
  input.addEventListener('cancel', () => input.remove(), {once: true});
  document.body.append(input);
  input.click();
}

function onAppleMobile() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function appleFileControls(canvas, {backup, importFile, notice, run, isBusy}) {
  const layer = document.createElement('div');
  layer.id = 'game-file-controls';
  layer.hidden = true;
  const download = document.createElement('a');
  download.download = shareFilename;
  download.tabIndex = 0;
  download.setAttribute('aria-label', 'Export Save');
  const input = document.createElement('input');
  input.type = 'file';
  input.setAttribute('aria-label', 'Import Save');
  // Without a type filter Files can return legacy .scsave files even when iOS does not recognize their extension.
  const source = document.createElement('a');
  source.href = sourceUrl;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.setAttribute('aria-label', 'Source Code');
  const controls = [download, input, source];
  layer.append(...controls);
  canvas.after(layer);

  let viewKey = [], generation = 0;
  let entered = false, file, fileUrl, error, tapped = false, shareFailed = false;
  function clearBackup() {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    download.removeAttribute('href');
    file = fileUrl = error = undefined;
    shareFailed = false;
  }
  async function prepareBackup(token) {
    try {
      const record = await shareableBackup(await backup());
      if (token !== generation) return;
      file = record;
      fileUrl = URL.createObjectURL(record);
      download.href = fileUrl;
    } catch (failure) {
      if (token === generation) error = failure.message;
    }
  }
  function alignLayer() {
    if (layer.hidden) return;
    const rect = canvas.getBoundingClientRect();
    Object.assign(layer.style, {
      left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px',
    });
  }
  new ResizeObserver(alignLayer).observe(canvas);

  download.addEventListener('click', event => {
    tapped = true;
    if (isBusy() || !file) {
      event.preventDefault();
      if (!isBusy()) notice(error || 'Preparing the save. Tap Export Save again.');
      return;
    }
    const data = {files: [file], title: 'StarCraft Save'};
    if (shareFailed || !navigator.share || !navigator.canShare?.(data)) return;
    event.preventDefault();
    run(async () => {
      try {
        const sharing = navigator.share(data);
        if (!sharing) throw new Error('Share unavailable.');
        await sharing;
      } catch (failure) {
        if (failure.name === 'AbortError') return;
        shareFailed = true;
        notice('Tap Export Save again to download to Files.');
      }
    });
  });
  input.addEventListener('click', event => {
    if (isBusy()) event.preventDefault();
    else tapped = true;
  });
  input.addEventListener('change', () => {
    const selected = input.files[0];
    input.value = '';
    if (selected) importFile(selected);
  });
  source.addEventListener('click', () => { tapped = true; });

  return (width, height, boxes) => {
    const clicked = tapped;
    tapped = false;
    if (entered !== Boolean(boxes)) {
      entered = Boolean(boxes);
      generation++;
      if (entered) prepareBackup(generation);
      else clearBackup();
    }
    const visible = width > 0 && height > 0;
    if (layer.hidden === visible) {
      layer.hidden = !visible;
      alignLayer();
    }
    if (!visible) return clicked;
    if (width === viewKey[0] && height === viewKey[1] && !boxes.some((part, k) => part !== viewKey[k + 2])) {
      return clicked;
    }
    viewKey = [width, height, ...boxes];
    controls.forEach((control, i) => {
      const k = i * 4;
      control.hidden = boxes[k + 2] <= 0 || boxes[k + 3] <= 0;
      Object.assign(control.style, {
        left: boxes[k] / width * 100 + '%', top: boxes[k + 1] / height * 100 + '%',
        width: boxes[k + 2] / width * 100 + '%', height: boxes[k + 3] / height * 100 + '%',
      });
    });
    return clicked;
  };
}

export function createGameFiles({module, getProgress, update, replaceZip, reload, ready}) {
  const config = module.kpLauncher;
  let pending;
  let busy = false;
  const notice = (message, confirm = false) => { config.gameFilesNotice = {message, confirm}; };
  async function run(action) {
    if (busy) return;
    busy = true;
    try { await action(); }
    catch (error) { notice(error.message); }
    finally { busy = false; }
  }
  async function backup() {
    await config._commit;
    return createBackup(module.FS, getProgress());
  }
  const importFile = file => run(async () => {
    try { pending = await reviewBackup(file, config.saveIdentity); }
    catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError) throw new Error('Save file is invalid.');
      throw error;
    }
    notice('Import this save? It will replace the current save and campaign progress.', true);
  });
  if (onAppleMobile()) {
    config.onFileControls = appleFileControls(module.canvas, {backup, importFile, notice, run, isBusy: () => busy});
  }

  return {
    canUpdate: () => !busy && !pending && ready(),
    action(name) {
      if (busy) return;
      if (name === 'import-save') {
        pickBackup(importFile);
      } else if (name === 'confirm-import' && pending) {
        const record = pending;
        pending = null;
        run(async () => {
          await config._commit;
          requireValid(!config._prefError, 'Save storage is unavailable.');
          try { await storeImport(module.FS, record); }
          catch { throw new Error('The save could not be imported.'); }
          reload({notice: 'Saved game and campaign progress imported.'});
        });
      } else if (name === 'cancel-import') {
        pending = null;
      } else if (name === 'export-save') {
        run(async () => saveFile(await backup()));
      } else if (name === 'force-update') {
        run(async () => {
          const status = await update();
          if (status) notice(status);
        });
      } else if (name === 'replace-zip') {
        replaceZip();
      } else if (name === 'source-code') {
        if (onAppleMobile() || navigator.userActivation?.isActive === false) location.assign(sourceUrl);
        else window.open(sourceUrl, '_blank', 'noopener,noreferrer');
      }
    },
  };
}

function observe(worker, condition, timeout) {
  const service = navigator.serviceWorker;
  return new Promise(resolve => {
    const timer = setTimeout(() => finish(false), timeout);
    function finish(result) {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      service.removeEventListener('controllerchange', check);
      resolve(result);
    }
    function check() {
      if (condition()) finish(true);
      else if (worker.state === 'redundant') finish(false);
    }
    worker.addEventListener('statechange', check);
    service.addEventListener('controllerchange', check);
    check();
  });
}

function workerReply(worker, type, timeout) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => finish('failed'), timeout);
    function finish(result) {
      clearTimeout(timer);
      channel.port1.close();
      resolve(result);
    }
    channel.port1.onmessage = event => finish(event.data);
    try { worker.postMessage({type}, [channel.port2]); }
    catch { finish('failed'); }
  });
}

async function checkForRelease(registration, timeout) {
  let timer;
  try {
    return await Promise.race([
      registration.update().then(() => true).catch(() => false),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), timeout); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function applyGameUpdate(registration, reload, {manual = false, russian = false} = {}) {
  const message = (english, translated) => russian ? translated : english;
  const service = navigator.serviceWorker;
  if (!navigator.onLine || !registration?.active || !service?.controller) {
    return message('Update unavailable.', 'Обновление недоступно.');
  }
  const current = service.controller;
  const checked = await checkForRelease(registration, manual ? 20000 : 8000);
  if (service.controller !== current) {
    reload();
    return;
  }
  const next = registration.installing || registration.waiting;
  if (!next) {
    if (!checked) return message('Could not check for updates.', 'Не удалось проверить обновления.');
    if (manual) {
      const result = await workerReply(current, 'repair-shell', 35000);
      if (result === 'repaired' || service.controller !== current) {
        reload();
        return;
      }
      if (result !== 'current') {
        return message('Could not verify the installed game files.', 'Не удалось проверить файлы приложения.');
      }
    }
    return message('You have the latest version.', 'У вас последняя версия игры.');
  }
  if (!await observe(next, () => ['installed', 'activating', 'activated'].includes(next.state), 35000)) {
    return message('The update could not be downloaded.', 'Не удалось загрузить обновление.');
  }
  if (service.controller === current && next.state === 'installed' &&
      await workerReply(next, 'apply-update', 6000) !== 'accepted') {
    if (service.controller === current) {
      return message('The update is ready. Close other game windows.', 'Обновление готово. Закройте другие окна игры.');
    }
  }
  if (!await observe(next, () => service.controller === next, 15000)) {
    return message('The update could not be applied.', 'Не удалось установить обновление.');
  }
  reload();
}
