// Запуск страницы (27.11). Подключается в <head> без defer, чтобы всё решить до первой отрисовки:
// 1) режим приложения: сайт открыт с иконки на телефоне (установленное приложение) → <html class="app">,
//    вместо лендинга экраны с нижними вкладками (appnav.js, стили — в конце theme.css). ?app=1 — проверить в браузере.
// 2) заставка «неоновая вывеска»: первый заход за день (?splash=1 — показать принудительно). Скрытие: после загрузки
//    страницы, не раньше ~1,3 с (0,6 с при «уменьшить движение») и не позже 3 с. Нет скрипта — нет заставки: по умолчанию она скрыта в CSS.
(function () {
  var root = document.documentElement;
  try { if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || /[?&]app=1/.test(location.search)) {
    root.classList.add('app');
    // экран сразу по адресу, чтобы до загрузки appnav.js не мелькал весь лендинг
    var m = { halls: 'halls', reviews: 'halls', occasions: 'halls', menu: 'menu', programs: 'menu', contacts: 'contacts', faq: 'contacts' };
    root.setAttribute('data-tab', m[location.hash.slice(1)] || 'book');
  } } catch (e) {}
})();
(function () {
  var root = document.documentElement, force = /[?&]splash=1/.test(location.search), day = new Date().toISOString().slice(0, 10);
  try {
    if (!force && (localStorage.getItem('chp_splash') === day || navigator.webdriver)) return;
    localStorage.setItem('chp_splash', day);
  } catch (e) { if (!force) return; }
  root.classList.add('splash');

  var t0 = Date.now(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, min = calm ? 600 : 1300, done = false, s;
  function drop() { root.classList.remove('splash'); if (s) s.remove(); }
  function hide() {
    if (done) return; done = true;
    setTimeout(function () {
      if (!s) return drop();
      s.classList.add('out');
      setTimeout(drop, 450);
    }, Math.max(0, min - (Date.now() - t0)));
  }

  document.addEventListener('DOMContentLoaded', function () {
    s = document.getElementById('splash');
    if (!s) return drop();
    var img = s.querySelector('img');                       // нет логотипа (превью без папки brand/) — без заставки
    if (img.complete && !img.naturalWidth) return drop();
    img.addEventListener('error', drop);

    // Статус по часам заведения (как в guest.js drawStatus): «Открыто до 06:00» / «Откроемся в 12:00»
    var h = String(s.getAttribute('data-hours')).split(',').map(Number),
        from = h[0] || 12, hrs = h[1] || 18, tz = isNaN(h[2]) ? 5 : h[2],
        now = new Date(Date.now() + tz * 3600000).getUTCHours(), close = (from + hrs) % 24,
        open = from + hrs > 24 ? (now >= from || now < close) : (now >= from && now < close),
        p = function (n) { return (n < 10 ? '0' : '') + n + ':00'; }, st = s.querySelector('.st');
    st.textContent = open ? 'Открыто до ' + p(close) : 'Откроемся в ' + p(from);
    if (!open) st.classList.add('off');
  });
  addEventListener('load', hide);
  setTimeout(hide, 3000);
})();
