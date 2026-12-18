// The engine owns unit references and save data. These controls only send
// gestures and review the exact members a replacement would affect.
export function createGroups(layer, place, plainText, element) {
  const bar = element('div', 'game-groups');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Control groups');
  const notice = element('div', 'game-group-notice');
  notice.setAttribute('role', 'status');
  const dialog = element('dialog', 'game-purchase game-group-review');
  const title = element('h2', 'game-purchase-title');
  title.id = 'group-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const rosters = element('div', 'group-rosters');
  const actions = element('div', 'game-purchase-actions');
  const yes = element('button', 'game-menu-button game-positive');
  const no = element('button', 'game-menu-button');
  no.autofocus = true;
  actions.append(yes, no);
  dialog.append(title, rosters, actions);
  layer.append(bar, notice, dialog);
  bar.hidden = notice.hidden = true;

  let ru = false, drawn = false, count = 0, press, review, state, noticeTimer;
  const members = [], queue = [];
  const t = (en, russian) => ru ? russian : en;
  const available = () => !bar.hidden && !layer.hidden && !dialog.open;
  const send = action => { if (available() && queue.length < 8) queue.push(action); };

  function hint(text) {
    notice.textContent = text;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 1900);
  }

  function cancel() {
    if (!press) return;
    clearTimeout(press.timer);
    press.button.classList.remove('holding');
    press = null;
  }
  function start(button, source, x, y) {
    cancel();
    if (!available()) return;
    button.classList.add('holding');
    const timer = setTimeout(() => {
      cancel();
      if (available()) send(button.hold);
    }, 550);
    press = {button, source, x, y, timer};
  }
  function release(source) {
    if (press?.source !== source) return;
    const button = press.button;
    cancel();
    button.tap();
  }
  function bind(button) {
    button.type = 'button';
    button.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      start(button, e.pointerId, e.clientX, e.clientY);
    });
    button.addEventListener('pointermove', e => {
      if (press?.source === e.pointerId && Math.hypot(press.x - e.clientX, press.y - e.clientY) > 12) cancel();
    });
    button.addEventListener('pointerup', e => release(e.pointerId));
    for (const type of ['lostpointercapture', 'pointercancel']) button.addEventListener(type, e => {
      if (press?.source === e.pointerId) cancel();
    });
    button.addEventListener('contextmenu', e => e.preventDefault());
    button.addEventListener('click', e => { if (!e.detail && available()) button.tap(); });
  }

  for (let i = 1; i <= 9; i++) {
    const button = element('button', 'group-key', String(i));
    button.tap = () => {
      if (!button.classList.contains('occupied')) {
        hint(t('Select units and hold ' + i + ' to save a group', 'Выделите бойцов и удерживайте ' + i + ', чтобы запомнить отряд'));
      } else send(i);
    };
    button.hold = 10 + i;
    bind(button);
    bar.append(button);
  }

  window.addEventListener('pointerdown', () => {
    cancel();
    if (!notice.hidden) notice.hidden = true;
  }, true);
  window.addEventListener('blur', cancel);
  window.addEventListener('resize', cancel);
  document.addEventListener('visibilitychange', cancel);
  for (const type of ['keydown', 'keyup']) window.addEventListener(type, e => {
    if (e.key === 'Escape') cancel();
    if (!available() || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !/^[1-9]$/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (type === 'keyup') release(e.code || e.key);
    else if (!e.repeat) start(bar.children[Number(e.key) - 1], e.code || e.key);
  }, true);

  function roster(labels, caption) {
    const list = element('div', 'group-roster');
    const counts = new Map();
    for (const label of labels) {
      if (!label) continue;
      const name = plainText(label);
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    if (caption) list.append(element('strong', '', caption));
    for (const [name, number] of counts) list.append(element('div', '', name + ' × ' + number));
    return list;
  }
  function close() {
    if (dialog.open) dialog.close();
    review = null;
  }
  yes.onclick = () => { dialog.close(); send(20 + review.group); };
  no.onclick = close;
  dialog.oncancel = close;
  dialog.onkeydown = dialog.onkeyup = e => e.stopPropagation();

  function finish() {
    if (!drawn && !bar.hidden) {
      bar.hidden = notice.hidden = true;
      queue.length = 0;
      cancel();
      close();
    }
    for (let i = count; i < members.length; i++) {
      const button = members[i];
      if (press?.button === button) cancel();
      if (!button.hidden) button.hidden = true;
    }
    count = 0;
    drawn = false;
  }

  return {
    setLanguage(russian) {
      ru = russian;
      state = undefined;
      bar.setAttribute('aria-label', t('Control groups', 'Группы'));
    },
    take: () => queue.shift() || 0,
    finish,
    draw(x, y, w, h, race, mask, selected) {
      drawn = true;
      if (bar.hidden) bar.hidden = false;
      place(bar, x, y, w, h);
      const next = (race << 20) | (mask << 10) | selected;
      if (state === next) return;
      state = next;
      bar.dataset.race = ['zerg', 'terran', 'protoss'][race] || 'terran';
      for (let i = 1; i <= 9; i++) {
        const button = bar.children[i - 1], filled = Boolean(mask & (1 << i));
        button.classList.toggle('occupied', filled);
        button.setAttribute('aria-pressed', String(Boolean(selected & (1 << i))));
        button.setAttribute('aria-label', t('Group ', 'Группа ') + i + (filled ? '' : t(', empty', ', пустая')));
      }
    },
    member(x, y, w, h, ref, name, buildings) {
      let button = members[count++];
      if (!button) {
        button = element('button', 'group-member');
        bind(button);
        members.push(button);
        layer.append(button);
      }
      if (button.hidden) button.hidden = false;
      if (button.hold !== -ref || button.dataset.unit !== name) {
        button.dataset.unit = name;
        if (press?.button === button) cancel();
        button.classList.toggle('building', buildings);
        button.hold = -ref;
        button.tap = () => send(65536 + ref);
        button.setAttribute('aria-label', plainText(name));
      }
      place(button, x, y, w, h);
    },
    review(group, confirm, ids, names) {
      if (confirm) {
        const same = review?.group === group && review.ids === ids;
        close();
        if (!same) hint(t('Group changed. Hold again.', 'Состав изменился. Удержите номер ещё раз.'));
        return same;
      }
      if (!available()) return false;
      const replace = names.slice(12).some(Boolean);
      review = {group, ids};
      title.textContent = (replace ? t('Replace group ', 'Заменить группу ') : t('Remove group ', 'Удалить группу ')) + group + '?';
      rosters.replaceChildren(roster(names.slice(0, 12), replace ? t('Current', 'Сейчас') : ''));
      if (replace) rosters.append(roster(names.slice(12), t('New', 'Новый состав')));
      else rosters.append(element('small', '', t('Units and buildings will stay.', 'Бойцы и здания останутся.')));
      yes.textContent = replace ? t('Replace', 'Заменить') : t('Remove', 'Удалить');
      no.textContent = t('Cancel', 'Отмена');
      dialog.showModal();
      return false;
    },
    notice(group, count) {
      if (count < 0) hint(t('Select your units or buildings first', 'Сначала выделите своих бойцов или здания'));
      else hint(t('Group ' + group + (count ? ' saved' : ' removed'),
        'Группа ' + group + (count ? ' сохранена' : ' удалена')));
    },
  };
}
