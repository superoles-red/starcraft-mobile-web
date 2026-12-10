import { openShareBuild } from './share-build.mjs';
import { createGameMenu } from './game-menu.js';
import { exportGameZip, getLibrary, importLibrary } from './local-library.js';
import { bonusKey, bonusOpen } from './bonus-campaigns.js';
import { applyGameUpdate, createGameFiles, missionPattern, recoverImportedProgress, saveDetails, saveIdentity } from './game-files.js';

const launcher = document.getElementById('launcher');
const canvas = document.getElementById('canvas');
const fileInput = document.getElementById('archive');
const archiveHint = document.getElementById('archive-hint');
const status = document.getElementById('launcher-status');
const importProgress = document.getElementById('import-progress');
const reopen = document.getElementById('reopen');
const safeAreaProbe = document.getElementById('safe-area');
const coreName = 'koprulu-core.mpq';
const localesName = 'koprulu-locales.mpq';
const bonusLocalesName = 'koprulu-bonus-ruru.mpq';
const uiName = 'starcraft-ui.kpd';
const packPath = 'generated/repack/';
const params = new URLSearchParams(location.search);
const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const android = navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent);
const displayMode = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
const progressKey = 'starcraft-mobile.launcher';
const raceLabels = { terran: 'Терраны', zerg: 'Зерги', protoss: 'Протоссы' };
let library;
let registration;
let menuFiles;
let preparingGame = false;
let restartingForUpdate = false;
const workers = navigator.serviceWorker;
const startedWithWorker = Boolean(workers?.controller);
let controller = workers?.controller;
let progress;
try {
  progress = JSON.parse(localStorage.getItem(progressKey)) || {};
} catch {
  progress = {};
}
if (!Array.isArray(progress.completed)) progress.completed = [];
if (!Array.isArray(progress.unlocked)) progress.unlocked = [];
if (!Array.isArray(progress.bonusCompleted)) progress.bonusCompleted = [];
if (!Array.isArray(progress.bonusUnlocked)) progress.bonusUnlocked = [];

function updateProgress() {
  localStorage.setItem(progressKey, JSON.stringify(progress));
}

async function enableWorker() {
  if (!workers) throw new Error('Откройте приложение по HTTPS или на localhost.');
  registration = await workers.getRegistration('./');
  if (!registration?.active || !workers.controller) {
    registration = await workers.register('./local-files.js', { scope: './', updateViaCache: 'none' });
    if (!workers.controller) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          workers.removeEventListener('controllerchange', controlled);
          reject(new Error('Оболочка не загрузилась. Обновите страницу и повторите.'));
        }, 20000);
        function controlled() {
          if (!workers.controller) return;
          clearTimeout(timer);
          workers.removeEventListener('controllerchange', controlled);
          resolve();
        }
        workers.addEventListener('controllerchange', controlled);
        controlled();
      });
    }
  }
}

function restartForUpdate() {
  if (restartingForUpdate) return;
  restartingForUpdate = true;
  location.reload();
}

workers?.addEventListener('controllerchange', () => {
  const next = workers.controller;
  if (!next || next === controller) return;
  const previous = controller;
  controller = next;
  if (previous) restartForUpdate();
});

workers?.addEventListener('message', event => {
  if (event.data?.type === 'can-apply-update' && event.source?.scriptURL === new URL('./local-files.js', location.href).href) {
    const ready = !preparingGame && !document.querySelector('.share-build[open]') && (menuFiles?.canUpdate() ?? true);
    event.ports[0]?.postMessage({automatic: true, ready});
  }
});

function shareBuild(language) {
  openShareBuild({
    game: 'StarCraft Mobile', url: 'https://superoles-red.github.io/starcraft-mobile-web/',
    language, exportZip: exportGameZip,
  });
}
document.getElementById('share-uninstalled').onclick = () => shareBuild('ru');

