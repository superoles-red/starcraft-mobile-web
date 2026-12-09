import { bonusDescription, bonusFolderTitle, bonusTitle } from './bonus-campaigns.js';
import { russianMap, russianMapFacts, russianMapTerm } from './random-maps.js';

function node(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function button(text, className = '') {
  const control = node('button', `game-menu-button ${className}`, text);
  control.type = 'button';
  return control;
}

export function createRandomMap(layer, place, cleanText) {
  const screen = node('section', 'game-random');
  screen.setAttribute('aria-label', 'Random Map');
  const header = node('header', 'game-random-header');
  const heading = node('h2', '', 'Random Map');
  const shuffle = button('Shuffle');
  header.append(heading, shuffle);

  const body = node('div', 'game-random-body');
  const list = node('div', 'game-random-list');
  list.setAttribute('aria-label', 'Maps');
  const details = node('div', 'game-random-details');
  const mapTitle = node('h3', 'game-map-title');
  const facts = node('p', 'game-map-facts');
  const description = node('p', 'game-map-description');
  const fields = node('div', 'game-map-fields');
  details.append(mapTitle, facts, description, fields);
  body.append(list, details);

  const footer = node('div', 'game-random-footer');
  const start = button('Start Game', 'game-random-start game-positive');
  const back = button('', 'game-back-arrow');
  back.setAttribute('aria-label', 'Back');
  footer.append(start, back);
  screen.append(header, body, footer);
  screen.hidden = true;
  layer.append(screen);

  const picker = node('div', 'game-map-sheet');
  picker.id = 'game-map-sheet';
  picker.hidden = true;
  picker.setAttribute('role', 'listbox');
  layer.append(picker);

  let visible = false, revision = -1, selected = -1, previousField = null;
  let russian = false, bonusDir = null;
  let openField = null, drag = null;
  const changes = [];
  const slots = new Map();
  const selectMap = value => changes.push((5 << 16) | (value + 1));
  start.onclick = () => changes.push(-2);
  back.onclick = () => changes.push(-1);
  shuffle.onclick = () => changes.push(-3);
  screen.onkeydown = event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (openField) closePicker();
    else changes.push(-1);
  };

  function write(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function updateLabels() {
    const title = bonusDir === null ? (russian ? 'Случайная карта' : 'Random Map') :
      bonusFolderTitle(bonusDir, russian);
    screen.setAttribute('aria-label', title);
    list.setAttribute('aria-label', bonusDir === null ? (russian ? 'Карты' : 'Maps') :
      (russian ? 'Миссии' : 'Missions'));
    write(heading, title);
    write(start, bonusDir === null ? (russian ? 'Начать игру' : 'Start Game') :
      (russian ? 'Начать миссию' : 'Start Mission'));
  }

  function closePicker() {
    if (!openField) return;
    const { trigger } = openField;
    const pointerId = drag?.id;
    drag = openField = null;
    trigger.setAttribute('aria-expanded', 'false');
    picker.hidden = true;
    if (pointerId !== undefined && trigger.hasPointerCapture(pointerId)) trigger.releasePointerCapture(pointerId);
  }

  function chooseOption(index) {
    if (!openField || index < 0 || index >= openField.options.length) return;
    const field = openField;
    const keyboard = !drag;
    closePicker();
    if (keyboard) field.trigger.focus();
    if (index !== field.value) changes.push((field.id << 16) | (index + 1));
  }

  function renderChoices() {
    const field = openField;
    picker.setAttribute('aria-label', field.name);
    picker.replaceChildren(...field.options.map((label, index) => {
      const option = button(label, 'game-map-option');
      option.dataset.index = index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(index === field.value));
      option.onclick = () => chooseOption(index);
      return option;
    }));
  }

  function positionPicker() {
    const anchor = openField.trigger.getBoundingClientRect();
    const frame = screen.getBoundingClientRect();
    const margin = 6;
    const lowerRoom = frame.bottom - anchor.bottom - margin * 2;
    const upperRoom = anchor.top - frame.top - margin * 2;
    const height = Math.min(295, picker.scrollHeight);
    const below = lowerRoom >= height || lowerRoom >= upperRoom;
    const width = Math.min(frame.width - 2 * margin, Math.max(anchor.width, 180));
    picker.style.width = `${width}px`;
    picker.style.left = `${Math.max(frame.left + margin, Math.min(anchor.right - width, frame.right - width - margin))}px`;
    picker.style.maxHeight = `${Math.max(44, below ? lowerRoom : upperRoom)}px`;
    picker.style.top = `${below ? anchor.bottom + margin : anchor.top - margin - picker.offsetHeight}px`;
  }

  function openPicker(field) {
    closePicker();
    openField = field;
    picker.hidden = false;
    field.trigger.setAttribute('aria-expanded', 'true');
    renderChoices();
    positionPicker();
    picker.children[field.value]?.scrollIntoView({ block: 'nearest' });
  }

  function optionAt(x, y) {
    const option = document.elementFromPoint(x, y)?.closest('.game-map-option');
    return option?.parentElement === picker ? Number(option.dataset.index) : -1;
  }

  function trackOption(event) {
    if (event.pointerId !== drag?.id) return;
    const box = picker.getBoundingClientRect();
    if (event.clientX >= box.left && event.clientX <= box.right) {
      if (event.clientY > box.top && event.clientY < box.top + 16) picker.scrollTop -= 12;
      if (event.clientY < box.bottom && event.clientY > box.bottom - 16) picker.scrollTop += 12;
    }
    const index = optionAt(event.clientX, event.clientY);
    picker.children[drag.index]?.removeAttribute('data-tracked');
    picker.children[index]?.setAttribute('data-tracked', '');
    drag.index = index;
  }

  function releaseOption(event) {
    if (event.pointerId !== drag?.id) return;
    const index = optionAt(event.clientX, event.clientY);
    if (index >= 0) chooseOption(index);
    else closePicker();
  }

  window.addEventListener('resize', () => { if (openField) positionPicker(); });
  document.addEventListener('pointerdown', event => {
    if (openField && !picker.contains(event.target) && !openField.trigger.contains(event.target)) closePicker();
  }, true);
  picker.onkeydown = event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const trigger = openField?.trigger;
    closePicker();
    trigger?.focus();
  };

  return {
    setLanguage(isRussian) {
      russian = isRussian;
      back.setAttribute('aria-label', russian ? 'Назад' : 'Back');
      write(shuffle, russian ? 'Другая карта' : 'Shuffle');
      updateLabels();
    },
    reset() {
      visible = false;
    },
    frame(x, y, w, h, nextRevision, row, name, attributes, summary, canStart, canShuffle, folder, file) {
      place(screen, x, y, w, h);
      visible = true;
      screen.hidden = false;
      previousField = null;
      for (const field of slots.values()) field.used = false;
      if (bonusDir !== folder) {
        bonusDir = folder;
        updateLabels();
      }
      const bonus = bonusDir !== null;
      const root = bonusDir === '';
      screen.classList.toggle('game-bonus-root', root);
      const rebuild = revision !== nextRevision;
      if (rebuild) {
        revision = nextRevision;
        selected = -1;
        list.replaceChildren();
      }
      if (selected !== row) {
        list.children[selected]?.removeAttribute('aria-current');
        list.children[row]?.setAttribute('aria-current', 'true');
        selected = row;
      }
      const translated = russian && !bonus ? russianMap(file) : undefined;
      write(mapTitle, bonus ? (file ? bonusTitle(file, russian) : '') : translated?.[0] ?? cleanText(name));
      write(facts, bonus ? '' : russian ? russianMapFacts(cleanText(attributes)) : cleanText(attributes));
      write(description, bonus ? (file ? bonusDescription(file, cleanText(summary), russian) : '') :
        translated?.[1] ?? cleanText(summary));
      start.hidden = root;
      start.disabled = !canStart || (bonus && !window.Module.kpLauncher.bonusOpen(bonusDir, file));
      shuffle.hidden = bonus;
      shuffle.disabled = !canShuffle;
      return rebuild;
    },
    map(name, index, kind, file) {
      const bonus = bonusDir !== null;
      const title = bonus ? (kind ? bonusFolderTitle(file, russian) : bonusTitle(file, russian)) :
        (russian && !kind ? russianMap(file)?.[0] : undefined) ?? cleanText(name).replace(/\.(?:scm|scx)$/i, '');
      const entry = button(title, 'game-map-choice');
      if (kind) entry.classList.add('game-map-folder');
      entry.hidden = kind === 2;
      if (bonus && !kind) {
        entry.disabled = !window.Module.kpLauncher.bonusOpen(bonusDir, file);
        if (window.Module.kpLauncher.bonusCompleted(bonusDir, file)) {
          entry.append(node('span', 'game-bonus-completed', russian ? 'Пройдена' : 'Completed'));
        }
      }
      if (index === selected) entry.setAttribute('aria-current', 'true');
      entry.onclick = () => selectMap(index);
      list.append(entry);
    },
    showSelection() {
      const current = list.children[selected];
      if (!current || current.hidden) return;
      list.scrollTop = current.offsetTop - list.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
    },
    field(id, name, value, options, disabled) {
      let field = slots.get(id);
      if (!field) {
        const row = node('div', 'game-map-field');
        const text = node('span', 'game-map-field-name');
        const trigger = button('', 'game-map-select');
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-controls', picker.id);
        trigger.setAttribute('aria-expanded', 'false');
        row.append(text, trigger);
        field = {id, row, text, trigger};
        trigger.onpointerdown = event => {
          if (event.button !== 0 || !event.isPrimary || drag) return;
          event.preventDefault();
          openPicker(field);
          drag = {id: event.pointerId, index: -1};
          trigger.setPointerCapture(event.pointerId);
        };
        trigger.onpointermove = trackOption;
        trigger.onpointerup = releaseOption;
        trigger.onpointercancel = event => { if (event.pointerId === drag?.id) closePicker(); };
        trigger.onlostpointercapture = event => { if (event.pointerId === drag?.id) closePicker(); };
        trigger.onkeydown = event => {
          if (!['Enter', ' ', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          if (event.repeat || drag) return;
          openPicker(field);
          picker.children[field.value]?.focus();
        };
        slots.set(id, field);
      }
      const {row, text, trigger} = field;
      const nextRow = previousField ? previousField.nextElementSibling : fields.firstElementChild;
      if (row !== nextRow) fields.insertBefore(row, nextRow);
      previousField = row;
      field.used = true;
      row.hidden = false;
      const label = cleanText(name).replace(/:$/, '');
      if (field.name !== label) {
        field.name = label;
        write(text, label);
        trigger.setAttribute('aria-label', label);
      }
      const names = options.map(option => russian ? russianMapTerm(cleanText(option)) : cleanText(option));
      const changed = value !== field.value || names.length !== field.options?.length ||
        names.some((option, i) => option !== field.options[i]);
      field.value = value;
      field.options = names;
      write(trigger, names[value] || '');
      trigger.disabled = disabled;
      if (openField === field && changed) {
        renderChoices();
        positionPicker();
      }
    },
    finish() {
      if (openField && (!visible || !openField.used || openField.trigger.disabled)) closePicker();
      if (!visible && !screen.hidden) {
        revision = selected = -1;
        changes.length = 0;
      }
      screen.hidden = !visible;
      if (visible) for (const field of slots.values()) field.row.hidden = !field.used;
    },
    takeAction() {
      return changes.shift() || 0;
    },
  };
}
