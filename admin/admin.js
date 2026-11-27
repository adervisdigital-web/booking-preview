// Кабинет администратора. 13.11: «Сейчас» по залам, список дня (удобно с телефона) и сетка, новая бронь полной формой
// с историей гостя по номеру, карточка брони (пришли / не пришли, ±1 час, правка, перенос, отмена, история, написать гостю),
// поиск по телефону и имени, отчёт за месяц, звук и уведомление о новой заявке.
(() => {
  const $ = id => document.getElementById(id);
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rub = n => Math.round(n).toLocaleString('ru') + ' ₽';
  const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'], WDF = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const MONN = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const asDate = s => new Date(s + 'T12:00:00Z');
  const addDays = (s, k) => new Date(asDate(s).getTime() + k * 864e5).toISOString().slice(0, 10);
  const dayShort = s => { const d = asDate(s); return `${WD[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
  const dayLong = s => { const d = asDate(s); return `${WDF[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
  const hrsWord = n => n % 10 === 1 && n % 100 !== 11 ? 'час' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'часа' : 'часов';
  const timesWord = n => [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'раза' : 'раз';
  const store = { get(k, d) { try { const v = localStorage.getItem('chp_a_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('chp_a_' + k, JSON.stringify(v)); } catch {} } };

  class Unauth extends Error {}
  async function api(path, data) {
    const r = await fetch(path.startsWith('/api/public') ? path : '/api/admin' + path, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {});
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && j.error === 'auth') throw new Unauth();
    if (!r.ok) throw new Error(j.message || 'Нет связи, попробуйте ещё раз');
    return j;
  }

  let C, S = { date: '', day: null, last: '', seen: null, cur: null, view: store.get('view', innerWidth < 760 ? 'list' : 'grid'), sound: store.get('sound', true) };
  const hh = i => String((C.from + i) % 24).padStart(2, '0');
  const span = (a, n) => `${hh(a)}:00–${hh(a + n)}:00`;
  const hall = id => C.halls.find(h => h.id === id);
  const isFree = (h, i) => !S.day.bookings.some(b => b.hall_id === h && i >= b.start && i < b.start + b.hours);
  const cls = b => b.status === 'confirmed' ? (b.source === 'phone' ? 'phone' : 'confirmed') : b.status;
  const dayLabel = s => s === C.today ? 'Сегодня' : s === addDays(C.today, 1) ? 'Завтра' : dayShort(s);
  const digits = v => { let n = String(v || '').replace(/\D/g, ''); if (n.length === 11 && /^[78]/.test(n)) n = n.slice(1); return n; };
  const fmtTel = v => { const n = digits(v); return n.length === 10 ? `+7 (${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6, 8)}-${n.slice(8)}` : v; };
  const STL = { request: 'заявка', offered: 'ждём ответа гостя', confirmed: 'подтверждено', rejected: 'отклонено', cancelled: 'отменено' };
  const nowIdx = () => S.date === C.today ? S.day.past - 1 : -1;
  // номер текущего часа рабочего дня по часам Перми (для брони не на открытом дне); 99 — день уже прошёл
  const localIdx = () => { const i = (new Date().getUTCHours() + C.tzOffset - C.from + 48) % 24; return i < C.hours ? i : -1; };
  const idxFor = date => date === C.today ? (S.date === C.today ? nowIdx() : localIdx()) : date < C.today ? 99 : -1;

  // ---------- лента 14 дней ----------
  const counts = {};
  async function loadCounts() {
    try { const c = await api('/api/public/config'); if (c.today !== C.today) { C.today = c.today; } } catch {}   // вкладка открыта всю ночь: «сегодня» сменится утром
    const dates = Array.from({ length: 14 }, (_, k) => addDays(C.today, k));
    await Promise.all(dates.map(s => api(`/day?date=${s}`).then(x => { counts[s] = x.bookings.filter(b => b.status === 'confirmed').length; }).catch(() => {})));
    drawDays();
  }
  function drawDays() {
    if (!S.day) return; const req = {}; S.day.pending.filter(q => q.status === 'request').forEach(q => req[q.date] = (req[q.date] || 0) + 1);
    // 26.11 лента 14 дней во всю ширину: загрузка дня полоской (брони от самого загруженного дня), выходные, смена месяца, заявки меткой
    const mxc = Math.max(1, ...Object.values(counts).filter(Number.isFinite));
    $('adays').innerHTML = Array.from({ length: 14 }, (_, k) => { const s = addDays(C.today, k), dd = asDate(s), wd = dd.getUTCDay(), n = counts[s];
      const mon = k > 0 && dd.getUTCDate() === 1 ? `<em class="admon">${MONN[dd.getUTCMonth()].toLowerCase()}</em>` : '';
      return `<button type="button" class="ad${s === S.date ? ' on' : ''}${wd === 5 || wd === 6 || wd === 0 ? ' we' : ''}${n ? '' : ' none'}" data-goto="${s}" aria-label="${E(dayLabel(s))}: заявок ${req[s] || 0}, броней ${n ?? '…'}">${mon}<i>${k === 0 ? 'сегодня' : k === 1 ? 'завтра' : WD[wd]}</i><b>${dd.getUTCDate()}</b>${req[s] ? `<u title="Новых заявок: ${req[s]}">${req[s]}</u>` : ''}<span class="adl"><span style="width:${n ? Math.max(6, n / mxc * 100) : 0}%"></span></span><small><span class="adw">${n ? `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'бронь' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'брони' : 'броней'}` : 'свободно'}</span><span class="adn" aria-hidden="true">${n || '—'}</span></small></button>`; }).join('');
    $('today').hidden = S.date === C.today;
  }

  // ---------- 26.11 табло смены: часы по Перми и состояние смены ----------
  function drawClock() {
    if (!C) return;
    const t = new Date(Date.now() + C.tzOffset * 3600e3), h = t.getUTCHours(), m = t.getUTCMinutes();
    $('clock').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const close = (C.from + C.hours) % 24, open = C.from + C.hours > 24 ? (h >= C.from || h < close) : (h >= C.from && h < close);
    $('shiftSt').textContent = open ? `смена идёт · до ${String(close).padStart(2, '0')}:00` : `закрыто · откроемся в ${String(C.from).padStart(2, '0')}:00`;
    $('shiftSt').classList.toggle('on', open);
  }
  setInterval(drawClock, 15000);
  // фото зала для плиток и строк расписания; пути сайта от корня, а кабинет лежит в /admin/
  const photoOf = x => { const p = x && (x.thumb || x.photo); if (!p) return 'none'; const u = /^(https?:)?\//.test(p) ? p : '../' + p; return `url('${u.replace(/'/g, '%27')}')`; };
  const hallVars = x => `--ph:${photoOf(x)};--hc:${/^#[0-9a-f]{3,8}$/i.test(x.c1 || '') ? x.c1 : '#e8222e'}`;
  // ---------- «Сейчас»: что происходит в каждом зале в эту минуту ----------
  function drawNow() {
    const i = nowIdx(), el = $('now');
    if (i < 0 || i >= C.hours) { el.hidden = true; $('kFree').textContent = '—'; return; }
    el.hidden = false;
    const freeNow = [];
    // 26.11 одним рядом: занятые, «скоро бронь» и свободные залы (у свободных — «+ записать»)
    const tiles = C.halls.map(x => {
      const l = S.day.bookings.filter(b => b.hall_id === x.id && b.status === 'confirmed');
      const cur = l.find(b => i >= b.start && i < b.start + b.hours), next = l.filter(b => b.start > i).sort((a, b) => a.start - b.start)[0];
      if (cur) {
        const end = cur.start + cur.hours, ending = end - 1 === i;
        const st = cur.visit === 'arrived' ? 'в зале' : cur.visit === 'noshow' ? 'не пришли' : 'ждём гостей';
        return `<button type="button" class="nw busy${ending ? ' ending' : ''}${cur.visit === 'arrived' ? ' in' : cur.visit === 'noshow' ? ' ns' : ''}" style="${hallVars(x)}" data-b="${cur.id}"><b>${E(x.name)}</b><span>${E(cur.name || 'Гости')} · до ${hh(end)}:00</span><em>${ending ? 'заканчивают' : st}</em></button>`;
      }
      const soon = next && next.start === i + 1;
      // 26.11 «до закрытия» у всех десяти — шум; час пишем, только если зал свободен не до конца дня
      if (!soon) { freeNow.push(x.id); return `<button type="button" class="nw free" style="${hallVars(x)}" data-new="${x.id}" data-i="${i}" title="Записать гостя в ${E(x.name)} с ${hh(i)}:00"><b>${E(x.name)}</b><span>${next ? `свободен до ${hh(next.start)}:00` : 'свободен до закрытия'}</span><em>+ записать</em></button>`; }
      return `<button type="button" class="nw free soon" style="${hallVars(x)}" data-new="${x.id}" data-i="${i}"><b>${E(x.name)}</b><span>свободен до ${hh(next.start)}:00</span><em>в ${hh(next.start)}:00 ${E(next.name || 'бронь')}</em></button>`;
    }).join('');
    $('nowList').innerHTML = tiles;
    $('kFree').textContent = freeNow.length ? `${freeNow.length} из ${C.halls.length}` : 'все заняты';
  }

  // ---------- список дня ----------
  function drawList() {
    const l = S.day.bookings.slice().sort((a, b) => a.start - b.start || C.halls.indexOf(hall(a.hall_id)) - C.halls.indexOf(hall(b.hall_id)));
    const i = nowIdx();
    $('list').innerHTML = l.length ? l.map(b => {
      const gone = i >= b.start + b.hours, on = i >= b.start && !gone;
      const tag = b.status !== 'confirmed' ? `<em class="tg ${b.status}">${STL[b.status]}</em>` : b.visit === 'arrived' ? '<em class="tg in">в зале</em>' : b.visit === 'noshow' ? '<em class="tg ns">не пришли</em>' : on ? '<em class="tg wait">ждём</em>' : '';
      return `<button type="button" class="li ${cls(b)}${gone ? ' gone' : ''}${on ? ' on' : ''}" data-b="${b.id}">
        <span class="tm">${hh(b.start)}:00<i>до ${hh(b.start + b.hours)}:00</i></span>
        <span class="bd"><b>${E(hall(b.hall_id).name)} · ${E(b.name || 'По телефону')}</b><small>${b.guests ? `${b.guests} чел. · ` : ''}${rub(b.total)}${b.prepaid ? ` · предоплата ${rub(b.prepaid)}` : ''}${b.comment ? ` · «${E(b.comment)}»` : ''}</small></span>${tag}</button>`;
    }).join('') : `<p class="empty">На ${E(dayLabel(S.date).toLowerCase())} броней нет. Нажмите «+ Бронь», чтобы записать гостя.</p>`;
  }

  function draw() {
    const d = S.day, cols = `repeat(${C.hours}, 1fr)`, wait = d.pending.filter(q => q.status === 'request');
    const conf = d.bookings.filter(b => b.status === 'confirmed');
    $('kReq').textContent = wait.length; $('sReq').textContent = d.pending.length; $('kB').textContent = conf.length;
    $('kSum').textContent = rub(conf.filter(b => b.visit !== 'noshow').reduce((s, b) => s + b.total, 0));
    // 26.11 загрузка: занятые часы подтверждённых броней от всех часов всех залов за день
    const load = Math.round(conf.filter(b => b.visit !== 'noshow').reduce((s, b) => s + b.hours, 0) / (C.halls.length * C.hours) * 100);
    $('kLoad').textContent = `${load}%`; $('kLoadBar').style.width = `${Math.min(100, load)}%`;
    $('kReqBtn').classList.toggle('hot', wait.length > 0);
    document.title = wait.length ? `(${wait.length}) Брони: кабинет` : 'Брони: кабинет';
    $('dTitle').textContent = `${dayLabel(S.date)}${S.date === C.today || S.date === addDays(C.today, 1) ? `, ${dayShort(S.date).split(', ')[1]}` : ''}`;
    drawNow();
    $('vList').classList.toggle('on', S.view === 'list'); $('vGrid').classList.toggle('on', S.view === 'grid');
    $('list').hidden = S.view !== 'list'; $('gridBox').hidden = S.view !== 'grid';
    if (S.view === 'list') drawList();
    else {
      // 26.11 сетка: цвет по смыслу (подтверждено спокойно, в зале — зелёный, заявка — синяя, не пришли — бледно), линия «сейчас»,
      // прошедшие часы приглушены, значки: предоплата, пожелание, по телефону; идущая бронь и «заканчивают» отмечены
      const ni = nowIdx(), mins = new Date().getUTCMinutes(), nowPos = ni >= 0 && ni < C.hours ? (ni + mins / 60) / C.hours * 100 : -1;
      const nowLine = nowPos >= 0 ? `<i class="nowln" style="left:${nowPos}%"></i>` : '';
      const bk = b => { const end = b.start + b.hours, live = ni >= b.start && ni < end && b.status === 'confirmed', ending = live && end - 1 === ni;
        const st = b.status === 'request' ? 'новая заявка' : b.status === 'offered' ? 'ждём ответа гостя' : b.visit === 'noshow' ? 'не пришли' : b.visit === 'arrived' ? `в зале · ${b.guests || ''}${b.guests ? ' чел.' : ''}` : `${b.hours} ${hrsWord(b.hours)}${b.guests ? ` · ${b.guests} чел.` : ''}`;
        const ic = `${b.prepaid ? '<em class="ic pay" title="Предоплата внесена">₽</em>' : ''}${b.comment ? `<em class="ic cm" title="${E(b.comment)}">✎</em>` : ''}${b.source === 'phone' ? '<em class="ic ph" title="Бронь по телефону">тел</em>' : ''}`;
        return `<button type="button" class="bk ${cls(b)}${b.visit === 'arrived' ? ' in' : b.visit === 'noshow' ? ' ns' : ''}${live ? ' live' : ''}${ending ? ' ending' : ''}${ni >= end ? ' gone' : ''}" data-b="${b.id}" style="left:${b.start / C.hours * 100}%;width:${b.hours / C.hours * 100}%" title="${E(`${b.name || 'По телефону'} · ${span(b.start, b.hours)}${b.comment ? ' · «' + b.comment + '»' : ''}`)}"><span class="bkn">${E(b.name || 'По телефону')}</span><small>${st}${ending ? ' · заканчивают' : ''}</small>${ic ? `<span class="ics">${ic}</span>` : ''}</button>`; };
      $('grid').innerHTML = `<div class="hrs"><span></span><div class="hh" style="grid-template-columns:${cols}">${Array.from({ length: C.hours }, (_, i) => `<span class="${i === ni ? 'cur' : ''}${C.from + i >= 24 ? ' nt' : ''}">${hh(i)}</span>`).join('')}${nowPos >= 0 ? `<b class="nowt" style="left:${nowPos}%">${hh(ni)}:${String(mins).padStart(2, '0')}</b>` : ''}</div></div>` +
        C.halls.map(x => `<div class="gr"><div class="n" style="${hallVars(x)}"><span class="nth" aria-hidden="true"></span><span class="nt2">${E(x.name)}<i>${rub(x.price)}/ч</i></span></div><div class="cells" style="grid-template-columns:${cols}">
          ${Array.from({ length: C.hours }, (_, i) => `<div class="cell${i < d.past - 1 ? ' past' : ''}${C.from + i >= 24 ? ' nt' : ''}" data-h="${x.id}" data-i="${i}"></div>`).join('')}
          ${d.bookings.filter(b => b.hall_id === x.id).map(bk).join('')}${nowLine}
        </div></div>`).join('');
    }
    // новые заявки: звук, уведомление, подсветка
    const fresh = S.seen ? d.pending.filter(q => !S.seen.has(q.id) && q.status === 'request').map(q => q.id) : [];
    S.seen = new Set([...(S.seen || []), ...d.pending.map(q => q.id)]);
    if (fresh.length) alertNew(d.pending.filter(q => fresh.includes(q.id)));
    const byDay = {}; d.pending.slice().sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start).forEach(q => (byDay[q.date] = byDay[q.date] || []).push(q));
    $('reqs').innerHTML = d.pending.length ? Object.entries(byDay).map(([date, list]) => `<h3 class="rday">${E(dayLabel(date))}<span>${list.length}</span></h3>` + list.map(q => `<div class="req ${q.status}${fresh.includes(q.id) ? ' in' : ''}">
      <div class="t">${q.status === 'offered' ? 'предложили другое время, ждём гостя' : 'заявка с сайта'} · ${new Date(q.created_at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}</div><b>${E(hall(q.hall_id).name)} · ${span(q.start, q.hours)}</b>
      <p>${E(q.name)} · гостей: ${q.guests} · ${rub(q.total)}<br><a class="tel" href="tel:${E(q.phone)}">${E(fmtTel(q.phone))}</a>${q.comment ? `<br><span class="cm">«${E(q.comment)}»</span>` : ''}</p>
      <div class="a2">${q.status === 'request' ? `<button type="button" class="yes" data-do="confirm" data-id="${q.id}">Подтвердить</button>` : ''}<div class="lk"><button type="button" data-b="${q.id}">Подробнее</button><button type="button" data-form="offer" data-id="${q.id}">Другое время</button><button type="button" class="dang" data-do="reject" data-id="${q.id}">Отклонить</button></div></div></div>`).join('')).join('')
      : '<p class="empty">Новых заявок нет.</p>';
    drawDays();
  }

  // ---------- звук и уведомление о новой заявке ----------
  let actx;
  function beep() {
    try { actx = actx || new AudioContext(); if (actx.state === 'suspended') actx.resume();
      [0, 0.18].forEach((t, k) => { const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.value = k ? 1175 : 880;
        g.gain.setValueAtTime(0.0001, actx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.25, actx.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + t + 0.3);
        o.connect(g).connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.32); }); } catch {}
  }
  function alertNew(list) {
    const q = list[0], text = `${hall(q.hall_id).name}, ${dayShort(q.date)}, ${span(q.start, q.hours)} · ${q.name}, гостей: ${q.guests}`;
    toast(list.length > 1 ? `Новых заявок: ${list.length}` : 'Новая заявка', text);
    if (S.sound) beep();
    try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification('Новая заявка на бронь', { body: text, icon: '../icon-192.png', tag: 'req' + q.id }); } catch {}
  }
  // 20.11 приложение: заявки уведомлением на телефон администратора, кнопка установки на экран
  async function drawPush() {
    // 26.11 в «Настройках»: переключатель «Уведомления о заявках» и кнопка «Установить»
    const P = window.CHP_PWA, b = $('pushBtn'), a = $('appBtn'), row = $('pushRow'), hint = $('pushHint'); if (!b) return;
    if (!P) { row.hidden = true; $('appRow').hidden = true; return; }
    a.hidden = !P.canInstall(); $('appRow').hidden = !P.canInstall();
    if (P.needsInstallForPush()) { row.hidden = false; b.setAttribute('aria-checked', 'false'); hint.textContent = 'На iPhone сначала установите кабинет на экран «Домой» (строка ниже)'; return; }
    const st = await P.pushState().catch(() => 'unsupported');
    row.hidden = st === 'unsupported'; b.setAttribute('aria-checked', String(st === 'on'));
    hint.textContent = st === 'denied' ? 'Уведомления запрещены в настройках браузера: разрешите их для этого сайта' : st === 'on' ? 'Включены: новые заявки приходят на это устройство' : 'Новые заявки придут уведомлением, подтвердить можно прямо из него';
  }
  if (window.CHP_PWA) window.CHP_PWA.onChange(drawPush);
  function drawSound() { drawPush(); $('snd').setAttribute('aria-checked', String(!!S.sound)); }

  function drawCb(list) {
    const open = list.filter(c => !c.done_at);
    $('sCb').textContent = open.length;
    $('cbs').innerHTML = list.length ? list.map(c => `<div class="req${c.done_at ? ' ok' : ''}"><div class="t">${new Date(c.created_at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
      <b>${E(c.name)}</b><p><a class="tel" href="tel:${E(c.phone)}">${E(fmtTel(c.phone))}</a>${c.comment ? `<br>«${E(c.comment)}»` : ''}</p>
      ${c.done_at ? `<div class="st">Перезвонили · ${E(c.done_by)}</div>` : `<div class="a"><button type="button" class="yes" data-cb="${c.id}">Перезвонили</button></div>`}</div>`).join('')
      : '<p class="empty">Просьб перезвонить нет.</p>';
  }
  // 25.11 лист ожидания: кто ждёт занятое время; освободилось и гостю не сообщить — звонить
  function drawWl(list) {
    $('sWl').textContent = list.length;
    $('wls').innerHTML = list.length ? list.map(w => `<div class="req${w.free && !w.reached ? '' : ' ok'}"><div class="t">${E(w.hall)} · ${E(w.when)}</div>
      <b>${E(w.name)}</b><p><a class="tel" href="tel:${E(w.phone)}">${E(fmtTel(w.phone))}</a></p>
      <p class="wlst">${w.free ? (w.reached ? 'Время освободилось, гостю сообщили' : '<b class="wlcall">Время освободилось. Уведомления у гостя не включены: позвоните</b>') : w.status === 'notified' ? 'Сообщили, но время снова заняли' : 'Ждёт. Если время освободится, сообщим сами'}${w.reached || w.free ? '' : '<br><span class="wlno">Уведомления не включены: если освободится, нужно будет позвонить</span>'}</p></div>`).join('')
      : '<p class="empty">Никто не ждёт. Гости встают в лист, нажав на занятый час на сайте.</p>';
  }
  // 17.11 отзывы гостей: новые сверху, «Опубликовать» / «Скрыть» / «Ответить»
  let RVS = [];
  function drawRv(list) {
    RVS = list; const fresh = list.filter(r => r.status === 'new');
    $('sRv').textContent = fresh.length;
    const st = r => r.status === 'published' ? `<div class="st">На сайте · ${E(r.done_by)}</div>` : r.status === 'hidden' ? `<div class="st">Скрыт · ${E(r.done_by)}</div>` : '';
    $('rvs').innerHTML = list.length ? list.slice(0, 30).map(r => `<div class="req rvq${r.status === 'new' ? '' : ' ok'}"><div class="t">${new Date(r.created_at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${r.hall_name ? ' · ' + E(r.hall_name) : ''}</div>
      <b>${E(r.name)} <span class="rvst">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></b><p>«${E(r.text)}»</p>${r.reply ? `<p class="rvrep">Ответ: ${E(r.reply)}</p>` : ''}
      ${st(r)}<div class="a">${r.status !== 'published' ? `<button type="button" class="yes" data-rvp="${r.id}">Опубликовать</button>` : ''}${r.status !== 'hidden' ? `<button type="button" class="no" data-rvh="${r.id}">Скрыть</button>` : ''}<button type="button" class="no" data-rvr="${r.id}">${r.reply ? 'Изменить ответ' : 'Ответить'}</button></div></div>`).join('')
      : '<p class="empty">Отзывов пока нет. Гости оставляют их на сайте, сначала они попадают сюда.</p>';
  }
  async function load(force) {
    api('/callbacks').then(drawCb).catch(() => {});
    api('/waitlist').then(drawWl).catch(() => {});
    api('/reviews').then(drawRv).catch(() => {});
    const d = await api(`/day?date=${S.date}`), key = JSON.stringify(d);
    S.day = d;
    if (force || key !== S.last) { S.last = key; draw(); }
  }
  const go = date => { S.date = date; return load(true).catch(onErr); };
  function onErr(e) { if (e instanceof Unauth) return showLogin(); toast('Не получилось', e.message, 'alt'); }
  let tt;
  function toast(t, s, kind) {
    $('tT').textContent = t; $('tS').textContent = s || ''; $('tIc').textContent = kind === 'alt' ? '!' : '✓';
    const el = $('toast'); el.className = 'toast show ' + (kind || 'ok'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), 3800);
  }
  const openDlg = html => { $('dlgBody').innerHTML = html; if (!$('dlg').open) $('dlg').showModal(); $('dlgBody').scrollTop = 0; };
  const closeDlg = () => { if ($('dlg').open) $('dlg').close(); S.cur = null; };

  // ---------- новая бронь: полная форма ----------
  const opt = (v, t, on) => `<option value="${E(v)}"${on ? ' selected' : ''}>${E(t)}</option>`;
  function bookForm(pre = {}) {
    const st = pre.start ?? (nowIdx() >= 0 ? Math.max(nowIdx(), 18 - C.from) : 18 - C.from);
    const h = pre.hall_id || ((!pre.date || pre.date === S.date) && C.halls.find(x => isFree(x.id, st)) || C.halls[0]).id;   // первый свободный зал на это время
    openDlg(`<h3>Новая бронь</h3>
      <div class="two"><label class="fld"><i>Зал</i><select id="fH">${C.halls.map(x => opt(x.id, `${x.name} · до ${x.cap} чел.`, x.id === h)).join('')}</select></label>
      <label class="fld sm2"><i>Дата</i><input id="fD" type="date" value="${E(pre.date || S.date)}"></label></div>
      <div class="two"><label class="fld"><i>Начало</i><select id="fS">${Array.from({ length: C.hours }, (_, i) => opt(i, `${hh(i)}:00`, i === st)).join('')}</select></label>
      <label class="fld"><i>Часов</i><select id="fN"></select></label></div>
      <label class="fld"><i>Телефон</i><input id="fT" type="tel" inputmode="tel" autocomplete="off" placeholder="+7"></label>
      <p class="ghint" id="fG" hidden></p>
      <div class="two"><label class="fld"><i>Имя</i><input id="fNm" maxlength="60" autocomplete="off"></label><label class="fld sm"><i>Гостей</i><input id="fGs" type="number" min="0" max="60" inputmode="numeric"></label></div>
      <label class="fld"><i>Пожелания (повод, торт, украшения)</i><input id="fC" maxlength="300"></label>
      <label class="fld"><i>Предоплата, ₽</i><input id="fP" type="number" min="0" inputmode="numeric" placeholder="0"></label>
      <p class="fsum" id="fSum"></p><p class="err" id="fErr" role="alert"></p>
      <div class="row"><button type="button" class="btn" data-book>Записать</button><button type="button" class="btn g" data-close>Отмена</button></div>`);
    fillHours(pre.hours || 2); calc();
    setTimeout(() => $('fT').focus(), 50);
  }
  function fillHours(want) {
    const st = +$('fS').value, max = C.hours - st, same = $('fD').value === S.date, h = +$('fH').value;
    let free = max; if (same) { free = 0; while (free < max && isFree(h, st + free)) free++; }
    $('fN').innerHTML = Array.from({ length: max }, (_, i) => opt(i + 1, `${i + 1} ${hrsWord(i + 1)}${same && i + 1 > free ? ' (занято)' : ''}`, i + 1 === Math.min(want, max))).join('');
  }
  function calc() {
    const x = hall(+$('fH').value), n = +$('fN').value, st = +$('fS').value, g = +$('fGs').value || 0;
    try { const sum = globalThis.Pricing.total(x, $('fD').value, st, n, g || 1, C);
      $('fSum').innerHTML = `${E(span(st, n))} · <b>${rub(sum)}</b>${g > x.cap ? ` <span class="warn">больше ${x.cap} чел.: +${rub(x.extra || 0)} за гостя в час</span>` : ''}`; } catch { $('fSum').textContent = ''; }
  }
  let gTimer;
  function guestHint(input, out, nameInput) {
    const n = digits(input.value); clearTimeout(gTimer);
    if (n.length !== 10) { out.hidden = true; return; }
    gTimer = setTimeout(async () => {
      try { const g = await api(`/guest?phone=${encodeURIComponent(n)}`);
        if (!g.phone || (!g.visits && !g.noshow && !g.upcoming)) { out.hidden = false; out.className = 'ghint'; out.textContent = 'Новый гость: раньше не бронировал'; return; }
        if (nameInput && !nameInput.value && g.name) nameInput.value = g.name;
        out.hidden = false; out.className = 'ghint' + (g.noshow ? ' bad' : ' good');
        out.innerHTML = `${E(g.name || 'Гость')}: был${g.visits ? ` ${g.visits} ${timesWord(g.visits)} на ${rub(g.sum)}` : ' 0 раз'}${g.last ? `, последний раз ${E(dayShort(g.last))}` : ''}${g.noshow ? `<br><b>Не пришёл ${g.noshow} ${timesWord(g.noshow)}</b>: можно попросить предоплату` : ''}${g.upcoming ? `<br>Есть ещё брони впереди: ${g.upcoming}` : ''}`;
      } catch { out.hidden = true; }
    }, 250);
  }
  async function saveBook() {
    $('fErr').textContent = '';
    const body = { hall_id: +$('fH').value, date: $('fD').value, start: +$('fS').value, hours: +$('fN').value, name: $('fNm').value, phone: $('fT').value,
      guests: $('fGs').value === '' ? '' : +$('fGs').value, comment: $('fC').value, prepaid: $('fP').value === '' ? 0 : +$('fP').value };
    try { const b = await api('/bookings', body); closeDlg(); if (body.date !== S.date) await go(body.date); else await load(true); loadCounts().catch(() => {});
      toast('Записали', `${hall(b.hall_id).name}, ${dayShort(b.date)}, ${span(b.start, b.hours)}`); }
    catch (e) { if (e instanceof Unauth) return showLogin(); $('fErr').textContent = e.message; }
  }

  // ---------- карточка брони ----------
  function guestLine(g) {
    if (!g) return '';
    const up = g.upcoming ? `${g.visits || g.noshow ? '<br>' : ''}Ещё броней впереди: ${g.upcoming}` : '';
    if (!g.visits && !g.noshow) return `<p class="ghint">${g.upcoming ? up : 'Новый гость: раньше не бронировал'}</p>`;
    return `<p class="ghint ${g.noshow ? 'bad' : 'good'}">Был ${g.visits} ${timesWord(g.visits)} на ${rub(g.sum)}${g.last ? `, последний раз ${E(dayShort(g.last))}` : ''}${g.noshow ? `<br><b>Не пришёл ${g.noshow} ${timesWord(g.noshow)}</b>` : ''}${up}</p>`;
  }
  // «БРОНЬ ЗАЛОВ» в шапке написан капслоком; в сообщении гостю — обычными буквами
  const venueName = () => C.name === C.name.toUpperCase() ? C.name.charAt(0) + C.name.slice(1).toLowerCase() : C.name;
  function msgText(b) {
    const hi = b.name ? `Здравствуйте, ${b.name}!` : 'Здравствуйте!', when = `${dayLong(b.date)}, ${span(b.start, b.hours)}`;
    const link = new URL(`../?b=${b.token}`, location.href).href;
    // 25.11 если ждём предоплату — ссылка на оплату по СБП в сообщении (для гостей, записанных по телефону)
    const pay = C.sbp && b.prepay_ask > (b.prepaid || 0) ? ` Чтобы закрепить бронь, внесите предоплату ${b.prepay_ask} ₽ по СБП: ${C.sbp.url} (сумму введите сами). Статус брони: ${link}` : '';
    if (b.status === 'confirmed') return `${hi} Ваша бронь в «${venueName()}» подтверждена: зал «${b.hall}», ${when}${b.guests ? `, гостей: ${b.guests}` : ''}. Адрес: ${C.address}.${pay || ' Ждём вас!'} Если планы изменятся, позвоните: ${C.phone}`;
    if (b.status === 'offered') return `${hi} Это «${venueName()}». На выбранное время зал занят, можем предложить: зал «${b.hall}», ${when}. Подтвердите по ссылке ${link} или ответьте на это сообщение.`;
    return `${hi} Это «${venueName()}», по вашей заявке: зал «${b.hall}», ${when}.${pay}`;
  }
  // 25.11 предоплата по СБП: попросить → гость платит по QR и жмёт «Оплата отправлена» → проверить в банке → «Деньги пришли»
  function prepayBox(b, active) {
    if (!C.sbp || !active) return '';
    const ask = b.prepay_ask || 0, paid = b.prepaid || 0, r = b.reach || {};
    const via = r.tg && r.push ? 'в Telegram и уведомлением' : r.tg ? 'в Telegram' : r.push ? 'уведомлением на телефон' : '';
    // 25.11 у гостя нет ни Telegram, ни уведомлений: сам он узнает, только если откроет сайт — просим написать ему
    const reachLine = via ? `<span>Запрос ушёл гостю ${via} и виден на сайте в его брони.</span>`
      : `<span class="ppwarn">Гость не подключил ни Telegram, ни уведомления: сам он узнает, только если откроет сайт. Отправьте ему ссылку на оплату ниже, в «Написать гостю» (WhatsApp или SMS), она уже в тексте.</span>`;
    if (ask && paid >= ask) return `<p class="ppok">Предоплата ${rub(paid)} получена</p>`;
    if (ask) return `<div class="ppbox"><b>Ждём предоплату ${rub(ask)} по СБП</b>${b.prepay_claim ? '' : reachLine}
      <span>${b.prepay_claim ? `Гость сообщил об оплате ${new Date(b.prepay_claim).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Проверьте поступление в приложении ${E(C.sbp.bank || 'банка')}${C.sbp.bank ? 'а' : ''}.` : 'Гость ещё не сообщил об оплате. Деньги придут на счёт, сайт их сам не видит.'}</span>
      <div class="mb"><button type="button" class="ppgot" data-pp="got">Деньги пришли</button><button type="button" data-pp="cancel">Отменить запрос</button></div></div>`;
    if (paid) return '';
    const fix = C.sbp.prepay || 1500;   // 27.11 сумма всегда одна, задаётся в настройках заведения
    return `<div class="ppbox"><i>Предоплата по СБП</i><div class="pprow"><b>${rub(fix)}</b><button type="button" data-pp="ask">Попросить предоплату ${rub(fix)}</button></div>
      <span>${via ? `Гостю придёт кнопка «Оплатить по СБП» ${via} и на сайте в его брони.` : 'У гостя нет ни Telegram, ни уведомлений: после запроса отправьте ему ссылку сообщением (WhatsApp или SMS), она подставится в текст.'}</span></div>`;
  }
  async function details(id) {
    let b; try { b = await api(`/bookings/${id}`); } catch (e) { return onErr(e); }
    S.cur = b; const i = idxFor(b.date), started = i >= b.start, conf = b.status === 'confirmed', active = ['request', 'offered', 'confirmed'].includes(b.status);
    const tel = digits(b.phone);
    openDlg(`<div class="dh"><h3>${E(b.hall)}</h3><span class="tg ${conf && b.visit ? (b.visit === 'arrived' ? 'in' : 'ns') : b.status}">${conf && b.visit === 'arrived' ? 'в зале' : conf && b.visit === 'noshow' ? 'не пришли' : STL[b.status]}</span></div>
      <p class="big">${E(dayShort(b.date))}, ${span(b.start, b.hours)}<br><small>${b.hours} ${hrsWord(b.hours)} · ${rub(b.total)}${b.prepaid ? ` · предоплата ${rub(b.prepaid)}, к оплате ${rub(Math.max(0, b.total - b.prepaid))}` : ''}</small></p>
      <p>${E(b.name || 'Без имени')}${b.guests ? ` · гостей: ${b.guests}` : ''} · ${b.source === 'site' ? 'с сайта' : 'по телефону'}<br>${tel.length === 10 ? `<a class="tel" href="tel:+7${tel}">${E(fmtTel(b.phone))}</a>` : 'Телефон не указан'}${b.comment ? `<br>«${E(b.comment)}»` : ''}</p>
      ${b.rating ? `<p class="vrate${b.rating <= 3 ? ' bad' : ''}">Оценка гостя после визита: <b>${'★'.repeat(b.rating)}${'☆'.repeat(5 - b.rating)}</b>${b.feedback ? `<br>«${E(b.feedback)}»` : ''}</p>` : ''}
      ${guestLine(b.guest)}
      ${prepayBox(b, active)}
      ${conf ? `<div class="seg"><button type="button" class="${b.visit === 'arrived' ? 'on ok' : ''}" data-visit="${b.visit === 'arrived' ? '' : 'arrived'}" ${b.start > i + 1 && i !== 99 ? 'disabled' : ''}>Пришли</button><button type="button" class="${b.visit === 'noshow' ? 'on bad' : ''}" data-visit="${b.visit === 'noshow' ? '' : 'noshow'}" ${!started ? 'disabled' : ''}>Не пришли</button></div>
        <div class="seg"><button type="button" data-ext="-1">−1 час</button><button type="button" data-ext="1">Продлить на час</button></div>` : ''}
      <div class="row wrap">${b.status === 'request' || b.status === 'offered' ? `<button type="button" class="btn" data-do="confirm" data-id="${b.id}">Подтвердить</button><button type="button" class="btn g" data-form="offer" data-id="${b.id}">Другое время</button>` : ''}
        ${conf ? `<button type="button" class="btn g" data-form="move" data-id="${b.id}">Перенести</button>` : ''}${active ? `<button type="button" class="btn g" data-edit>Изменить данные</button>` : ''}</div>
      ${tel.length === 10 && active ? `<div class="msg"><i>Написать гостю</i><textarea id="mText" rows="4">${E(msgText(b))}</textarea>
        <div class="mb"><button type="button" data-send="wa">WhatsApp</button><button type="button" data-send="tg">Telegram</button><button type="button" data-send="sms">SMS</button><button type="button" data-send="copy">Копировать</button></div></div>` : ''}
      ${b.source === 'site' ? `<details class="hist"><summary>Ссылка для гостя со статусом брони</summary><input class="copy" readonly value="${E(new URL(`../?b=${b.token}`, location.href).href)}"></details>` : ''}
      ${tel.length === 10 ? `<button type="button" class="forget" data-forget="${E(b.phone)}">Гость просит удалить свои данные</button>` : ''}
      <details class="hist"><summary>История (${b.events.length})</summary>${b.events.map(ev => `<div><span>${new Date(ev.at).toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span> ${E(ev.who)}: ${E(ev.action)}${ev.detail ? ` <small>(${E(ev.detail)})</small>` : ''}</div>`).join('')}</details>
      <div class="row">${b.status === 'request' || b.status === 'offered' ? `<button type="button" class="btn g dang" data-do="reject" data-id="${b.id}">Отклонить</button>` : conf ? `<button type="button" class="btn g dang" data-do="cancel" data-id="${b.id}">Отменить бронь</button>` : ''}<button type="button" class="btn g" data-close>Закрыть</button></div>`);
  }
  function editForm(b) {
    openDlg(`<h3>Изменить данные</h3><p>${E(b.hall)}, ${E(dayShort(b.date))}, ${span(b.start, b.hours)}</p>
      <label class="fld"><i>Телефон</i><input id="eT" type="tel" inputmode="tel" value="${E(fmtTel(b.phone))}"></label><p class="ghint" id="eG" hidden></p>
      <div class="two"><label class="fld"><i>Имя</i><input id="eN" maxlength="60" value="${E(b.name)}"></label><label class="fld sm"><i>Гостей</i><input id="eGs" type="number" min="0" max="60" inputmode="numeric" value="${b.guests || ''}"></label></div>
      <label class="fld"><i>Пожелания</i><input id="eC" maxlength="300" value="${E(b.comment)}"></label>
      <label class="fld"><i>Предоплата, ₽</i><input id="eP" type="number" min="0" inputmode="numeric" value="${b.prepaid || ''}" placeholder="0"></label>
      <p class="err" id="eErr" role="alert"></p>
      <div class="row"><button type="button" class="btn" data-esave="${b.id}">Сохранить</button><button type="button" class="btn g" data-back="${b.id}">Назад</button></div>`);
  }
  function moveForm(b, action) {
    openDlg(`<h3>${action === 'offer' ? 'Предложить другое время' : 'Перенести бронь'}</h3><p>${E(b.name || 'Без имени')}, сейчас: ${E(hall(b.hall_id).name)}, ${E(dayShort(b.date))}, ${span(b.start, b.hours)}</p>
      <label class="fld"><i>Зал</i><select id="mH">${C.halls.map(x => opt(x.id, x.name, x.id === b.hall_id)).join('')}</select></label>
      <label class="fld"><i>Дата</i><input id="mD" type="date" value="${E(b.date)}"></label>
      <div class="two"><label class="fld"><i>Начало</i><select id="mS">${Array.from({ length: C.hours }, (_, i) => opt(i, `${hh(i)}:00`, i === b.start)).join('')}</select></label>
      <label class="fld"><i>Часов</i><select id="mN">${Array.from({ length: 10 }, (_, i) => opt(i + 1, i + 1, i + 1 === b.hours)).join('')}</select></label></div>
      <p class="err" id="mErr" role="alert"></p>
      <div class="row"><button type="button" class="btn" data-save="${action}" data-id="${b.id}">${action === 'offer' ? 'Предложить гостю' : 'Перенести'}</button><button type="button" class="btn g" data-back="${b.id}">Назад</button></div>`);
  }
  async function act(id, action, body = {}) { await api(`/bookings/${id}/${action}`, body); await load(true); loadCounts().catch(() => {}); }
  async function quick(path, body, msg) {
    try { await api(path, body); await load(true); if (S.cur) await details(S.cur.id); if (msg) toast(msg); }
    catch (e) { onErr(e); }
  }

  // ---------- поиск ----------
  let qTimer;
  function searchInput() {
    const q = $('q').value.trim(); clearTimeout(qTimer);
    if (q.length < 2) { $('qres').hidden = true; return; }
    qTimer = setTimeout(async () => {
      try { const l = await api(`/search?q=${encodeURIComponent(q)}`);
        $('qres').hidden = false;
        $('qres').innerHTML = l.length ? l.map(b => `<button type="button" data-found="${b.id}" data-date="${b.date}"><b>${E(b.name || 'Без имени')} · ${E(fmtTel(b.phone))}</b><span>${E(dayShort(b.date))}, ${span(b.start, b.hours)} · ${E(b.hall)} · ${b.visit === 'noshow' ? 'не пришли' : STL[b.status]}</span></button>`).join('') : '<p class="empty">Ничего не нашли</p>';
      } catch (e) { onErr(e); }
    }, 300);
  }

  // ---------- отчёт за месяц ----------
  async function reportDlg(month) {
    const a = month + '-01', next = addDays(month + '-28', 5).slice(0, 7) + '-01', z = addDays(next, -1);
    try { const r = await api(`/report?from=${a}&to=${z}`), m = asDate(a);
      const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
      openDlg(`<div class="dh"><button type="button" class="nav" data-rep="${addDays(a, -1).slice(0, 7)}">‹</button><h3>${MONN[m.getUTCMonth()]} ${m.getUTCFullYear()}</h3><button type="button" class="nav" data-rep="${next.slice(0, 7)}">›</button></div>
        <div class="kpi rep"><div><i>Сумма броней</i><b>${rub(r.sum)}</b></div><div><i>Броней</i><b>${r.count}</b></div><div><i>Часов</i><b>${r.hours}</b></div></div>
        <dl class="srows">${row('Предоплаты получено', rub(r.prepaid))}${row('С сайта / по телефону', `${r.site} / ${r.phone}`)}${row('Заявок с сайта всего', r.requests)}${row('Отклонено заявок', r.rejected)}${row('Отменено', r.cancelled)}${row('Не пришли', `${r.noshow}${r.noshowSum ? ` (на ${rub(r.noshowSum)})` : ''}`)}</dl>
        <h3 class="sh3">По залам</h3><div class="rh">${r.halls.map(x => `<div><span>${E(x.name)}</span><b>${rub(x.sum)}</b><i style="--w:${Math.min(100, x.load)}%"></i><small>${x.count} бр. · ${x.hours} ч · ${x.load}%</small></div>`).join('')}</div>
        <p class="note">Сумма по тарифу залов, без бара и кухни. Неявки не считаются. Загрузка — доля занятых часов от всех часов работы.</p>
        <button type="button" class="btn g wide" data-close>Закрыть</button>`);
    } catch (e) { onErr(e); }
  }

  // ---------- 26.11 экран директора ----------
  // Период: неделя / месяц / квартал со стрелками; сравнение с таким же периодом перед ним. Подсказки при наведении — общая .ctip.
  const DIR = { kind: store.get('dirKind', 'month'), anchor: null, tab: store.get('dirTab', 'money') };
  // вкладка «Сайт»: посещаемость по дням, путь гостя, действия на сайте, интерес к залам — за тот же период, со сравнением
  function siteTab(r) {
    const s = r.site; if (!s) return '<p class="dnote">Сайт пока не собирает статистику.</p>';
    const T = s.totals, P = s.prevTotals, n = k => T[k] || 0, pn = k => P[k] || 0;
    const views = n('view'), mx = Math.max(1, ...s.views.map(v => v.n)), avg = s.views.length ? views / s.views.length : 0;
    const sent = n('book:sent'), conv = views ? Math.round(sent / views * 1000) / 10 : 0, pconv = pn('view') ? Math.round(pn('book:sent') / pn('view') * 1000) / 10 : 0;
    const acts = [['Нажали «Позвонить»', 'click:tel'], ['Заказали звонок', 'callback'], ['Встали в лист ожидания', 'wait:sent'], ['Перешли во ВКонтакте', 'click:vk'], ['Перешли в MAX', 'click:max'], ['Перешли в Instagram', 'click:ig'], ['Открыли карту или маршрут', 'click:map'], ['Оставили отзыв', 'review'], ['Отменили бронь сами', 'book:cancel']].filter(([, k]) => n(k) || pn(k));
    const am = Math.max(1, ...acts.map(([, k]) => n(k)));
    const hs = s.halls.slice().sort((a, b) => b.n - a.n), hm = Math.max(1, ...hs.map(h => h.n));
    const fsteps = [['Зашли на сайт', views], ['Начали бронь', n('book:open')], ['Отправили заявку', sent], ['Пришли (подтверждено)', r.funnel ? r.funnel.confirmed : 0]];
    const tips = [];
    if (views && n('book:open') / views < .15) tips.push('<b>Мало кто начинает бронь:</b> меньше 15% зашедших открывают выбор времени. Стоит проверить первый экран и рекламу: приходят ли те, кому нужен зал.');
    if (n('book:open') && sent / n('book:open') < .3) tips.push('<b>Бросают на форме:</b> из начавших бронь заявку отправляют меньше трети. Возможно, не находят свободное время — поможет лист ожидания и «Перезвоните мне».');
    if (n('click:tel') > sent) tips.push('<b>Гости чаще звонят, чем оставляют заявку.</b> Важно быстро брать трубку — особенно вечером и в выходные.');
    if (hs[0] && hs[0].n) tips.push(`<b>Больше всего смотрят:</b> ${hs.slice(0, 3).filter(h => h.n).map(h => E(h.name)).join(', ')}.`);
    return `<div class="dhero">
        <div class="dm big"><i>Посещения сайта</i><b>${views.toLocaleString('ru')}</b>${delta(views, pn('view'))}<small>было ${pn('view').toLocaleString('ru')}</small></div>
        <div class="dm"><i>Начали бронь</i><b>${n('book:open')}</b>${delta(n('book:open'), pn('book:open'))}<small>было ${pn('book:open')}</small></div>
        <div class="dm"><i>Отправили заявку</i><b>${sent}</b>${delta(sent, pn('book:sent'))}<small>было ${pn('book:sent')}</small></div>
        <div class="dm"><i>Конверсия в заявку</i><b>${dec(conv)}%</b>${delta(conv, pconv, 'pp')}<small>было ${dec(pconv)}%</small></div>
        <div class="dm"><i>Звонки с сайта</i><b>${n('click:tel') + n('callback')}</b>${delta(n('click:tel') + n('callback'), pn('click:tel') + pn('callback'))}<small>«Позвонить» и «Перезвоните»</small></div>
      </div>
      ${tips.length ? `<div class="dtips"><p class="dh3">Что видно по цифрам</p><ul>${tips.map(t => `<li>${t}</li>`).join('')}</ul></div>` : ''}
      <div class="dcard"><div class="dch"><p class="dh3">Посещения по дням</p><span>в среднем ${Math.round(avg)} в день · пунктир — среднее</span></div>
        <div class="dbars site" style="--n:${s.views.length}">${s.views.map(v => { const wd = asDate(v.day).getUTCDay();
          return `<div class="db${wd === 5 || wd === 6 || wd === 0 ? ' we' : ''}${v.day === C.today ? ' td' : ''}${v.day > C.today ? ' fu' : ''}" data-tip="${E(`${dayShort(v.day)}: ${v.n} посещений`)}"><i style="height:${v.n / mx * 100}%"></i><span>${s.views.length <= 31 ? asDate(v.day).getUTCDate() : ''}</span></div>`; }).join('')}
          <b class="davg" style="bottom:calc(22px + (100% - 22px) * ${(avg / mx).toFixed(4)})"></b></div>
        <p class="dleg"><em class="l1 b">будни</em><em class="l2 b">пятница и выходные</em></p></div>
      <div class="dgrid3">
        <div class="dcard"><p class="dh3">Путь гостя</p><div class="dfun steps">${fsteps.map(([t, v], i) => `<div><span>${t}</span><b>${v.toLocaleString('ru')}${i ? `<small> · ${fsteps[i - 1][1] ? Math.round(v / fsteps[i - 1][1] * 100) : 0}%</small>` : ''}</b><i style="width:${Math.max(2, v / Math.max(1, views) * 100)}%"></i></div>`).join('')}</div>
          <p class="dnote">Проценты — сколько дошло со шага выше. Из всех зашедших бронь получают ${views && r.funnel ? dec(Math.round(r.funnel.confirmed / views * 1000) / 10) : 0}%.</p></div>
        <div class="dcard"><p class="dh3">Что делают на сайте</p>${acts.length ? `<div class="dfun">${acts.map(([t, k]) => `<div data-tip="${E(`${t}: ${n(k)}, было ${pn(k)}`)}"><span>${t}</span><b>${n(k)}</b><i style="width:${Math.max(2, n(k) / am * 100)}%"></i></div>`).join('')}</div>` : '<p class="dnote">Пока нет действий за период.</p>'}</div>
        <div class="dcard"><p class="dh3">Какие залы смотрят</p><div class="dfun">${hs.map(h => `<div><span>${E(h.name)}</span><b>${h.n}</b><i class="r" style="width:${Math.max(2, h.n / hm * 100)}%"></i></div>`).join('')}</div>
          <p class="dnote">Сколько раз открывали окно зала с фото и ценами.</p></div>
      </div>
      <p class="dfoot">Посещения — открытия главной страницы. Сравнение — с таким же по длине периодом перед выбранным.</p>`;
  }
  const dec = n => String(n).replace('.', ',');
  const pct = (a, b) => b ? Math.round((a - b) / b * 100) : (a ? 100 : 0);
  const delta = (a, b, unit = '%') => { if (!b && !a) return '<span class="dl z">—</span>'; const p = unit === 'pp' ? Math.round((a - b) * 10) / 10 : pct(a, b);
    return `<span class="dl ${p > 0 ? 'up' : p < 0 ? 'dn' : 'z'}">${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${dec(Math.abs(p))}${unit === 'pp' ? ' п.п.' : '%'}</span>`; };
  function dirRange() {
    const a = DIR.anchor || C.today, d = asDate(a);
    if (DIR.kind === 'week') { const wd = (d.getUTCDay() + 6) % 7, s = addDays(a, -wd); return [s, addDays(s, 6), `${dayShort(s)} — ${dayShort(addDays(s, 6))}`]; }
    if (DIR.kind === 'quarter') { const q = Math.floor(d.getUTCMonth() / 3), y = d.getUTCFullYear(), s = `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`, e = addDays(new Date(Date.UTC(y, q * 3 + 3, 1)).toISOString().slice(0, 10), -1); return [s, e, `${q + 1} квартал ${y}`]; }
    const s = a.slice(0, 8) + '01', e = addDays(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10), -1); return [s, e, `${MONN[d.getUTCMonth()]} ${d.getUTCFullYear()}`];
  }
  function dirShift(k) { const [s, e] = dirRange(); DIR.anchor = k < 0 ? addDays(s, -1) : addDays(e, 1); dirOpen(); }
  async function dirOpen() {
    const [from, to, label] = dirRange(), el = $('dir'); if (el.hidden) ovTop(el); el.hidden = false; document.body.classList.add('diron');
    if (!el.innerHTML) el.innerHTML = '<p class="dload">Считаем…</p>';
    let r; try { r = await api(`/director?from=${from}&to=${to}`); } catch (e) { return onErr(e); }
    const c = r.cur, p = r.prev, WDN = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'], WDL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
    const future = to >= C.today ? `<span class="dfut">${from > C.today ? 'период ещё впереди: суммы по уже сделанным броням' : 'включая брони на оставшиеся дни'}</span>` : '';
    // советы директору — из цифр
    const tips = [];
    const idle = r.halls.filter(h => h.load < 15).sort((a, b) => a.load - b.load);
    if (idle.length) tips.push(`<b>Простаивают:</b> ${idle.slice(0, 3).map(h => `${E(h.name)} (${dec(h.load)}%)`).join(', ')}. Можно поставить их в «Счастливые часы» или в рекламу.`);
    const peakRow = r.heat.map((row, wd) => ({ wd, mx: Math.max(...row), i: row.indexOf(Math.max(...row)) })).sort((a, b) => b.mx - a.mx)[0];
    if (peakRow && peakRow.mx >= 60) tips.push(`<b>Пик:</b> ${WDL[peakRow.wd]}, около ${hh(peakRow.i)}:00 — занято ${peakRow.mx}% залов. В это время можно не давать скидок и держать полную смену.`);
    if (r.wdAvg.some(Boolean)) tips.push(`<b>Самый денежный день недели:</b> ${WDL[r.bestWd]} — в среднем ${rub(r.wdAvg[r.bestWd])} за день.`);
    if (r.lost.noshowSum) tips.push(`<b>Неявки</b> стоили ${rub(r.lost.noshowSum)}. Просите предоплату по СБП у новых гостей и у больших компаний.`);
    if (r.lost.waits) tips.push(`<b>Спрос, который не поместился:</b> ${r.lost.waits} ${r.lost.waits === 1 ? 'гость встал' : 'раз гости вставали'} в лист ожидания на занятое время.`);
    if (r.guests.total && r.guests.returning / r.guests.total < .25) tips.push(`<b>Возвращаются</b> только ${Math.round(r.guests.returning / r.guests.total * 100)}% гостей. Стоит подумать о бонусах для постоянных.`);
    const mx = Math.max(1, ...r.byDay.map(d => d.sum)), avg = r.byDay.length ? c.sum / r.days : 0;
    const hm = Math.max(1, ...r.halls.map(h => h.sum));
    const lt = r.lead, ltT = Math.max(1, lt.today + lt.d3 + lt.d7 + lt.more);
    const src = r.sources, srcT = Math.max(1, src.site.sum + src.phone.sum);
    const f = r.funnel, fT = f ? Math.max(1, f.views) : 1;
    // 26.11 «Аналитика» (бывший «Отчёт директора»): вкладки «Брони и выручка» и «Сайт» (бывшая «Статистика сайта»), общий период
    const head = `${navIn('an')}<header class="dhd"><div><p class="dk">Аналитика</p><h2>${E(label)}</h2>${DIR.tab === 'money' ? future : ''}</div>
        <div class="dctl"><div class="seg sm">${[['week', 'Неделя'], ['month', 'Месяц'], ['quarter', 'Квартал']].map(([k, t]) => `<button type="button" data-dkind="${k}" class="${DIR.kind === k ? 'on' : ''}">${t}</button>`).join('')}</div>
          <button type="button" class="dnav" data-dshift="-1" aria-label="Предыдущий период">‹</button><button type="button" class="dnav" data-dshift="1" aria-label="Следующий период">›</button>
          ${DIR.tab === 'money' ? `<button type="button" class="dcsv" data-dcsv="${from}|${to}">Выгрузить в таблицу</button>` : ''}<button type="button" class="dx" data-dclose aria-label="Закрыть">×</button></div></header>
      <nav class="dtabs" role="tablist">${[['money', 'Брони и выручка'], ['site', 'Сайт']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${DIR.tab === k}" data-dtab="${k}">${t}</button>`).join('')}</nav>`;
    if (DIR.tab === 'site') { el.innerHTML = `<div class="dwrap">${head}${siteTab(r)}</div>`; return; }
    el.innerHTML = `<div class="dwrap">${head}
      <div class="dhero">
        <div class="dm big"><i>Выручка залов</i><b>${rub(c.sum)}</b>${delta(c.sum, p.sum)}<small>было ${rub(p.sum)}</small></div>
        <div class="dm"><i>Брони</i><b>${c.count}</b>${delta(c.count, p.count)}<small>было ${p.count}</small></div>
        <div class="dm"><i>Средний чек</i><b>${rub(c.avg)}</b>${delta(c.avg, p.avg)}<small>было ${rub(p.avg)}</small></div>
        <div class="dm"><i>Загрузка залов</i><b>${dec(c.load)}%</b>${delta(c.load, p.load, 'pp')}<small>было ${dec(p.load)}%</small></div>
        <div class="dm"><i>Оценка гостей</i><b>${r.rating.count ? `${String(r.rating.avg).replace('.', ',')} ★` : '—'}</b><small>${r.rating.count ? `${r.rating.count} оценок${r.rating.low ? ` · плохих ${r.rating.low}` : ''}` : 'оценок пока нет'}</small></div>
      </div>
      ${tips.length ? `<div class="dtips"><p class="dh3">Что видно по цифрам</p><ul>${tips.map(t => `<li>${t}</li>`).join('')}</ul></div>` : ''}
      <div class="dcard"><div class="dch"><p class="dh3">Выручка по дням</p><span>в среднем ${rub(avg)} в день · пунктир — среднее</span></div>
        <div class="dbars" style="--n:${r.byDay.length}">${r.byDay.map(d => { const wd = asDate(d.date).getUTCDay(), we = wd === 0 || wd === 6 || wd === 5;
          return `<div class="db${we ? ' we' : ''}${d.date === C.today ? ' td' : ''}${d.date > C.today ? ' fu' : ''}" data-tip="${E(`${dayShort(d.date)}: ${rub(d.sum)} · броней ${d.count}`)}"><i style="height:${d.sum / mx * 100}%"></i><span>${r.days <= 31 ? asDate(d.date).getUTCDate() : ''}</span></div>`; }).join('')}
          <b class="davg" style="bottom:calc(22px + (100% - 22px) * ${(avg / mx).toFixed(4)})"></b></div>
        <p class="dleg"><em class="l1">будни</em><em class="l2">пятница и выходные</em><em class="l3">будущие дни — по броням</em></p></div>
      <div class="dgrid2">
        <div class="dcard"><div class="dch"><p class="dh3">Залы</p><span>выручка · загрузка · к прошлому периоду</span></div>
          <div class="dhalls">${r.halls.slice().sort((a, b) => b.sum - a.sum).map(h => `<div class="dhr" data-tip="${E(`${h.name}: ${rub(h.sum)} · ${h.count} броней · ${h.hours} ч · средний чек ${rub(h.avg)}`)}"><span class="dhn">${E(h.name)}</span>
            <span class="dhb"><i style="width:${h.sum / hm * 100}%"></i></span><b>${rub(h.sum)}</b><span class="dhl${h.load < 15 ? ' low' : ''}">${dec(h.load)}%</span>${delta(h.sum, h.prevSum)}</div>`).join('')}</div></div>
        <div class="dcard"><div class="dch"><p class="dh3">Когда заняты залы</p><span>доля залов, занятых в этот час</span></div>
          <div class="dheat" style="--h:${r.hoursPerDay}"><span></span>${Array.from({ length: r.hoursPerDay }, (_, i) => `<span class="dhh">${i % 2 ? '' : hh(i)}</span>`).join('')}
            ${[1, 2, 3, 4, 5, 6, 0].map(wd => `<span class="dhw">${WDN[wd]}</span>${r.heat[wd].map((v, i) => `<i style="--v:${v / 100}" data-tip="${E(`${WDL[wd]}, ${hh(i)}:00 — занято ${v}% залов`)}" aria-label="${WDL[wd]} ${hh(i)}:00: ${v}%"></i>`).join('')}`).join('')}</div>
          <p class="dleg dscale"><span>0%</span><b></b><span>100%</span></p></div>
      </div>
      <div class="dgrid3">
        <div class="dcard"><p class="dh3">Откуда брони</p>
          <div class="dstack" data-tip="${E(`С сайта ${rub(src.site.sum)} (${src.site.count}) · по телефону ${rub(src.phone.sum)} (${src.phone.count})`)}"><i class="s1" style="width:${src.site.sum / srcT * 100}%"></i><i class="s2" style="width:${src.phone.sum / srcT * 100}%"></i></div>
          <p class="dleg2"><em class="s1">Сайт</em> ${Math.round(src.site.sum / srcT * 100)}% · ${src.site.count} броней <br><em class="s2">Телефон и мессенджеры</em> ${Math.round(src.phone.sum / srcT * 100)}% · ${src.phone.count} броней</p>
          ${f && f.views ? `<p class="dh4">Путь гостя на сайте</p><div class="dfun">${[['Зашли на сайт', f.views], ['Начали бронь', f.opened], ['Отправили заявку', f.sent], ['Пришли (подтверждено)', f.confirmed]].map(([t, n]) => `<div><span>${t}</span><b>${n}</b><i style="width:${Math.max(2, n / fT * 100)}%"></i></div>`).join('')}</div>
            <p class="dnote">Из зашедших на сайт бронь получают ${f.views ? (Math.round(f.confirmed / f.views * 1000) / 10).toString().replace('.', ',') : 0}%.${f.calls ? ` Ещё ${f.calls} попросили перезвонить.` : ''}</p>` : '<p class="dnote">Путь гостя на сайте появится, когда сайт начнёт собирать статистику.</p>'}</div>
        <div class="dcard"><p class="dh3">Гости</p>
          <div class="dbig2"><div><b>${r.guests.total}</b><span>разных гостей</span></div><div><b>${r.guests.total ? Math.round(r.guests.returning / r.guests.total * 100) : 0}%</b><span>вернулись снова</span></div></div>
          <div class="dstack"><i class="s1" style="width:${r.guests.total ? r.guests.new / r.guests.total * 100 : 0}%"></i><i class="s2" style="width:${r.guests.total ? r.guests.returning / r.guests.total * 100 : 0}%"></i></div>
          <p class="dleg2"><em class="s1">Новые</em> ${r.guests.new} · <em class="s2">Постоянные</em> ${r.guests.returning}</p>
          <p class="dh4">За сколько бронируют</p><div class="dfun lead">${[['В тот же день', lt.today], ['За 1–3 дня', lt.d3], ['За 4–7 дней', lt.d7], ['Больше недели', lt.more]].map(([t, n]) => `<div><span>${t}</span><b>${Math.round(n / ltT * 100)}%</b><i style="width:${Math.max(2, n / ltT * 100)}%"></i></div>`).join('')}</div></div>
        <div class="dcard loss"><p class="dh3">Где теряем деньги</p>
          <div class="dloss">
            <div><b>${rub(r.lost.noshowSum)}</b><span>не пришли · ${r.lost.noshow}</span></div>
            <div><b>${rub(r.lost.rejectedSum)}</b><span>отклонили заявок · ${r.lost.rejected}</span></div>
            <div><b>${rub(r.lost.cancelledSum)}</b><span>отменено · ${r.lost.cancelled}</span></div>
            <div><b>${r.lost.waits}</b><span>ждали занятое время</span></div></div>
          <p class="dnote">Предоплат получено: ${rub(c.prepaid)}. Отклонённые заявки — гости, которым не нашли время: если их много, стоит предлагать другой зал или час.</p></div>
      </div>
      <p class="dfoot">Выручка — по тарифам залов, без кухни и бара; неявки не считаются. Сравнение — с таким же по длине периодом перед выбранным.</p>
    </div>`;
  }
  // подсказка при наведении на столбик, клетку, строку зала
  document.addEventListener('pointermove', ev => { const t = ev.target.closest && ev.target.closest('#dir [data-tip]'), tip = $('ctip');
    if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false;
    const w = tip.offsetWidth; tip.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, ev.clientX - w / 2))}px`; tip.style.top = `${Math.max(8, ev.clientY - tip.offsetHeight - 14)}px`; });
  const dirClose = () => { $('dir').hidden = true; $('ctip').hidden = true; document.body.classList.remove('diron'); secMark('day'); };

  // ---------- 26.11 разделы кабинета и «Настройки» ----------
  // та же панель разделов в шапке «Аналитики» и «Настроек» (на компьютере экран перекрывает основную шапку)
  // 26.11 общий каркас разделов: та же шапка (логотип, название, разделы), что и в «Расписании», в том же месте
  const navIn = cur => `<div class="ah ovh"><img class="alogo" src="${E(document.querySelector('.am .alogo')?.getAttribute('src') || '')}" alt="" width="40" height="37"><div class="brand sm">${E(C.name)}</div><span class="role">${E($('who').textContent)}</span><nav class="anav in" aria-label="Разделы кабинета">${$('anav').innerHTML.replace(/ aria-current="page"/g, '').replace(`data-sec="${cur}"`, `data-sec="${cur}" aria-current="page"`).replace(/ id="repBtn"/, '')}</nav></div>`;
  // разделы открываются под всем, что стоит над кабинетом (в превью — полоса «Предпросмотр»), чтобы шапка не прыгала
  const ovTop = el => { el.style.top = `${Math.max(0, Math.round($('app').getBoundingClientRect().top))}px`; };
  const secMark = k => document.querySelectorAll('#anav [data-sec]').forEach(b => { if (b.dataset.sec === k) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const markView = () => document.querySelectorAll('#viewSeg [data-defview]').forEach(b => b.classList.toggle('on', b.dataset.defview === S.view));
  let RULES = null;
  function rulesFill(r) { RULES = r; $('rCancel').value = String(r.cancelHours); if (![...$('rCancel').options].some(o => o.value === String(r.cancelHours))) $('rCancel').add(new Option(`${r.cancelHours} ч`, String(r.cancelHours)), null), $('rCancel').value = String(r.cancelHours);
    $('rAsk').setAttribute('aria-checked', String(!!r.askAfterVisit)); $('rWait').setAttribute('aria-checked', String(!!r.waitlist)); $('rSave').disabled = true; }
  const rulesNow = () => ({ cancelHours: +$('rCancel').value, askAfterVisit: $('rAsk').getAttribute('aria-checked') === 'true', waitlist: $('rWait').getAttribute('aria-checked') === 'true' });
  function rulesDirty() { const a = rulesNow(); $('rSave').disabled = !RULES || Object.keys(a).every(k => a[k] === RULES[k]); $('rMsg').textContent = $('rSave').disabled ? '' : 'Есть несохранённые изменения'; $('rMsg').className = 'smsg'; }
  async function setOpen() {
    const el = $('set'); ovTop(el); el.hidden = false; xlRangeInit(); document.body.classList.add('diron'); secMark('set'); markView(); drawSound();
    const ni = el.querySelector('.ovh'); if (ni) ni.outerHTML = navIn('set'); else el.querySelector('.swrap').insertAdjacentHTML('afterbegin', navIn('set'));
    try { const s = await api('/settings'); rulesFill(s.rules); $('accName').textContent = s.me.name; $('accLogin').textContent = `Вход: ${s.me.login}`;
      $('admList').innerHTML = s.admins.map(a => `<li><b>${E(a.name)}</b><span>${E(a.login)}</span>${a.login === s.me.login ? '<em>это вы</em>' : ''}</li>`).join(''); }
    catch (e) { onErr(e); }
  }
  function setClose() { if ($('set').hidden) return; if (!$('rSave').disabled && !confirm('Правила брони изменены, но не сохранены. Закрыть без сохранения?')) return; $('set').hidden = true; document.body.classList.remove('diron'); secMark('day'); }
  $('rulesForm').addEventListener('input', rulesDirty); $('rulesForm').addEventListener('change', rulesDirty);
  $('rulesForm').addEventListener('submit', async ev => { ev.preventDefault(); const a = rulesNow();
    try { const r = await api('/settings', a); rulesFill(r.rules); C.sbp && (C.sbp.prepay = r.rules.prepay); $('rMsg').textContent = 'Сохранено. На сайте уже действует.'; $('rMsg').className = 'smsg ok'; }
    catch (e) { $('rMsg').textContent = e.message; $('rMsg').className = 'smsg bad'; } });
  $('pwForm').addEventListener('submit', async ev => { ev.preventDefault(); const er = $('pwErr'); er.textContent = '';
    if ($('pwNew').value.length < 10) { er.textContent = 'Новый пароль — не короче 10 символов'; return; }
    if ($('pwNew').value !== $('pwNew2').value) { er.textContent = 'Новые пароли не совпадают'; return; }
    try { const r = await api('/password', { old: $('pwOld').value, new: $('pwNew').value }); $('pwForm').reset(); toast('Пароль изменён', r.closed ? `На других устройствах (${r.closed}) нужно войти заново` : 'Используйте его при следующем входе'); }
    catch (e) { er.textContent = e.message; } });
  document.querySelectorAll('.snav a').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); const t = document.querySelector(a.getAttribute('href')); if (!t) return;
    t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    const h = t.querySelector('h3'); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } }));

  // ---------- клики ----------
  document.addEventListener('click', async ev => {
    const t = ev.target;
    if (!t.closest('#qres') && !t.closest('#q')) $('qres').hidden = true;
    // 26.11 меню «Ещё»: закрывается по клику мимо и после выбора пункта
    // 26.11 разделы кабинета: Расписание / Аналитика / Настройки
    { const sec = t.closest('[data-sec]'); if (sec) { const k = sec.dataset.sec; if (k === 'day') { dirClose(); setClose(); return; } if (k === 'an') { setClose(); DIR.anchor = null; secMark('an'); return dirOpen(); } dirClose(); return setOpen(); } }
    if (t.closest('[data-sclose]')) return setClose();
    { const dv = t.closest('[data-defview]'); if (dv) { S.view = dv.dataset.defview; store.set('view', S.view); markView(); draw(); return; } }
    if (t.closest('#rAsk') || t.closest('#rWait')) { const b = t.closest('.sw'); b.setAttribute('aria-checked', String(b.getAttribute('aria-checked') !== 'true')); rulesDirty(); return; }
    if (t.closest('#kReqBtn')) { const r = document.querySelector('.sb-req'); r.scrollIntoView({ behavior: 'smooth', block: 'start' }); r.classList.remove('flash'); void r.offsetWidth; r.classList.add('flash'); return; }
    if (t.closest('#tourBtn')) return tour.start();
    let el;
    if ((el = t.closest('[data-found]'))) { $('qres').hidden = true; $('q').value = ''; await go(el.dataset.date); return details(+el.dataset.found); }
    if ((el = t.closest('.cell'))) { if (el.classList.contains('past') || !isFree(+el.dataset.h, +el.dataset.i)) return; return bookForm({ hall_id: +el.dataset.h, start: +el.dataset.i }); }
    if ((el = t.closest('[data-new]'))) return bookForm({ hall_id: +el.dataset.new, start: +el.dataset.i });
    if (t.closest('#addBtn') || t.closest('#fab')) return bookForm({});
    if (t.closest('[data-book]')) return saveBook();
    if ((el = t.closest('[data-b]'))) return details(+el.dataset.b);
    if ((el = t.closest('[data-goto]'))) return go(el.dataset.goto);
    if (t.closest('[data-close]')) return closeDlg();
    if ((el = t.closest('[data-back]'))) return details(+el.dataset.back);
    if ((el = t.closest('[data-form]'))) { const b = S.cur && S.cur.id === +el.dataset.id ? S.cur : [...S.day.bookings, ...S.day.pending].find(x => x.id === +el.dataset.id); if (!S.cur || S.cur.id !== b.id) S.cur = { ...b, hall: hall(b.hall_id).name }; return moveForm(b, el.dataset.form); }
    if (t.closest('[data-edit]')) return editForm(S.cur);
    if ((el = t.closest('[data-visit]'))) return quick(`/bookings/${S.cur.id}/visit`, { visit: el.dataset.visit }, { arrived: 'Отметили: гости пришли', noshow: 'Отметили: не пришли', '': 'Отметку сняли' }[el.dataset.visit]);
    // 26.11 удаление данных гостя по его просьбе (152-ФЗ): подтверждение, затем обезличивание всех его броней
    if ((el = t.closest('[data-forget]'))) {
      if (!confirm(`Удалить данные гостя ${fmtTel(el.dataset.forget)}?\n\nВо всех его бронях сотрутся имя, телефон, пожелания и отзыв; удалятся лист ожидания и заявки на звонок. Брони останутся в отчётах без личных данных. Отменить это нельзя.`)) return;
      try { const r = await api('/guest/forget', { phone: el.dataset.forget }); closeDlg(); await load(true); toast(`Данные гостя удалены: броней ${r.bookings}`); }
      catch (e) { onErr(e); }
      return; }
    if ((el = t.closest('[data-pp]'))) { const a = el.dataset.pp;
      return quick(`/bookings/${S.cur.id}/prepay/${a}`, {}, { ask: 'Попросили предоплату, гостю отправлено', got: 'Предоплата отмечена, гостю сообщили', cancel: 'Запрос предоплаты снят' }[a]); }
    if ((el = t.closest('[data-ext]'))) return quick(`/bookings/${S.cur.id}/extend`, { by: +el.dataset.ext }, +el.dataset.ext > 0 ? 'Продлили на час' : 'Сократили на час');
    if ((el = t.closest('[data-send]'))) {
      const text = $('mText').value, n = digits(S.cur.phone), k = el.dataset.send;
      try { await navigator.clipboard.writeText(text); } catch {}
      if (k === 'wa') window.open(`https://wa.me/7${n}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
      else if (k === 'tg') { window.open(`https://t.me/+7${n}`, '_blank', 'noopener'); toast('Текст скопирован', 'Вставьте его в чат с гостем'); }
      else if (k === 'sms') location.href = `sms:+7${n}?&body=${encodeURIComponent(text)}`;
      else toast('Текст скопирован');
      return;
    }
    if ((el = t.closest('[data-esave]'))) {
      const id = +el.dataset.esave;
      try { await api(`/bookings/${id}/edit`, { name: $('eN').value, phone: $('eT').value, guests: $('eGs').value === '' ? '' : +$('eGs').value, comment: $('eC').value, prepaid: $('eP').value === '' ? 0 : +$('eP').value });
        await load(true); await details(id); toast('Сохранили'); }
      catch (e) { if (e instanceof Unauth) return showLogin(); $('eErr').textContent = e.message; }
      return;
    }
    if ((el = t.closest('[data-do]'))) {
      const d = el.dataset.do, id = +el.dataset.id;
      if ((d === 'cancel' || d === 'reject') && !confirm(d === 'cancel' ? 'Отменить бронь? Время освободится на сайте.' : 'Отклонить заявку?')) return;
      try { await act(id, d); toast({ confirm: 'Подтверждено', reject: 'Заявка отклонена', cancel: 'Бронь отменена' }[d], d === 'confirm' ? 'Напишите гостю: текст уже готов' : '');
        if (d === 'confirm') await details(id); else closeDlg(); }
      catch (e) { onErr(e); }
      return;
    }
    if ((el = t.closest('[data-save]'))) {
      const body = { hall_id: +$('mH').value, date: $('mD').value, start: +$('mS').value, hours: +$('mN').value }, id = +el.dataset.id;
      try { await act(id, el.dataset.save, body); toast(el.dataset.save === 'offer' ? 'Предложили гостю' : 'Перенесли', el.dataset.save === 'offer' ? 'Напишите гостю: текст уже готов' : ''); await details(id); }
      catch (e) { if (e instanceof Unauth) return showLogin(); $('mErr').textContent = e.message; }
      return;
    }
    if ((el = t.closest('[data-rvp],[data-rvh]'))) { const id = el.dataset.rvp || el.dataset.rvh; try { await api(`/reviews/${id}/${el.dataset.rvp ? 'publish' : 'hide'}`, {}); drawRv(await api('/reviews')); toast(el.dataset.rvp ? 'Отзыв на сайте' : 'Отзыв скрыт'); } catch (e) { onErr(e); } return; }
    if ((el = t.closest('[data-rvr]'))) { const r = RVS.find(x => x.id === +el.dataset.rvr); openDlg(`<h3>Ответ на отзыв</h3><p class="muted">${E(r.name)}: «${E(r.text)}»</p><label class="fld"><i>Ответ от заведения (виден на сайте)</i><textarea id="rvReply" rows="4" maxlength="600">${E(r.reply || '')}</textarea></label><div class="row"><button type="button" class="btn" data-rvsave="${r.id}">Сохранить</button><button type="button" class="btn g" data-close>Отмена</button></div>`); return; }
    if ((el = t.closest('[data-rvsave]'))) { try { await api(`/reviews/${el.dataset.rvsave}/reply`, { reply: $('rvReply').value }); closeDlg(); drawRv(await api('/reviews')); toast('Ответ сохранён'); } catch (e) { onErr(e); } return; }
    if ((el = t.closest('[data-cb]'))) { try { await api(`/callbacks/${el.dataset.cb}/done`, {}); drawCb(await api('/callbacks')); toast('Отмечено'); } catch (e) { onErr(e); } return; }
    if ((el = t.closest('[data-rep]'))) return reportDlg(el.dataset.rep);
    if (t.closest('#repBtn')) return;
    if (t.closest('[data-dclose]')) return dirClose();
    if ((el = t.closest('[data-dtab]'))) { DIR.tab = el.dataset.dtab; store.set('dirTab', DIR.tab); return dirOpen(); }
    if ((el = t.closest('[data-dkind]'))) { DIR.kind = el.dataset.dkind; store.set('dirKind', DIR.kind); return dirOpen(); }
    if ((el = t.closest('[data-dshift]'))) return dirShift(+el.dataset.dshift);
    if ((el = t.closest('[data-dcsv]'))) { const [a, z] = el.dataset.dcsv.split('|'); location.href = `/api/admin/export.csv?from=${a}&to=${addDays(z, 1)}`; return; }
    if (t.closest('#vList')) { S.view = 'list'; store.set('view', 'list'); return draw(); }
    if (t.closest('#vGrid')) { S.view = 'grid'; store.set('view', 'grid'); return draw(); }
    if (t.closest('#snd')) {
      S.sound = !S.sound; store.set('sound', S.sound); drawSound(); if (S.sound) { beep(); try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch {} }
      return;
    }
    if (t.closest('#statsBtn')) {
      try { const s = await api('/stats?days=30'), T = s.totals, n = k => T[k] || 0;
        const halls = C.halls.map(h => [h.name, n('hall:' + h.slug)]).sort((a, b) => b[1] - a[1]);
        const row = (a, b) => `<div><dt>${a}</dt><dd>${b}</dd></div>`;
        const max = Math.max(1, ...s.views.map(v => v.n));
        openDlg(`<h3>Статистика сайта за 30 дней</h3>
          <div class="spark">${s.views.map(v => `<i style="height:${Math.max(4, v.n / max * 100)}%" title="${E(v.day)}: ${v.n}"></i>`).join('') || '<p class="empty">Данных пока нет</p>'}</div>
          <dl class="srows">${row('Просмотры сайта', n('view'))}${row('Начали бронь', n('book:open'))}${row('Отправили заявку', n('book:sent'))}${row('Заказали звонок', n('callback'))}${row('Встали в лист ожидания', n('wait:sent'))}
          ${row('Нажали «Позвонить»', n('click:tel'))}${row('Перешли во ВКонтакте', n('click:vk'))}${row('Перешли в MAX', n('click:max'))}${row('Перешли в Instagram', n('click:ig'))}${row('Открыли Яндекс Карты', n('click:map'))}</dl>
          <h3 class="sh3">Какие залы смотрят</h3><dl class="srows">${halls.map(h => row(E(h[0]), h[1])).join('')}</dl>
          <button type="button" class="btn g wide" data-close>Закрыть</button>`); } catch (e) { onErr(e); }
      return;
    }
    if (t.closest('#prev')) return go(addDays(S.date, -1));
    if (t.closest('#next')) return go(addDays(S.date, 1));
    if (t.closest('#today')) return go(C.today);
    if (t.closest('#pushBtn')) {
      const P = window.CHP_PWA; if (!P) return;
      if (P.needsInstallForPush()) { P.install(); return; }
      const b = $('pushBtn'); b.disabled = true;
      try {
        if ((await P.pushState()) === 'on') { await P.disable(); toast('Уведомления выключены', 'На этот телефон заявки больше не придут'); }
        else { await P.enable('api/admin/push'); toast('Уведомления включены', 'Новые заявки придут на этот телефон, подтвердить можно прямо из уведомления'); }
      } catch (e) { toast('Не получилось', e.message, 'alt'); }
      b.disabled = false; drawPush(); return;
    }
    if (t.closest('#appBtn')) { window.CHP_PWA && window.CHP_PWA.install(); return; }
    if (t.closest('#out')) { if (window.CHP_PWA) await window.CHP_PWA.disable().catch(() => {}); await api('/logout', {}).catch(() => {}); showLogin(); }
  });
  // поля формы брони: часы, сумма, история гостя по номеру
  document.addEventListener('change', ev => {
    const id = ev.target.id;
    if (id === 'fS' || id === 'fH' || id === 'fD') { fillHours(+$('fN').value || 2); calc(); }
    if (id === 'fN') calc();
  });
  document.addEventListener('input', ev => {
    const id = ev.target.id;
    if (id === 'fGs') calc();
    if (id === 'fT') guestHint($('fT'), $('fG'), $('fNm'));
    if (id === 'eT') guestHint($('eT'), $('eG'), null);
    if (id === 'q') searchInput();
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') $('qres').hidden = true; if (ev.key === 'Enter' && ev.target.closest && ev.target.closest('#dlg') && $('fErr') && ev.target.tagName === 'INPUT') saveBook(); });
  // 26.11 горячие клавиши (на компьютере): / поиск, N новая бронь, ←/→ дни, T сегодня, G сетка/список; русская раскладка тоже
  document.addEventListener('keydown', ev => {
    if (!$('calPop').hidden) return;   // открыт календарь: стрелки и буквы — его, а не кабинета
    if (!$('set').hidden) { if (ev.key === 'Escape' && !$('dlg').open && !/^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName)) setClose(); return; }   // Esc в окне закрывает только окно
    if (!$('dir').hidden) { if (ev.key === 'Escape') dirClose(); else if (ev.key === 'ArrowLeft') dirShift(-1); else if (ev.key === 'ArrowRight') dirShift(1); return; }
    if (ev.ctrlKey || ev.metaKey || ev.altKey || $('app').hidden || $('dlg').open || tour.on) return;
    const tg = ev.target; if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
    const k = ev.key.toLowerCase();
    if (k === '/' || k === '.') { ev.preventDefault(); $('q').focus(); }
    else if (k === 'n' || k === 'т') { ev.preventDefault(); bookForm({}); }
    else if (k === 'arrowleft') go(addDays(S.date, -1));
    else if (k === 'arrowright') go(addDays(S.date, 1));
    else if (k === 't' || k === 'е') go(C.today);
    else if (k === 'g' || k === 'п') (S.view === 'grid' ? $('vList') : $('vGrid')).click();
  });
  // 27.11 календарь как у гостей (вместо системного выбора даты): месяц, любые даты, точка — есть подтверждённые брони.
  // Доступность: кнопка с aria-expanded, окно role=dialog; при открытии фокус на выбранный день; стрелки ходят по дням
  // (один день в порядке Tab — «плавающий» tabindex), PageUp/PageDown — месяц, Esc закрывает и возвращает фокус на кнопку.
  // Шапка окна постоянная — перерисовывается только сетка, чтобы фокус на ‹ › не терялся. На телефоне — шторка снизу (модально).
  const cal = { m: 0, focus: '', n: {} };
  const pad2 = n => String(n).padStart(2, '0');
  const monOf = s => { const d = asDate(s); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const calPhone = () => matchMedia('(max-width:760px)').matches;
  const calCount = s => s in counts ? counts[s] : cal.n[s];
  function calDraw(moveFocus) {
    const y = Math.floor(cal.m / 12), m = cal.m % 12, lead = (new Date(Date.UTC(y, m, 1, 12)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate();
    const inM = s => s && monOf(s) === cal.m, day = d => `${y}-${pad2(m + 1)}-${pad2(d)}`;
    if (!inM(cal.focus)) cal.focus = inM(S.date) ? S.date : inM(C.today) ? C.today : day(1);
    $('calTitle').textContent = `${MONN[m]} ${y}`;
    let h = '<span aria-hidden="true"></span>'.repeat(lead);
    for (let d = 1; d <= days; d++) {
      const s = day(d), wd = asDate(s).getUTCDay(), n = calCount(s), td = s === C.today, on = s === S.date;
      const lbl = `${dayLong(s)}${td ? ', сегодня' : ''}, ${n == null ? 'загружается' : n ? `броней: ${n}` : 'броней нет'}${on ? ', выбрано' : ''}`;
      h += `<button type="button" class="cd${on ? ' on' : ''}${td ? ' td' : ''}${wd === 0 || wd === 5 || wd === 6 ? ' we' : ''}${s < C.today ? ' past' : ''}" data-cday="${s}" tabindex="${s === cal.focus ? 0 : -1}"${td ? ' aria-current="date"' : ''} aria-label="${E(lbl)}">${d}${n ? '<i aria-hidden="true"></i>' : ''}</button>`;
    }
    $('calGrid').innerHTML = h;
    if (moveFocus) $('calGrid').querySelector(`[data-cday="${cal.focus}"]`)?.focus();
    calLoad();
  }
  // сколько броней в днях показанного месяца (первые 14 дней уже знает лента дней)
  async function calLoad() {
    const mm = cal.m, y = Math.floor(mm / 12), m = mm % 12, days = new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate();
    const need = Array.from({ length: days }, (_, k) => `${y}-${pad2(m + 1)}-${pad2(k + 1)}`).filter(s => calCount(s) == null);
    if (!need.length) return;
    await Promise.all(need.map(s => api(`/day?date=${s}`).then(x => { cal.n[s] = x.bookings.filter(b => b.status === 'confirmed').length; }).catch(() => { cal.n[s] = 0; })));
    if ($('calPop').hidden || cal.m !== mm) return;
    const had = $('calGrid').contains(document.activeElement); calDraw(had);
  }
  function calOpen(on, refocus) {
    const p = $('calPop'); if (on === !p.hidden) return;
    p.hidden = !on; $('calBtn').setAttribute('aria-expanded', on);
    const modal = on && calPhone(); document.body.classList.toggle('calopen', on);
    if (modal) p.setAttribute('aria-modal', 'true'); else p.removeAttribute('aria-modal');
    if (on) { cal.m = monOf(S.date || C.today); cal.focus = S.date; calDraw(true); }
    else if (refocus) $('calBtn').focus();
  }
  $('calBtn').addEventListener('click', () => calOpen($('calPop').hidden));
  $('calX').addEventListener('click', () => calOpen(false, true));
  $('calDim').addEventListener('click', () => calOpen(false, true));
  $('calPop').addEventListener('click', ev => {
    const cm = ev.target.closest('[data-cm]'); if (cm) { cal.m += +cm.dataset.cm; cal.focus = ''; calDraw(false); return; }
    const d = ev.target.closest('[data-cday]'); if (d) { calOpen(false, true); go(d.dataset.cday); }
  });
  document.addEventListener('click', ev => { if (!$('calPop').hidden && !ev.target.closest('#calPop, #calBtn, #calDim')) calOpen(false); });
  // на компьютере Tab за пределы окна закрывает его (фокус не трогаем)
  $('calPop').addEventListener('focusout', ev => { const r = ev.relatedTarget; if (!calPhone() && r && !$('calPop').contains(r) && r !== $('calBtn')) calOpen(false); });
  $('calPop').addEventListener('keydown', ev => {
    const k = ev.key;
    if (k === 'Escape') { ev.preventDefault(); ev.stopPropagation(); calOpen(false, true); return; }
    if (k === 'Tab' && $('calPop').hasAttribute('aria-modal')) {   // телефон: Tab по кругу внутри шторки
      const f = [...$('calPop').querySelectorAll('button')].filter(b => b.offsetParent && b.tabIndex >= 0);
      if (ev.shiftKey && document.activeElement === f[0]) { ev.preventDefault(); f[f.length - 1].focus(); }
      else if (!ev.shiftKey && document.activeElement === f[f.length - 1]) { ev.preventDefault(); f[0].focus(); }
      return;
    }
    const cur = ev.target.closest && ev.target.closest('[data-cday]'); if (!cur) return;
    const s = cur.dataset.cday, wd = (asDate(s).getUTCDay() + 6) % 7;
    const sameDayIn = dm => { const t = monOf(s) + dm, yy = Math.floor(t / 12), mo = t % 12, last = new Date(Date.UTC(yy, mo + 1, 0, 12)).getUTCDate();
      return `${yy}-${pad2(mo + 1)}-${pad2(Math.min(asDate(s).getUTCDate(), last))}`; };
    const to = { ArrowLeft: addDays(s, -1), ArrowRight: addDays(s, 1), ArrowUp: addDays(s, -7), ArrowDown: addDays(s, 7),
      Home: addDays(s, -wd), End: addDays(s, 6 - wd), PageUp: sameDayIn(-1), PageDown: sameDayIn(1) }[k];
    if (!to) return;
    ev.preventDefault(); ev.stopPropagation();
    cal.focus = to;
    if (monOf(to) !== cal.m) { cal.m = monOf(to); calDraw(true); }
    else { $('calGrid').querySelectorAll('[data-cday]').forEach(b => b.tabIndex = b.dataset.cday === to ? 0 : -1); $('calGrid').querySelector(`[data-cday="${to}"]`).focus(); }
  });
  $('dlg').addEventListener('close', () => { S.cur = null; xlClosed(); });

  // ---------- 27.11 Excel: выгрузка и загрузка (Настройки → Excel) ----------
  // Загрузка в два шага: файл → сервер проверяет и ничего не пишет → окно с отчётом → «Добавить» / «Сохранить» → тот же файл с write=1.
  // Доступность: кнопка на время проверки не отключается (aria-disabled, иначе теряется фокус), окно открывается на заголовке,
  // после закрытия фокус возвращается на кнопку, итог — в постоянную область статуса группы (#xlMsg).
  const XLT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const xl = { kind: '', file: null, opener: null, busy: false, after: '' };
  const xlSay = (t, bad) => { const m = $('xlMsg'); m.textContent = ''; m.className = 'smsg xlmsg' + (bad ? ' bad' : t ? ' ok' : ''); setTimeout(() => { m.textContent = t; }, 60); };
  function xlRangeInit() {
    const d = S.date || C.today, a = d.slice(0, 8) + '01', z = addDays(addDays(a, 32).slice(0, 8) + '01', -1);
    if (!$('xlFrom').value) $('xlFrom').value = a; if (!$('xlTo').value) $('xlTo').value = z;
    $('xlTo').min = $('xlFrom').value; $('xlFrom').max = $('xlTo').value;
  }
  ['xlFrom', 'xlTo'].forEach(id => $(id).addEventListener('change', () => { $('xlTo').min = $('xlFrom').value; $('xlFrom').max = $('xlTo').value; $('xlTo').removeAttribute('aria-invalid'); }));
  $('xlRange').addEventListener('submit', ev => {
    const a = $('xlFrom').value, z = $('xlTo').value;
    if (!a || !z) { ev.preventDefault(); xlSay('Ошибка: укажите обе даты.', true); return; }
    if (a > z) { ev.preventDefault(); $('xlTo').setAttribute('aria-invalid', 'true'); xlSay('Ошибка: дата «по» раньше даты «с».', true); return; }
    ev.preventDefault();   // отправка форм запрещена правилами безопасности сайта (form-action 'none') — скачиваем по адресу
    location.href = `/api/admin/export.xlsx?from=${a}&to=${z}`;
    xlSay(`Скачиваю брони с ${a.split('-').reverse().join('.')} по ${z.split('-').reverse().join('.')}.`);
  });
  const xlBusy = (btn, on, text) => { xl.busy = on; if (!btn) return; if (on) { btn.dataset.txt = btn.textContent; btn.textContent = text; btn.setAttribute('aria-disabled', 'true'); } else { btn.textContent = btn.dataset.txt || btn.textContent; btn.removeAttribute('aria-disabled'); } };
  document.querySelectorAll('[data-xl]').forEach(b => b.addEventListener('click', () => { if (xl.busy) return; xl.kind = b.dataset.xl; xl.opener = b; $('xlFile').value = ''; $('xlFile').click(); }));
  async function xlSend(write) {
    const f = xl.file, type = /\.csv$/i.test(f.name) ? 'text/csv' : XLT;
    const r = await fetch(`/api/admin/import/${xl.kind}${write ? '?write=1' : ''}`, { method: 'POST', headers: { 'content-type': type }, body: f });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Unauth();
    if (!r.ok) throw new Error(j.message || 'Нет связи, попробуйте ещё раз');
    return j;
  }
  $('xlFile').addEventListener('change', async () => {
    const f = $('xlFile').files[0]; if (!f) return;
    if (f.size > 1024 * 1024) { xlSay('Ошибка: файл больше 1 МБ. Разбейте его на части.', true); return; }
    xl.file = f; xlBusy(xl.opener, true, 'Проверяю…'); xlSay(`Проверяю файл «${f.name}»…`);
    try { const r = await xlSend(false); xlBusy(xl.opener, false); xlSay(''); xlReport(r); }
    catch (e) { xlBusy(xl.opener, false); if (e instanceof Unauth) return onErr(e); xlSay('Ошибка: ' + e.message, true); }
  });
  const rubX = n => Math.round(n).toLocaleString('ru') + ' ₽';
  const dRu = d => d.split('-').reverse().join('.');
  function xlReport(r) {
    const name = E(xl.file.name), isB = xl.kind === 'bookings';
    let h = `<h2 class="dt" id="dlgT" tabindex="-1">Проверка файла «${name}»</h2>`, sum, go = '';
    if (isB) {
      sum = r.ok ? `Добавится ${r.ok} ${r.ok % 10 === 1 && r.ok % 100 !== 11 ? 'бронь' : [2, 3, 4].includes(r.ok % 10) && ![12, 13, 14].includes(r.ok % 100) ? 'брони' : 'броней'} из ${r.total}.` : `Ни одна из ${r.total} строк не добавится.`;
      if (r.skipped.length) sum += ` Пропущено: ${r.skipped.length}.`;
      h += `<p id="dlgD">${sum}${r.ok ? ' Пока ничего не сохранено.' : ' Исправьте файл и загрузите снова.'}</p>`;
      if (r.skipped.length) h += `<h3 class="sh3">Пропущено строк: ${r.skipped.length}</h3><ul class="xllist">${r.skipped.map(x => `<li>Строка ${x.line}: ${E(x.why)}</li>`).join('')}</ul>`;
      if (r.items.length) h += `<table class="xltab"><caption>Будут добавлены: ${r.ok}${r.items.length < r.ok ? `, показаны первые ${r.items.length}` : ''}</caption>
        <thead><tr><th scope="col">Дата</th><th scope="col">Зал</th><th scope="col">Начало</th><th scope="col">Часов</th><th scope="col">Имя</th><th scope="col">Сумма, ₽</th></tr></thead>
        <tbody>${r.items.map(x => `<tr><th scope="row">${dRu(x.date)}</th><td>${E(x.hall)}</td><td>${x.start}</td><td>${x.hours}</td><td>${E(x.name || '—')}</td><td>${rubX(x.total)}</td></tr>`).join('')}</tbody></table>`;
      if (r.ok) go = `<button type="button" class="btn" id="xlSave">Добавить ${r.ok} ${r.ok % 10 === 1 && r.ok % 100 !== 11 ? 'бронь' : [2, 3, 4].includes(r.ok % 10) && ![12, 13, 14].includes(r.ok % 100) ? 'брони' : 'броней'}</button>`;
      xl.after = `Добавлено броней: ${r.ok}.`;
    } else {
      sum = r.errors.length ? `В файле ошибки: ${r.errors.length}. Цены не изменятся — исправьте файл и загрузите снова.` : r.changes.length ? `Изменится цен: ${r.changes.length}. Пока ничего не сохранено.` : 'Цены в файле такие же, как сейчас. Менять нечего.';
      h += `<p id="dlgD">${sum}</p>`;
      if (r.errors.length) h += `<h3 class="sh3">Ошибки</h3><ul class="xllist">${r.errors.map(x => `<li>Строка ${x.line}: ${E(x.why)}</li>`).join('')}</ul>`;
      if (r.changes.length) h += `<h3 class="sh3">${r.errors.length ? 'Изменения (после исправления ошибок)' : 'Изменения цен'}</h3><ul class="xllist">${r.changes.map(c => `<li><b>${E(c.hall)}</b>, ${E(c.what)}: ${E(c.from)} на <b>${E(c.to)}</b></li>`).join('')}</ul>`;
      if (!r.errors.length && r.changes.length) go = '<button type="button" class="btn" id="xlSave">Сохранить цены</button>';
      xl.after = 'Цены сохранены. На сайте уже новые.';
    }
    h += `<p class="err" id="xlErr" role="alert"></p><div class="row">${go}<button type="button" class="btn g" id="xlCancel">${go ? 'Отмена' : 'Закрыть'}</button></div>`;
    xl.open = true; openDlg(h);
    $('dlg').setAttribute('aria-labelledby', 'dlgT'); $('dlg').setAttribute('aria-describedby', 'dlgD'); $('dlgT').focus();
  }
  function xlClosed() {
    if (!xl.open) return; xl.open = false; $('dlg').removeAttribute('aria-labelledby'); $('dlg').removeAttribute('aria-describedby');
    const o = xl.opener; if (o) setTimeout(() => o.focus(), 0);
    if (xl.done) { xl.done = false; setTimeout(() => xlSay(xl.after), 150); }
  }
  $('dlg').addEventListener('cancel', ev => { if (xl.open && xl.busy) ev.preventDefault(); });   // пока сохраняем, Esc не закрывает
  $('dlgBody').addEventListener('click', async ev => {
    if (!xl.open) return;
    if (ev.target.closest('#xlCancel')) { if (!xl.busy) closeDlg(); return; }
    const b = ev.target.closest('#xlSave'); if (!b || xl.busy) return;
    xlBusy(b, true, 'Сохраняю…'); $('xlErr').textContent = '';
    try { await xlSend(true); xl.busy = false; xl.done = true; closeDlg(); if (xl.kind === 'bookings') { load(true).catch(onErr); loadCounts().catch(() => {}); } else C = { ...C, ...(await api('/api/public/config').catch(() => ({}))) }; }
    catch (e) { xlBusy(b, false); if (e instanceof Unauth) return onErr(e); $('xlErr').textContent = 'Ошибка: ' + e.message; }
  });

  // ---------- 26.11 обучение администратора: экскурсия по кабинету по шагам (Артём: «чтобы прошёл по шагам, что где находится») ----------
  // Подсвечивает место на странице, рядом карточка с объяснением. Шаги, чьих мест сейчас не видно (например, «Сейчас в залах» ночью), пропускаются.
  // Первый вход — запускается сама; повторить — «Настройки» → «Помощь» → «Обучение».
  const tour = (() => {
    const mob = () => innerWidth <= 1000;
    const STEPS = [
      { t: 'Добро пожаловать', d: 'Это кабинет брони. За минуту покажем, где что находится и что нажимать. Пройти можно кнопками «Дальше» и «Назад» или стрелками на клавиатуре.' },
      { s: '.kpi', t: 'Показатели дня', d: 'Новые заявки, брони, выручка, загрузка залов и сколько залов свободно прямо сейчас. Нажмите «Новые заявки», чтобы перейти к ним.' },
      { s: '.sb-req', t: 'Заявки с сайта', d: 'Сюда приходят заявки гостей. Главное действие — «Подтвердить»: гость сразу получит ответ. Нет места — «Другое время» или «Отклонить». О новой заявке кабинет сообщит звуком.' },
      { s: '#adays', t: 'Дни', d: 'Две недели вперёд. Красная цифра — новые заявки на этот день, «брони: N» — подтверждённые. Нажмите на день, чтобы открыть его.' },
      { s: '#now', t: 'Сейчас в залах', d: 'Кто сидит в зале, кто заканчивает, когда следующая бронь. Свободный зал можно нажать и сразу записать гостя.' },
      { s: () => S.view === 'grid' ? '#gridBox' : '#list', t: 'Расписание дня', d: () => S.view === 'grid'
        ? 'Строка — зал, полоса — бронь. Синяя пунктирная — новая заявка, зелёная — гости в зале, красная линия — сейчас. Нажмите на бронь: «Пришли», «Продлить на час», перенос, предоплата, сообщение гостю. Нажмите на пустую клетку — записать гостя на это время.'
        : 'Все брони дня по порядку. Нажмите на бронь: «Пришли», «Продлить на час», перенос, предоплата, сообщение гостю.' },
      { s: '.vt', t: 'Сетка или список', d: 'На компьютере удобнее сетка, на телефоне — список. Кабинет запомнит выбор.' },
      { s: () => mob() ? '#fab' : '#addBtn', t: 'Записать гостя', d: 'Гость позвонил — нажмите «+ Бронь». Введите телефон: если гость уже был, кабинет покажет, сколько раз и не было ли неявок, и подставит имя.' },
      { s: '.qs', t: 'Поиск', d: 'Найти бронь по телефону (хватит последних 4 цифр) или по имени.' },
      { s: '.sb-cb', t: 'Перезвонить', d: 'Гости, которые попросили звонок, часто с пометкой, какой зал смотрели. Позвонили — нажмите «Перезвонили».' },
      { s: '.sb-wl', t: 'Лист ожидания', d: 'Кто ждёт занятое время. Если бронь отменят, гостю придёт сообщение сам. Если у гостя не включены уведомления, здесь будет написано: позвоните.' },
      { s: '#anav', t: 'Разделы кабинета', d: '«Расписание» — работа на день. «Аналитика» — выручка, загрузка залов и статистика сайта за неделю, месяц или квартал. «Настройки» — звук и уведомления о заявках, правила брони для сайта, смена пароля, это обучение и справка.' },
      { t: 'Готово', d: 'Совет: в «Настройках» включите «Уведомления о заявках» — новые заявки будут приходить на телефон, подтвердить можно прямо из уведомления.' }
    ];
    let i = 0, on = false, box, spot, steps = [];
    const val = v => typeof v === 'function' ? v() : v;
    const visible = st => { if (!st.s) return true; const el = document.querySelector(val(st.s)); if (!el || el.hidden || el.closest('[hidden]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    function place() {
      const st = steps[i], el = st.s && document.querySelector(val(st.s));
      if (!el) { spot.style.cssText = 'left:50%;top:50%;width:0;height:0'; box.className = 'tourbox mid'; box.style.cssText = ''; return; }
      const r = el.getBoundingClientRect(), pad = 6;
      spot.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
      box.className = 'tourbox'; const bw = Math.min(360, innerWidth - 24), bh = box.offsetHeight || 200;
      let top = r.bottom + 14; if (top + bh > innerHeight - 12) top = r.top - bh - 14; if (top < 12) top = Math.max(12, Math.min(innerHeight - bh - 12, r.top + 12));
      const left = Math.max(12, Math.min(innerWidth - bw - 12, r.left + Math.min(r.width, 420) / 2 - bw / 2));
      box.style.cssText = `left:${left}px;top:${top}px;width:${bw}px`;
    }
    function show(k) {
      i = Math.max(0, Math.min(steps.length - 1, k)); const st = steps[i], el = st.s && document.querySelector(val(st.s));
      const p2 = n => String(n).padStart(2, '0');
      box.innerHTML = `<p class="tk"><span>Брифинг смены</span><b>кадр ${p2(i + 1)} / ${p2(steps.length)}</b></p><h4>${E(val(st.t))}</h4><p class="td">${E(val(st.d))}</p>
        <div class="tb"><button type="button" data-tour="skip" class="tskip">${i === steps.length - 1 ? '' : 'Пропустить'}</button><span>${i ? '<button type="button" data-tour="prev">Назад</button>' : ''}<button type="button" data-tour="next" class="tnext">${i === steps.length - 1 ? 'Начать работу' : 'Дальше'}</button></span></div>
        <div class="tdots">${steps.map((_, j) => `<i${j === i ? ' class="on"' : ''}></i>`).join('')}</div>`;
      if (el) { el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.6 ? 'start' : 'center', behavior: 'instant' }); setTimeout(place, 60); } else place();
      box.querySelector('.tnext').focus({ preventScroll: true });
    }
    function end() { on = false; store.set('tour', 1); box.remove(); spot.remove(); removeEventListener('resize', place); removeEventListener('scroll', place, true); }
    function start() {
      if (on) return; setClose(); dirClose();
      steps = STEPS.filter(visible); on = true; i = 0;
      spot = Object.assign(document.createElement('div'), { className: 'tourspot' }); box = Object.assign(document.createElement('div'), { className: 'tourbox' });
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Обучение');
      document.body.append(spot, box);
      box.addEventListener('click', ev => { const a = ev.target.closest('[data-tour]'); if (!a) return; const d = a.dataset.tour;
        if (d === 'skip') end(); else if (d === 'prev') show(i - 1); else if (i === steps.length - 1) end(); else show(i + 1); });
      addEventListener('resize', place); addEventListener('scroll', place, true);
      show(0);
    }
    document.addEventListener('keydown', ev => { if (!on) return;
      if (ev.key === 'Escape') { ev.preventDefault(); end(); } else if (ev.key === 'ArrowRight' || ev.key === 'Enter') { ev.preventDefault(); i === steps.length - 1 ? end() : show(i + 1); } else if (ev.key === 'ArrowLeft') { ev.preventDefault(); show(i - 1); } });
    return { start, get on() { return on; } };
  })();

  let timer;
  function showLogin() { clearInterval(timer); $('app').hidden = true; $('login').hidden = false; $('set').hidden = true; $('dir').hidden = true; document.body.classList.remove('diron'); }
  function showApp(name) {
    $('login').hidden = true; $('app').hidden = false; $('who').textContent = name; drawClock();
    S.date = S.date || C.today; S.seen = null; drawSound();
    load(true).then(() => { if (!store.get('tour', 0)) setTimeout(() => tour.start(), 900); }).catch(onErr); loadCounts().catch(() => {});   // 26.11 первый вход — обучение
    let tick = 0; clearInterval(timer); timer = setInterval(() => { if (!$('dlg').open) { load().catch(onErr); if (++tick % 8 === 0) loadCounts().catch(() => {}); } else if (!document.hidden) api(`/day?date=${S.date}`).then(d => { const f = d.pending.filter(q => q.status === 'request' && S.seen && !S.seen.has(q.id)); if (f.length) { f.forEach(q => S.seen.add(q.id)); alertNew(f); } }).catch(() => {}); }, 7000);
  }
  $('login').addEventListener('submit', async ev => {
    ev.preventDefault(); $('lErr').textContent = '';
    try { const r = await api('/login', { login: $('lLogin').value.trim().toLowerCase(), password: $('lPass').value }); $('lPass').value = ''; showApp(r.name); }
    catch (e) { $('lErr').textContent = e instanceof Unauth ? 'Неверный логин или пароль' : e.message; }
  });

  (async () => {
    try { C = await api('/api/public/config'); }
    catch { document.body.innerHTML = '<p class="empty">Нет связи с сервером. Обновите страницу.</p>'; return; }
    $('aName').textContent = C.name;
    // логотип: на сервере клиента лежит в brand/, в предпросмотре приходит адресом из данных; нет файла — картинку убираем (как на сайте гостя)
    for (const [img, url] of [[document.querySelector('.alogo'), C.logo], [document.querySelector('.loginlogo'), C.logoBig || C.logo]]) { if (!img) continue; img.addEventListener('error', () => img.remove(), { once: true }); if (url) img.src = url; else if (img.complete && !img.naturalWidth) img.remove(); }
    try { showApp((await api('/me')).name); } catch { showLogin(); }
  })();
})();
