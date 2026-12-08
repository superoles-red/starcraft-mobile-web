import { getLibrary, importLibrary } from './local-library.js';

const launcher = document.getElementById('launcher');
const canvas = document.getElementById('canvas');
const fileInput = document.getElementById('archive');
const archiveHint = document.getElementById('archive-hint');
const status = document.getElementById('launcher-status');
const importProgress = document.getElementById('import-progress');
const reopen = document.getElementById('reopen');
const safeAreaProbe = document.getElementById('safe-area');
const coreName = 'koprulu-core.mpq';
const packPath = 'generated/repack/';
const params = new URLSearchParams(location.search);
const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const progressKey = 'starcraft-mobile.launcher';
const missionPattern = /^(?:exp)?(terran|zerg|protoss)\/(?:\1\d{2}[a-z]?|bonus|tutorial)$/;
const raceLabels = { terran: 'Терраны', zerg: 'Зерги', protoss: 'Протоссы' };
let library;
let registration;
let progress;
try {
  progress = JSON.parse(localStorage.getItem(progressKey)) || {};
} catch {
  progress = {};
}
if (!Array.isArray(progress.completed)) progress.completed = [];
if (!Array.isArray(progress.unlocked)) progress.unlocked = [];

function updateProgress() {
  localStorage.setItem(progressKey, JSON.stringify(progress));
}

async function enableWorker() {
  const workers = navigator.serviceWorker;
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
  checkUpdate();
}

function checkUpdate() {
  if (!navigator.onLine || !registration) return;
  registration.update().catch(() => {});
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkUpdate();
});

function shell(message, allowImport = false) {
  launcher.hidden = false;
  status.textContent = message;
  fileInput.hidden = !allowImport;
  fileInput.disabled = !allowImport;
  archiveHint.hidden = !allowImport;
  reopen.hidden = !allowImport || !library;
}

function reload({ openFiles = false, message = '' } = {}) {
  if (message) sessionStorage.setItem('starcraft-mobile.launch-status', message);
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

function refreshSafeArea() {
  const config = window.Module?.kpLauncher;
  if (config) config.safeArea = readSafeArea();
}

for (const type of ['resize', 'orientationchange', 'pageshow']) {
  window.addEventListener(type, refreshSafeArea);
}
window.visualViewport?.addEventListener('resize', refreshSafeArea);

async function readBytes(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Не удалось прочитать файлы игры.');
  return new Uint8Array(await response.arrayBuffer());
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
  if (map) return { name: 'Случайная карта', mapName: map.name, filename };
  if (/^launcher\.sc[mx]$/.test(filename) && progress.save?.mapName) return progress.save;
  return null;
}

async function launch(mission = '') {
  shell('Запуск игры…');
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) throw new Error('Браузер не смог открыть WebGL 2.');
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  const maps = gameMaps();
  const [core, mapFiles] = await Promise.all([
    readBytes(packPath + coreName),
    Promise.all(maps.map(async map => ({ ...map, data: await readBytes(map.path) }))),
  ]);
  if (core.length < 32 || core[0] !== 0x4d || core[1] !== 0x50 || core[2] !== 0x51 || core[3] !== 0x1a) {
    throw new Error('Повреждён основной игровой архив.');
  }
  const sizes = library.archives.filter(e => /^koprulu-(cinematics|hd2?|ui-|portraits)/.test(e.name))
    .map(e => packPath + e.name + ' ' + e.size + '\n').join('');
  const args = ['--graphics', 'original', '--font', 'original'];
  if (matchMedia('(pointer: coarse)').matches) args.push('--frame-cap', '30');
  if (missionPattern.test(mission)) args.push('--mission', mission, '--play');

  let activeGame = null;
  const config = {
    nativeMenu: true,
    hasMaps: Boolean(maps.length),
    hasSave: Boolean(progress.save && (!progress.save.mapName || maps.some(map => map.name === progress.save.mapName))),
    unlocked: progress.unlocked,
    completed: progress.completed,
    briefing: true,
    safeArea: readSafeArea(),
    onEvent(type, name, value, extra) {
      if (type === 'playing' || type === 'loaded') activeGame = currentChoice(name, maps);
      if (type === 'saved' && activeGame) {
        progress.save = activeGame;
        config.hasSave = true;
        updateProgress();
      }
      if (type === 'save-error') console.error('Ошибка записи сохранения', name, value, extra);
      if (type === 'result') {
        const saved = progress.save;
        if (saved && activeGame && (activeGame.id ? activeGame.id === saved.id : activeGame.mapName === saved.mapName)) {
          delete progress.save;
          config.hasSave = false;
        }
        if (activeGame?.id && value === 3) {
          if (!progress.completed.includes(activeGame.id)) progress.completed.push(activeGame.id);
          if (extra && !progress.unlocked.includes(extra)) progress.unlocked.push(extra);
        }
        activeGame = null;
        updateProgress();
      }
      if (type === 'exit') reload();
      if (type === 'library') reload({ openFiles: true });
      if (type === 'error') reload({ openFiles: true, message: extra || 'Не удалось запустить игру.' });
    },
  };
  const saveMap = progress.save?.mapName && mapFiles.find(map => map.name === progress.save.mapName);
  window.Module = {
    canvas,
    arguments: args,
    locateFile: name => new URL('./engine/' + name, location.href).href,
    kpLauncher: config,
    preRun: [module => {
      const fs = (module || window.Module).FS;
      fs.mkdirTree('/data/' + packPath);
      fs.writeFile('/data/' + packPath + coreName, core, { canOwn: true });
      fs.writeFile('/data/generated/web_sizes.txt', sizes);
      if (mapFiles.length) fs.mkdirTree('/data/maps');
      for (const map of mapFiles) fs.writeFile('/data/maps/' + map.filename, map.data, { canOwn: true });
      if (saveMap && !progress.save.filename) {
        // Saves from the former web menu used a fixed file name for random maps.
        fs.writeFile('/data/maps/launcher' + saveMap.path.slice(-4), saveMap.data, { canOwn: true });
      }
    }],
    onRuntimeInitialized() {
      launcher.hidden = true;
      canvas.hidden = false;
      canvas.focus({ preventScroll: true });
    },
    onAbort: reason => reload({ openFiles: true, message: 'Движок остановился: ' + reason }),
    print: console.log,
    printErr: console.error,
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeGame) config.saveRequested = true;
  });
  const script = document.createElement('script');
  script.src = './engine/koprulu.js';
  script.onerror = () => reload({ openFiles: true, message: 'Не удалось загрузить движок.' });
  document.head.append(script);
}

canvas.addEventListener('contextmenu', event => event.preventDefault());
window.addEventListener('keydown', event => {
  if (canvas.hidden || event.metaKey || event.getModifierState('AltGraph')) return;
  if (/^F([1-9]|10)$/.test(event.key) || ((event.ctrlKey || event.altKey) && /^[a-z\d]$/i.test(event.key))) event.preventDefault();
}, true);

async function openLibrary() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (params.get('install') === 'iphone' && 'standalone' in navigator && !standalone) {
    document.getElementById('install-hint').hidden = false;
    shell('');
    return;
  }
  shell('Проверка архива…');
  if (localHost && !params.has('zip')) {
    const response = await fetch('./private-library.json', {cache: 'no-store'}).catch(() => null);
    if (response?.ok && response.headers.get('content-type')?.includes('application/json')) {
      const archives = await response.json();
      if (archives.some(entry => entry.name === coreName)) library = { archives, maps: [] };
    }
  }
  if (!library) {
    await enableWorker();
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
  console.error(error);
  shell(error.message, true);
});