function shell(message, allowImport = false) {
  launcher.hidden = false;
  status.textContent = message;
  fileInput.hidden = !allowImport;
  fileInput.disabled = !allowImport;
  archiveHint.hidden = !allowImport;
  document.getElementById('share-uninstalled').hidden = !allowImport;
  reopen.hidden = !allowImport || !library;
}

function reload({ openFiles = false, message = '', notice = '' } = {}) {
  if (message) sessionStorage.setItem('starcraft-mobile.launch-status', message);
  if (notice) sessionStorage.setItem('starcraft-mobile.game-files-notice', notice);
  const url = new URL(location.href);
  url.searchParams.delete('mission');
  if (openFiles) url.searchParams.set('library', '1');
  else url.searchParams.delete('library');
  location.replace(url.href);
}

fileInput.onchange = async () => {
  const file = fileInput.files[0];
  if (!file) return;
  fileInput.disabled = true;
  reopen.hidden = true;
  importProgress.hidden = false;
  importProgress.value = 0;
  status.textContent = 'Импорт ZIP…';
  preparingGame = true;
  try {
    await enableWorker();
    library = await importLibrary(file, fraction => {
      importProgress.value = fraction;
      status.textContent = 'Импорт ZIP · ' + Math.floor(100 * fraction) + '%';
    });
    navigator.storage?.persist?.().catch(() => {});
    const url = new URL(location.href);
    if (localHost) url.searchParams.set('zip', '1');
    url.searchParams.delete('library');
    history.replaceState(null, '', url);
    importProgress.hidden = true;
    await launch();
  } catch (error) {
    preparingGame = false;
    importProgress.hidden = true;
    fileInput.value = '';
    shell(error.message, true);
  }
};
reopen.onclick = () => reload();

function readSafeArea() {
  const style = getComputedStyle(safeAreaProbe);
  return {
    top: parseFloat(style.paddingTop) || 0,
    right: parseFloat(style.paddingRight) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
    left: parseFloat(style.paddingLeft) || 0,
  };
}

const standaloneMode = matchMedia('(display-mode: standalone)');
let viewportFrame = 0;

function installedPhoneHeight() {
  if (navigator.standalone !== true || !/iPhone/.test(navigator.platform) || innerHeight <= innerWidth) return 0;
  const width = Math.min(screen.width, screen.height);
  const height = Math.max(screen.width, screen.height);
  // Match the full-width, home-indicator iPhones. Older Home-button
  // models, Safari tabs and a reduced-width viewport use the real insets.
  return Math.abs(innerWidth - width) <= 1 && height / width > 2.05 ? height : 0;
}

function refreshViewport() {
  const installed = navigator.standalone === true || standaloneMode.matches;
  document.documentElement.classList.toggle('installed-game', installed);
  const view = window.visualViewport;
  const currentSize = view?.scale === 1 && Math.abs(view.width - innerWidth) <= 1;
  const visibleBottom = currentSize ? view.height + view.offsetTop : 0;
  const phoneHeight = installedPhoneHeight();
  // At launch WebKit can report a shorter viewport and zero safe areas
  // until the native view is ready. Extend the picture, keeping its
  // controls within the portion WebKit actually shows.
  const startupHeight = visibleBottom > 0 && phoneHeight - visibleBottom <= 100 ? phoneHeight : 0;
  const height = installed && visibleBottom > 0 ? Math.ceil(Math.max(visibleBottom, startupHeight)) + 'px' : '';
  if (canvas.style.getPropertyValue('--game-visible-bottom') !== height) {
    canvas.style.setProperty('--game-visible-bottom', height);
  }

  const insets = readSafeArea();
  if (phoneHeight) {
    insets.top ||= 59;
    insets.bottom ||= 34;
    if (currentSize && !canvas.hidden) {
      const box = canvas.getBoundingClientRect();
      insets.top += Math.max(0, view.offsetTop - box.top);
      insets.bottom += Math.max(0, box.bottom - visibleBottom);
    }
  }
  const config = window.Module?.kpLauncher;
  if (config) config.safeArea = insets;
  return insets;
}

