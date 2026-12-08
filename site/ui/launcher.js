const factions = { terran: 'Терраны', zerg: 'Зерги', protoss: 'Протоссы' };
const episodes = { original: 'StarCraft', expansion: 'Brood War' };
const randomItem = items => items[Math.floor(Math.random() * items.length)];

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function available(missions = []) {
  return missions.filter(mission => mission.unlocked || mission.completed);
}

function raceSelector(label) {
  const field = element('label', 'lc-field');
  const select = element('select', 'lc-select');
  field.append(element('span', '', label), select);
  select.add(new Option('Случайная', 'random'));
  for (const [id, name] of Object.entries(factions)) select.add(new Option(name, id));
  return field;
}

function selectedRace(field) {
  const value = field.querySelector('select').value;
  return value === 'random' ? randomItem(Object.keys(factions)) : value;
}

export function setLauncherStatus(text = '') {
  const notice = document.querySelector('#launcher .lc-status');
  if (!notice) return;
  const wasHidden = notice.hidden;
  notice.textContent = String(text || '');
  notice.hidden = !notice.textContent;
  if (wasHidden && !notice.hidden) notice.scrollIntoView({ block: 'nearest' });
}

export function hideLauncher() {
  const root = document.getElementById('launcher');
  root.hidden = true;
  root.replaceChildren();
}

export function showLauncher(options) {
  const { ready = true, save, campaigns = {}, maps = [], onContinue, onMission, onSkirmish, onImport } = options;
  const root = document.getElementById('launcher');
  const scene = element('div', 'lc-scene');
  scene.setAttribute('aria-hidden', 'true');
  const heading = element('header', 'lc-heading');
  const controls = element('section', 'lc-controls');
  const body = element('div', 'lc-body');
  const notice = element('p', 'lc-status');
  notice.setAttribute('role', 'status');
  notice.hidden = true;
  controls.append(body, notice);
  root.replaceChildren(scene, heading, controls);
  root.hidden = false;

  let pending = false;
  const report = text => {
    if (root.contains(controls)) setLauncherStatus(text);
  };

  async function run(action) {
    if (pending) return;
    pending = true;
    report('');
    controls.setAttribute('aria-busy', 'true');
    const buttons = [...root.querySelectorAll('button:enabled, select:enabled')];
    buttons.forEach(button => { button.disabled = true; });
    try {
      await action();
    } catch (error) {
      report(error?.message || 'Не удалось выполнить действие. Попробуйте снова.');
    } finally {
      controls.removeAttribute('aria-busy');
      buttons.forEach(button => { button.disabled = false; });
      pending = false;
    }
  }

  function button(title, action, { detail, style = '' } = {}) {
    const control = element('button', 'lc-action ' + style);
    control.type = 'button';
    const copy = element('span', 'lc-copy');
    copy.append(element('span', 'lc-label', title));
    if (detail) copy.append(element('span', 'lc-detail', detail));
    control.append(copy);
    if (action) control.addEventListener('click', action);
    else control.disabled = true;
    body.append(control);
    return control;
  }

  function screen(title, caption, back) {
    report('');
    heading.replaceChildren();
    body.replaceChildren();
    root.dataset.page = back ? 'section' : 'home';
    root.scrollTop = 0;
    controls.scrollTop = 0;
    if (back) {
      const previous = element('button', 'lc-back', 'Назад');
      previous.type = 'button';
      previous.addEventListener('click', back);
      heading.append(previous);
    }
    const name = element('h1', 'lc-title', title);
    name.tabIndex = -1;
    heading.append(element('p', 'lc-context', caption), name);
    if (back) name.focus({ preventScroll: true });
  }

  function importButton(primary) {
    if (!onImport) return;
    const input = element('input', '');
    input.type = 'file';
    input.accept = '.zip,application/zip,application/x-zip-compressed';
    input.hidden = true;
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';
      if (file) run(() => onImport(file, report));
    });
    body.append(input);
    button(primary ? 'Выбрать ZIP' : 'Загрузить архив игры', () => input.click(),
      { style: primary ? 'lc-primary lc-import' : 'lc-secondary lc-import' });
  }

  function home() {
    screen('StarCraft', 'Одиночная игра');
    if (!ready) {
      body.append(element('h2', 'lc-subtitle', 'Архив игры'));
      body.append(element('p', 'lc-note', 'Выберите подготовленный ZIP в приложении «Файлы». Архив останется на устройстве.'));
      importButton(true);
    } else {
      if (save && onContinue) {
        button('Продолжить', () => run(onContinue), { detail: save.name, style: 'lc-primary' });
      }
      for (const edition of Object.keys(episodes)) {
        const enabled = Object.values(campaigns[edition] || {}).some(list => available(list).length);
        const label = edition === 'original' ? 'Оригинальная кампания' : 'Кампания Brood War';
        button(label, enabled && onMission ? () => races(edition) : null, {
          style: !save && enabled && edition === 'original' ? 'lc-primary' : ''
        });
      }
      button('Случайная карта', maps.length && onSkirmish ? skirmish : null);
      if (!maps.length) body.append(element('p', 'lc-hint', 'Для случайной карты загрузите ZIP с картами.'));
      importButton(false);
    }
    if (options.installHint) body.append(element('p', 'lc-hint', 'Поделиться → На экран «Домой»'));
  }

  function races(edition) {
    screen('Выбор расы', episodes[edition], home);
    const order = edition === 'original' ? ['terran', 'zerg', 'protoss'] : ['protoss', 'terran', 'zerg'];
    for (const race of order) {
      const list = campaigns[edition][race] || [];
      const unlocked = available(list);
      const done = unlocked.filter(mission => mission.completed).length;
      const detail = unlocked.length ? (done ? 'Пройдено ' + done + ' из ' + list.length : '') : 'Пока недоступно';
      button(factions[race], unlocked.length ? () => missions(edition, race) : null, { detail });
    }
  }

  function missions(edition, race) {
    screen(factions[race], episodes[edition], () => races(edition));
    const list = available(campaigns[edition][race]);
    const playable = list.filter(mission => !mission.completed);
    const completed = list.filter(mission => mission.completed).reverse();
    for (const mission of [...playable, ...completed]) {
      button(mission.title || mission.id, () => run(() => onMission(mission.id)), {
        style: playable[0] === mission ? 'lc-primary' : '',
        detail: mission.completed ? 'Пройти снова' : ''
      });
    }
  }

  function skirmish() {
    screen('Случайная карта', 'Одиночная игра', home);
    const own = raceSelector('Ваша раса');
    const other = raceSelector('Раса компьютера');
    body.append(own, other);
    button('Начать игру', () => run(() => onSkirmish({
      map: randomItem(maps), player: selectedRace(own), opponent: selectedRace(other)
    })), { style: 'lc-primary' });
  }

  home();
  report(options.status);
}
