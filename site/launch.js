import { getLibrary, importLibrary } from './local-library.js';
import { showLauncher, hideLauncher, setLauncherStatus } from './ui/launcher.js';

const canvas = document.getElementById('canvas');
const leave = document.getElementById('leave-game');
const coreName = 'koprulu-core.mpq';
const packPath = 'generated/repack/';
const params = new URLSearchParams(location.search);
const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const progressKey = 'starcraft-mobile.launcher';
const raceNumber = { zerg: 0, terran: 1, protoss: 2 };
const races = Object.keys(raceNumber);
const missionPattern = /^koprulu-(exp)?(terran|zerg|protoss)-(\2\d{2}[a-z]?|tutorial|bonus)\.mpq$/;
let library;
let registration;
let busy = false;
let checking = true;
let progress;
try {
  progress = JSON.parse(localStorage.getItem(progressKey)) || {};
} catch {
  progress = {};
}
progress.completed ??= [];
progress.unlocked ??= [];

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

function campaignList() {
  const campaigns = { original: {}, expansion: {} };
  for (const race of races) {
    campaigns.original[race] = [];
    campaigns.expansion[race] = [];
  }
  const missions = (library?.archives ?? []).map(entry => entry.name.match(missionPattern)).filter(Boolean);
  missions.sort((a, b) => a[3].localeCompare(b[3], 'en', { numeric: true }));
  for (const [, expansion = '', race, suffix] of missions) {
    if (suffix === 'tutorial') continue;
    const list = campaigns[expansion ? 'expansion' : 'original'][race];
    const id = expansion + race + '/' + suffix;
    const number = suffix.match(/\d+/)?.[0];
    const order = new Set(list.map(mission => mission.number).filter(Boolean));
    if (number && !order.has(number)) order.add(number);
    const variant = suffix.match(/\d([a-z])$/)?.[1];
    const sequence = number ? [...order].indexOf(number) + 1 : 0;
    list.push({
      id, number,
      title: number ? 'Миссия ' + sequence + (variant ? variant.toUpperCase() : '') : 'Секретная миссия',
      unlocked: sequence === 1 || progress.unlocked.includes(id) || progress.completed.includes(id),
      completed: progress.completed.includes(id),
    });
  }
  return campaigns;
}

async function loadLibrary(file, report) {
  if (busy) return;
  busy = true;
  try {
    await enableWorker();
    library = await importLibrary(file, fraction => report('Импорт ZIP · ' + Math.floor(100 * fraction) + '%'));
    if (localHost) {
      const url = new URL(location.href);
      url.searchParams.set('zip', '1');
      url.searchParams.delete('local');
      history.replaceState(null, '', url);
    }
    navigator.storage?.persist?.().catch(() => {});
  } finally {
    busy = false;
  }
  menu('Архив установлен. Игра доступна офлайн.');
}

function menu(status = '') {
  const viewport = document.querySelector('meta[name=viewport]');
  viewport.content = viewport.content.replace('viewport-fit=contain', 'viewport-fit=cover');
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const installHint = params.get('install') === 'iphone' && !standalone;
  const maps = library?.maps ?? [];
  const save = progress.save;
  showLauncher({
    ready: Boolean(library),
    installHint,
    status,
    save: save && (!save.mapName || maps.some(map => map.name === save.mapName)) ? save : null,
    campaigns: campaignList(),
    maps: maps.map(map => ({ ...map, id: map.name })),
    onImport: checking ? undefined : loadLibrary,
    onContinue: () => start(progress.save, true),
    onMission: id => start({ id, name: 'Кампания · ' + id.split('/')[0].replace(/^exp/, '').replace(/^./, c => c.toUpperCase()) }),
    onSkirmish: ({ map, player, opponent }) => start({ name: 'Случайная карта', mapName: map.name, player, opponent }),
  });
}

function goHome(message = '') {
  if (message) sessionStorage.setItem('starcraft-mobile.launch-status', message);
  const url = new URL(location.href);
  url.searchParams.delete('mission');
  if (library?.private) url.searchParams.delete('zip');
  location.replace(url.href);
}

async function start(choice, resume = false) {
  if (busy || !library || !choice) return;
  busy = true;
  setLauncherStatus('Запуск игры…');
  try {
    await launch(choice, resume);
  } catch (error) {
    busy = false;
    console.error(error);
    menu(error.message);
  }
}