function queueViewportRefresh() {
  if (viewportFrame) return;
  viewportFrame = requestAnimationFrame(() => {
    viewportFrame = 0;
    refreshViewport();
  });
}

for (const type of ['resize', 'orientationchange', 'pageshow', 'focus']) {
  window.addEventListener(type, queueViewportRefresh);
}
for (const type of ['resize', 'scroll']) {
  window.visualViewport?.addEventListener(type, queueViewportRefresh);
}
standaloneMode.addEventListener('change', queueViewportRefresh);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) queueViewportRefresh();
});
refreshViewport();

const viewportObserver = new ResizeObserver(([entry]) => {
  queueViewportRefresh();
  const { width, height } = entry.contentRect;
  const ratio = devicePixelRatio;
  // SDL reads the CSS canvas size from window resize. WebKit may apply the
  // final dynamic viewport size after the native rotation event has fired.
  if (!canvas.hidden && width > 0 && height > 0 &&
      (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio))) {
    window.dispatchEvent(new Event('resize'));
  }
});
viewportObserver.observe(canvas);
new ResizeObserver(queueViewportRefresh).observe(safeAreaProbe, { box: 'border-box' });

async function readBytes(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Не удалось прочитать файлы игры.');
  return new Uint8Array(await response.arrayBuffer());
}

async function readRemasteredUI(archives) {
  const pack = archives.find(entry => entry.name === uiName);
  if (!pack) return {};
  const end = Math.min(pack.size, 3 * 1024 * 1024) - 1;
  const response = await fetch(packPath + uiName, { headers: { Range: 'bytes=0-' + end } });
  if (response.status !== 206) throw new Error('Не удалось прочитать оформление Remastered.');
  const head = new Uint8Array(await response.arrayBuffer());
  if (head.length !== end + 1) throw new Error('Неполный пакет оформления Remastered.');
  return {head};
}

function gameMaps() {
  const used = new Set(['launcher.scm', 'launcher.scx']);
  return (library.maps || []).map((map, index) => {
    const ext = map.path.slice(-4);
    const safeName = map.name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f:]/g, '_');
    let filename = safeName.toLowerCase().endsWith(ext) ? safeName : safeName + ext;
    while (used.has(filename.toLowerCase())) filename = (index + 1) + '-' + filename;
    used.add(filename.toLowerCase());
    return { ...map, filename };
  });
}

function campaignChoice(mission) {
  const [, race] = mission.match(missionPattern);
  return { id: mission, name: 'Кампания · ' + raceLabels[race] };
}

function currentChoice(engineName, maps) {
  if (missionPattern.test(engineName)) return campaignChoice(engineName);
  const filename = engineName.split('/').at(-1);
  const map = maps.find(entry => entry.filename === filename);
  if (map) return {mapName: map.name, filename, ...(map.bonus ? {bonus: bonusKey(map.bonus, filename)} : {})};
  const saved = progress.save;
  if (saved?.mapName && (saved.filename === filename || /^launcher\.sc[mx]$/.test(filename))) return saved;
  return null;
}

// Recover a native capture if WebKit ends the contact without delivering its final SDL event.
let lastContactEnd = -Infinity;
for (const type of ['touchstart', 'touchend', 'touchcancel']) {
  document.addEventListener(type, event => {
    lastContactEnd = event.touches.length ? -Infinity : performance.now();
  }, { capture: true, passive: true });
}
function endContacts() { lastContactEnd = performance.now(); }
window.addEventListener('blur', endContacts);
window.addEventListener('pagehide', endContacts);
document.addEventListener('visibilitychange', () => { if (document.hidden) endContacts(); });

