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
  const start = button('Start Game', 'game-random-start');
  const back = button('', 'game-back-arrow');
  back.setAttribute('aria-label', 'Back');
  footer.append(start, back);
  screen.append(header, body, footer);
  screen.hidden = true;
  layer.append(screen);

  let visible = false, revision = -1, selected = -1, previousField = null;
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
    changes.push(-1);
  };

  function write(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  return {
    reset() {
      visible = false;
    },
    frame(x, y, w, h, nextRevision, row, name, attributes, summary, canStart, canShuffle) {
      place(screen, x, y, w, h);
      visible = true;
      screen.hidden = false;
      previousField = null;
      for (const field of slots.values()) field.used = false;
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
      write(mapTitle, cleanText(name));
      write(facts, cleanText(attributes));
      write(description, cleanText(summary));
      start.disabled = !canStart;
      shuffle.disabled = !canShuffle;
      return rebuild;
    },
    map(name, index, folder) {
      const title = cleanText(name).replace(/\.(?:scm|scx)$/i, '');
      const entry = button(title, 'game-map-choice');
      if (folder) entry.classList.add('game-map-folder');
      if (index === selected) entry.setAttribute('aria-current', 'true');
      entry.onclick = () => selectMap(index);
      list.append(entry);
    },
    showSelection() {
      const current = list.children[selected];
      if (!current) return;
      list.scrollTop = current.offsetTop - list.offsetTop - (list.clientHeight - current.offsetHeight) / 2;
    },
    field(id, name, value, options, disabled) {
      let field = slots.get(id);
      if (!field) {
        const row = node('label', 'game-map-field');
        const text = node('span', 'game-map-field-name');
        const select = node('select', 'game-menu-button game-map-select');
        select.onchange = () => changes.push((id << 16) | (select.selectedIndex + 1));
        row.append(text, select);
        field = {row, text, select, signature: ''};
        slots.set(id, field);
      }
      const {row, text, select} = field;
      const nextRow = previousField ? previousField.nextElementSibling : fields.firstElementChild;
      if (row !== nextRow) fields.insertBefore(row, nextRow);
      previousField = row;
      field.used = true;
      row.hidden = false;
      const label = cleanText(name).replace(/:$/, '');
      write(text, label);
      if (select.getAttribute('aria-label') !== label) select.setAttribute('aria-label', label);
      const cleanedOptions = options.map(cleanText);
      const signature = JSON.stringify(cleanedOptions);
      if (signature !== field.signature) {
        select.replaceChildren(...cleanedOptions.map(label => new Option(label)));
        field.signature = signature;
      }
      if (select.selectedIndex !== value) select.selectedIndex = value;
      select.disabled = disabled;
    },
    finish() {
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
