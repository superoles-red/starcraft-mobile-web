import { createRandomMap } from './game-map.js';

const races = ['Zerg', 'Terran', 'Protoss'];
const russianRaces = ['Зерги', 'Терраны', 'Протоссы'];
const labelStyles = [
  'button', 'accent', 'disabled', 'body', 'body left', 'body transcript',
  'hud resource', 'hud resource warning', 'hud unit', 'back-arrow',
  'positive', 'button single-line', 'pause-close',
  'hud log', 'hud notice',
  'hud metadata', 'hud metadata healthy', 'hud metadata warning', 'hud metadata damaged', 'hud menu', 'hud detail',
];
const plainText = text => text.replace(/[\x01-\x08\x0b-\x1f]/g, '').trim();
const buttonLabelStyles = new Set([0, 1, 2, 10, 11]);
const resourceNames = ['Minerals', 'Vespene gas', 'Vespene gas', 'Vespene gas', 'Control', 'Supply', 'Psi',
  'Energy', 'Energy', 'Energy'];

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
  const tooltip = element('div', 'game-menu-label');
  tooltip.dataset.kind = 'hud tooltip';
  tooltip.hidden = true;
  const tooltipText = element('div', 'game-tooltip-text');
  const tooltipCost = element('div', 'game-resource-list');
  tooltip.append(tooltipText, tooltipCost);
  const panel = element('section', 'game-missions');
  panel.setAttribute('aria-label', 'Campaign missions');
  const heading = element('h2', 'game-missions-heading');
  const list = element('div', 'game-missions-list');
  const back = element('button', 'game-menu-button game-back-arrow game-missions-back');
  back.setAttribute('aria-label', 'Back');
  back.type = 'button';
  panel.hidden = back.hidden = true;
  panel.append(heading, list);
  const buildActions = element('div', 'game-build-actions');
  const placeBuilding = element('button', 'game-menu-button game-positive', 'Place');
  const cancelBuilding = element('button', 'game-menu-button', 'Cancel');
  placeBuilding.type = cancelBuilding.type = 'button';
  buildActions.hidden = true;
  buildActions.append(placeBuilding, cancelBuilding);
  const purchaseDialog = element('dialog', 'game-purchase');
  const purchaseTitle = element('h2', 'game-purchase-title');
  purchaseTitle.id = 'game-purchase-title';
  purchaseDialog.setAttribute('aria-labelledby', purchaseTitle.id);
  const purchaseCost = element('div', 'game-purchase-cost game-resource-list');
  const purchaseActions = element('div', 'game-purchase-actions');
  const buy = element('button', 'game-menu-button game-positive', 'Buy');
  const cancelPurchase = element('button', 'game-menu-button', 'Cancel');
  buy.type = cancelPurchase.type = 'button';
  cancelPurchase.autofocus = true;
  purchaseActions.append(buy, cancelPurchase);
  purchaseDialog.append(purchaseTitle, purchaseCost, purchaseActions);
  layer.append(labels, tooltip, panel, back, buildActions, purchaseDialog);
  canvas.after(layer);

  let width, height, viewWidth, viewHeight, count, active, campaign, action = 0, buildAction = 0, purchaseAction = 0;
  let tooltipVisible, tooltipKey, tooltipBox;
  let russian = false;
  const scrollPositions = new Map();
  const resources = new Map();
  const buttonWidths = new Map();
  const measure = document.createElement('canvas').getContext('2d');
  const measureFont = '650 100px "Exo 2", system-ui, sans-serif';

  function fitLabel(text, width, size) {
    let unitWidth = buttonWidths.get(text);
    if (unitWidth === undefined) {
      measure.font = measureFont;
      unitWidth = measure.measureText(text).width / 100;
      if (document.fonts.check(measureFont)) buttonWidths.set(text, unitWidth);
    }
    return Math.max(1, Math.min(size, Math.floor((width - 10) / Math.max(unitWidth, 1))));
  }

  function showCosts(row, data) {
    row.replaceChildren();
    row.hidden = !data.length;
    for (let i = 0; i < data.length; i += 2) {
      const frame = data[i], amount = data[i + 1];
      const item = element('span', 'game-resource-amount');
      item.setAttribute('aria-label', `${resourceNames[frame]} ${amount}`);
      const icon = element('img', 'game-resource-icon');
      icon.alt = resourceNames[frame];
      icon.dataset.frame = frame;
      if (resources.has(frame)) icon.src = resources.get(frame);
      item.append(icon, String(amount));
      row.append(item);
    }
  }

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
  placeBuilding.onclick = () => { buildAction = 1; };
  cancelBuilding.onclick = () => { buildAction = -1; };
  buy.onclick = () => { purchaseAction = 1; };
  cancelPurchase.onclick = () => { purchaseAction = -1; };
  purchaseDialog.oncancel = event => {
    event.preventDefault();
    purchaseAction = -1;
  };
  purchaseDialog.onkeydown = purchaseDialog.onkeyup = event => event.stopPropagation();
  panel.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      choose(-1);
    }
  };

  const randomMap = createRandomMap(layer, place, plainText);

  const resize = new ResizeObserver(() => {
    viewWidth = canvas.clientWidth;
    viewHeight = canvas.clientHeight;
    layer.style.width = `${viewWidth}px`;
    layer.style.height = `${viewHeight}px`;
  });
  resize.observe(canvas);

  return {
    randomMap,
    setLanguage(locale) {
      russian = locale === 'ruRU';
      campaign = undefined;
      tooltipKey = undefined;
      panel.setAttribute('aria-label', russian ? 'Миссии кампании' : 'Campaign missions');
      back.setAttribute('aria-label', russian ? 'Назад' : 'Back');
      placeBuilding.textContent = russian ? 'Построить' : 'Place';
      cancelBuilding.textContent = russian ? 'Отмена' : 'Cancel';
      randomMap.setLanguage(russian);
    },
    purchase(text, costs, cancel) {
      if (!text) {
        if (purchaseDialog.open) purchaseDialog.close();
        purchaseAction = 0;
        return 0;
      }
      if (!purchaseDialog.open) {
        purchaseTitle.textContent = plainText(text).split('\n')[0];
        showCosts(purchaseCost, costs);
        buy.textContent = cancel ? (russian ? 'Да' : 'Yes') : (russian ? 'Подтвердить' : 'Buy');
        cancelPurchase.textContent = cancel ? (russian ? 'Оставить' : 'Keep') : (russian ? 'Отмена' : 'Cancel');
        purchaseDialog.showModal();
      }
      const next = purchaseAction;
      purchaseAction = 0;
      return next;
    },
    placement(active, valid, left, right, bottom) {
      buildActions.hidden = !active;
      if (active) {
        placeBuilding.disabled = !valid;
        buildActions.style.left = `${left * 100}%`;
        buildActions.style.right = `${right * 100}%`;
        buildActions.style.bottom = `${bottom * 100}%`;
      }
      const next = active ? buildAction : 0;
      buildAction = 0;
      return next;
    },
    begin(w, h) {
      if (layer.hidden) layer.hidden = false;
      width = w;
      height = h;
      count = 0;
      active = false;
      tooltipVisible = false;
      randomMap.reset();
    },
    resourceIcon(frame, pixels, w, h, palette) {
      if (resources.has(frame)) return;
      const source = document.createElement('canvas');
      source.width = w;
      source.height = h;
      const drawing = source.getContext('2d');
      const image = drawing.createImageData(w, h);
      for (let i = 0; i < pixels.length; i++) {
        if (!pixels[i]) continue;
        const index = 4 * pixels[i];
        image.data.set(palette.subarray(index, index + 3), i * 4);
        image.data[i * 4 + 3] = 255;
      }
      drawing.putImageData(image, 0, 0);
      const url = source.toDataURL();
      resources.set(frame, url);
      for (const icon of layer.querySelectorAll(`img[data-frame="${frame}"]`)) icon.src = url;
    },
    tooltip(text, x, y, w, h, data) {
      tooltipVisible = true;
      tooltip.hidden = false;
      const box = [x / width, y / height, w / width, h / height];
      const geometry = box.join(' ');
      if (tooltipBox !== geometry) {
        const [left, top, size, max] = box.map(value => `${100 * value}%`);
        Object.assign(tooltip.style, {left, top, width: size, maxHeight: max});
        tooltipBox = geometry;
      }
      const key = text + '|' + data.join(',');
      if (key !== tooltipKey) {
        tooltipText.textContent = plainText(text);
        showCosts(tooltipCost, data);
        tooltipKey = key;
      }
    },
    label(text, x, y, w, h, style, scroll) {
      text = plainText(text);
      const body = style >= 3 && style < 6;
      const kind = labelStyles[style];
      const buttonLabel = buttonLabelStyles.has(style);
      if (buttonLabel) text = text.replace(/\s+/g, ' ');
      const panelWidth = (viewWidth || canvas.clientWidth) * w / width;
      const episode = buttonLabel && text.match(/^(.+) ((?:Episode|Эпизод) [IVX]+)$/i);
      const stacked = Boolean(episode) && panelWidth < 175;
      if (stacked) text = episode[1] + '\n' + episode[2];
      const shieldAndHealth = kind.startsWith('hud metadata') && /^\d+\/\d+ \d+\/\d+$/.test(text);
      if (shieldAndHealth) text = text.replace(' ', '\u2009·\u2009');
      if (kind === 'hud log') text = text.split('\n').map(line => line.trim()).filter(Boolean).join('\n');
      let node = labels.children[count++];
      if (!node) {
        node = element('div', 'game-menu-label');
        labels.append(node);
      }
      if (node.textContent !== text) {
        node.textContent = text;
        node.toggleAttribute('data-share-build', text === 'Share Build' || text === 'Поделиться сборкой');
      }
      if (node.dataset.kind !== kind) node.dataset.kind = kind;
      node.toggleAttribute('data-button', buttonLabel);
      node.toggleAttribute('data-stacked', stacked);
      node.hidden = false;
      place(node, x, y, w, h);
      if (kind === 'back-arrow') return;
      if (body || kind === 'hud log' || kind === 'hud notice') {
        if (node.dataset.size) {
          node.style.fontSize = '';
          delete node.dataset.size;
        }
        node.scrollTop = style === 5 ? scroll * 1.55 : 0;
        return;
      }
      const cssHeight = (viewHeight || canvas.clientHeight) * h / height;
      let size = Math.max(14, Math.min(28, Math.round(cssHeight * 0.48)));
      if (style >= 6 && style <= 8) {
        const isUnit = style === 8;
        const usable = (panelWidth - 3) / Math.max(1, text.length * (isUnit ? 0.53 : 0.57));
        size = Math.max(10, Math.min(isUnit ? 18 : 19, Math.floor(usable)));
      } else if (kind.startsWith('hud metadata')) {
        size = Math.max(9, Math.min(14, Math.floor(cssHeight)));
        if (shieldAndHealth) size = Math.max(9, Math.min(size, Math.floor((panelWidth + 3) / (text.length * 0.49))));
      } else if (kind === 'hud detail') {
        size = Math.max(10, Math.min(14, Math.floor(cssHeight), Math.floor(panelWidth / (text.length * 0.51))));
      } else if (kind === 'hud menu') {
        size = Math.max(12, Math.min(17, Math.round(cssHeight * 0.54)));
      } else if (buttonLabel) {
        size = stacked ? Math.min(fitLabel(episode[1], panelWidth, size), fitLabel(episode[2], panelWidth, size)) :
          fitLabel(text, panelWidth, size);
      } else if (kind === 'pause-close') {
        size = Math.round(cssHeight * 0.68);
      }
      if (node.dataset.size !== String(size)) {
        node.style.fontSize = `${size}px`;
        node.dataset.size = size;
      }
    },
    missions(expansion, race, x, y, w, h, backHeight) {
      active = true;
      place(panel, x, y, w, h);
      place(back, x + w - backHeight, y + h + 12, backHeight, backHeight);
      panel.hidden = back.hidden = false;
      const key = `${expansion}:${race}`;
      if (key === campaign) return false;
      campaign = key;
      heading.textContent = `${expansion ? 'Brood War' : 'StarCraft'} · ${(russian ? russianRaces : races)[race]}`;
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
      if (locked || done) {
        const state = locked ? (russian ? 'Закрыта' : 'Locked') : (russian ? 'Пройдена' : 'Completed');
        button.append(element('small', 'game-mission-state', state));
      }
      button.onclick = () => choose(index + 1);
      list.append(button);
    },
    restoreScroll() {
      list.scrollTop = scrollPositions.get(campaign) || 0;
    },
    finish() {
      tooltip.hidden = !tooltipVisible;
      randomMap.finish();
      for (let i = count; i < labels.children.length; i++) labels.children[i].hidden = true;
      if (!active && campaign !== undefined) {
        scrollPositions.set(campaign, list.scrollTop);
        campaign = undefined;
        action = 0;
      }
      panel.hidden = back.hidden = !active;
    },
    suspend() {
      if (purchaseDialog.open) purchaseDialog.close();
      purchaseAction = 0;
      layer.hidden = true;
    },
    takeAction() {
      const next = action;
      action = 0;
      return next;
    },
  };
}