async function launch(mission = '') {
  // Let iOS mix game audio with other apps and follow the Ring/Silent switch.
  try {
    const session = navigator.audioSession;
    if (session) session.type = 'ambient';
  } catch {
    // Browsers without a writable Audio Session still use their default audio policy.
  }
  preparingGame = true;
  shell('Запуск игры…');
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error('Браузер не смог открыть WebGL 2.');
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  const maps = gameMaps();
  const archiveNames = new Set(library.archives.map(entry => entry.name));
  const hasRussian = archiveNames.has(localesName) && archiveNames.has('koprulu-locale-ruru.mpq');
  const [core, mapFiles, hudFont, remastered, locales, bonusLocales] = await Promise.all([
    readBytes(packPath + coreName),
    Promise.all(maps.map(async map => ({ ...map, data: await readBytes(map.path) }))),
    readBytes('./ui/Exo2.ttf'),
    readRemasteredUI(library.archives),
    hasRussian ? readBytes(packPath + localesName) : null,
    hasRussian && archiveNames.has(bonusLocalesName) ? readBytes(packPath + bonusLocalesName) : null,
    document.fonts.load('650 20px "Exo 2"').catch(() => {}),
  ]);
  if (core.length < 32 || core[0] !== 0x4d || core[1] !== 0x50 || core[2] !== 0x51 || core[3] !== 0x1a) {
    throw new Error('Повреждён основной игровой архив.');
  }
  const sizes = library.archives.filter(e => /^koprulu-(cinematics|hd2?|ui-|portraits)/.test(e.name) ||
    e.name === uiName)
    .map(e => packPath + e.name + ' ' + e.size + '\n').join('');
  const args = ['--graphics', 'original', '--font', 'vector', '--vector-size', '1.42'];
  if (matchMedia('(pointer: coarse)').matches) args.push('--frame-cap', '30');
  if (missionPattern.test(mission)) args.push('--mission', mission, '--play');

  let activeGame = null;
  let atMenu = false;
  let russian = false;
  const filesNotice = sessionStorage.getItem('starcraft-mobile.game-files-notice');
  sessionStorage.removeItem('starcraft-mobile.game-files-notice');
  const config = {
    nativeMenu: true,
    contactLost() { return Number.isFinite(lastContactEnd) && performance.now() - lastContactEnd >= 100; },
    hasMaps: maps.some(map => !map.bonus),
    hasBonus: maps.some(map => map.bonus),
    bonusOpen: (folder, file) => bonusOpen(progress, folder, file),
    bonusCompleted: (folder, file) => progress.bonusCompleted.includes(bonusKey(folder, file)),
    hasSave: Boolean(progress.save),
    ...saveDetails(null, progress),
    gameFilesNotice: filesNotice ? {message: filesNotice, confirm: false} : null,
    unlocked: progress.unlocked,
    completed: progress.completed,
    briefing: true,
    menuUI: createGameMenu(canvas),
    safeArea: refreshViewport(),
    onPrefsReady(fs) {
      try {
        const next = recoverImportedProgress(fs, progress);
        if (next !== progress) {
          progress = next;
          updateProgress();
        }
      } catch (error) {
        console.error('Save import recovery:', error);
      }
      config.hasSave = Boolean(progress.save);
      config.unlocked = progress.unlocked;
      config.completed = progress.completed;
      Object.assign(config, saveDetails(fs, progress));
      const saveMap = progress.save?.mapName && mapFiles.find(map => map.name === progress.save.mapName);
      if (saveMap && !progress.save.filename) {
        // Saves from the former web menu used a fixed file name for random maps.
        fs.writeFile('/data/maps/launcher' + saveMap.path.slice(-4), saveMap.data);
      }
    },
    onSaveIdentity(profileId, sourceHash) {
      config.saveIdentity = saveIdentity(profileId, sourceHash);
    },
    onEvent(type, name, value, extra) {
      if (type === 'menu' || type === 'briefing' || type === 'playing' || type === 'loaded') refreshViewport();
      if (type === 'menu') {
        atMenu = true;
        activeGame = null;
        if (extra) {
          russian = extra === 'ruRU';
          config.menuUI.setLanguage(extra);
        }
      }
      if (type === 'briefing' || type === 'playing' || type === 'loaded') atMenu = false;
      if (type === 'playing' || type === 'loaded') activeGame = currentChoice(name, maps);
      if (type === 'saved' && activeGame) {
        progress.save = {...activeGame, savedAt: Date.now()};
        config.hasSave = true;
        Object.assign(config, saveDetails(window.Module.FS, progress));
        updateProgress();
      }
      if (type === 'save-error') console.error('Ошибка записи сохранения', name, value, extra);
      if (type === 'result') {
        const saved = progress.save;
        if (saved && activeGame && (activeGame.id ? activeGame.id === saved.id : activeGame.mapName === saved.mapName)) {
          delete progress.save;
          config.hasSave = false;
          Object.assign(config, saveDetails(window.Module.FS, progress));
        }
        if (activeGame?.id && value === 3) {
          if (!progress.completed.includes(activeGame.id)) progress.completed.push(activeGame.id);
          if (extra && !progress.unlocked.includes(extra)) progress.unlocked.push(extra);
        }
        if (activeGame?.bonus && value === 3) {
          const [folder] = activeGame.bonus.split('/');
          const nextFile = extra?.replaceAll('\\', '/').split('/').at(-1)?.toLowerCase();
          const next = maps.find(map => map.bonus === folder && map.filename.toLowerCase() === nextFile);
          if (!progress.bonusCompleted.includes(activeGame.bonus)) progress.bonusCompleted.push(activeGame.bonus);
          if (next) {
            const key = bonusKey(folder, next.filename);
            if (!progress.bonusUnlocked.includes(key)) progress.bonusUnlocked.push(key);
          }
        }
        activeGame = null;
        updateProgress();
      }
      if (type === 'game-files') {
        atMenu = true;
        if (name === 'share-build') shareBuild(russian ? 'ru' : 'en');
        else menuFiles?.action(name);
      }
      if (type === 'exit') reload();
      if (type === 'library') reload({ openFiles: true });
      if (type === 'error') reload({ openFiles: true, message: extra || 'Не удалось запустить игру.' });
    },
  };
  window.Module = {
    canvas,
    arguments: args,
    locateFile: name => new URL('./engine/' + name, location.href).href,
    kpLauncher: config,
    preRun: [module => {
      const fs = (module || window.Module).FS;
      fs.mkdirTree('/data/' + packPath);
      fs.mkdirTree('/data/fonts/exo2');
      fs.writeFile('/data/fonts/exo2/Exo2.ttf', hudFont, { canOwn: true });
      if (remastered.head) fs.writeFile('/data/' + packPath + uiName, remastered.head, { canOwn: true });
      fs.writeFile('/data/' + packPath + coreName, core, { canOwn: true });
      if (locales) fs.writeFile('/data/' + packPath + localesName, locales, { canOwn: true });
      if (bonusLocales) fs.writeFile('/data/' + packPath + bonusLocalesName, bonusLocales, { canOwn: true });
      fs.writeFile('/data/generated/web_sizes.txt', sizes);
      if (mapFiles.length) fs.mkdirTree('/data/maps');
      for (const map of mapFiles) {
        const folder = map.bonus ? '/data/maps/bonus/' + map.bonus : '/data/maps';
        if (map.bonus) fs.mkdirTree(folder);
        fs.writeFile(folder + '/' + map.filename, map.data, {canOwn: true});
      }
    }],
    onRuntimeInitialized() {
      launcher.hidden = true;
      canvas.hidden = false;
      canvas.focus({ preventScroll: true });
      refreshViewport();
      queueViewportRefresh();
    },
    onAbort: reason => reload({ openFiles: true, message: 'Движок остановился: ' + reason }),
    print: console.log,
    printErr: console.error,
  };
  menuFiles = createGameFiles({
    module: window.Module,
    getProgress: () => progress,
    ready: () => atMenu,
    update: async () => {
      if (!registration) await enableWorker();
      await config._commit;
      return applyGameUpdate(registration, restartForUpdate, {manual: true, russian});
    },
    replaceZip: () => reload({openFiles: true}),
    reload,
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeGame) config.saveRequested = true;
  });
  const script = document.createElement('script');
  script.src = './engine/koprulu.js';
  script.onerror = () => reload({ openFiles: true, message: 'Не удалось загрузить движок.' });
  document.head.append(script);
  preparingGame = false;
}

