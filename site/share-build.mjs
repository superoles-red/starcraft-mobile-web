const copy = {
  en: {
    title: 'Share build', link: 'Send the game link', copy: 'Copy link', send: 'Share link',
    zip: 'Send the ZIP', share: 'Share ZIP', save: 'Save ZIP', close: 'Back',
    intro: 'On iPhone, add the game to the Home Screen. On Android, install it from your browser. Open the game and choose the ZIP you received.',
    rights: 'The link opens the shell. The ZIP contains the game data needed to play. Share it only if you have permission.',
    preparing: 'Preparing the ZIP…', missing: 'Add the game ZIP first.',
    failed: 'Could not prepare the ZIP. Check available space and try again.',
    copied: 'Link copied.', manual: 'Copy the link from this field.',
    fallback: 'Save the ZIP and share it from your files.',
    saveFailed: 'Could not save the ZIP.',
  },
  ru: {
    title: 'Поделиться сборкой', link: 'Отправьте ссылку на игру', copy: 'Скопировать ссылку',
    send: 'Отправить ссылку', zip: 'Передайте ZIP сборки', share: 'Поделиться ZIP',
    save: 'Сохранить ZIP', close: 'Назад',
    intro: 'На iPhone добавьте игру на экран «Домой», на Android установите её из браузера. Откройте игру и выберите полученный ZIP.',
    rights: 'По ссылке доступна оболочка. ZIP содержит игровые данные, нужные для запуска. Передавайте его, если у вас есть на это право.',
    preparing: 'Готовим ZIP…', missing: 'Сначала добавьте игровой ZIP.',
    failed: 'Не удалось подготовить ZIP. Проверьте свободное место и попробуйте снова.',
    copied: 'Ссылка скопирована.', manual: 'Скопируйте ссылку из этого поля.',
    fallback: 'Сохраните ZIP и отправьте его из приложения «Файлы».',
    saveFailed: 'Не удалось сохранить ZIP.',
  },
};

export function openShareBuild({ game, url, language, exportZip }) {
  if (document.querySelector('.share-build[open]')) return;
  const text = copy[language] || copy.en;
  const previousFocus = document.activeElement;
  const controller = new AbortController();
  let archive, handedOff = false;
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
  add(linkSection, 'h3', text.link);
  add(linkSection, 'p', text.intro);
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
  button(linkActions, text.copy, async () => {
    try {
      await navigator.clipboard.writeText(url);
      input.hidden = true;
      linkFeedback.textContent = text.copied;
    } catch { showLink(); }
  });
  const sendLink = button(linkActions, text.send, async () => {
    try { await navigator.share({ title: game, text: text.intro, url }); }
    catch (error) { if (error.name !== 'AbortError') showLink(); }
  });
  sendLink.hidden = !navigator.share;

  const zipSection = add(dialog, 'section');
  add(zipSection, 'h3', text.zip);
  add(zipSection, 'p', text.rights);
  const zipActions = add(zipSection, 'div', '', 'share-build-actions');
  const zipFeedback = status(zipSection, text.preparing);
  const shareZip = button(zipActions, text.share, async () => {
    const data = { files: [archive] };
    try {
      if (!navigator.share || !navigator.canShare?.(data)) {
        zipFeedback.textContent = text.fallback;
        return;
      }
      handedOff = true;
      await navigator.share(data);
    } catch (error) {
      if (error.name !== 'AbortError') zipFeedback.textContent = text.fallback;
    }
  });
  shareZip.hidden = !navigator.share;
  const saveZip = button(zipActions, text.save, () => {
    try {
      const href = URL.createObjectURL(archive);
      const link = add(dialog, 'a');
      link.href = href;
      link.download = archive.name;
      handedOff = true;
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 120_000);
    } catch { zipFeedback.textContent = text.saveFailed; }
  });
  shareZip.disabled = saveZip.disabled = true;
  const close = button(dialog, text.close, () => dialog.close());
  close.className = 'share-build-back';
  close.autofocus = true;
  dialog.addEventListener('close', () => {
    controller.abort();
    if (!handedOff) void archive?.discardTemporaryCopy?.();
    archive = undefined;
    dialog.remove();
    if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();

  Promise.resolve().then(() => exportZip({
    signal: controller.signal,
    onProgress(loaded, total) {
      if (!controller.signal.aborted && total > 0) {
        zipFeedback.textContent = text.preparing + ' ' + Math.floor(loaded / total * 100) + '%';
      }
    },
  })).then(file => {
    if (controller.signal.aborted) {
      void file?.discardTemporaryCopy?.();
      return;
    }
    archive = file;
    zipFeedback.textContent = file ? file.name : text.missing;
    shareZip.disabled = saveZip.disabled = !file;
  }).catch(error => {
    if (!controller.signal.aborted) {
      console.warn('Game ZIP export:', error);
      zipFeedback.textContent = text.failed;
    }
  });
}
