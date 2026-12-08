const races = ['Zerg', 'Terran', 'Protoss'];
const labelStyles = ['button', 'accent', 'disabled', 'body', 'body left', 'body transcript'];
const plainText = text => text.replace(/[\x01-\x08\x0b-\x1f]/g, '').trim();

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createGameMenu(canvas) {
  const layer = element('div', 'game-menu-layer');
  const labels = element('div', 'game-menu-labels');
  labels.setAttribute('aria-hidden', 'true');
  const panel = element('section', 'game-missions');
  panel.setAttribute('aria-label', 'Campaign missions');
  const heading = element('h2', 'game-missions-heading');
  const list = element('div', 'game-missions-list');
  const back = element('button', 'game-menu-button game-missions-back', 'Back');
  back.type = 'button';
  panel.hidden = back.hidden = true;
  panel.append(heading, list);
  layer.append(labels, panel, back);
  canvas.after(layer);

  let width, height, viewHeight, count, active, campaign, action = 0;
  const scrollPositions = new Map();

  function place(node, x, y, w, h) {
    const box = `${100 * x / width}% ${100 * y / height}% ${100 * w / width}% ${100 * h / height}%`;
    if (node.dataset.box === box) return;
    [node.style.left, node.style.top, node.style.width, node.style.height] = box.split(' ');
    node.dataset.box = box;
  }

  function choose(value) {
    if (!action) action = value;
  }

  back.onclick = () => choose(-1);
  panel.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      choose(-1);
    }
  };

  const resize = new ResizeObserver(() => {
    const viewWidth = canvas.clientWidth;
    viewHeight = canvas.clientHeight;
    layer.style.width = `${viewWidth}px`;
    layer.style.height = `${viewHeight}px`;
  });
  resize.observe(canvas);

  return {
    begin(w, h) {
      if (layer.hidden) layer.hidden = false;
      width = w;
      height = h;
      count = 0;
      active = false;
    },
    label(text, x, y, w, h, style, scroll) {
      text = plainText(text);
      const body = style >= 3;
      const kind = labelStyles[style];
      let node = labels.children[count++];
      if (!node) {
        node = element('div', 'game-menu-label');
        labels.append(node);
      }
      if (node.textContent !== text) node.textContent = text;
      if (node.dataset.kind !== kind) node.dataset.kind = kind;
      node.hidden = false;
      place(node, x, y, w, h);
      if (body) {
        if (node.dataset.size) {
          node.style.fontSize = '';
          delete node.dataset.size;
        }
        node.scrollTop = style === 5 ? scroll * 1.55 : 0;
        return;
      }
      const cssHeight = (viewHeight || canvas.clientHeight) * h / height;
      const size = Math.max(14, Math.min(28, Math.round(cssHeight * 0.48)));
      if (node.dataset.size !== String(size)) {
        node.style.fontSize = `${size}px`;
        node.dataset.size = size;
      }
    },
    missions(expansion, race, x, y, w, h, backHeight) {
      active = true;
      place(panel, x, y, w, h);
      place(back, x, y + h + 12, Math.min(w, 234), backHeight);
      panel.hidden = back.hidden = false;
      const key = `${expansion}:${race}`;
      if (key === campaign) return false;
      campaign = key;
      heading.textContent = `${expansion ? 'Brood War' : 'StarCraft'} · ${races[race]}`;
      list.replaceChildren();
      return true;
    },
    mission(text, index, locked) {
      text = plainText(text);
      const done = text.startsWith('Done - ');
      const title = text.replace(/^(?:Done|Locked) - /, '');
      const button = element('button', 'game-menu-button game-mission', title);
      button.type = 'button';
      button.disabled = locked;
      if (locked || done) button.append(element('small', 'game-mission-state', locked ? 'Locked' : 'Completed'));
      button.onclick = () => choose(index + 1);
      list.append(button);
    },
    restoreScroll() {
      list.scrollTop = scrollPositions.get(campaign) || 0;
    },
    finish() {
      for (let i = count; i < labels.children.length; i++) labels.children[i].hidden = true;
      if (!active && campaign !== undefined) {
        scrollPositions.set(campaign, list.scrollTop);
        campaign = undefined;
        action = 0;
      }
      panel.hidden = back.hidden = !active;
    },
    suspend() {
      layer.hidden = true;
    },
    takeAction() {
      const next = action;
      action = 0;
      return next;
    },
  };
}