// Keep Safari's page gestures out of the game, including its HTML menus.
// SDL still receives the pointer events it uses for game gestures.
canvas.addEventListener('touchstart', event => {
  if (event.cancelable) event.preventDefault();
}, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu', 'selectstart', 'dragstart']) {
  document.addEventListener(type, event => {
    if (!canvas.hidden) event.preventDefault();
  }, { capture: true, passive: false });
}
window.addEventListener('keydown', event => {
  if (canvas.hidden || event.metaKey || event.getModifierState('AltGraph')) return;
  if (/^F([1-9]|10)$/.test(event.key) || ((event.ctrlKey || event.altKey) && /^[a-z\d]$/i.test(event.key))) event.preventDefault();
}, true);

function showAndroidInstall() {
  const gate = document.getElementById('install-android');
  const button = document.getElementById('install-app');
  const hint = document.getElementById('install-android-hint');
  let deferredPrompt;

  function showOpenInstructions() {
    deferredPrompt = undefined;
    button.hidden = hint.hidden = true;
    gate.querySelector('h2').textContent = 'Откройте установленное приложение';
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', showOpenInstructions);
  button.addEventListener('click', async () => {
    const prompt = deferredPrompt;
    if (!prompt) return;
    deferredPrompt = undefined;
    button.hidden = true;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice).outcome === 'accepted') showOpenInstructions();
    } catch {
      // The Chrome menu remains available when there is no native prompt.
    }
  });
  displayMode.addEventListener('change', event => {
    if (event.matches) location.reload();
  });
  shell('');
  gate.hidden = false;
  // Chrome can prepare the shell before the player installs or selects a ZIP.
  enableWorker().catch(error => console.warn('StarCraft install shell:', error));
}

