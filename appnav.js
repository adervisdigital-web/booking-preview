// Режим приложения (27.11): сайт, открытый с иконки на телефоне, — не лендинг, а 4 экрана с нижними вкладками.
// Экран выбирается по адресу (#book, #halls, #menu, #contacts), поэтому кнопка «Назад» на телефоне возвращает на прошлый экран.
// Ссылка на часть экрана (#reviews, #faq, #programs…) открывает её экран и прокручивает к ней.
// Доступность: вкладки — обычные ссылки с aria-current="page"; при переходе фокус на заголовок экрана, заголовок окна меняется.
(function () {
  const root = document.documentElement;
  if (!root.classList.contains('app')) { window.appNav = { show() {} }; return; }

  const SCREENS = { book: ['book', 'mine', 'acct', 'top'], halls: ['halls', 'reviews', 'occasions'], menu: ['menu', 'programs'], contacts: ['contacts', 'faq'] };
  const HEAD = { book: 'bookT', halls: 'hallsT', menu: 'menuT', contacts: 'contT' };
  const NAME = { book: 'Бронь', halls: 'Залы', menu: 'Меню', contacts: 'Контакты' };
  const baseTitle = document.title;
  // «Контакты»: сначала адрес и телефон, потом частые вопросы — переставляем сам блок (а не CSS order),
  // чтобы порядок чтения для экранного диктора и клавиатуры совпадал с видимым
  { const c = document.getElementById('contacts'), d = document.querySelector('main .duo'); if (c && d) d.before(c); }
  const seen = el => !!el && el.getClientRects().length > 0;

  // экран, на котором лежит элемент с этим id
  function screenOf(id) {
    for (const k in SCREENS) if (SCREENS[k].includes(id)) return k;
    const el = document.getElementById(id);
    if (!el) return null;
    if (el.closest('.foot')) return 'contacts';
    const sec = el.closest('section[id]');
    if (sec) for (const k in SCREENS) if (SCREENS[k].includes(sec.id)) return k;
    return null;
  }

  function apply(tab) {
    root.dataset.tab = tab;
    document.querySelectorAll('.tabbar a').forEach(a => a.hash === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
    document.title = tab === 'book' ? baseTitle : NAME[tab] + ' — ' + baseTitle;
  }

  // фокус на заголовок: части экрана (если есть и видна) или самого экрана; скрытый узел не фокусируем
  function focusHead(tab, id) {
    const part = id && document.getElementById(id), sec = part && part.closest('section');
    let h = sec && sec.id !== tab && sec.querySelector('h2');
    if (!seen(h)) h = document.getElementById(HEAD[tab]);
    if (!seen(h)) h = [...document.querySelectorAll('main h2')].find(seen);
    if (!h) return;
    h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
  }

  function go(id, user) {
    const tab = screenOf(id); if (!tab) return false;
    apply(tab);
    if (!user) return true;
    const el = document.getElementById(id);
    if (id === tab || id === 'top' || !seen(el)) scrollTo({ top: 0, behavior: 'auto' });
    else el.scrollIntoView({ block: 'start', behavior: 'auto' });
    focusHead(tab, id);
    return true;
  }

  // первый запуск: без адреса — экран «Бронь» (replaceState, чтобы первое «Назад» закрывало приложение)
  const first = location.hash.slice(1);
  if (!first || !screenOf(first)) { history.replaceState(null, '', location.pathname + location.search + '#book'); apply('book'); }
  else { apply(screenOf(first)); if (first !== screenOf(first)) requestAnimationFrame(() => { const el = document.getElementById(first); if (seen(el)) el.scrollIntoView({ block: 'start' }); }); }

  addEventListener('hashchange', () => go(location.hash.slice(1), true));

  // повторное нажатие на открытую вкладку — наверх экрана, без новой записи в истории
  document.addEventListener('click', ev => {
    const a = ev.target.closest('.tabbar a');
    if (!a || a.hash !== location.hash) return;
    ev.preventDefault(); go(a.hash.slice(1), true);
  });

  // пока открыто окно (заявка, вход, отзыв…), вкладки не должны уводить из него
  const SHEETS = ['form', 'gform', 'vform', 'wform', 'cbform', 'rvform'];
  const bar = () => document.querySelector('.tabbar');
  new MutationObserver(() => { const b = bar(); if (b) b.inert = SHEETS.some(c => document.body.classList.contains(c)); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // для guest.js: перед прокруткой к блоку открыть его экран (новая запись в истории — «Назад» вернёт обратно)
  window.appNav = {
    show(id) {
      const tab = screenOf(id); if (!tab || root.dataset.tab === tab) return;
      history.pushState(null, '', '#' + tab); apply(tab);
      if (!seen(document.activeElement)) focusHead(tab);
    }
  };
})();