async function launch(choice, resume) {
  if (!document.createElement('canvas').getContext('webgl2')) {
    throw new Error('Браузер не смог открыть WebGL 2.');
  }
  const map = choice.mapName && library.maps.find(item => item.name === choice.mapName);
  if (choice.mapName && !map) throw new Error('Этой карты нет в подключённом архиве.');
  const viewport = document.querySelector('meta[name=viewport]');
  viewport.content = viewport.content.replace('viewport-fit=cover', 'viewport-fit=contain');
  const [coreResponse, mapResponse] = await Promise.all([fetch(packPath + coreName), map && fetch(map.path)]);
  if (!coreResponse.ok || (map && !mapResponse.ok)) throw new Error('Не удалось прочитать файлы игры.');
  const core = new Uint8Array(await coreResponse.arrayBuffer());
  if (core.length < 32 || core[0] !== 0x4d || core[1] !== 0x50 || core[2] !== 0x51 || core[3] !== 0x1a) {
    throw new Error('Повреждён основной игровой архив.');
  }
  const mapBytes = map ? new Uint8Array(await mapResponse.arrayBuffer()) : null;
  const mapPath = map && '/data/maps/launcher.' + map.path.slice(-3);
  const sizes = library.archives.filter(e => /^koprulu-(cinematics|hd2?|ui-|portraits)/.test(e.name))
    .map(e => packPath + e.name + ' ' + e.size + '\n').join('');
  const args = ['--graphics', 'original', '--font', 'original', '--play'];
  if (matchMedia('(pointer: coarse)').matches) args.push('--frame-cap', '30');
  if (!resume) args.push(...(mapPath ? ['--map', mapPath] : ['--mission', choice.id]));

  let finished = false;
  let exitAfterSave = false;
  window.Module = {
    canvas,
    arguments: args,
    locateFile: name => new URL('./engine/' + name, location.href).href,
    kpLauncher: {
      resume, briefing: !map,
      race: raceNumber[choice.player] ?? 6,
      opponents: [raceNumber[choice.opponent] ?? 6],
      expansion: true,
      onEvent(type, name, value, extra) {
        if (type === 'playing' || type === 'loaded') {
          // SDL's fill mode hides the body's previous children.
          document.body.append(leave);
          leave.hidden = false;
        }
        if (type === 'saved' && !finished) {
          progress.save = choice;
          updateProgress();
          if (exitAfterSave && value === 1) goHome();
        }
        if (type === 'save-error' && (value === 1 || !exitAfterSave)) {
          exitAfterSave = false;
          leave.disabled = false;
          leave.textContent = 'Повторить сохранение';
          console.error('Ошибка записи сохранения', name, value, extra);
        }
        if (type === 'result') {
          finished = true;
          leave.hidden = true;
          const current = progress.save;
          if (current && (choice.id ? choice.id === current.id : choice.mapName === current.mapName)) {
            delete progress.save;
          }
          if (choice.id && value === 3) {
            if (!progress.completed.includes(choice.id)) progress.completed.push(choice.id);
            if (extra && !progress.unlocked.includes(extra)) progress.unlocked.push(extra);
          }
          updateProgress();
        }
        if (type === 'exit') goHome();
        if (type === 'error') goHome(extra || 'Не удалось запустить игру.');
      },
    },
    preRun: [module => {
      const fs = (module || window.Module).FS;
      fs.mkdirTree('/data/' + packPath);
      fs.writeFile('/data/' + packPath + coreName, core, { canOwn: true });
      fs.writeFile('/data/generated/web_sizes.txt', sizes);
      if (mapPath) {
        fs.mkdirTree('/data/maps');
        fs.writeFile(mapPath, mapBytes, { canOwn: true });
      }
    }],
    onRuntimeInitialized() {
      hideLauncher();
      canvas.hidden = false;
      canvas.focus();
    },
    onAbort: reason => goHome('Движок остановился: ' + reason),
    print: console.log,
    printErr: console.error,
  };
  leave.onclick = () => {
    exitAfterSave = true;
    leave.disabled = true;
    leave.textContent = 'Сохранение…';
    window.Module.kpLauncher.saveRequested = true;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !leave.hidden && !finished) window.Module.kpLauncher.saveRequested = true;
  });
  const script = document.createElement('script');
  script.src = './engine/koprulu.js';
  script.onerror = () => goHome('Не удалось загрузить движок.');
  document.head.append(script);
}

canvas.addEventListener('contextmenu', event => event.preventDefault());
window.addEventListener('keydown', event => {
  if (canvas.hidden || event.metaKey || event.getModifierState('AltGraph')) return;
  if (/^F([1-9]|10)$/.test(event.key) || ((event.ctrlKey || event.altKey) && /^[a-z\d]$/i.test(event.key))) event.preventDefault();
}, true);

async function openLibrary() {
  menu('Проверка архива…');
  if (localHost && !params.has('zip')) {
    const response = await fetch('./private-library.json', {cache: 'no-store'}).catch(() => null);
    if (response?.ok && response.headers.get('content-type')?.includes('application/json')) {
      const archives = await response.json();
      if (archives.some(entry => entry.name === coreName)) library = { private: true, archives, maps: [] };
    }
  }
  if (!library) {
    await enableWorker();
    library = await getLibrary();
  }
  checking = false;
  const status = sessionStorage.getItem('starcraft-mobile.launch-status') || '';
  sessionStorage.removeItem('starcraft-mobile.launch-status');
  menu(status);
  const mission = params.get('mission');
  if (mission && Object.values(campaignList()).some(group => Object.values(group).some(list => list.some(entry => entry.id === mission && (localHost || entry.unlocked))))) {
    await start({ id: mission, name: 'Кампания' });
  }
}

openLibrary().catch(error => {
  checking = false;
  menu(error.message);
});