async function openLibrary() {
  const standalone = navigator.standalone === true || displayMode.matches;
  if (android && !standalone && !(localHost && params.has('zip'))) {
    showAndroidInstall();
    return;
  }
  if (params.get('install') === 'iphone' && 'standalone' in navigator && !standalone) {
    document.getElementById('install-hint').hidden = false;
    shell('');
    return;
  }
  shell('Проверка архива…');
  if (localHost && !params.has('zip')) {
    const response = await fetch('./private-library.json', {cache: 'no-store'}).catch(() => null);
    if (response?.ok && response.headers.get('content-type')?.includes('application/json')) {
      const data = await response.json();
      const archives = Array.isArray(data) ? data : data.archives;
      if (archives?.some(entry => entry.name === coreName)) library = { archives, maps: data.maps || [] };
    }
  }
  if (!library) {
    await enableWorker();
    if (startedWithWorker && navigator.onLine) {
      shell('Проверка обновлений…');
      await applyGameUpdate(registration, restartForUpdate);
      if (restartingForUpdate) return;
      shell('Проверка архива…');
    }
    library = await getLibrary();
  }
  const message = sessionStorage.getItem('starcraft-mobile.launch-status') || '';
  sessionStorage.removeItem('starcraft-mobile.launch-status');
  if (params.has('library') || !library) {
    shell(message, true);
    return;
  }
  await launch(params.get('mission') || '');
}

openLibrary().catch(error => {
  if (restartingForUpdate) return;
  preparingGame = false;
  console.error(error);
  shell(error.message, true);
});
