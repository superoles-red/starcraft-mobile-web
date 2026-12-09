const folders = new Map([
  ['Enslavers', {title: 'Enslavers', russian: 'Поработители', first: '(1)Enslavers01.scm'}],
  ['DarkVengeance', {title: 'Enslavers: Dark Vengeance', russian: 'Поработители: Месть тёмных', first: '(1)Episode01.scx'}],
  ['Scenarios', {title: 'Scenarios', russian: 'Сценарии'}],
]);

const titles = new Map([
  ['(1)Enslavers01.scm', "1 · Schezar’s Scavengers"],
  ['(1)Enslavers02a.scm', '2A · Playing with Fire'],
  ['(1)Enslavers02b.scm', '2B · The Rescue'],
  ['(1)Enslavers03a.scm', '3A · Assault on Aiur'],
  ['(1)Enslavers03b.scm', '3B · The Final Blow'],
  ['(1)Episode01.scx', '1 · The Rescue'],
  ['(1)Episode02.scx', '2 · Hung Jury'],
  ['(1)Episode03.scx', '3 · Nemesis'],
  ['(1)Episode04A.scx', '4A · Desperate Measures'],
  ['(1)Episode04B.scx', '4B · Turnabout'],
  ['(1)Episode05A.scx', '5A · Showdown'],
  ['(1)Episode05B.scx', '5B · Dark Vengeance'],
  ['(1)Deception.scx', 'Deception'],
]);

const russianMissions = new Map([
  ['(1)Enslavers01.scm', ['1 · Стервятники Шезара', 'Найдите отряд контрабандиста Алана Шезара и уничтожьте зергов в этом районе.']],
  ['(1)Enslavers02a.scm', ['2А · Игра с огнём', 'Уничтожьте мыслящего зергов или нарушьте приказ и спасите пленных протоссов.']],
  ['(1)Enslavers02b.scm', ['2Б · Спасение', 'Освободите Моджо, Данимота и Вестника войны. Все герои должны выжить.']],
  ['(1)Enslavers03a.scm', ['3А · Штурм Айура', 'Разрушьте храм и уничтожьте отряд Шезара вместе с его союзниками.']],
  ['(1)Enslavers03b.scm', ['3Б · Последний удар', 'Уничтожьте мыслящего зергов, Шезара и его войска.']],
  ['(1)Episode01.scx', ['1 · Спасение', 'Вернитесь на Айур и уничтожьте отступников-зергов.']],
  ['(1)Episode02.scx', ['2 · Разногласия присяжных', 'Отразите нападение терранов на протоссов.']],
  ['(1)Episode03.scx', ['3 · Немезида', 'Уничтожьте командные центры Шезара или вывезите кайдариновый кристалл с помощью зонда.']],
  ['(1)Episode04A.scx', ['4А · Отчаянные меры', 'Проведите тёмного архонта ко всем пяти кайдариновым кристаллам.']],
  ['(1)Episode04B.scx', ['4Б · Поворот', 'Разыщите и убейте Алана Шезара.']],
  ['(1)Episode05A.scx', ['5А · Решающий бой', 'Выведите из строя устройство ЭМИ и ликвидируйте Шезара.']],
  ['(1)Episode05B.scx', ['5Б · Месть тёмных', 'Уничтожьте врата. Доставляйте кристаллы к маяку, чтобы ослаблять атаки зергов.']],
  ['(1)Deception.scx', ['Обман', 'Проберитесь на станцию Конфедерации и заберите файлы. Хотя бы один космический пират должен выжить.']],
]);

export function bonusFolderTitle(folder, russian) {
  const entry = folders.get(folder);
  return (russian && entry?.russian) || entry?.title || (russian ? 'Дополнительные кампании' : 'Bonus Campaigns');
}

export function bonusFolder(path) {
  const folder = /(?:^|\/)maps\/bonus\/([^/]+)\/[^/]+$/i.exec(path)?.[1]?.toLowerCase();
  return [...folders.keys()].find(name => name.toLowerCase() === folder) || '';
}

export function bonusTitle(filename, russian = false) {
  if (russian && russianMissions.has(filename)) return russianMissions.get(filename)[0];
  return titles.get(filename) || filename.replace(/\.(scm|scx)$/i, '');
}

export function bonusDescription(filename, summary, russian) {
  return (russian && russianMissions.get(filename)?.[1]) ||
    summary.replace(/^\s*\(USE MAP SETTINGS\)\s*/i, '');
}

export function bonusKey(folder, filename) {
  return folder + '/' + filename;
}

export function isBonusKey(key) {
  return typeof key === 'string' && /^(Enslavers|DarkVengeance|Scenarios)\/[^/\\\x00-\x1f]{1,100}\.sc[mx]$/i.test(key);
}

export function bonusOpen(progress, folder, filename) {
  const first = folders.get(folder)?.first;
  return !first || filename === first || progress.bonusUnlocked?.includes(bonusKey(folder, filename)) ||
    progress.bonusCompleted?.includes(bonusKey(folder, filename));
}
