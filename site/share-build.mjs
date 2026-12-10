import { cleanGameZipExports } from './game-zip.mjs';

void cleanGameZipExports();

const copy = {
  en: {
    title: 'Share build', link: 'Send the game link', send: 'Share link',
    zip: 'Send the build ZIP', prepare: 'Prepare ZIP', share: 'Share ZIP',
    save: 'Save ZIP to Downloads', close: 'Back',
    install: ['On iPhone, ', 'add the game to the Home Screen', '. On Android, ', 'install it from your browser', '.'],
    importZip: ['The link installs the shell. Open it and add ', 'the ZIP you received', ' with the game data.'],
    preparing: 'Preparing ZIP…', missing: 'Add the game ZIP first.',
    failed: 'Could not prepare the ZIP. Check available space and try again.',
    manual: 'Copy the link from this field.',
    unavailable: 'This browser cannot share ZIP files.',
    shareFailed: 'Could not share the ZIP. Try again.',
    saving: 'Once the download finishes, share the ZIP from Downloads.',
    saveFailed: 'Could not start the download. Try again.',
  },
  ru: {
    title: 'Поделиться сборкой', link: 'Отправьте ссылку на игру',
    send: 'Отправить ссылку', zip: 'Передайте ZIP сборки', prepare: 'Подготовить ZIP',
    share: 'Поделиться ZIP', save: 'Сохранить ZIP в загрузки', close: 'Назад',
    install: ['На iPhone ', 'добавьте игру на экран «Домой»', '. На Android ', 'установите игру из браузера', '.'],
    importZip: ['По ссылке устанавливается оболочка. Откройте её и добавьте ', 'полученный ZIP', ' с игровыми данными.'],
    preparing: 'Готовим ZIP…', missing: 'Сначала добавьте игровой ZIP.',
    failed: 'Не удалось подготовить ZIP. Проверьте свободное место и попробуйте снова.',
    manual: 'Скопируйте ссылку из этого поля.',
    unavailable: 'Этот браузер не поддерживает отправку ZIP.',
    shareFailed: 'Не удалось поделиться ZIP. Попробуйте ещё раз.',
    saving: 'Когда загрузка завершится, отправьте ZIP из папки «Загрузки».',
    saveFailed: 'Не удалось начать загрузку. Попробуйте ещё раз.',
  },
};

export function openShareBuild({ game, url, language, exportZip }) {
  if (document.querySelector('.share-build[open]')) return;
  const text = copy[language] || copy.en;
  const saveToDownloads = navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent);
  const previousFocus = document.activeElement;
  const controller = new AbortController();
  let archive, busy = false;
  const dialog = document.createElement('dialog');
  dialog.className = 'share-build';
  dialog.setAttribute('aria-labelledby', 'share-build-title');
  for (const event of ['keydown', 'keyup']) dialog.addEventListener(event, input => input.stopPropagation());

  function add(parent, tag, label, className) {
    const element = document.createElement(tag);
    if (label) element.textContent = label;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }
  function instructions(parent, parts) {
    const paragraph = add(parent, 'p');
    parts.forEach((part, index) => {
      if (index % 2) add(paragraph, 'strong', part);
      else paragraph.append(part);
    });
  }
  function button(parent, label, action) {
    const element = add(parent, 'button', label);
    element.type = 'button';
    element.addEventListener('click', action);
    return element;
  }
  function status(parent, label = '') {
    const result = add(parent, 'p', label, 'share-build-status');
    result.setAttribute('role', 'status');
    return result;
  }

  add(dialog, 'h2', text.title).id = 'share-build-title';
  const linkSection = add(dialog, 'section');
  add(linkSection, 'h3', '1. ' + text.link);
  instructions(linkSection, text.install);
  const linkActions = add(linkSection, 'div', '', 'share-build-actions');
  const linkFeedback = status(linkSection);
  const input = add(linkSection, 'input');
  input.type = 'url';
  input.readOnly = true;
  input.value = url;
  input.setAttribute('aria-label', text.link);
  input.hidden = true;
  function showLink() {
    input.hidden = false;
    input.focus();
    input.select();
    linkFeedback.textContent = text.manual;
  }
  button(linkActions, text.send, async () => {
    if (!navigator.share) return showLink();
    try { await navigator.share({ title: game, text: text.install.join('') + ' ' + text.importZip.join(''), url }); }
    catch (error) { if (error.name !== 'AbortError') showLink(); }
  });

  const zipSection = add(dialog, 'section');
  add(zipSection, 'h3', '2. ' + text.zip);
  instructions(zipSection, text.importZip);
  const zipActions = add(zipSection, 'div', '', 'share-build-actions');
  const zipFeedback = status(zipSection);
  const zipButton = button(zipActions, text.prepare, async () => {
    if (busy || controller.signal.aborted) return;
    busy = zipButton.disabled = true;
    try {
      if (!archive) await prepareArchive();
      else if (saveToDownloads) saveArchive();
      else await shareArchive();
    } finally {
      busy = zipButton.disabled = false;
      zipButton.textContent = archive ? (saveToDownloads ? text.save : text.share) : text.prepare;
    }
  });
  if (!saveToDownloads && !navigator.share) {
    zipButton.disabled = true;
    zipFeedback.textContent = text.unavailable;
  }

  async function prepareArchive() {
    zipFeedback.textContent = text.preparing;
    try {
      const file = await exportZip({
        // Download owns a browser Blob after the dialog closes. There is no
        // notification that would tell us when an OPFS file can be removed.
        ...(saveToDownloads ? {useDisk: false} : {}),
        signal: controller.signal,
        onProgress(loaded, total) {
          if (!controller.signal.aborted && total > 0) {
            zipFeedback.textContent = text.preparing + ' ' + Math.floor(loaded / total * 100) + '%';
          }
        },
      });
      if (controller.signal.aborted) {
        await file?.discardTemporaryCopy?.();
        return;
      }
      archive = file;
      zipFeedback.textContent = file ? file.name : text.missing;
    } catch (error) {
      if (!controller.signal.aborted) {
        console.warn('Game ZIP export:', error);
        zipFeedback.textContent = text.failed;
      }
    }
  }

  function saveArchive() {
    const link = add(dialog, 'a');
    link.hidden = true;
    try {
      const url = URL.createObjectURL(archive);
      link.href = url;
      link.download = archive.name;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      link.click();
      archive = undefined;
      zipFeedback.textContent = text.saving;
    } catch {
      zipFeedback.textContent = text.saveFailed;
    } finally {
      link.remove();
    }
  }

  async function shareArchive() {
    try {
      const data = { files: [archive] };
      if (navigator.canShare && !navigator.canShare(data)) {
        zipFeedback.textContent = text.unavailable;
      } else {
        zipFeedback.textContent = '';
        await navigator.share(data);
      }
    } catch (error) {
      if (error.name === 'NotAllowedError') zipFeedback.textContent = text.unavailable;
      else if (error.name !== 'AbortError') zipFeedback.textContent = text.shareFailed;
    } finally {
      await discardArchive();
    }
  }

  async function discardArchive() {
    const file = archive;
    archive = undefined;
    await file?.discardTemporaryCopy?.();
  }

  const close = button(dialog, text.close, () => dialog.close());
  close.className = 'share-build-back';
  close.autofocus = true;
  dialog.addEventListener('close', () => {
    controller.abort();
    if (!busy) void discardArchive();
    dialog.remove();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
