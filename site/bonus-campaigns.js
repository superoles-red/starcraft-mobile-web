const folders = new Map([
  ['Enslavers', {title: 'Enslavers', first: '(1)Enslavers01.scm'}],
  ['DarkVengeance', {title: 'Enslavers: Dark Vengeance', first: '(1)Episode01.scx'}],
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

export function bonusFolderTitle(folder, russian) {
  const entry = folders.get(folder);
  return (russian && entry?.russian) || entry?.title || (russian ? 'Дополнительные кампании' : 'Bonus Campaigns');
}

export function bonusFolder(path) {
  const folder = /(?:^|\/)maps\/bonus\/([^/]+)\/[^/]+$/i.exec(path)?.[1]?.toLowerCase();
  return [...folders.keys()].find(name => name.toLowerCase() === folder) || '';
}

export function bonusTitle(filename) {
  return titles.get(filename) || filename.replace(/\.(scm|scx)$/i, '');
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
