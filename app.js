// ===== 工具 =====
const KEY = 'travel-log-v1';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 文字中的網址 → 短短的「🔗 網站名稱」連結，避免長網址撐破版面
const URL_RE = /https?:\/\/[^\s<>"'，。）)]+/g;
const urlHost = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return '連結'; } };
const linkify = s => esc(s).replace(URL_RE, u => { const raw = u.replace(/&amp;/g, '&'); return `<a class="urlchip" href="${esc(raw)}" target="_blank" rel="noopener">${ic('link')}${esc(urlHost(raw))}</a>`; });
const pad = n => String(n).padStart(2, '0');
const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const WEEK = '日一二三四五六';
const ic = name => `<svg class="ic"><use href="#ic-${name}"/></svg>`;
const CITY = {
  busan: { name: '釜山', flag: ic('kr') },
  fukuoka: { name: '福岡', flag: ic('jp') },
  move: { name: '移動', flag: ic('ferry') },
};
const cityTag = c => CITY[c] ? `<span class="city ${c}">${CITY[c].flag} ${CITY[c].name}</span>` : '';
const empty = (msg, icon = 'suitcase') =>
  `<div class="empty"><svg><use href="#i-${icon}"/></svg><p>${msg}</p></div>`;
const fmtDate = s => {
  if (!s) return '';
  const d = new Date(s + 'T00:00');
  return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`;
};
const toMin = t => { const [h, m] = (t || '0:0').split(':').map(Number); return h * 60 + m; };
const addDays = (s, n) => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayDiff = (a, b) => Math.round((new Date(a + 'T00:00') - new Date(b + 'T00:00')) / 864e5);

// ===== 資料層 =====
const DEFAULT_RATES = { KRW: 0.023, JPY: 0.21 }; // 1 單位外幣 = ? TWD（約略值，可在「更多」更新）

function newTrip(name = '釜山 × 福岡') {
  return migrate({ id: uid(), name, currency: 'TWD', start: '', end: '', budget: 0 });
}
function migrate(t) {
  t.members ||= []; t.prep ||= []; t.plan ||= []; t.money ||= []; t.bookings ||= []; t.info ||= []; t.daigou ||= []; t.taxfree ||= [];
  t.currency = (t.currency || 'TWD').toUpperCase();
  if (!t.rates) t.rates = t.currency === 'TWD' ? { ...DEFAULT_RATES } : {};
  return t;
}

let db;
try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
if (!db || !db.trips?.length) {
  const t = newTrip();
  db = { current: t.id, trips: [t] };
}
db.trips.forEach(migrate);

function save(fromCloud = false) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { toast('儲存失敗：手機空間不足或在無痕模式'); }
  if (!fromCloud && typeof cloudDirty === 'function') cloudDirty();
}
const trip = () => db.trips.find(t => t.id === db.current) || db.trips[0];
const memberName = id => trip().members.find(m => m.id === id)?.name ?? '（已刪除）';

// ===== 幣別 =====
const base = () => trip().currency || 'TWD';
const CURS = () => [...new Set([base(), ...Object.keys(trip().rates || {})])];
const rateOf = cur => (!cur || cur === base()) ? 1 : (trip().rates?.[cur] ?? 1);
const toBase = r => r.amount * rateOf(r.cur);
const NO_DEC = ['TWD', 'KRW', 'JPY'];
const fmtCur = (n, cur) =>
  `${cur} ${Number(n || 0).toLocaleString('zh-TW', { maximumFractionDigits: NO_DEC.includes(cur) ? 0 : 2 })}`;
const money = n => fmtCur(n, base());

// 依當天行程城市猜幣別：只有福岡→JPY、只有釜山→KRW，否則用上次的
function guessCur(date) {
  const cs = new Set(trip().plan.filter(p => p.date === date).map(p => p.city));
  const has = c => CURS().includes(c);
  if (cs.has('fukuoka') && !cs.has('busan') && has('JPY')) return 'JPY';
  if (cs.has('busan') && !cs.has('fukuoka') && has('KRW')) return 'KRW';
  return db.lastCur && has(db.lastCur) ? db.lastCur : base();
}

// ===== 提示 / 復原 / 分享 =====
let toastTimer;
function toast(msg, action, onAction, ms = 4500) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.innerHTML = `<span>${msg}</span>` + (action ? `<button type="button">${action}</button>` : '');
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  const hide = () => el.classList.remove('show');
  if (action) el.querySelector('button').onclick = () => { onAction(); hide(); };
  clearTimeout(toastTimer); toastTimer = setTimeout(hide, ms);
}

function removeWithUndo(key, id, label) {
  const t = trip(), idx = t[key].findIndex(x => x.id === id);
  if (idx < 0) return;
  const [item] = t[key].splice(idx, 1);
  save(); render(); navigator.vibrate?.(10);
  toast(`已刪除「${esc(label)}」`, '復原', () => { t[key].splice(idx, 0, item); save(); render(); });
}

async function copyText(text, msg = '已複製') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast(msg);
}
async function shareText(text, title) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  copyText(text, '已複製，可以貼到 LINE 給旅伴');
}
async function saveFile(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ===== 分頁 + 轉場 =====
const PLANE = `<svg viewBox="0 0 74 40"><g stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round">
  <path d="M4 20 q4 -8 46 -6 q16 1 18 6 q-2 5 -18 6 q-42 2 -46 -6 Z" fill="var(--card)"/>
  <path d="M28 17 l-8 -14 h9 l15 14 M28 23 l-8 14 h9 l15 -14 M6 18 l-4 -10 h6 l8 10" fill="var(--coral)"/>
  <path d="M52 17 h5 M44 17 h5" fill="none"/></g></svg>`;

function flyBanner(text) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $$('.flyer').forEach(f => f.remove());
  const f = document.createElement('div');
  f.className = 'flyer';
  f.innerHTML = `<span class="banner">${esc(text)}</span><span class="rope"></span>${PLANE}`;
  f.addEventListener('animationend', () => f.remove());
  document.body.appendChild(f);
}

$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.classList.contains('active')) return;
  $$('#tabs button').forEach(x => x.classList.toggle('active', x === b));
  $$('.tab').forEach(s => s.classList.remove('active', 'entering'));
  const sec = $('#tab-' + b.dataset.tab);
  document.body.dataset.tab = b.dataset.tab;
  render();
  sec.classList.add('active');
  void sec.offsetWidth;
  sec.classList.add('entering');
  setTimeout(() => sec.classList.remove('entering'), 1000);
  window.scrollTo({ top: 0 });
  setPageTitle(b.dataset.tab);
  navigator.vibrate?.(8);
});
const goTab = name => $(`#tabs [data-tab=${name}]`).click();
const scrollToEl = el => el?.scrollIntoView({ behavior: 'smooth', block: 'start' });

// ===== 旅程切換 =====
$('#tripSelect').addEventListener('change', e => { db.current = e.target.value; save(); resetForms(); render(); });
$('#newTripBtn').addEventListener('click', () => {
  const name = prompt('新旅程名稱'); if (!name?.trim()) return;
  const t = newTrip(name.trim()); db.trips.push(t); db.current = t.id; save(); resetForms(); render();
  goTab('settings');
  toast('新旅程建立好了，先設定日期和成員吧！');
});

// ===== 前置作業 =====
const PREP_TEMPLATE = [
  ['護照（效期 6 個月以上）', '證件'], ['確認韓國入境規定（K-ETA / 入境卡）', '證件'], ['填寫 Visit Japan Web', '證件'],
  ['旅遊平安險 / 不便險', '證件'], ['機票', '交通'], ['釜山 ⇄ 福岡 渡輪 / 機票', '交通'], ['住宿訂房', '住宿'],
  ['韓國網路（eSIM / 網卡）', '網路'], ['日本網路（eSIM / 網卡）', '網路'], ['下載 Naver Map / Kakao Map', '網路'],
  ['下載 Papago 翻譯', '網路'], ['換韓元', '其他'], ['換日幣', '其他'], ['信用卡開通海外刷卡', '其他'],
  ['T-money 交通卡（釜山）', '交通'], ['IC 交通卡（福岡）', '交通'], ['韓國轉接頭（220V 圓腳）', '行李'],
  ['行動電源（隨身帶上機）', '行李'], ['常備藥品', '行李'],
];

$('#prepForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  trip().prep.push({ id: uid(), text: f.text.trim(), cat: f.cat, owner: f.owner, due: f.due, done: false });
  e.target.elements.text.value = ''; save(); render();
});
$('#prepTemplate').addEventListener('click', () => {
  const have = new Set(trip().prep.map(p => p.text));
  const add = PREP_TEMPLATE.filter(([x]) => !have.has(x))
    .map(([text, cat]) => ({ id: uid(), text, cat, owner: '', due: '', done: false }));
  if (!add.length) return toast('常用清單都已經加過了');
  trip().prep.push(...add); save(); render();
  const ids = new Set(add.map(a => a.id));
  toast(`已加入 ${add.length} 項`, '復原', () => { trip().prep = trip().prep.filter(p => !ids.has(p.id)); save(); render(); });
});
$('#prepList').addEventListener('click', e => {
  const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
  const p = trip().prep.find(x => x.id === id);
  if (e.target.matches('input[type=checkbox]')) {
    p.done = e.target.checked;
    if (p.done) navigator.vibrate?.(15);
    save(); render();
  } else if (e.target.matches('.del')) {
    removeWithUndo('prep', id, p.text);
  }
});

function renderPrep() {
  const list = trip().prep;
  const done = list.filter(p => p.done).length;
  $('#prepBar').style.width = list.length ? (done / list.length * 100) + '%' : '0';
  $('#prepStat').innerHTML = list.length
    ? (done === list.length ? `${ic('check')} 全部完成，可以出發了！` : `已完成 ${done} / ${list.length}`)
    : '';
  const today = todayStr();
  const sorted = [...list].sort((a, b) => a.done - b.done || (a.due || '9').localeCompare(b.due || '9'));
  $('#prepList').innerHTML = sorted.map(p => `
    <div class="item ${p.done ? 'done' : ''}" data-id="${p.id}">
      <input type="checkbox" ${p.done ? 'checked' : ''} aria-label="完成">
      <div class="main">
        <div class="title">${esc(p.text)}</div>
        <div class="sub"><span class="tag">${esc(p.cat)}</span>
          ${p.owner ? ic('user') + esc(memberName(p.owner)) : ''}
          ${p.due ? `<span class="${!p.done && p.due < today ? 'overdue' : ''}">　${ic('alarm')}${fmtDate(p.due)}</span>` : ''}
        </div>
      </div>
      <button class="icon del" title="刪除">${ic('x')}</button>
    </div>`).join('') || empty('行李箱還空空的～<br>先列出出發前要做的事，或按上面一鍵加入！', 'suitcase');
}

// ===== 行程 =====
// kind：spot 景點行程 / flight 航班 / transit 交通（mode：train ferry bus taxi walk）/ stay 住宿（date 入住、out 退房）
const MODE = { train: ['電車', 'train'], ferry: ['渡輪', 'ferry'], bus: ['巴士', 'bus'], pickup: ['機場接送', 'van'], taxi: ['計程車', 'taxi'], walk: ['步行', 'walk'] };
const kindOf = p => p.kind || 'spot';
const isMove = p => kindOf(p) === 'flight' || kindOf(p) === 'transit';
const planCat = p => isMove(p) ? 'move' : kindOf(p);
const routeText = p => [p.from, p.to].filter(Boolean).join(' → ');
const planTitle = p => p.title || routeText(p) || (kindOf(p) === 'flight' ? '航班' : (MODE[p.mode] || MODE.train)[0]);
const kindIcon = p => kindOf(p) === 'flight' ? 'plane' : kindOf(p) === 'transit' ? (MODE[p.mode] || MODE.train)[1] : kindOf(p) === 'stay' ? 'bed' : 'pin';

function setPlanKind(kind) {
  const form = $('#planForm');
  form.className = form.className.replace(/kind-\w+/, 'kind-' + kind);
  $$('[data-k]', form).forEach(el => {
    const on = el.dataset.k.split(' ').includes(kind);
    el.hidden = !on; el.disabled = !on;
    $$('input', el).forEach(i => { i.disabled = !on; });
  });
  const ph = { spot: ['開始', '結束'], flight: ['起飛', '抵達'], transit: ['出發', '抵達'], stay: ['入住時間', '退房時間'] }[kind];
  form.elements.start.title = ph[0]; form.elements.end.title = ph[1];
  setCodeHint();
}
function setCodeHint() {
  const el = $('#planForm').elements, kind = $('#planForm [name=kind]:checked')?.value || 'spot';
  const pickup = kind === 'transit' && el.mode.value === 'pickup';
  $('#planForm').classList.toggle('auto-pub', kind === 'flight' || pickup);
  el.code.placeholder = kind === 'flight' ? '航班號，例如 BX794' : pickup ? '接送公司 / 預約編號' : '班次 / 路線（選填）';
  el.from.placeholder = pickup ? '上車地點，例如 金海機場' : kind === 'flight' ? '出發地，例如 桃園 TPE' : '出發地';
  el.to.placeholder = pickup ? '下車地點，例如 飯店' : kind === 'flight' ? '目的地，例如 金海 PUS' : '目的地';
  el.note.placeholder = pickup ? '司機電話 / 車牌 / 集合處' : '備註 / 訂位代號';
  el.title.placeholder = kind === 'stay' ? '飯店 / 民宿名稱' : '行程名稱';
  el.place.placeholder = kind === 'stay' ? '飯店地址（可開地圖）' : '地點（可開地圖）';
}
$('#planForm').addEventListener('change', e => {
  if (e.target.name === 'kind') setPlanKind(e.target.value);
  if (e.target.name === 'mode') setCodeHint();
});
function openPlanForm(open = true) {
  $('#planForm').classList.toggle('collapsed', !open);
  const b = $('#planAddToggle');
  b.classList.toggle('open', open);
  b.innerHTML = open ? `${ic('x')} 收起` : `${ic('plus')} 新增行程`;
}
$('#planAddToggle').addEventListener('click', () => {
  const open = $('#planForm').classList.contains('collapsed');
  openPlanForm(open);
  if (open) $('#planForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
function setPlanEditing(on) {
  $('#planFormTitle').textContent = on ? '編輯行程' : '新增行程';
  $('#planSubmit').textContent = on ? '更新行程' : '新增行程';
  $('#planCancel').hidden = !on;
  $('#planForm').classList.toggle('editing', on);
}
function resetPlanForm(keep = {}) {
  const form = $('#planForm'), el = form.elements;
  form.reset();
  el.id.value = '';
  el.date.value = keep.date || trip().start || todayStr();
  const kind = keep.kind || 'spot';
  form.querySelector(`[name=kind][value=${kind}]`).checked = true;
  setPlanKind(kind);
  if (keep.city !== undefined) el.city.value = keep.city;
  setPlanEditing(false);
}
$('#planForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target));
  const t = trip();
  for (const k of ['title', 'place', 'from', 'to', 'code', 'note']) if (typeof f[k] === 'string') f[k] = f[k].trim();
  if ((f.kind === 'flight' || f.kind === 'transit') && !f.from && !f.to) return toast('請填出發地或目的地');
  if (f.kind === 'stay' && f.out && f.out <= f.date) return toast('退房日期要比入住日期晚');
  if (f.kind !== 'stay' && f.end && f.end < f.start && !confirm('結束時間比開始早（跨午夜）？確定要儲存嗎？')) return;
  // 依類型清掉不用的欄位
  const rec = { kind: f.kind, date: f.date, start: f.start, end: f.end || '', note: f.note || '', ...(f.pub ? { pub: true } : {}) };
  if (f.kind === 'spot') Object.assign(rec, { city: f.city, title: f.title, place: f.place || '' });
  else if (f.kind === 'stay') Object.assign(rec, { city: f.city, title: f.title, place: f.place || '', out: f.out || '' });
  else Object.assign(rec, { from: f.from, to: f.to, code: f.kind === 'flight' ? (f.code || '').toUpperCase() : (f.code || ''), title: '', place: '',
    city: f.kind === 'flight' ? 'move' : f.city, ...(f.kind === 'transit' ? { mode: f.mode } : {}) });
  if (f.id) { const p = t.plan.find(x => x.id === f.id); for (const k of Object.keys(p)) if (k !== 'id') delete p[k]; Object.assign(p, rec); }
  else t.plan.push({ ...rec, id: uid() });
  save();
  toast(f.id ? '行程已更新' : `已加入 ${fmtDate(f.date)} ${esc(planTitle(rec))}`);
  resetPlanForm({ date: f.date, city: f.city, kind: f.kind });
  openPlanForm(false);
  if (planDay !== 'all') planDay = f.date;
  render();
});
$('#planCancel').addEventListener('click', () => { resetPlanForm(); openPlanForm(false); });

function editPlan(id) {
  const p = trip().plan.find(x => x.id === id), form = $('#planForm'), el = form.elements;
  const kind = kindOf(p);
  form.querySelector(`[name=kind][value=${kind}]`).checked = true;
  setPlanKind(kind);
  for (const k of ['city', 'date', 'start', 'end', 'title', 'place', 'note', 'from', 'to', 'code', 'out', 'id']) el[k].value = p[k] || '';
  el.mode.value = p.mode || 'train';
  el.pub.checked = !!p.pub;
  setCodeHint();
  setPlanEditing(true);
  openPlanForm(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function planClick(e) {
  const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
  if (e.target.matches('.del')) {
    const p = trip().plan.find(x => x.id === id);
    removeWithUndo('plan', id, p && planTitle(p));
  } else if (e.target.matches('.edit')) {
    if (!$('#tab-plan').classList.contains('active')) goTab('plan');
    editPlan(id);
  } else if (!e.target.closest('button')) openDetail(id);
}
$('#planList').addEventListener('click', planClick);
$('#todayList').addEventListener('click', planClick);
let planDay = '';
function showPlanDay(d, dir = 0) {
  if (!d || d === planDay) return;
  planDay = d; renderPlan();
  const list = $('#planList');
  if (dir) { list.classList.remove('slide-l', 'slide-r'); void list.offsetWidth; list.classList.add(dir > 0 ? 'slide-l' : 'slide-r'); }
  const bar = $('#dayChips'), c = bar.querySelector('.dchip.on');
  if (c) bar.scrollTo({ left: c.offsetLeft - bar.clientWidth / 2 + c.clientWidth / 2, behavior: 'smooth' });
  const top = bar.getBoundingClientRect().top + scrollY - 70;
  if (scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
}
document.addEventListener('click', e => {
  const b = e.target.closest('#tab-plan [data-day]'); if (!b || b.disabled) return;
  const d = b.dataset.day, ds = $$('#dayChips .dchip').map(x => x.dataset.day);
  showPlanDay(d, ds.indexOf(d) - ds.indexOf(planDay));
});
// 左右滑換天
let swipe = null;
$('#planList').addEventListener('touchstart', e => { const t = e.touches[0]; swipe = { x: t.clientX, y: t.clientY }; }, { passive: true });
$('#planList').addEventListener('touchend', e => {
  if (!swipe || planDay === 'all') return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y; swipe = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
  const ds = $$('#dayChips .dchip').map(x => x.dataset.day).filter(d => d !== 'all'), i = ds.indexOf(planDay);
  const to = ds[i + (dx < 0 ? 1 : -1)]; if (to) showPlanDay(to, dx < 0 ? 1 : -1);
}, { passive: true });
let planView = (() => { try { return localStorage.getItem('tl-plan-view') || 'all'; } catch { return 'all'; } })();
$('#planFilter').addEventListener('click', e => {
  const v = e.target.closest('[data-view]')?.dataset.view; if (!v) return;
  planView = v; try { localStorage.setItem('tl-plan-view', v); } catch {}
  renderPlan();
});

const sortedPlan = () => [...trip().plan].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

// ===== 驚喜模式：只有規劃者看得到未來的行程，旅伴每天 00:00 解鎖今天和明天 =====
// 誰是規劃者記在這支手機（db.planner），不會同步；其他裝置輸入密碼即可成為規劃者
let surprisePreview = false;
const surpriseOn = (t = trip()) => !!t.surprise?.on;
const isPlanner = (t = trip()) => !surpriseOn(t) || (!!db.planner?.[t.id] && !surprisePreview);
// 航班、機場接送一律公開（大家要知道幾點集合），其他行程可個別勾「不隱藏」
const autoPublic = p => kindOf(p) === 'flight' || (kindOf(p) === 'transit' && p.mode === 'pickup');
const isPublic = p => !!p.pub || autoPublic(p);
// 旅伴看得到到哪一天：今天＋明天（每天 00:00 多解鎖一天）
const AHEAD = 1;
const revealUntil = () => addDays(todayStr(), AHEAD);
const unlockDate = d => addDays(d, -AHEAD);
const isLocked = (p, t = trip()) => !isPlanner(t) && !isPublic(p) && p.date > revealUntil();
const lockedCount = (t = trip()) => t.plan.filter(p => !isPublic(p) && p.date > revealUntil()).length;
async function pinHash(pin, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function unlockIn(date) {
  let m = Math.max(0, Math.round((new Date(unlockDate(date) + 'T00:00') - new Date()) / 6e4));
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  return [d && `${d} 天`, h && `${h} 小時`, `${m} 分`].filter(Boolean).join(' ');
}
const lockedCard = (d, n) => `<div class="locked-day">
  <span class="ld-ic">${ic('gift')}</span>
  <div><b>${n} 個神秘行程</b><small>${fmtDate(unlockDate(d))} 00:00 解鎖・還有 ${unlockIn(d)}</small></div>
  ${ic('lock')}
</div>`;
const mapLink = place => /^https?:\/\//i.test(place || '')
  ? `<a href="${esc(place)}" target="_blank" rel="noopener">${ic('link')}${esc(urlHost(place))}</a>`
  : place
  ? `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}" target="_blank" rel="noopener">${ic('pin')}${esc(place)}</a>` : '';
// Google 地圖在韓國無法導航，釜山的行程多給一個 Naver 地圖
const naverLink = p => p.city === 'busan' && p.place && !/^https?:\/\//i.test(p.place)
  ? ` <a class="mini naver" data-q="${esc(p.place)}" href="https://map.naver.com/p/search/${encodeURIComponent(p.place)}" target="_blank" rel="noopener">Naver</a>` : '';

const planBtns = `<div class="btns">
      <button class="icon edit" title="編輯">${ic('pencil')}</button>
      <button class="icon del" title="刪除">${ic('x')}</button>
    </div>`;
function planItem(p, cls = '') {
  const kind = kindOf(p);
  if (kind === 'flight') {
    return `<div class="item flight ${cls}" data-id="${p.id}">
      <div class="fl-top"><span class="fl-tag">${ic('plane')} FLIGHT</span>${p.code ? `<b class="fl-code">${esc(p.code)}</b>` : ''}</div>
      <div class="fl-route">
        <div class="fl-pt"><span class="fl-city">${esc(p.from || '—')}</span><span class="fl-time">${esc(p.start)}</span></div>
        <div class="fl-path">${ic('plane')}</div>
        <div class="fl-pt r"><span class="fl-city">${esc(p.to || '—')}</span><span class="fl-time">${esc(p.end || '')}</span></div>
      </div>
      ${p.note ? `<div class="sub">${linkify(p.note)}</div>` : ''}
      ${planBtns}
    </div>`;
  }
  // 一般卡片：最上面一行是時間（開始、結束、多久），下面是名稱、地點、備註
  const chip = (html, c = '') => html ? `<span class="pchip ${c}">${html}</span>` : '';
  const cityChip = c => CITY[c] ? chip(`<i class="dot ${c}"></i>${CITY[c].name}`, 'city-chip') : '';
  const links = pl => pl ? `<div class="pplace">${ic('pin')}<span>${esc(/^https?:\/\//i.test(pl) ? urlHost(pl) : pl)}</span></div>` : '';
  const go = `<span class="pgo" aria-hidden="true">${ic('arrow')}</span>`;
  const card = (k, time, ttl, chips, place, note, extra = '') => `<div class="item pi ${k} ${extra} ${cls}" data-id="${p.id}">
      <div class="pbody">
        <div class="ptime">${time}</div>
        <div class="ptitle">${ttl}</div>
        ${chips.some(Boolean) ? `<div class="pmeta">${chips.join('')}</div>` : ''}
        ${links(place)}
        ${note ? `<div class="pnote">${linkify(note)}</div>` : ''}
      </div>
      ${go}${planBtns}
    </div>`;
  // 交通、續住：細細一行，不搶主要行程的位置
  const slim = (k, icon, ttl, sub, extra = '') => `<div class="item pi ${k} slim ${extra} ${cls}" data-id="${p.id}">
      <div class="pbody"><span class="sl-ic">${ic(icon)}</span><div class="sl-main"><div class="ptitle">${ttl}</div><div class="sl-sub">${sub}</div></div></div>
      ${go}${planBtns}
    </div>`;
  if (kind === 'transit') {
    const [mName, mIc] = MODE[p.mode] || MODE.train, d = durText(p.start, p.end);
    return slim('transit', mIc, esc(routeText(p) || mName),
      `<b>${esc(p.start)}${p.end ? ' – ' + esc(p.end) : ''}</b>・${mName}${p.code ? ' ' + esc(p.code) : ''}${d ? '・' + d : ''}`);
  }
  if (kind === 'stay' && p.cont) {
    const last = p.date === p.out;
    return slim('stay', 'bed', esc(p.title),
      last ? `<b>今天退房${p.end ? ' ' + esc(p.end) : ''}</b>` : `今晚也住這裡・續住第 ${dayDiff(p.date, p.out) * -1} 晚`, 'cont');
  }
  if (kind === 'stay') {
    const nights = p.out ? dayDiff(p.out, p.date) : 0;
    const outTxt = p.out ? `住 ${nights} 晚・${fmtDate(p.out).replace(/（.）/, '')} 退房${p.end ? ' ' + esc(p.end) : ''}` : (p.end ? `退房 ${esc(p.end)}` : '');
    return card('stay', `<b>${esc(p.start)}</b><span>入住</span>`, linkify(p.title), [cityChip(p.city), chip(outTxt, 'soft')], p.place, p.note);
  }
  const d = durText(p.start, p.end);
  return card('spot', `<b>${esc(p.start)}</b>${p.end ? `<span>– ${esc(p.end)}</span>` : ''}${d ? `<em>${d}</em>` : ''}`,
    linkify(p.title), [cityChip(p.city)], p.place, p.note);
}

// 多久：1 小時 30 分
function durText(a, b) {
  if (!a || !b || b <= a) return '';
  const m = toMin(b) - toMin(a), h = Math.floor(m / 60), r = m % 60;
  return [h && `${h} 小時`, r && `${r} 分`].filter(Boolean).join(' ');
}
const gapText = m => [Math.floor(m / 60) && `${Math.floor(m / 60)} 小時`, m % 60 && `${m % 60} 分`].filter(Boolean).join(' ');

// 一天的行程照時間排：上午／中午／下午／晚上分段，兩站中間標出空檔或時間重疊，今天會插一條「現在」
function dayFlow(items, d, clsOf) {
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const period = m => m < 11 * 60 ? '上午' : m < 14 * 60 ? '中午' : m < 18 * 60 ? '下午' : '晚上';
  let out = '', lastPer = '', prevEnd = null, nowDone = d !== todayStr(now);
  const nowLine = () => `<div class="pnow"><span>現在 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}</span></div>`;
  items.forEach((p, i) => {
    const cls = clsOf(p, i);
    if (p.cont) { out += planItem(p, cls); return; }
    const s = toMin(p.start), k = kindOf(p);
    if (prevEnd != null) {
      if (s < prevEnd) out += `<div class="pgap warn">${ic('clock')}和上一站重疊 ${gapText(prevEnd - s)}</div>`;
      else if (s - prevEnd >= 30) out += `<div class="pgap">空檔 ${gapText(s - prevEnd)}</div>`;
    }
    if (!nowDone && s > nowMin) { out += nowLine(); nowDone = true; }
    const per = period(s);
    if (per !== lastPer) { out += `<div class="pperiod">${per}</div>`; lastPer = per; }
    out += planItem(p, cls);
    const e = p.end && p.end > p.start && k !== 'stay' ? toMin(p.end) : s;
    prevEnd = Math.max(prevEnd ?? 0, e);
  });
  if (!nowDone && items.some(p => !p.cont)) out += nowLine();
  return out;
}

function renderPlan() {
  const planner = isPlanner(), on = surpriseOn();
  $('#planForm').hidden = !planner;
  $('#planAddToggle').hidden = !planner;
  $('#planForm').classList.toggle('surprise-on', on);
  $('#surpriseBanner').innerHTML = !on ? '' : planner
    ? `<div class="s-banner">${ic('gift')}<span>驚喜模式中：旅伴看不到 <b>${lockedCount()}</b> 個未來行程，每天 00:00 解鎖今天和明天的</span><button type="button" class="link" data-sp="preview">旅伴視角</button></div>`
    : surprisePreview
      ? `<div class="s-banner preview">${ic('people')}<span>旅伴視角預覽中</span><button type="button" class="link" data-sp="endpreview">結束預覽</button></div>`
      : `<div class="s-banner">${ic('gift')}<span>行程是驚喜！每天 00:00 解鎖今天和明天的行程</span></div>`;
  const all = sortedPlan();
  $('#planList').classList.toggle('no-edit', !planner); $('#todayList').classList.toggle('no-edit', !planner);
  const vis = all.filter(p => !isLocked(p));
  const nOf = c => vis.filter(p => planCat(p) === c).length;
  $('#planFilter').innerHTML = all.length ? [['all', '全部', vis.length, 'map'], ['spot', '景點', nOf('spot'), 'pin'], ['stay', '住宿', nOf('stay'), 'bed'], ['move', '交通', nOf('move'), 'plane']]
    .map(([v, l, n, i]) => `<button type="button" data-view="${v}" class="${planView === v ? 'on' : ''}">${ic(i)}${l}<small>${n}</small></button>`).join('') : '';
  const list = all.filter(p => planView === 'all' || planCat(p) === planView);
  const byDay = {};
  list.forEach(p => (byDay[p.date] ||= []).push(p));
  // 連住多晚：入住日之後到退房日，每天都顯示一張「續住 / 退房」卡片
  list.forEach(p => {
    if (kindOf(p) !== 'stay' || !p.out || p.out <= p.date) return;
    const pub = isPublic(p) || p.date <= revealUntil();
    for (let d = addDays(p.date, 1); d <= p.out; d = addDays(d, 1))
      (byDay[d] ||= []).unshift({ ...p, date: d, cont: true, pub });
  });
  const days = Object.keys(byDay).sort(), start = trip().start, today = todayStr();
  const dayNo = d => start ? dayDiff(d, start) + 1 : 0;
  // 一次看一天：預設今天，旅程還沒開始就看第一天；「總覽」看全部
  const sel = planDay === 'all' || days.includes(planDay) ? planDay : days.includes(today) ? today : (days.find(d => d >= today) || days[0] || '');
  planDay = sel;
  const cityOf = d => { try { return citiesOn(d).slice(-1)[0] || ''; } catch { return ''; } };
  $('#dayChips').innerHTML = days.length > 1 ? `<button type="button" class="dchip all ${sel === 'all' ? 'on' : ''}" data-day="all">${ic('map')}<span>總覽</span></button>` + days.map(d => {
    const dt = new Date(d + 'T00:00'), n = dayNo(d);
    return `<button type="button" class="dchip ${d === sel ? 'on' : ''} ${d === today ? 'today' : ''}" data-day="${d}">
      <small>${n > 0 ? `D${n}` : `${dt.getMonth() + 1}月`}</small><b>${dt.getDate()}</b><span>${WEEK[dt.getDay()]}</span><i class="dot ${cityOf(d)}"></i></button>`;
  }).join('') : '';
  const shown = sel === 'all' || days.length < 2 ? days : [sel];
  const at = days.indexOf(sel), prevD = days[at - 1], nextD = days[at + 1];
  $('#planList').classList.toggle('one-day', shown.length === 1 && days.length > 1);
  $('#planList').innerHTML = shown.map(d => {
    const n = dayNo(d), allItems = byDay[d], items = allItems.filter(p => !isLocked(p)), hidden = allItems.length - items.length;
    const cities = hidden ? [] : [...new Set(items.map(p => p.city).filter(c => c && c !== 'move' && CITY[c]))];
    const s = items.filter(p => planCat(p) === 'spot').length, h = items.filter(p => planCat(p) === 'stay').length, m = items.filter(isMove).length;
    const one = shown.length === 1 && days.length > 1;
    return `<div class="day-head day-cover" id="day-${d}">
        <div class="dc-no"><small>DAY</small><b>${n > 0 ? n : '–'}</b></div>
        <div class="dc-main">
          <div class="dc-date">${fmtDate(d)}</div>
          <div class="dc-meta">${cities.map(c => `<span class="stamp ${c}">${CITY[c].name}</span>`).join('')}
            <span class="muted count">${hidden ? ic('lock') + ' 未解鎖' : [s && `${s} 站`, h && '住宿', m && `${m} 段交通`].filter(Boolean).join('・')}</span></div>
        </div>
        ${one ? `<div class="dc-nav"><button type="button" class="icon prev" data-day="${prevD || ''}" ${prevD ? '' : 'disabled'} title="前一天">${ic('arrow')}</button><button type="button" class="icon" data-day="${nextD || ''}" ${nextD ? '' : 'disabled'} title="下一天">${ic('arrow')}</button></div>` : ''}
      </div>
      ${items.length ? `<div class="timeline${cities.length > 1 ? ' multi' : ''}">${dayFlow(items, d, p => planner && on && !isPublic(p) && d > revealUntil() ? 'secret' : '')}</div>` : ''}
      ${hidden ? lockedCard(d, hidden) : ''}
      ${one && nextD ? `<button type="button" class="day-next" data-day="${nextD}">下一天・D${dayNo(nextD)} ${fmtDate(nextD)} ${ic('arrow')}</button>` : ''}`;
  }).join('') || (all.length ? empty('這個分類還沒有東西', 'compass') : empty('還沒有行程～<br>從上面加入第一站吧！', 'torii'));
  try { renderPlanWeather(); } catch {} // 日期旁的小天氣（天氣區塊還沒載入時略過）
}

// ===== 即時行程 =====
function liveState(now = new Date()) {
  const today = todayStr(now), nowMin = now.getHours() * 60 + now.getMinutes();
  const todays = sortedPlan().filter(p => p.date === today);
  const endOf = (p, i) => {
    if (p.end && p.end > p.start) return toMin(p.end);
    if (p.end) return 24 * 60; // 跨午夜：今天內都算進行中
    return todays[i + 1] ? toMin(todays[i + 1].start) : toMin(p.start) + 60;
  };
  let current = null, next = null;
  todays.forEach((p, i) => {
    if (toMin(p.start) <= nowMin && nowMin < endOf(p, i)) current = p;
    if (!next && toMin(p.start) > nowMin) next = p;
  });
  if (!next) next = sortedPlan().find(p => p.date > today) || null;
  return { todays, current, next, nowMin, endOf };
}

function countdown(p, now) {
  let m = Math.round((new Date(`${p.date}T${p.start}`) - now) / 6e4);
  if (m < 0) return '';
  const d = Math.floor(m / 1440); m -= d * 1440;
  const h = Math.floor(m / 60); m -= h * 60;
  return [d && `${d} 天`, h && `${h} 小時`, `${m} 分`].filter(Boolean).join(' ') + '後出發';
}

function pass({ label, title, sub = '', extra = '', city = '', stubTop, stubMid, stubBot = '', cls = '' }) {
  return `<div class="pass ${cls} ${city}">
    <div class="pass-main">
      <div class="label">${label}</div>
      <div class="big">${title}</div>
      ${sub ? `<div class="muted">${sub}</div>` : ''}
      ${extra}
    </div>
    <div class="pass-stub">
      <div class="stub-k">${stubTop}</div>
      <div class="stub-v">${stubMid}</div>
      ${stubBot ? `<div class="stub-t">${stubBot}</div>` : ''}
    </div>
  </div>`;
}

function upCard(p, mode, extra = '') {
  const k = kindOf(p), [mName] = MODE[p.mode] || MODE.train;
  const label = mode === 'now'
    ? `<span class="live-dot"></span>${isMove(p) ? '移動中' : k === 'stay' ? '入住中' : '正在進行'}`
    : `${ic(kindIcon(p))}${k === 'flight' ? '下一班飛機' : isMove(p) ? '下一段交通' : k === 'stay' ? '入住' : '下一站'}`;
  const when = `${p.date === todayStr() ? '今天' : fmtDate(p.date)} ${esc(p.start)}${p.end ? ' – ' + esc(p.end) : ''}`;
  const sub = k === 'flight' ? [p.code, routeText(p)].filter(Boolean).map(esc).join('・') : k === 'transit' ? [mName, p.code].filter(Boolean).map(esc).join('・') : '';
  const place = p.place && !/^https?:\/\//i.test(p.place) ? p.place : '';
  const nav = p.place ? (/^https?:\/\//i.test(p.place) ? p.place : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.place)}`) : '';
  return `<div class="up ${mode} ${k} ${p.city || ''}" data-id="${p.id}">
    <div class="up-k">${label}${CITY[p.city] && p.city !== 'move' ? `<span class="up-city"><i class="dot ${p.city}"></i>${CITY[p.city].name}</span>` : ''}</div>
    <div class="up-title">${esc(planTitle(p))}</div>
    <div class="up-when">${when}${sub ? `<span>${sub}</span>` : ''}</div>
    ${place ? `<div class="up-place">${ic('pin')}<span>${esc(place)}</span></div>` : ''}
    ${extra}
    <div class="up-btns">
      ${nav ? `<a class="btn primary" href="${esc(nav)}" target="_blank" rel="noopener">${ic('compass')}地圖</a>` : ''}
      ${naverLink(p) ? `<a class="btn naver" data-q="${esc(p.place)}" href="https://map.naver.com/p/search/${encodeURIComponent(p.place)}" target="_blank" rel="noopener">Naver 地圖</a>` : ''}
      <button type="button" class="btn soft" data-detail="${p.id}">詳細</button>
    </div>
  </div>`;
}
function stubOf(p) {
  if (kindOf(p) === 'flight') return { stubTop: ic('plane'), stubMid: '航班' };
  if (kindOf(p) === 'transit') { const [n, i] = MODE[p.mode] || MODE.train; return { stubTop: ic(i), stubMid: n }; }
  if (kindOf(p) === 'stay') return { stubTop: ic('bed'), stubMid: '住宿' };
  const c = CITY[p.city];
  return { stubTop: c ? c.flag : ic('pin'), stubMid: c ? c.name : '行程' };
}
function renderLive() {
  const now = new Date(), t = trip(), today = todayStr(now);
  $('#clock').innerHTML = `${ic('clock')} ${fmtDate(today)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const { todays, current, next, nowMin, endOf } = liveState(now);
  let html = '';

  renderCover(now);
  if (current) {
    const total = Math.max(1, endOf(current, todays.indexOf(current)) - toMin(current.start));
    const pct = Math.min(100, (nowMin - toMin(current.start)) / total * 100);
    html += upCard(current, 'now', `<div class="up-prog"><i style="width:${pct}%"></i></div>`);
  }
  if (next && isLocked(next)) {
    html += `<div class="up mystery">
      <div class="up-k">${ic('gift')}<span>下一站・神秘行程</span></div>
      <div class="up-title">還不能說的驚喜</div>
      <div class="up-when">${fmtDate(unlockDate(next.date))} 00:00 解鎖</div>
      <div class="up-pill">${ic('hourglass')}還有 ${unlockIn(next.date)}</div>
    </div>`;
  } else if (next) {
    html += upCard(next, 'next', `<div class="up-pill">${ic('hourglass')}${countdown(next, now)}</div>`);
  }
  $('#liveBox').innerHTML = html || empty('目前沒有進行中或即將到來的行程<br>去「行程」排一下吧！', 'camera');

  $('#nearBox').innerHTML = nearbyHtml(); hydratePhotos($('#nearBox'));
  const bk = t.bookings.filter(b => b.date === today);
  $('#bookingToday').innerHTML = bk.length ? `<h3>今日訂位</h3>${bk.map(bookingItem).join('')}` : '';

  $('#todayList').innerHTML = todays.length
    ? `<div class="timeline">${dayFlow(todays, today, (p, i) => p === current ? 'now' : endOf(p, i) <= nowMin ? 'past' : '')}</div>`
    : empty('今天沒有排行程，自由活動～', 'umbrella');
}
setInterval(() => { if ($('#tab-live').classList.contains('active') && !document.hidden) renderLive(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderLive(); });
$('#bookingToday').addEventListener('click', bookingClick);

// 匯率換算器
function renderConverter() {
  const a = parseFloat($('#convAmt').value), from = $('#convCur').value;
  if (!a || !from) { $('#convOut').innerHTML = `<span class="muted">輸入金額，馬上換算成其他幣別</span>`; return; }
  const inBase = a * rateOf(from);
  $('#convOut').innerHTML = CURS().filter(c => c !== from).map(c =>
    `<div class="conv-line"><span>${c}</span><b>${fmtCur(inBase / rateOf(c), c).replace(c + ' ', '')}</b></div>`).join('');
}
$('#convAmt').addEventListener('input', renderConverter);
$('#convCur').addEventListener('change', renderConverter);

// ===== 記帳 =====
function updateAmtPreview() {
  const el = $('#moneyForm').elements, a = parseFloat(el.amount.value), cur = el.cur.value;
  $('#amtPreview').textContent = a && cur && cur !== base() ? `≈ ${money(a * rateOf(cur))}` : '';
}
$('#moneyForm').elements.amount.addEventListener('input', updateAmtPreview);
$('#moneyForm').elements.cur.addEventListener('change', updateAmtPreview);
$('#moneyForm').elements.date.addEventListener('change', e => {
  if (!$('#moneyForm').elements.id.value) { $('#moneyForm').elements.cur.value = guessCur(e.target.value); updateAmtPreview(); }
});

function setMoneyEditing(on) {
  $('#moneyFormTitle').textContent = on ? '編輯紀錄' : '記一筆';
  $('#moneySubmit').textContent = on ? '更新' : '儲存';
  $('#moneyReset').textContent = on ? '取消編輯' : '清除';
  $('#moneyDel').hidden = !on;
  $('#moneyForm').classList.toggle('editing', on);
}
// 完整重設（清除 / 取消編輯 / 換旅程）
function resetMoneyForm() {
  const form = $('#moneyForm'), el = form.elements;
  form.reset();
  el.id.value = '';
  el.date.value = todayStr();
  el.cur.value = guessCur(todayStr());
  setMoneyEditing(false); updateAmtPreview();
}
$('#moneyReset').addEventListener('click', resetMoneyForm);

$('#moneyForm').addEventListener('submit', e => {
  e.preventDefault();
  const el = e.target.elements, f = Object.fromEntries(new FormData(e.target));
  const amount = parseFloat(f.amount);
  if (!(amount > 0)) return toast('金額要大於 0');
  const rec = { type: f.type, date: f.date, title: f.title.trim(), cat: f.cat, amount, cur: f.cur || base(),
    pay: f.pay };
  const t = trip();
  if (f.id) Object.assign(t.money.find(x => x.id === f.id), rec); // 舊紀錄的付款人 / 分攤欄位保留不動
  else t.money.push({ id: uid(), ...rec });
  db.lastCur = rec.cur;
  save();
  toast(f.id ? '已更新' : `已記下 ${esc(rec.title)} ${fmtCur(amount, rec.cur)}`);
  navigator.vibrate?.(15);
  if (f.id) resetMoneyForm();
  else { // 連續記帳：保留日期、幣別，只清項目和金額
    el.title.value = ''; el.amount.value = ''; el.type.value = 'expense'; updateAmtPreview();
  }
  render();
});

$('#moneyList').addEventListener('click', e => {
  const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
  const t = trip(), r = t.money.find(x => x.id === id);
  if (!e.target.closest('button')) return e.target.closest('[data-id]').querySelector('.edit').click();
  if (e.target.matches('.del')) {
    removeWithUndo('money', id, r.title);
  } else if (e.target.matches('.edit')) {
    const el = $('#moneyForm').elements;
    for (const k of ['type', 'date', 'title', 'cat', 'amount', 'id']) el[k].value = r[k];
    el.cur.value = r.cur || base();
    el.pay.value = r.pay || '現金';
    setMoneyEditing(true); updateAmtPreview();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});
$('#moneyFilter').addEventListener('change', renderMoney);

const CAT_ICON = { 餐飲: 'bowl', 交通: 'train', 住宿: 'bed', 門票: 'ticket', 購物: 'bag', 前置費用: 'note', 其他: 'sparkle' };
const catIc = c => ic(CAT_ICON[c] || 'sparkle');

function renderMoney() {
  renderMoneySummary();
  const t = trip(), cat = $('#moneyFilter').value;
  const cats = [...new Set(t.money.map(r => r.cat))];
  $('#moneyFilter').innerHTML = '<option value="">全部分類</option>' +
    cats.map(c => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const list = t.money.filter(r => !cat || r.cat === cat);
  const sum = list.reduce((s, r) => s + (r.type === 'income' ? -1 : 1) * toBase(r), 0);
  $('#moneyTotal').textContent = list.length ? `${list.length} 筆・淨 ${money(sum)}` : '';

  const byDay = {};
  list.forEach(r => (byDay[r.date] ||= []).push(r));
  $('#moneyList').innerHTML = Object.keys(byDay).sort().reverse().map(d => {
    const day = byDay[d];
    const sub = day.reduce((s, r) => s + (r.type === 'income' ? 0 : toBase(r)), 0);
    return `<div class="money-day"><span>${d === todayStr() ? '今天・' : ''}${fmtDate(d)}</span><span>${money(sub)}</span></div>` +
      day.map(r => {
        const cur = r.cur || base();
        return `<div class="item mrow" data-id="${r.id}">
          <span class="m-ic">${catIc(r.cat)}</span>
          <div class="main">
            <div class="title">${esc(r.title)}</div>
            <div class="sub">${[esc(r.cat), r.type === 'income' ? '收入 / 退款' : '', esc(r.pay || '')].filter(Boolean).join('・')}</div>
          </div>
          <div class="amt ${r.type}">${r.type === 'income' ? '+' : ''}${fmtCur(r.amount, cur)}
            ${cur !== base() ? `<small>≈ ${money(toBase(r))}</small>` : ''}</div>
          <div class="btns">
            <button class="icon edit" title="編輯">${ic('pencil')}</button>
            <button class="icon del" title="刪除">${ic('x')}</button>
          </div>
        </div>`;
      }).join('');
  }).join('') || empty('錢包還沒動過～<br>記下第一筆吧！', 'fishcake');
}

// ===== 結算 =====
function computeSettle() {
  let expense = 0, income = 0;
  for (const r of trip().money) {
    if (r.type === 'income') income += toBase(r); else expense += toBase(r);
  }
  return { expense, income };
}

function renderSettle() {
  const t = trip(), { expense, income } = computeSettle();
  const net = expense - income;
  const days = t.start && t.end ? dayDiff(t.end, t.start) + 1 : 0;
  $('#settleStats').innerHTML = [
    [ic('coins') + '總花費', money(expense)], income ? [ic('refund') + '收入 / 退款', money(income)] : null, income ? [ic('receipt') + '淨花費', money(net)] : null,
    days > 0 ? [ic('calendar') + '平均每日', money(net / days)] : null,
    t.budget ? [ic('target') + '預算剩餘', `<span class="${t.budget - net < 0 ? 'neg' : 'pos'}">${money(t.budget - net)}</span>`] : null,
  ].filter(Boolean).map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');

  if (t.budget) {
    const pct = net / t.budget * 100;
    $('#budgetBox').innerHTML = `<div class="budget">
      <div class="budget-top"><span>預算使用</span><b class="${pct > 100 ? 'neg' : ''}">${pct.toFixed(0)}%</b></div>
      <div class="progress ${pct > 100 ? 'over' : ''}"><div style="width:${Math.min(100, pct)}%"></div></div>
      <small class="muted">${money(net)} / ${money(t.budget)}</small></div>`;
  } else $('#budgetBox').innerHTML = '';

  const expenses = t.money.filter(r => r.type !== 'income');
  const group = keyFn => {
    const m = {};
    expenses.forEach(r => { const k = keyFn(r); m[k] = (m[k] || 0) + toBase(r); });
    return Object.entries(m);
  };
  const cats = group(r => r.cat).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...cats.map(c => c[1]));
  $('#catTable').innerHTML = cats.length ? `<table><tr><th>分類</th><th>金額</th><th style="width:34%">占比</th></tr>
    ${cats.map(([c, v]) => `<tr><td>${catIc(c)} ${esc(c)}</td><td>${money(v)}</td>
      <td><div class="bar" style="width:${Math.max(8, v / max * 100)}%"></div>
      <small class="muted">${(v / expense * 100).toFixed(0)}%</small></td></tr>`).join('')}</table>` : '<p class="muted">尚無支出。</p>';

  const byCur = {};
  expenses.forEach(r => { const c = r.cur || base(); byCur[c] = (byCur[c] || 0) + r.amount; });
  const curs = Object.entries(byCur);
  $('#curTable').innerHTML = curs.length ? `<table><tr><th>幣別</th><th>原幣金額</th><th>約 ${base()}</th></tr>
    ${curs.map(([c, v]) => `<tr><td>${c === 'KRW' ? ic('kr') : c === 'JPY' ? ic('jp') : ic('coins')} ${c}</td>
      <td>${fmtCur(v, c).replace(c + ' ', '')}</td><td>${money(v * rateOf(c))}</td></tr>`).join('')}</table>` : '<p class="muted">尚無支出。</p>';

  const byDay = group(r => r.date).sort((a, b) => a[0].localeCompare(b[0]));
  $('#dayTable').innerHTML = byDay.length ? `<table><tr><th>日期</th><th>支出</th></tr>
    ${byDay.map(([d, v]) => `<tr><td>${fmtDate(d)}</td><td>${money(v)}</td></tr>`).join('')}</table>` : '<p class="muted">尚無支出。</p>';

  const foreign = CURS().filter(c => c !== base());
  $('#settleNote').textContent = foreign.length
    ? `外幣依「更多 → 匯率」換算：${foreign.map(c => `1 ${c} = ${rateOf(c)} ${base()}`).join('、')}` : '';
}

function settleText() {
  const t = trip(), { expense, income } = computeSettle();
  const net = expense - income, days = t.start && t.end ? dayDiff(t.end, t.start) + 1 : 0;
  const lines = [`【${t.name}】旅費統計`, `總花費 ${money(expense)}`];
  if (income) lines.push(`收入 / 退款 ${money(income)}`, `淨花費 ${money(net)}`);
  if (days > 0) lines.push(`平均每日 ${money(net / days)}`);
  if (t.budget) lines.push(`預算 ${money(t.budget)}，剩餘 ${money(t.budget - net)}`);
  const cats = {};
  t.money.filter(r => r.type !== 'income').forEach(r => { cats[r.cat] = (cats[r.cat] || 0) + toBase(r); });
  const list = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  if (list.length) { lines.push('', '— 分類 —'); list.forEach(([c, v]) => lines.push(`${c}：${money(v)}`)); }
  return lines.join('\n');
}
$('#shareSettle').addEventListener('click', () => {
  if (!trip().money.length) return toast('還沒有任何記帳');
  shareText(settleText(), `${trip().name} 花費統計`);
});

// ===== 更多：訂位資訊 =====
const BK = { flight: ['機票', 'plane'], ferry: ['渡輪', 'ferry'], hotel: ['住宿', 'bed'], ticket: ['票券', 'ticket'], other: ['其他', 'note'] };
function bookingItem(b) {
  const [label, icon] = BK[b.type] || BK.other;
  return `<div class="item booking" data-id="${b.id}">
    <div class="bk-ic">${ic(icon)}</div>
    <div class="main">
      <div class="title">${esc(b.title)}</div>
      <div class="sub"><span class="tag">${label}</span>${b.date ? fmtDate(b.date) : ''}${b.note ? '　' + linkify(b.note) : ''}</div>
      ${b.code ? `<button type="button" class="code" data-code="${esc(b.code)}">${ic('copy')} ${esc(b.code)}</button>` : ''}
    </div>
    <div class="btns">
      <button class="icon edit" title="編輯">${ic('pencil')}</button>
      <button class="icon del" title="刪除">${ic('x')}</button>
    </div>
  </div>`;
}
function bookingClick(e) {
  const code = e.target.closest('.code')?.dataset.code;
  if (code) return copyText(code, `已複製訂位代號 ${esc(code)}`);
  const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
  const b = trip().bookings.find(x => x.id === id);
  if (e.target.matches('.del')) removeWithUndo('bookings', id, b.title);
  else if (e.target.matches('.edit')) {
    if (!$('#tab-settings').classList.contains('active')) goTab('settings');
    const el = $('#bookingForm').elements;
    for (const k of ['type', 'date', 'title', 'code', 'note', 'id']) el[k].value = b[k] || '';
    $('#bookingSubmit').textContent = '更新';
    setTimeout(() => scrollToEl($('#sec-booking')), 50);
  }
}
$('#bookingList').addEventListener('click', bookingClick);
$('#bookingForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)), t = trip();
  const rec = { type: f.type, date: f.date, title: f.title.trim(), code: f.code.trim(), note: f.note.trim() };
  if (f.id) Object.assign(t.bookings.find(x => x.id === f.id), rec);
  else t.bookings.push({ id: uid(), ...rec });
  e.target.reset(); e.target.elements.id.value = ''; $('#bookingSubmit').textContent = '儲存';
  save(); render(); toast(f.id ? '訂位已更新' : '訂位已儲存');
});
function renderBookings() {
  const list = [...trip().bookings].filter(b => isPlanner() || !b.date || b.date <= revealUntil()).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  $('#bookingList').innerHTML = list.map(bookingItem).join('') ||
    '<p class="muted small">機票、渡輪、住宿的訂位代號存在這裡，當天會出現在「即時」頁，點一下就能複製。</p>';
}

// ===== 更多：匯率 =====
function renderRates() {
  const t = trip();
  $('#rateList').innerHTML = Object.entries(t.rates).map(([c, r]) => `
    <div class="rate-row" data-cur="${c}">
      <span class="rate-k">${c === 'KRW' ? ic('kr') : c === 'JPY' ? ic('jp') : ic('coins')} 1 ${c} =</span>
      <input type="number" step="any" min="0" inputmode="decimal" value="${r}" aria-label="${c} 匯率">
      <span>${base()}</span>
      <button type="button" class="icon del" title="刪除">${ic('x')}</button>
    </div>`).join('') || '<p class="muted small">還沒有外幣。</p>';
  $('#rateInfo').textContent = t.ratesAt ? `匯率更新於 ${t.ratesAt}` : '目前是預設的約略匯率，出發前記得按「線上更新匯率」。';
}
$('#rateList').addEventListener('change', e => {
  const cur = e.target.closest('[data-cur]')?.dataset.cur, v = parseFloat(e.target.value);
  if (!cur || !(v > 0)) return;
  trip().rates[cur] = v; save(); render(); toast(`已更新 ${cur} 匯率`);
});
$('#rateList').addEventListener('click', e => {
  if (!e.target.matches('.del')) return;
  const cur = e.target.closest('[data-cur]').dataset.cur, t = trip();
  if (t.money.some(r => r.cur === cur)) return toast(`有記帳用到 ${cur}，不能刪除`);
  const old = t.rates[cur]; delete t.rates[cur]; save(); render();
  toast(`已刪除 ${cur}`, '復原', () => { trip().rates[cur] = old; save(); render(); });
});
$('#rateForm').addEventListener('submit', e => {
  e.preventDefault();
  const el = e.target.elements, cur = el.cur.value.trim().toUpperCase(), r = parseFloat(el.rate.value);
  if (!/^[A-Z]{3}$/.test(cur)) return toast('幣別請用 3 個英文字母，例如 USD');
  if (cur === base()) return toast(`${cur} 是主要幣別`);
  if (!(r > 0)) return toast('匯率要大於 0');
  trip().rates[cur] = r; e.target.reset(); save(); render();
});
$('#rateFetch').addEventListener('click', async e => {
  const btn = e.currentTarget, t = trip();
  btn.disabled = true;
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base())}`);
    const data = await res.json();
    if (data.result !== 'success') throw 0;
    let n = 0;
    for (const c of Object.keys(t.rates)) {
      if (data.rates[c]) { t.rates[c] = +(1 / data.rates[c]).toPrecision(4); n++; }
    }
    t.ratesAt = new Date().toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' });
    save(); render(); toast(`已更新 ${n} 個幣別的匯率`);
  } catch { toast('更新失敗，請確認網路，或手動輸入匯率'); }
  btn.disabled = false;
});

// ===== 更多：旅程設定 / 成員 / 資料 =====
$('#tab-settings .jump').addEventListener('click', e => {
  const id = e.target.closest('[data-jump]')?.dataset.jump;
  if (id) scrollToEl(document.getElementById(id));
});
$('#tripForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target)), t = trip();
  if (f.start && f.end && f.end < f.start) return toast('回程日不能早於出發日');
  const cur = (f.currency || 'TWD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur)) return toast('幣別請用 3 個英文字母，例如 TWD');
  if (cur !== t.currency && Object.keys(t.rates).length &&
      !confirm(`改主要幣別後，匯率要改成「1 外幣 = ? ${cur}」，記得到匯率區更新。確定要改嗎？`)) return;
  delete t.rates[cur];
  Object.assign(t, { name: f.name.trim(), currency: cur, start: f.start, end: f.end, budget: +f.budget || 0 });
  save(); render(); flyBanner('已儲存');
});
$('#memberForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = new FormData(e.target).get('name').trim();
  if (!name) return;
  if (trip().members.some(m => m.name === name)) return toast(`已經有「${esc(name)}」了`);
  trip().members.push({ id: uid(), name });
  e.target.reset(); save(); render();
});
$('#memberList').addEventListener('click', e => {
  if (!e.target.matches('.del')) return;
  const id = e.target.closest('[data-id]').dataset.id, t = trip();
  removeWithUndo('members', id, memberName(id));
});
const fileName = s => s.replace(/[\\/:*?"<>|]/g, '_');
$('#exportBtn').addEventListener('click', () =>
  saveFile(`${fileName(trip().name)}-${todayStr()}.json`, JSON.stringify(trip(), null, 2)));
$('#exportAllBtn').addEventListener('click', () =>
  saveFile(`旅遊手帳備份-${todayStr()}.json`, JSON.stringify({ app: 'travel-log', trips: db.trips }, null, 2)));
$('#importFile').addEventListener('change', async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data.trips) ? data.trips : [data];
    if (!list.length || !list.every(t => t && Array.isArray(t.members) && Array.isArray(t.money))) throw 0;
    list.forEach(t => { t.id = uid(); delete t.sync; migrate(t); db.trips.push(t); });
    db.current = list[list.length - 1].id;
    save(); resetForms(); render(); toast(`已匯入 ${list.length} 個旅程`);
  } catch { toast('檔案格式不正確'); }
  e.target.value = '';
});
$('#deleteTripBtn').addEventListener('click', () => {
  if (!confirm(`確定刪除「${trip().name}」？所有旅伴的手機也會一起刪除，無法復原，建議先匯出備份。`)) return;
  const gone = trip();
  if (gone.sync) cloudStop(gone);
  db.trips = db.trips.filter(t => t.id !== db.current);
  if (!db.trips.length) db.trips.push(newTrip());
  db.current = db.trips[0].id; save(); resetForms(); render();
});

function renderSettings() {
  const t = trip(), el = $('#tripForm').elements;
  if (!$('#tripForm').contains(document.activeElement))
    for (const k of ['name', 'currency', 'start', 'end', 'budget']) el[k].value = t[k] || '';
  $('#memberList').innerHTML = t.members.map(m => `<div class="member-row" data-id="${m.id}">
      <span class="member-name">${ic('user')}${esc(m.name)}</span>
      <button class="icon del" title="刪除">${ic('x')}</button>
    </div>`).join('') || '<span class="muted">尚無成員</span>';
  renderBookings(); renderRates();
}


// ===== 更多：驚喜模式 =====
function renderSurprise() {
  const t = trip(), box = $('#surpriseBox'); if (!box) return;
  const on = surpriseOn(t), planner = !!db.planner?.[t.id];
  box.innerHTML = !on ? `
    <div class="s-head">${ic('gift')}<b>讓旅伴當天才知道行程</b></div>
    <p class="muted small">開啟後只有你看得到未來的行程；旅伴的手機會顯示「神秘行程」，每天 00:00 自動解鎖今天和明天的。航班和機場接送會自動公開，其他想讓大家知道的行程，可以個別勾「不隱藏這一項」。</p>
    <form class="s-form" data-sp-form="on">
      <input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" placeholder="設定規劃者密碼（4–8 位數字）" required autocomplete="new-password">
      <button>開啟驚喜模式</button>
    </form>`
  : planner ? `
    <div class="s-head">${ic('gift')}<b>驚喜模式開啟中・你是規劃者</b></div>
    <p class="muted small">旅伴目前看不到 <b>${lockedCount(t)}</b> 個行程。你的其他裝置（例如電腦）要看完整行程，在那台按「我是規劃者」輸入密碼即可。</p>
    <div class="actions">
      <button type="button" class="ghost" data-sp="preview">${ic('people')} 旅伴視角預覽</button>
      <button type="button" class="ghost" data-sp="off">關閉驚喜模式</button>
    </div>`
  : `
    <div class="s-head">${ic('lock')}<b>行程是驚喜</b></div>
    <p class="muted small">規劃者把行程藏起來了，每天 00:00 會解鎖今天和明天的行程。</p>
    <form class="s-form" data-sp-form="claim">
      <input name="pin" type="password" inputmode="numeric" maxlength="8" placeholder="我是規劃者：輸入密碼" required autocomplete="current-password">
      <button>解鎖</button>
    </form>`;
}
async function surpriseSubmit(form) {
  const t = trip(), pin = form.elements.pin.value.trim();
  if (form.dataset.spForm === 'on') {
    if (!/^\d{4,8}$/.test(pin)) return toast('密碼請用 4–8 位數字');
    const salt = uid() + uid();
    t.surprise = { on: true, salt, hash: await pinHash(pin, salt) };
    (db.planner ||= {})[t.id] = true;
    save(); render(); flyBanner('驚喜模式開啟');
    toast('記好密碼喔！換手機時要用它解鎖');
  } else {
    if (await pinHash(pin, t.surprise.salt) !== t.surprise.hash) { form.elements.pin.value = ''; return toast('密碼不對'); }
    (db.planner ||= {})[t.id] = true; surprisePreview = false;
    save(true); render(); toast('已解鎖，你是規劃者');
  }
}
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-sp-form]'); if (!f) return;
  e.preventDefault(); surpriseSubmit(f);
});
document.addEventListener('click', e => {
  const act = e.target.closest('[data-sp]')?.dataset.sp; if (!act) return;
  const t = trip();
  if (act === 'preview') { surprisePreview = true; render(); goTab('plan'); toast('現在看到的是旅伴的畫面'); }
  else if (act === 'endpreview') { surprisePreview = false; render(); }
  else if (act === 'off') {
    if (!confirm('關閉後旅伴馬上就能看到全部行程，確定嗎？')) return;
    delete t.surprise; save(); render(); toast('已關閉驚喜模式');
  }
});
// 過了午夜要解鎖新的一天
let lastDay = todayStr();
setInterval(() => { if (todayStr() !== lastDay) { lastDay = todayStr(); render(); } }, 60000);

// ===== 共用渲染 =====
function fillSelect(sel, options, fallback) {
  const v = sel.value;
  sel.innerHTML = options;
  if (v && [...sel.options].some(o => o.value === v)) sel.value = v;
  else if (fallback !== undefined) sel.value = fallback;
}
function render() {
  const t = trip();
  $('#tripSelect').innerHTML = db.trips.map(x =>
    `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  $('#tripMeta').textContent = [t.start && t.end ? `${fmtDate(t.start)} ～ ${fmtDate(t.end)}` : '',
    t.members.length ? `${t.members.length} 人同行` : ''].filter(Boolean).join('　·　');
  $$('.member-select').forEach(s => fillSelect(s,
    (s.name === 'owner' ? '<option value="">負責人</option>' : '') +
    t.members.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')));
  const curOpts = CURS().map(c => `<option value="${c}">${c}</option>`).join('');
  $$('.cur-select').forEach(s => fillSelect(s, curOpts, guessCur($('#moneyForm').elements.date.value || todayStr())));
  fillSelect($('#convCur'), curOpts, CURS().includes('KRW') ? 'KRW' : base());
  renderCloud(); renderSurprise();
  renderLive(); renderPrep(); renderPlan(); renderInfo(); renderMoney(); renderSettle(); renderDaigou(); renderSettings(); renderConverter();
}
function resetForms() {
  resetPlanForm();
  $('#bookingForm').reset(); $('#bookingForm').elements.id.value = ''; $('#bookingSubmit').textContent = '儲存';
  render(); resetMoneyForm();
}

// ===== 雲端同步（Firebase Firestore）=====
// 每個同步中的旅程存成 trips/{分享碼}：{ trip, rev, by, at }。知道分享碼的人才能讀寫。
// 同時有人修改時用三方合併（上次同步的版本 / 我的 / 雲端的），以項目 id 為單位，不會整份覆蓋。
const FB_CONFIG = {
  apiKey: 'AIzaSyDeL1DzRbW0NwGoH2vhMEuunitqNkOuMp8',
  authDomain: 'travel-log-hkj5c.firebaseapp.com',
  projectId: 'travel-log-hkj5c',
  storageBucket: 'travel-log-hkj5c.firebasestorage.app',
  messagingSenderId: '1034924162124',
  appId: '1:1034924162124:web:111b6fa91e642e29c908e9',
};
const FB_VER = '11.0.2';
const DEVICE = (() => {
  try { let d = localStorage.getItem('tl-device'); if (!d) localStorage.setItem('tl-device', d = uid() + uid()); return d; }
  catch { return uid(); }
})();
db.sync ||= {}; // { 分享碼: { base: 上次同步的 JSON, rev } }
const cloud = { fs: null, loading: null, subs: {}, state: {}, timer: null };
const J = o => JSON.stringify(o);
const plain = o => JSON.parse(J(o)); // 去掉 undefined，Firestore 不收
const tripData = t => { const c = plain(t); delete c.sync; return c; };

function newCode() {
  const A = 'abcdefghijkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map(x => A[x % A.length]).join('');
}
function parseCode(s) {
  s = (s || '').trim();
  const m = s.match(/[?&]join=([a-z0-9]+)/i);
  return (m ? m[1] : s).toLowerCase().replace(/[^a-z0-9]/g, '');
}
const shareLink = code => `${location.origin}${location.pathname}?join=${code}`;

async function fb() {
  if (cloud.fs) return cloud.fs;
  cloud.loading ||= (async () => {
    const base = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
    const { initializeApp } = await import(base + 'firebase-app.js');
    const F = await import(base + 'firebase-firestore.js');
    const app = initializeApp(FB_CONFIG);
    cloud.fs = { F, store: F.getFirestore(app) };
    return cloud.fs;
  })().catch(e => { cloud.loading = null; throw e; });
  return cloud.loading;
}

// 三方合併：b 上次同步、l 本機、r 雲端
function merge3(b, l, r) {
  const jl = J(l), jr = J(r);
  if (jl === jr) return l;
  if (b !== undefined && jl === J(b)) return r;
  if (b !== undefined && jr === J(b)) return l;
  const isObjArr = a => Array.isArray(a) && a.every(x => x && typeof x === 'object' && 'id' in x);
  if (isObjArr(l) && isObjArr(r)) {
    const byId = a => new Map((isObjArr(a) ? a : []).map(x => [x.id, x]));
    const B = byId(b), L = byId(l), R = byId(r), out = [];
    const ids = [...new Set([...r.map(x => x.id), ...l.map(x => x.id)])];
    for (const id of ids) {
      const bi = B.get(id), li = L.get(id), ri = R.get(id);
      if (li && ri) out.push(merge3(bi, li, ri));
      else if (ri) { if (!bi || J(ri) !== J(bi)) out.push(ri); }      // 本機刪掉了，但雲端沒改過就跟著刪
      else if (li) { if (!bi || J(li) !== J(bi)) out.push(li); }
    }
    return out;
  }
  const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
  if (isObj(l) && isObj(r)) {
    const out = {}, bo = isObj(b) ? b : {};
    for (const k of new Set([...Object.keys(r), ...Object.keys(l)])) {
      if (!(k in l)) { if (!(k in bo) || J(r[k]) !== J(bo[k])) out[k] = r[k]; continue; }
      if (!(k in r)) { if (!(k in bo) || J(l[k]) !== J(bo[k])) out[k] = l[k]; continue; }
      out[k] = merge3(bo[k], l[k], r[k]);
    }
    return out;
  }
  return l; // 同一個欄位兩邊都改：以本機為準
}

function setCloudState(code, st) { cloud.state[code] = { ...cloud.state[code], ...st }; renderCloud(); }
function applyRemote(t, data) {
  const keep = { id: t.id, sync: t.sync };
  for (const k of Object.keys(t)) delete t[k];
  Object.assign(t, migrate(plain(data)), keep);
}

function cloudListen(t) {
  const code = t.sync;
  if (!code || cloud.subs[code]) return;
  cloud.subs[code] = 'pending';
  fb().then(({ F, store }) => {
    if (cloud.subs[code] !== 'pending') return;
    cloud.subs[code] = F.onSnapshot(F.doc(store, 'trips', code), snap => {
      const t2 = db.trips.find(x => x.sync === code); if (!t2) return;
      if (!snap.exists()) return setCloudState(code, { status: 'missing' });
      const d = snap.data(), s = db.sync[code] ||= {};
      if (d.rev === s.rev) return setCloudState(code, { status: 'ok', at: d.at });
      const local = tripData(t2), base = s.base ? JSON.parse(s.base) : undefined;
      const merged = merge3(base, local, d.trip);
      s.base = J(d.trip); s.rev = d.rev;
      if (J(merged) !== J(local)) {
        applyRemote(t2, merged); save(true);
        if (t2.id === trip().id) { render(); if (d.by !== DEVICE) toast('旅伴更新了資料'); }
      } else save(true);
      if (J(merged) !== J(d.trip)) cloudDirty(); // 本機還有沒上傳的修改
      setCloudState(code, { status: 'ok', at: d.at });
    }, () => setCloudState(code, { status: 'error' }));
  }).catch(() => { delete cloud.subs[code]; setCloudState(code, { status: 'offline' }); });
}
function cloudUnlisten(code) {
  const u = cloud.subs[code];
  if (typeof u === 'function') u();
  delete cloud.subs[code];
}

function cloudDirty() {
  if (cloud.spaceLoaded && db.trips.some(t => !t.sync && !untouched(t))) autoUpload();
  if (!db.trips.some(t => t.sync)) return;
  clearTimeout(cloud.timer);
  cloud.timer = setTimeout(cloudPushAll, 900);
}
async function cloudPushAll() {
  for (const t of db.trips) if (t.sync) {
    const s = db.sync[t.sync] ||= {};
    if (s.base && J(tripData(t)) === s.base) continue;
    await cloudPush(t).catch(() => {});
  }
}
async function cloudPush(t) {
  const code = t.sync;
  setCloudState(code, { status: 'saving' });
  try {
    const { F, store } = await fb();
    const ref = F.doc(store, 'trips', code), s = db.sync[code] ||= {};
    const result = await F.runTransaction(store, async tx => {
      const snap = await tx.get(ref);
      let data = tripData(t), rev = 1;
      if (snap.exists()) {
        const d = snap.data();
        rev = (d.rev || 0) + 1;
        if (d.rev !== s.rev) data = merge3(s.base ? JSON.parse(s.base) : undefined, data, d.trip);
      }
      const at = Date.now();
      tx.set(ref, { trip: data, rev, by: DEVICE, at });
      return { data, rev, at };
    });
    s.base = J(result.data); s.rev = result.rev;
    if (J(result.data) !== J(tripData(t))) { applyRemote(t, result.data); if (t.id === trip().id) render(); }
    save(true);
    setCloudState(code, { status: 'ok', at: result.at });
  } catch (e) {
    setCloudState(code, { status: navigator.onLine ? 'error' : 'offline' });
    throw e;
  }
}

// ===== 自動同步：所有旅程都登記在同一個共用空間，打開網站就同步 =====
const SPACE = 'kfbvgdcgwj1p9j3uljtmx1ig0gbf';
const untouched = t => !t.members.length && !t.plan.length && !t.money.length && !t.prep.length && !t.bookings.length && !t.info.length && !t.daigou.length && !t.taxfree.length;
cloud.joining = {};
async function spaceSet(op, code) {
  const { F, store } = await fb();
  await F.setDoc(F.doc(store, 'spaces', SPACE), { codes: F[op](code), at: Date.now() }, { merge: true });
}
async function cloudStart(t = trip()) {
  if (t.sync) return;
  t.sync = newCode();
  db.sync[t.sync] = {};
  save(true); renderCloud();
  try {
    await cloudPush(t);
    await spaceSet('arrayUnion', t.sync);
    if (db.sync[t.sync]) { db.sync[t.sync].reg = true; save(true); }
    cloudListen(t);
  } catch {
    if (db.sync[t.sync] && !db.sync[t.sync].rev) { delete db.sync[t.sync]; delete t.sync; save(true); renderCloud(); }
  }
}
function cloudStop(t = trip()) {
  if (!t.sync) return;
  const code = t.sync;
  cloudUnlisten(code);
  delete db.sync[code]; delete t.sync;
  save(true);
  spaceSet('arrayRemove', code).catch(() => {});
}
async function cloudJoin(raw, silent = false) {
  const code = parseCode(raw);
  if (code.length < 20) return silent || toast('分享碼不正確');
  const exist = db.trips.find(t => t.sync === code);
  if (exist) { if (!silent) { db.current = exist.id; save(true); resetForms(); } return; }
  if (cloud.joining[code]) return;
  cloud.joining[code] = true;
  try {
    const { F, store } = await fb();
    const snap = await F.getDoc(F.doc(store, 'trips', code));
    if (!snap.exists()) return silent || toast('找不到這個旅程');
    const d = snap.data(), data = migrate(plain(d.trip));
    const same = db.trips.find(t => t.id === data.id);
    if (same) { // 本機已有同一趟（例如以前停過同步）：接上同步，之後自動合併
      same.sync = code; db.sync[code] = { reg: silent };
    } else {
      data.sync = code; db.trips.push(data);
      db.sync[code] = { base: J(d.trip), rev: d.rev, reg: silent }; // 從共用空間來的，之後空間拿掉就跟著刪
    }
    // 新手機上沒動過的預設旅程，直接換成雲端的
    const cur = trip(), before = db.current;
    if (cur.id !== data.id && !cur.sync && untouched(cur)) { db.trips = db.trips.filter(t => t !== cur); db.current = data.id; }
    if (!silent) db.current = data.id;
    save(true); cloudListen(same || data);
    if (db.current !== before) resetForms(); else render(); // 沒換旅程就不要清掉正在填的表單
    if (!silent) toast(`已加入「${esc(data.name)}」`);
  } catch { if (!silent) toast('連不上雲端，請確認網路後再試一次'); }
  finally { delete cloud.joining[code]; }
}
function autoUpload() {
  if (!cloud.spaceLoaded) return;
  db.trips.forEach(t => {
    if (!t.sync && !untouched(t)) cloudStart(t);
    // 已有分享碼但沒登記進共用空間（例如當初登記失敗）：補登記，其他人打開才看得到
    else if (t.sync && !db.sync[t.sync]?.reg && !untouched(t)) spaceSet('arrayUnion', t.sync).then(() => { (db.sync[t.sync] ||= {}).reg = true; save(true); }).catch(() => {});
  });
}
function spaceInit() {
  if (cloud.space) return;
  cloud.space = 'pending';
  fb().then(({ F, store }) => {
    cloud.space = F.onSnapshot(F.doc(store, 'spaces', SPACE), snap => {
      const codes = snap.exists() ? snap.data().codes || [] : [];
      // 共用空間被清空（codes 是空的）時，不是「有人刪掉旅程」，而是清單掉了：把本機已同步的旅程重新登記回去
      const wiped = !codes.length && db.trips.some(t => t.sync && db.sync[t.sync]?.reg);
      if (wiped) db.trips.forEach(t => { if (t.sync && db.sync[t.sync]?.reg) spaceSet('arrayUnion', t.sync).catch(() => {}); });
      // 別的手機刪掉的旅程，這邊也拿掉
      for (const t of wiped ? [] : [...db.trips]) {
        if (!t.sync) continue;
        const s = db.sync[t.sync] ||= {};
        if (codes.includes(t.sync)) { if (!s.reg) { s.reg = true; save(true); } }
        else if (s.reg) {
          cloudUnlisten(t.sync); delete db.sync[t.sync];
          db.trips = db.trips.filter(x => x !== t);
          if (!db.trips.length) db.trips.push(newTrip());
          if (!db.trips.some(x => x.id === db.current)) db.current = db.trips[0].id;
          save(true); resetForms();
        }
      }
      codes.forEach(c => cloudJoin(c, true));
      cloud.spaceLoaded = true;
      autoUpload(); renderCloud();
    }, () => { cloud.space = null; });
  }).catch(() => { cloud.space = null; });
}

const timeAgo = ms => {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 6e4);
  return m < 1 ? '剛剛' : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.round(m / 60)} 小時前` : fmtDate(todayStr(new Date(ms)));
};
const CLOUD_TEXT = { ok: '已同步', saving: '同步中…', offline: '離線中，有網路時會自動同步', error: '同步失敗，稍後自動重試', missing: '雲端找不到這個旅程' };
function renderCloud() {
  const t = trip(), box = $('#cloudBox'), badge = $('#syncBadge');
  if (!box) return;
  const st = t.sync ? (cloud.state[t.sync] || { status: 'saving' }) : null;
  badge.hidden = !t.sync;
  if (st) {
    badge.className = 'sync-badge ' + st.status;
    badge.innerHTML = `${ic(st.status === 'ok' || st.status === 'saving' ? 'cloud' : 'cloud-off')}${st.status === 'ok' ? '已同步' : st.status === 'saving' ? '同步中' : '未同步'}`;
  }
  box.innerHTML = t.sync ? `
    <div class="cloud-head">${ic('cloud')}<b>自動同步中</b></div>
    <div class="cloud-status ${st.status}">${CLOUD_TEXT[st.status] || ''}${st.status === 'ok' && st.at ? `・${timeAgo(st.at)}更新` : ''}</div>
    <p class="muted small">所有旅程都會自動存到雲端。旅伴只要打開這個網站，就會看到同一份行程和帳本，誰改了大家都會即時更新。</p>
    <button type="button" data-act="share">${ic('share')} 把網址傳給旅伴</button>`
  : `
    <div class="cloud-head">${ic(untouched(t) ? 'cloud' : 'cloud-off')}<b>${untouched(t) ? '新旅程' : '準備上傳…'}</b></div>
    <p class="muted small">${untouched(t) ? '開始填資料（成員、行程或記帳）後就會自動上傳雲端。' : navigator.onLine ? '正在連線雲端。' : '目前離線，有網路時會自動上傳。'}</p>`;
}
$('#cloudBox').addEventListener('click', e => {
  const act = e.target.closest('[data-act]')?.dataset.act, t = trip();
  if (act === 'share') shareText(`一起用旅遊手帳看「${t.name}」的行程和帳本！\n打開網站就會自動同步：\n${location.origin}${location.pathname}`, t.name);
});
$('#joinForm').addEventListener('submit', e => {
  e.preventDefault();
  cloudJoin(e.target.elements.code.value); e.target.reset();
});
$('#syncBadge').addEventListener('click', () => { goTab('settings'); setTimeout(() => scrollToEl($('#sec-cloud')), 350); });
addEventListener('online', () => { spaceInit(); db.trips.forEach(cloudListen); cloudDirty(); cloudPushAll(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderCloud(); });

function cloudInit() {
  spaceInit();
  db.trips.forEach(t => t.sync && cloudListen(t));
  cloudPushAll();
  const code = new URLSearchParams(location.search).get('join');
  if (code) {
    history.replaceState(null, '', location.pathname);
    if (confirm('要加入旅伴分享的旅程嗎？')) cloudJoin(code);
  }
}

// ===== 加到主畫面引導 =====
const UA = navigator.userAgent;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInApp = /Line\/|FBAN|FBAV|Instagram|MicroMessenger/i.test(UA);
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#guideInstall').hidden = typeof guide === 'undefined' || guide.plat !== 'android'; });
addEventListener('appinstalled', () => { closeGuide(); toast('已加到主畫面！'); });

const SHARE_IC = `<svg class="ic" viewBox="0 0 24 24"><path d="M12 3 v12 M7.5 7.5 L12 3 L16.5 7.5"/><path d="M8 10 H5.5 V20.5 H18.5 V10 H16" fill="var(--sky)"/></svg>`;
const PLUS_IC = `<svg class="ic" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" fill="var(--card)"/><path d="M12 8 v8 M8 12 h8"/></svg>`;
const DOTS_IC = `<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="5.5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="18.5" r="1.6" fill="currentColor"/></svg>`;
// 每個平台：步驟文字 + 示意手機畫面（data-s 切換場景）+ 手指位置（%）
const appIc = '<img src="icons/icon-192.png" alt="">';
const IOS_SHARE = `<svg viewBox="0 0 24 24"><path d="M12 3 v12 M7.5 7.5 L12 3 L16.5 7.5 M8 10 H5.5 V20.5 H18.5 V10 H16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const mPage = `<div class="m-page"><div class="m-hero"><img src="icons/icon-192.png" alt=""></div><i></i><i></i><i class="s"></i><i></i><i class="s"></i></div>`;
const mHome = `<div class="m-home">${Array.from({ length: 11 }, (_, i) => `<span class="m-app a${i % 6}"></span>`).join('')}<span class="m-app me">${appIc}<em>旅遊手帳</em></span></div>`;
const GUIDE = {
  ios: {
    finger: [[50, 93], [50, 81], [84, 13], null],
    steps: [
      `點 Safari 下方的<b>分享</b>按鈕 ${SHARE_IC}`,
      `選單往上滑，點<b>「加入主畫面」</b> ${PLUS_IC}`,
      `右上角按<b>「加入」</b>`,
      `完成！主畫面出現<b>「旅遊手帳」</b>，之後都從這裡打開`,
    ],
    tip: '找不到「加入主畫面」？請確認是用 <b>Safari</b> 開啟；用 Chrome 的話，分享按鈕在網址列右邊。',
    mock: `<div class="m-status"><span>9:41</span></div>
      ${mPage}
      <div class="m-ios-bar"><div class="m-url">hau891212-dot.github.io</div>
        <div class="m-tools"><span>‹</span><span>›</span><span class="m-hot k1">${IOS_SHARE}</span><span>▢</span><span>⧉</span></div></div>
      <div class="m-sheet"><div class="m-sheet-head">${appIc}<div><b>旅遊手帳</b><small>github.io</small></div></div>
        <div class="m-row">拷貝</div><div class="m-row">加入書籤</div>
        <div class="m-row m-hot k2">加入主畫面 <span class="m-plus">＋</span></div><div class="m-row">加入快速備忘錄</div></div>
      <div class="m-dialog m-full"><div class="m-topbar"><span>取消</span><b>加入主畫面</b><span class="m-hot k3">加入</span></div>
        <div class="m-add">${appIc}<div><b>旅遊手帳</b><small>hau891212-dot.github.io</small></div></div></div>
      ${mHome}`,
  },
  android: {
    finger: [[90, 10], [60, 41], [75, 60], null],
    steps: [
      `點 Chrome 右上角的選單 ${DOTS_IC}`,
      `點<b>「加到主畫面」</b>或<b>「安裝應用程式」</b>`,
      `按<b>「新增」</b>（或「安裝」）`,
      `完成！主畫面出現<b>「旅遊手帳」</b>，之後都從這裡打開`,
    ],
    tip: '如果下面出現「立即安裝」按鈕，直接按它最快。',
    mock: `<div class="m-status"><span>9:41</span></div>
      <div class="m-and-bar"><div class="m-url">github.io/travel-log</div><span class="m-hot k1">⋮</span></div>
      ${mPage}
      <div class="m-menu"><div class="m-row">新分頁</div><div class="m-row">書籤</div><div class="m-row">記錄</div>
        <div class="m-row m-hot k2">加到主畫面</div><div class="m-row">設定</div></div>
      <div class="m-dialog m-card"><b>加到主畫面</b><div class="m-add">${appIc}<span>旅遊手帳</span></div>
        <div class="m-btns"><span>取消</span><span class="m-hot k3">新增</span></div></div>
      ${mHome}`,
  },
  inapp: {
    finger: [[90, 10], [50, 90], null],
    steps: [
      `在 LINE / IG 裡面沒辦法加到主畫面。先點右上角的 ${DOTS_IC}`,
      `選<b>「${isIOS ? '以 Safari 開啟' : '用預設瀏覽器開啟'}」</b>`,
      `在${isIOS ? ' Safari' : ' Chrome'} 打開後，再照這個教學的「${isIOS ? 'iPhone' : 'Android'}」步驟加到主畫面`,
    ],
    tip: '',
    mock: `<div class="m-status"><span>9:41</span></div>
      <div class="m-line-bar"><span>✕</span><b>旅遊手帳</b><span class="m-hot k1">⋯</span></div>
      ${mPage}
      <div class="m-sheet m-line-sheet"><div class="m-row">分享</div><div class="m-row">複製連結</div>
        <div class="m-row m-hot k2">${isIOS ? '以 Safari 開啟' : '用預設瀏覽器開啟'}</div></div>
      <div class="m-dialog m-full m-safari"><div class="m-status"><span>9:41</span></div>${mPage}
        <div class="m-ios-bar"><div class="m-url">hau891212-dot.github.io</div></div><div class="m-ok">已在${isIOS ? ' Safari' : '瀏覽器'}開啟</div></div>`,
  },
};
const step = (n, html) => `<div class="g-step"><span class="g-n">${n}</span><div>${html}</div></div>`;
const guide = { plat: isInApp ? 'inapp' : isIOS ? 'ios' : 'android', s: 0, timer: null };
function guideShow(s) {
  const g = GUIDE[guide.plat], n = g.steps.length;
  guide.s = (s + n) % n;
  const mock = $('#guideMock .mock'); if (!mock) return;
  mock.dataset.s = guide.s + 1;
  const f = $('.m-finger', mock), pos = g.finger[guide.s];
  f.hidden = !pos;
  if (pos) { f.style.left = pos[0] + '%'; f.style.top = pos[1] + '%'; f.classList.remove('tap'); void f.offsetWidth; f.classList.add('tap'); }
  $$('#guideSteps .g-step').forEach((el, i) => el.classList.toggle('on', i === guide.s));
  $$('#guideDots button').forEach((el, i) => el.classList.toggle('on', i === guide.s));
}
function guidePlay() {
  clearInterval(guide.timer);
  guide.timer = setInterval(() => { if (!$('#installGuide').hidden) guideShow(guide.s + 1); else clearInterval(guide.timer); }, 3000);
}
function guideRender() {
  const g = GUIDE[guide.plat];
  $$('#guideTabs button').forEach(b => b.classList.toggle('on', b.dataset.plat === guide.plat));
  $('#guideMock').innerHTML = `<div class="mock m-${guide.plat}" data-s="1">${g.mock}<span class="m-finger" hidden></span></div>`;
  $('#guideDots').innerHTML = g.steps.map((_, i) => `<button type="button" data-i="${i}" aria-label="第 ${i + 1} 步"></button>`).join('');
  $('#guideSteps').innerHTML = g.steps.map((t, i) => step(i + 1, t).replace('class="g-step"', `class="g-step" data-i="${i}"`)).join('')
    + (g.tip ? `<p class="muted small g-tip">${g.tip}</p>` : '');
  $('#guideInstall').hidden = !installEvt || guide.plat !== 'android';
  requestAnimationFrame(() => guideShow(0));
  guidePlay();
}
$('#guideTabs').addEventListener('click', e => {
  const p = e.target.closest('[data-plat]')?.dataset.plat;
  if (p && p !== guide.plat) { guide.plat = p; guideRender(); }
});
$('#installGuide').addEventListener('click', e => {
  const i = e.target.closest('#guideDots [data-i], #guideSteps [data-i]')?.dataset.i;
  if (i !== undefined) { guideShow(+i); guidePlay(); }
  else if (e.target.closest('#guideMock')) { guideShow(guide.s + 1); guidePlay(); }
});
function openGuide() {
  guideRender();
  $('#installGuide').hidden = false;
  requestAnimationFrame(() => $('#installGuide').classList.add('show'));
}
function closeGuide() {
  clearInterval(guide.timer);
  $('#installGuide').classList.remove('show');
  setTimeout(() => { $('#installGuide').hidden = true; }, 250);
}
$('#installGuide').addEventListener('click', e => {
  const act = e.target.closest('[data-guide]')?.dataset.guide;
  if (e.target.id === 'installGuide' || act === 'close' || act === 'later') {
    closeGuide(); try { sessionStorage.setItem('tl-guide', '1'); } catch {}
  } else if (act === 'never') {
    closeGuide(); try { localStorage.setItem('tl-guide-never', '1'); } catch {}
    toast('之後可以在「更多 → 資料備份」再打開教學');
  }
});
$('#guideInstall').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  const { outcome } = await installEvt.userChoice.catch(() => ({}));
  installEvt = null;
  if (outcome === 'accepted') closeGuide(); else $('#guideInstall').hidden = true;
});
$('#installGuideBtn').addEventListener('click', () => isStandalone() ? toast('已經是從主畫面打開的囉！') : openGuide());
(() => {
  let never = false, shown = false;
  try { never = localStorage.getItem('tl-guide-never'); shown = sessionStorage.getItem('tl-guide'); } catch {}
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!isStandalone() && !never && !shown && touch) setTimeout(openGuide, 1200);
})();

// ===== 資訊：旅伴分享釜山 / 福岡的旅遊資訊（照片、必去、自動整理、附近提醒）=====
const INFO_CAT = { food: '美食', drug: '藥妝', shop: '購物', spot: '景點', move: '交通', stay: '住宿', tip: '小撇步', other: '其他' };
const CITY_CENTER = { busan: [35.1796, 129.0756], fukuoka: [33.5902, 130.4017] };
// 依序比對，先中的先用
const CAT_WORDS = [
  ['stay', /飯店|民宿|旅館|旅社|住宿|hotel|airbnb|hostel|check-?in|入住/i],
  ['move', /交通|地鐵|電車|巴士|公車|機場|車站|ktx|subway|bus|train|jr|渡輪|船票|計程車|taxi|悠遊卡|t-?money|交通卡/i],
  ['drug', /藥妝|藥局|松本清|matsukiyo|sundrug|cosmos|olive ?young|面膜|保養|化妝|彩妝|美妝|drugstore/i],
  ['shop', /購物|百貨|超市|免稅|outlet|mall|唐吉訶德|don ?quijote|伴手禮|逛街/i],
  ['food', /吃|餐|食|烤肉|拉麵|ramen|海鮮|咖啡|cafe|coffee|restaurant|bbq|豬肉湯飯|屋台|居酒屋|甜點|早午餐|小吃|맛집|燒肉|壽司|冰/i],
  ['spot', /景點|公園|神社|寺|塔|海灘|海邊|市場|博物館|展望|夜景|文化村|纜車|步道|海雲台|太宰府|park|temple|shrine|beach|museum|tower/i],
];
const CITY_WORDS = [
  ['busan', /釜山|busan|부산|海雲台|haeundae|西面|南浦|甘川|廣安里|札嘎其|梨大|影島|billion/i],
  ['fukuoka', /福岡|fukuoka|博多|hakata|天神|中洲|太宰府|大濠|糸島|柳川|門司|キャナル|canal city/i],
];
const guessWord = (table, text) => table.find(([, re]) => re.test(text))?.[0] || '';
const hav = (a, b) => {
  const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLn = (b.lng - a.lng) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const cityByPos = p => {
  let best = '', best_d = 80000;
  for (const [c, [lat, lng]] of Object.entries(CITY_CENTER)) { const d = hav(p, { lat, lng }); if (d < best_d) { best_d = d; best = c; } }
  return best;
};
// Google 地圖網址裡的座標 / 店名
function parseLatLng(s) {
  s = String(s || '');
  const m = /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/.exec(s) || /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(s)
    || /[?&](?:q|ll|query|destination)=(-?\d{1,3}\.\d+)(?:,|%2C)(-?\d{1,3}\.\d+)/i.exec(s);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
function placeFromMapUrl(s) {
  const m = /google\.[a-z.]+\/maps\/place\/([^/@?]+)/i.exec(s || '');
  if (!m) return '';
  try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch { return ''; }
}
const hasPos = x => x && x.lat != null && x.lng != null && isFinite(x.lat) && isFinite(x.lng);
// 自動辨識：沒選城市 / 分類就依文字、網址、座標判斷
function autoInfo(f) {
  const text = `${f.title} ${f.note} ${f.url}`;
  const own = f.lat !== '' && f.lng !== '' && f.lat != null && f.lng != null && isFinite(+f.lat) && isFinite(+f.lng) ? { lat: +f.lat, lng: +f.lng } : null;
  const pos = own || parseLatLng(f.url) || parseLatLng(f.note);
  return {
    pos,
    city: f.city || (pos && cityByPos(pos)) || guessWord(CITY_WORDS, text),
    cat: f.cat || guessWord(CAT_WORDS, text) || 'other',
    title: f.title || placeFromMapUrl(f.url),
  };
}

// --- 照片：縮圖 + 大圖各存一份到雲端（photos/{代碼}），內容在本機也會快取 ---
const photoMem = {};
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('tl-photos', 1); r.onupgradeneeded = () => r.result.createObjectStore('p'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = k => idb().then(d => new Promise(res => { const q = d.transaction('p').objectStore('p').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(); })).catch(() => undefined);
const idbSet = (k, v) => idb().then(d => { d.transaction('p', 'readwrite').objectStore('p').put(v, k); }).catch(() => {});
async function photoGet(id) {
  if (photoMem[id]) return photoMem[id];
  let v = await idbGet(id);
  if (!v) {
    const { F, store } = await fb();
    const s = await F.getDoc(F.doc(store, 'photos', id));
    v = s.exists() ? s.data().d : null;
    if (v) idbSet(id, v);
  }
  if (v) photoMem[id] = v;
  return v;
}
function hydratePhotos(root) {
  $$('img[data-pid]:not([src])', root).forEach(img => photoGet(img.dataset.pid + 't').then(v => { if (v) img.src = v; }).catch(() => {}));
}
function shrink(file, max, q) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * r)); c.height = Math.max(1, Math.round(img.height * r));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('bad image')); };
    img.src = url;
  });
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
async function uploadPhoto(file) {
  let full = await shrink(file, 1280, 0.72);
  if (full.length > 800000) full = await shrink(file, 960, 0.6);
  const thumb = await shrink(file, 360, 0.7);
  const pid = newCode(), { F, store } = await fb(), at = Date.now();
  await withTimeout(Promise.all([
    F.setDoc(F.doc(store, 'photos', pid), { d: full, at }),
    F.setDoc(F.doc(store, 'photos', pid + 't'), { d: thumb, at }),
  ]), 25000);
  photoMem[pid] = full; photoMem[pid + 't'] = thumb;
  idbSet(pid, full); idbSet(pid + 't', thumb);
  return pid;
}
// 照片裡的 GPS（拍照時有開定位才有）
async function exifGps(file) {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2;
    while (o < v.byteLength - 4) {
      const m = v.getUint16(o), len = v.getUint16(o + 2);
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10, le = v.getUint16(t) === 0x4949;
        const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
        const ifd = t + u32(t + 4);
        let gps = 0;
        for (let i = 0, n = u16(ifd); i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === 0x8825) gps = t + u32(e + 8); }
        if (!gps) return null;
        const g = {}, rat = p => u32(p) / (u32(p + 4) || 1);
        for (let i = 0, n = u16(gps); i < n; i++) {
          const e = gps + 2 + i * 12, tag = u16(e);
          if (tag === 1 || tag === 3) g[tag] = String.fromCharCode(v.getUint8(e + 8));
          else if (tag === 2 || tag === 4) { const p = t + u32(e + 8); g[tag] = rat(p) + rat(p + 8) / 60 + rat(p + 16) / 3600; }
        }
        if (g[2] == null || g[4] == null) return null;
        const lat = g[1] === 'S' ? -g[2] : g[2], lng = g[3] === 'W' ? -g[4] : g[4];
        return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) ? { lat, lng } : null;
      }
      o += 2 + len;
    }
  } catch {}
  return null;
}

// --- 介面 ---
let infoCity = 'busan', infoCat = 'all', infoMust = false, infoPhotos = [];
const infoForm = $('#infoForm');
function openInfoForm(open = true) {
  infoForm.classList.toggle('collapsed', !open);
  const b = $('#infoAddToggle');
  b.classList.toggle('open', open);
  b.innerHTML = open ? `${ic('x')} 收起` : `${ic('plus')} 分享旅遊資訊`;
}
function renderInfoPhotoPrev() {
  $('#infoPhotoPrev').innerHTML = infoPhotos.map((id, i) =>
    `<span class="ip-w"><img class="iph" data-pid="${id}" alt="" ${photoMem[id + 't'] ? `src="${photoMem[id + 't']}"` : ''}><button type="button" class="ip-x" data-rm="${i}" title="移除">${ic('x')}</button></span>`).join('');
  hydratePhotos($('#infoPhotoPrev'));
  $('#infoSplitRow').hidden = infoPhotos.length < 2 || !!infoForm.elements.id.value;
  $('#infoAiBtn').hidden = !infoPhotos.length;
}
function infoAutoHint() {
  const f = Object.fromEntries(new FormData(infoForm));
  if (!(f.title || f.note || f.url) && !infoPhotos.length && f.lat === '') { $('#infoAuto').textContent = ''; return; }
  const a = autoInfo(f);
  const bits = [a.city ? CITY[a.city].name : '城市未判斷', INFO_CAT[a.cat], a.pos ? '已抓到位置' : ''].filter(Boolean);
  $('#infoAuto').textContent = `自動整理：${bits.join('・')}`;
}
['input', 'change'].forEach(ev => infoForm.addEventListener(ev, infoAutoHint));
function resetInfoForm() {
  infoForm.reset();
  infoForm.elements.id.value = ''; infoForm.elements.lat.value = ''; infoForm.elements.lng.value = '';
  infoPhotos = []; infoAiDone = false; renderInfoPhotoPrev(); infoAutoHint();
  if (CITY[infoCity]) infoForm.elements.city.value = infoCity;
  $('#infoFormTitle').textContent = '分享旅遊資訊'; $('#infoSubmit').textContent = '分享'; $('#infoCancel').hidden = true;
  try { const by = localStorage.getItem('tl-by'); if (by && [...infoForm.elements.by.options].some(o => o.value === by)) infoForm.elements.by.value = by; } catch {}
}
$('#infoAddToggle').addEventListener('click', () => openInfoForm(infoForm.classList.contains('collapsed')));
$('#infoCancel').addEventListener('click', () => { resetInfoForm(); openInfoForm(false); });
$('#infoPhotoPrev').addEventListener('click', e => {
  const i = e.target.closest('[data-rm]')?.dataset.rm;
  if (i != null) { infoPhotos.splice(+i, 1); renderInfoPhotoPrev(); }
});
$('#infoPhotoInput').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  const st = $('#infoUpStatus'), added = infoPhotos.length;
  openInfoForm(true); infoForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  for (const [i, file] of files.entries()) {
    if (infoPhotos.length >= 6) { toast('一則最多 6 張照片'); break; }
    st.textContent = `上傳中 ${i + 1} / ${files.length}…`;
    try {
      if (infoForm.elements.lat.value === '') {
        const g = await exifGps(file);
        if (g) { infoForm.elements.lat.value = g.lat.toFixed(6); infoForm.elements.lng.value = g.lng.toFixed(6); toast('從照片抓到拍攝位置'); }
      }
      infoPhotos.push(await uploadPhoto(file));
      renderInfoPhotoPrev(); infoAutoHint();
    } catch { toast('照片上傳失敗，請確認網路後再試'); }
  }
  st.textContent = '';
  // 選完照片就自動辨識（新增時才自動；編輯舊資料請按按鈕）
  if (infoPhotos.length > added && !infoForm.elements.id.value && !infoAiDone) { infoAiDone = true; aiRecognize(true); }
});
// --- AI 辨識照片：把照片送到雲端函式，由 Claude 看圖後回傳名稱 / 城市 / 分類 / 重點整理 ---
const AI_URL = 'https://asia-east1-travel-log-hkj5c.cloudfunctions.net/recognize';
let infoAiDone = false;
async function aiRecognize(auto = false) {
  const code = trip().sync, btn = $('#infoAiBtn'), st = $('#infoUpStatus');
  if (!code) { if (!auto) toast('這個旅程還沒同步到雲端，同步完成後再試'); return; }
  if (!infoPhotos.length) { if (!auto) toast('請先加照片'); return; }
  btn.disabled = true; st.textContent = 'AI 辨識中…（約 5–15 秒）';
  try {
    const images = [];
    for (const id of infoPhotos.slice(0, 3)) { const v = await photoGet(id); if (v) images.push(v); }
    const r = await withTimeout(fetch(AI_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, images }) }), 50000);
    if (r.status === 429) throw new Error('limit');
    if (r.status === 402) throw new Error('credit');
    if (!r.ok) throw new Error('bad');
    const o = await r.json(), el = infoForm.elements;
    if (!el.title.value.trim() && o.title) el.title.value = o.title;
    if (o.note && !el.note.value.includes(o.note)) el.note.value = el.note.value.trim() ? `${el.note.value.trim()}\n${o.note}` : o.note;
    if (!el.city.value && o.city) el.city.value = o.city;
    if (!el.cat.value && o.cat) el.cat.value = o.cat;
    infoAutoHint(); st.textContent = 'AI 已整理好，確認內容後按「分享」';
  } catch (e) {
    st.textContent = e.message === 'limit' ? '今天的 AI 辨識次數用完了，明天再試'
      : e.message === 'credit' ? 'AI 額度用完了，請管理員儲值後再試（照片還是可以手動分享）'
      : 'AI 辨識失敗，可以按上面的按鈕重試，或直接手動填寫';
  } finally { btn.disabled = false; }
}
$('#infoAiBtn').addEventListener('click', () => aiRecognize(false));
$('#infoLocBtn').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('這個瀏覽器不支援定位');
  toast('定位中…');
  navigator.geolocation.getCurrentPosition(p => {
    infoForm.elements.lat.value = p.coords.latitude.toFixed(6); infoForm.elements.lng.value = p.coords.longitude.toFixed(6);
    infoAutoHint(); toast('已標記目前位置');
  }, () => toast('抓不到位置，請允許定位權限'), { enableHighAccuracy: true, timeout: 15000 });
});
infoForm.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(infoForm)), t = trip();
  for (const k of ['title', 'url', 'note']) f[k] = (f[k] || '').trim();
  if (f.url && !/^https?:\/\//i.test(f.url)) f.url = 'https://' + f.url;
  const a = autoInfo(f);
  if (!a.title) return toast('請填名稱（貼 Google 地圖網址也可以自動帶入）');
  const old = f.id ? t.info.find(x => x.id === f.id) : null;
  const rec = { city: a.city, cat: a.cat, title: a.title, url: f.url, note: f.note, by: f.by || '', must: !!f.must,
    photos: [...infoPhotos], at: old?.at || Date.now(), ...(a.pos ? { lat: +a.pos.lat.toFixed(6), lng: +a.pos.lng.toFixed(6) } : {}), ...(old?.done ? { done: true } : {}) };
  try { localStorage.setItem('tl-by', rec.by); } catch {}
  if (old) { for (const k of Object.keys(old)) if (k !== 'id') delete old[k]; Object.assign(old, rec); }
  else if (f.split && infoPhotos.length > 1) infoPhotos.forEach((pid, i) => t.info.unshift({ id: uid(), ...rec, title: `${rec.title} ${i + 1}`, photos: [pid], at: rec.at + i }));
  else t.info.unshift({ id: uid(), ...rec });
  if (rec.city) { infoCity = rec.city; infoCat = 'all'; infoMust = false; } else infoCity = 'none';
  save(); resetInfoForm(); openInfoForm(false); render();
  toast(`已分享「${esc(rec.title)}」${rec.city ? '・' + CITY[rec.city].name : ''}・${INFO_CAT[rec.cat]}`);
});
const infoOpen = new Set(); // 目前展開的資訊（重畫時保持展開）
function infoCard(x) {
  const open = infoOpen.has(x.id);
  const pchip = (h, c = '') => h ? `<span class="pchip ${c}">${h}</span>` : '';
  let detail = '';
  if (open) {
    const photos = (x.photos || []).map(id => `<img class="iph" data-pid="${id}" alt="" ${photoMem[id + 't'] ? `src="${photoMem[id + 't']}"` : ''}>`).join('');
    const map = hasPos(x) ? `<a href="https://www.google.com/maps/search/?api=1&query=${x.lat},${x.lng}" target="_blank" rel="noopener">${ic('pin')}地圖位置</a>` : '';
    detail = `<div class="idetail">
      <div class="pbody">
        <div class="pmeta">${pchip(x.done ? '去過了' : '', 'soft')}${CITY[x.city] ? pchip(`<i class="dot ${x.city}"></i>${CITY[x.city].name}`) : ''}${pchip(INFO_CAT[x.cat] || '其他', 'mode')}</div>
        ${photos ? `<div class="iphotos">${photos}</div>` : ''}
        ${map || x.url ? `<div class="plinks">${map}${x.url ? linkify(x.url) : ''}</div>` : ''}
        ${x.note ? `<div class="pnote">${linkify(x.note)}</div>` : ''}
        <div class="pwho">${x.by ? esc(memberName(x.by)) + '・' : ''}${timeAgo(x.at)}</div>
      </div>
      <div class="info-side">
        <label class="must-tog"><input type="checkbox" data-must ${x.must ? 'checked' : ''}>必去</label>
        ${planBtns}
      </div>
    </div>`;
  }
  // 預設只顯示標題，點一下標題列才展開
  return `<div class="item pi info ${x.must ? 'must' : ''} ${x.done ? 'visited' : ''} ${open ? 'open' : ''}" data-id="${x.id}">
    <div class="ihead" role="button" tabindex="0" aria-expanded="${open}">
      <span class="ptitle">${linkify(x.title)}</span>
      ${x.must ? '<span class="pchip must-chip">必去</span>' : ''}
      <span class="chev" aria-hidden="true"></span>
    </div>
    ${detail}
  </div>`;
}
function renderInfo() {
  const t = trip(), all = [...t.info].sort((a, b) => (b.at || 0) - (a.at || 0));
  const ck = x => x.city || 'none';
  const n = c => all.filter(x => ck(x) === c).length;
  // 釜山、福岡各一頁；還沒辨識出城市的放在「未分類」
  const pages = [['busan', '釜山'], ['fukuoka', '福岡'], ...(n('none') ? [['none', '未分類']] : [])];
  if (!pages.some(([v]) => v === infoCity)) infoCity = 'busan';
  const inCity = all.filter(x => ck(x) === infoCity);
  const albums = Object.keys(INFO_CAT).map(c => {
    const xs = inCity.filter(x => x.cat === c), cover = xs.flatMap(x => x.photos || [])[0];
    return { c, n: xs.length, cover, must: xs.filter(x => x.must).length };
  }).filter(a => a.n);
  $('#infoAlbums').innerHTML = !inCity.length ? '' : infoCat !== 'all'
    ? `<button type="button" class="album-back" data-icat="all">${ic('x')} 回到全部相簿・${INFO_CAT[infoCat]}</button>`
    : `<div class="albums">${albums.map(a => `<button type="button" class="album" data-icat="${a.c}">
        <span class="al-cover">${a.cover ? `<img class="iph" data-pid="${a.cover}" alt="" ${photoMem[a.cover + 't'] ? `src="${photoMem[a.cover + 't']}"` : ''}>` : `<b>${INFO_CAT[a.c][0]}</b>`}</span>
        <span class="al-name">${INFO_CAT[a.c]}</span><small>${a.n} 則${a.must ? `・必去 ${a.must}` : ''}</small></button>`).join('')}</div>`;
  hydratePhotos($('#infoAlbums'));
  $('#infoPages').innerHTML = pages.map(([v, l]) => `<button type="button" data-icity="${v}" class="${infoCity === v ? 'on' : ''}">${CITY[v] ? CITY[v].flag : ''}${l}<small>${n(v)}</small></button>`).join('');
  $('#infoFilter').innerHTML = inCity.length ? `<button type="button" data-imust class="${infoMust ? 'on' : ''}">只看必去<small>${inCity.filter(x => x.must).length}</small></button>` : '';
  const list = inCity.filter(x => (infoCat === 'all' || x.cat === infoCat) && (!infoMust || x.must));
  const cname = CITY[infoCity]?.name || '';
  $('#infoList').innerHTML = list.map(infoCard).join('') ||
    (inCity.length ? empty('這個分類還沒有資訊', 'compass') : empty(`${cname}還沒有人分享資訊～<br>把想去的店、景點、照片丟進來吧！`, 'torii'));
  hydratePhotos($('#infoList'));
  // 開啟後最上面的提醒就收起來，只在最底下留一個小小的關閉開關
  const on = geoOn();
  $('#infoNearbyHint').innerHTML = on ? '' : geo.denied
    ? `<div class="geo-bar warn">${ic('pin')}<span>定位被關掉了，沒辦法跳出系統詢問。請到手機「設定 → 隱私權與安全性 → 定位服務」，把 Safari（或這個 app）改成「使用 App 期間」，再回來按重試。</span><button type="button" data-geo>重試</button></div>`
    : `<div class="geo-bar">${ic('pin')}<span>開啟附近提醒：走到有座標的「必去」附近，首頁會跳出來</span><button type="button" data-geo>開啟</button></div>`;
  $('#infoNearbyFoot').innerHTML = on ? `附近提醒：已開啟（app 開著才偵測）<button type="button" class="link" data-geo>關閉</button>` : '';
  const sel = infoForm.elements.by;
  if (sel && !sel.value) { try { const by = localStorage.getItem('tl-by'); if (by && [...sel.options].some(o => o.value === by)) sel.value = by; } catch {} }
}
$('#infoPages').addEventListener('click', e => {
  const c = e.target.closest('[data-icity]')?.dataset.icity;
  if (!c || c === infoCity) return;
  infoCity = c; infoCat = 'all'; infoMust = false;
  if (!infoForm.elements.id.value && CITY[c] && ['', 'busan', 'fukuoka'].includes(infoForm.elements.city.value)) infoForm.elements.city.value = c;
  renderInfo();
});
$('#infoFilter').addEventListener('click', e => {
  if (!e.target.closest('[data-imust]')) return;
  infoMust = !infoMust; renderInfo();
});
$('#infoAlbums').addEventListener('click', e => {
  const c = e.target.closest('[data-icat]')?.dataset.icat;
  if (!c) return;
  infoCat = c; renderInfo(); if (c !== 'all') scrollToEl($('#infoFilter'));
});
$('#infoList').addEventListener('click', e => {
  const id = e.target.closest('[data-id]')?.dataset.id, t = trip(), x = id && t.info.find(y => y.id === id);
  if (e.target.closest('.iph')) return openLightbox(e.target.closest('.iph').dataset.pid);
  if (!x) return;
  if (e.target.closest('a')) return; // 點連結照常開啟，不要收合
  if (e.target.closest('.ihead')) { infoOpen.has(id) ? infoOpen.delete(id) : infoOpen.add(id); return renderInfo(); }
  if (e.target.matches('.del')) removeWithUndo('info', id, x.title);
  else if (e.target.matches('.edit')) {
    const el = infoForm.elements;
    for (const k of ['city', 'cat', 'title', 'url', 'note', 'by', 'id']) el[k].value = x[k] || '';
    el.lat.value = hasPos(x) ? x.lat : ''; el.lng.value = hasPos(x) ? x.lng : ''; el.must.checked = !!x.must;
    infoPhotos = [...(x.photos || [])]; renderInfoPhotoPrev(); infoAutoHint();
    $('#infoFormTitle').textContent = '編輯資訊'; $('#infoSubmit').textContent = '更新'; $('#infoCancel').hidden = false;
    openInfoForm(true); window.scrollTo({ top: 0, behavior: 'smooth' });
  }
});
$('#infoList').addEventListener('keydown', e => {
  const h = e.target.closest?.('.ihead');
  if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); h.click(); }
});
$('#infoList').addEventListener('change', e => {
  if (!e.target.matches('[data-must]')) return;
  const x = trip().info.find(y => y.id === e.target.closest('[data-id]').dataset.id);
  if (x) { x.must = e.target.checked; if (!x.must) delete x.done; save(); render(); toast(x.must ? '已加入必去清單' : '已取消必去'); }
});
async function openLightbox(pid) {
  const box = $('#lightbox'), img = $('#lightbox img');
  img.src = photoMem[pid + 't'] || ''; box.hidden = false;
  try { const full = await photoGet(pid); if (full && !box.hidden) img.src = full; } catch {}
}
$('#lightbox').addEventListener('click', () => { $('#lightbox').hidden = true; });

// --- 附近提醒：打開 app 時偵測，走到有座標的「必去」附近，首頁會跳出卡片 ---
const NEAR_M = 400, geo = { watch: null, pos: null, told: new Set(), denied: false };
function geoOn() { try { return localStorage.getItem('tl-geo') === '1'; } catch { return false; } }
function geoStart() {
  if (!navigator.geolocation || geo.watch != null) return;
  geo.watch = navigator.geolocation.watchPosition(p => {
    geo.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    nearbyList().forEach(({ x }) => {
      if (geo.told.has(x.id)) return;
      geo.told.add(x.id); toast(`附近有必去的地方：${esc(x.title)}`); navigator.vibrate?.([80, 60, 80]);
    });
    renderLive();
  }, err => {
    if (err.code === 1) { try { localStorage.setItem('tl-geo', '0'); } catch {} geo.denied = true; geoStop(); toast('沒有定位權限，附近提醒已關閉'); renderInfo(); }
  }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
}
function geoStop() { if (geo.watch != null) navigator.geolocation.clearWatch(geo.watch); geo.watch = null; geo.pos = null; renderLive(); }
function nearbyList() {
  if (!geo.pos) return [];
  return trip().info.filter(x => x.must && !x.done && hasPos(x)).map(x => ({ x, d: hav(geo.pos, x) })).filter(o => o.d <= NEAR_M).sort((a, b) => a.d - b.d);
}
function nearbyHtml() {
  return nearbyList().map(({ x, d }) => `<div class="near-card" data-id="${x.id}">
    <div class="near-top">${ic('pin')}<b>你附近有必去的地方</b><span class="near-d">${d < 1000 ? Math.round(d) + ' 公尺' : (d / 1000).toFixed(1) + ' 公里'}</span></div>
    <div class="near-title">${linkify(x.title)}</div>
    ${x.note ? `<div class="pnote">${linkify(x.note)}</div>` : ''}
    ${(x.photos || []).length ? `<div class="iphotos"><img class="iph" data-pid="${x.photos[0]}" alt="" ${photoMem[x.photos[0] + 't'] ? `src="${photoMem[x.photos[0] + 't']}"` : ''}></div>` : ''}
    <div class="near-btns"><a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${x.lat},${x.lng}" target="_blank" rel="noopener">導航</a><button type="button" data-near-done>去過了</button></div>
  </div>`).join('');
}
// 按下「開啟」→ 直接呼叫定位，手機會馬上跳出系統的「允許使用位置」；允許後才算開啟
function geoEnable() {
  if (!navigator.geolocation) return toast('這個瀏覽器不支援定位');
  navigator.geolocation.getCurrentPosition(p => {
    geo.denied = false;
    try { localStorage.setItem('tl-geo', '1'); } catch {}
    geo.pos = { lat: p.coords.latitude, lng: p.coords.longitude };
    geoStart(); renderInfo(); renderLive();
    toast('附近提醒已開啟');
  }, err => {
    if (err.code === 1) { geo.denied = true; renderInfo(); toast('沒有定位權限'); }
    else toast('暫時抓不到位置，請到室外或稍後再試');
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
}
const geoToggle = e => {
  if (!e.target.closest('[data-geo]')) return;
  if (geoOn()) { try { localStorage.setItem('tl-geo', '0'); } catch {} geoStop(); renderInfo(); toast('附近提醒已關閉'); }
  else geoEnable();
};
$('#infoNearbyHint').addEventListener('click', geoToggle);
$('#infoNearbyFoot').addEventListener('click', geoToggle);
$('#nearBox').addEventListener('click', e => {
  if (!e.target.closest('[data-near-done]')) return;
  const x = trip().info.find(y => y.id === e.target.closest('[data-id]').dataset.id);
  if (x) { x.done = true; save(); render(); }
});
if (geoOn()) geoStart();

// ===== Naver 連結：手機上先開 Naver Map App，沒裝（1.5 秒內沒切走）才開網頁版 =====
document.addEventListener('click', e => {
  const a = e.target.closest('a.naver[data-q]');
  if (!a || !(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)))) return;
  e.preventDefault();
  const web = a.href;
  let left = false;
  const gone = () => { left = true; };
  document.addEventListener('visibilitychange', gone, { once: true });
  addEventListener('pagehide', gone, { once: true });
  location.href = `nmap://search?query=${encodeURIComponent(a.dataset.q)}&appname=${encodeURIComponent(location.hostname || 'travel-log')}`;
  setTimeout(() => {
    document.removeEventListener('visibilitychange', gone); removeEventListener('pagehide', gone);
    if (!left && !document.hidden) location.href = web;
  }, 1500);
});

// ===== 天氣＋穿衣建議（2026-12）：資料來自 Open-Meteo（免金鑰），只存在這支手機的 tl-weather，不碰旅程資料 =====
// 首頁只佔一行，點一下才展開逐時溫度、完整穿衣建議和整趟旅程天氣；行程頁每天的日期旁也有小小的天氣
const WX_KEY = 'tl-weather', WX_TTL = 60 * 60 * 1000;
// 深藍細線圖示（跟金線風格一致，不用彩色天氣圖）
const WX_SVG = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  part: '<path d="M8 3.5v1.5M3.5 8H5M4.8 4.8l1 1M11.2 4.8l-1 1"/><path d="M5.6 10.6A3 3 0 1 1 11 7.6"/><path d="M9 19h8.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.5 1.2A2.9 2.9 0 0 0 9 19z"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 15z"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5"/>',
  snow: '<path d="M7 15h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 15z"/><path d="M9 19h.01M13 20.5h.01M17 19h.01M11 17.5h.01M15 17.5h.01" stroke-width="2.4"/>',
  fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
  storm: '<path d="M7 15h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 15z"/><path d="M12.5 15l-2 3.5h3l-2 3.5"/>',
};
const WX_CODE = [
  [[0], 'sun', '晴'], [[1], 'part', '大致晴'], [[2], 'part', '晴時多雲'], [[3], 'cloud', '陰'],
  [[45, 48], 'fog', '霧'], [[51, 53, 55, 56, 57], 'rain', '毛毛雨'], [[61, 63, 66], 'rain', '雨'], [[65, 67], 'rain', '大雨'],
  [[71, 73, 77], 'snow', '雪'], [[75], 'snow', '大雪'], [[80, 81, 82], 'rain', '陣雨'], [[85, 86], 'snow', '陣雪'], [[95, 96, 99], 'storm', '雷雨'],
];
const wxCode = c => { const m = WX_CODE.find(([cs]) => cs.includes(c)); return m ? { k: m[1], text: m[2] } : { k: 'cloud', text: '' }; };
const wxIc = c => `<svg class="wxi" viewBox="0 0 24 24" aria-hidden="true">${WX_SVG[wxCode(c).k]}</svg>`;
const isSnow = c => [71, 73, 75, 77, 85, 86].includes(c);
let wxData = (() => { try { return JSON.parse(localStorage.getItem(WX_KEY)) || null; } catch { return null; } })();
if (wxData && !wxData.v2) wxData = null; // 舊格式沒有逐時資料，重抓
let wxLoading = false, wxFailed = false, wxPick = '', wxTried = 0, wxOpen = false;

function fetchWeather(force) {
  if (wxLoading || !navigator.onLine) return;
  if (!force && wxData && Date.now() - wxData.at < WX_TTL) return;
  if (!force && Date.now() - wxTried < 5 * 60 * 1000) return; // 失敗後 5 分鐘內不重抓
  wxLoading = true; wxTried = Date.now();
  const q = 'daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,wind_speed_10m_max'
    + '&hourly=temperature_2m,weather_code,precipitation_probability'
    + '&current=temperature_2m,apparent_temperature,weather_code&timezone=auto&forecast_days=16';
  Promise.all(Object.entries(CITY_CENTER).map(([c, [lat, lng]]) =>
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&${q}`).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => [c, j])))
    .then(list => {
      wxData = { v2: 1, at: Date.now(), city: Object.fromEntries(list) };
      try { localStorage.setItem(WX_KEY, JSON.stringify(wxData)); } catch {}
      wxFailed = false;
    })
    .catch(() => { wxFailed = true; })
    .finally(() => { wxLoading = false; renderWeather(); });
}

// 某天人在哪個城市：看那天看得到的行程（驚喜行程不算），沒有就沿用前一天
function citiesOn(date, t = trip()) {
  const seen = [];
  const add = c => { if (c && CITY[c] && !seen.includes(c)) seen.push(c); };
  t.plan.filter(p => !isLocked(p, t)).sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')))
    .forEach(p => { if (p.date === date) add(p.city); else if (kindOf(p) === 'stay' && p.out && p.date < date && date <= p.out) add(p.city); });
  if (seen.length) return seen;
  if (t.start && date > t.start) return citiesOn(addDays(date, -1), t).slice(-1);
  return ['busan'];
}
function wxDay(city, date) {
  const d = wxData?.city?.[city]?.daily; if (!d) return null;
  const i = d.time.indexOf(date); if (i < 0) return null;
  return { code: d.weather_code[i], max: d.temperature_2m_max[i], min: d.temperature_2m_min[i],
    fmax: d.apparent_temperature_max[i], fmin: d.apparent_temperature_min[i], rain: d.precipitation_probability_max[i] ?? 0, wind: d.wind_speed_10m_max[i] };
}
function wxHours(city, date) {
  const h = wxData?.city?.[city]?.hourly; if (!h) return [];
  const out = [];
  h.time.forEach((tm, i) => { if (tm.slice(0, 10) === date && +tm.slice(11, 13) >= 6 && +tm.slice(11, 13) % 3 === 0)
    out.push({ h: tm.slice(11, 13), t: h.temperature_2m[i], code: h.weather_code[i], rain: h.precipitation_probability?.[i] ?? 0 }); });
  return out;
}
function wearInfo(days) {
  const fmin = Math.min(...days.map(d => d.fmin)), max = Math.max(...days.map(d => d.max)), min = Math.min(...days.map(d => d.min));
  const rain = Math.max(...days.map(d => d.rain)), wind = Math.max(...days.map(d => d.wind)), snow = days.some(d => isSnow(d.code));
  const lv = fmin <= -6 ? ['羽絨外套', '羽絨外套加發熱衣和毛衣，毛帽、手套、圍巾都要']
    : fmin <= 0 ? ['厚羽絨', '厚羽絨或厚大衣，裡面穿發熱衣加毛衣，圍巾手套帶著']
    : fmin <= 6 ? ['大衣或羽絨', '大衣或羽絨外套，裡面穿發熱衣或毛衣']
    : fmin <= 12 ? ['厚外套', '厚外套加長袖，晚上多一條圍巾']
    : fmin <= 18 ? ['薄外套', '薄外套加長袖'] : ['短袖', '短袖就好，帶件薄外套'];
  const short = [lv[0]], tips = [lv[1]];
  if (max - min >= 8) { short.unshift('洋蔥式穿搭'); tips.push(`早晚差 ${Math.round(max - min)} 度，洋蔥式穿法最方便`); }
  if (snow) { short.push('防滑鞋'); tips.push('可能下雪，穿防滑的鞋'); }
  if (rain >= 60) { short.push('帶傘'); tips.push('降雨機率高，帶傘、穿不怕濕的鞋'); }
  else if (rain >= 30) { short.push('折傘'); tips.push('有可能下雨，包包放把折傘'); }
  if (wind >= 30) { short.push('防風外套'); tips.push('風大，外套選防風的，海邊會更冷'); }
  return { short: short.slice(0, 2).join('＋'), tips };
}
const deg = n => `${Math.round(n)}°`;
const wxDays = (t = trip(), today = todayStr()) => {
  if (!t.start || (t.end && today > t.end)) return [];
  const from = today < t.start ? t.start : today, last = t.end || t.start, out = [];
  for (let d = from; d <= last && out.length < 16; d = addDays(d, 1)) if (citiesOn(d, t).some(c => wxDay(c, d))) out.push(d);
  return out;
};

function renderWeather() {
  const box = $('#weatherBox'); if (!box) return;
  const t = trip(), today = todayStr();
  renderPlanWeather();
  if (!t.start || (t.end && today > t.end)) { box.innerHTML = ''; return; }
  fetchWeather();
  const avail = wxDays(t, today);
  if (!avail.length) {
    box.innerHTML = !wxData && wxFailed ? `<div class="wx-line off">${ic('cloud-off')}<span>天氣暫時抓不到，有網路時會再試</span></div>`
      : today < t.start && dayDiff(t.start, today) > 15 ? `<div class="wx-line off">${ic('cloud')}<span>出發前 16 天內會出現天氣和穿衣建議</span></div>` : '';
    return;
  }
  const sel = avail.includes(wxPick) ? wxPick : avail[0];
  const cities = citiesOn(sel, t).filter(c => wxDay(c, sel)), list = cities.map(c => wxDay(c, sel)), wear = wearInfo(list);
  const isToday = sel === today;
  const when = isToday ? '' : sel === addDays(today, 1) ? '明天 ' : `${fmtDate(sel).replace(/（.）/, '')} `;
  const w0 = list[list.length - 1], c0 = cities[cities.length - 1];
  const line = `<button type="button" class="wx-line" data-wxtoggle aria-expanded="${wxOpen}">
      ${wxIc(w0.code)}<span class="wx-l-main"><b>${when}${CITY[c0].name}</b> ${deg(w0.min)}–${deg(w0.max)}<i>·</i>${wear.short}</span>
      <svg class="ic wx-chev"><use href="#ic-arrow"/></svg></button>`;
  if (!wxOpen) { box.innerHTML = line; return; }
  const cityRows = cities.map((c, i) => {
    const w = list[i], cur = isToday && wxData.city[c].current, hrs = wxHours(c, sel);
    return `<div class="wx-city-row">
        <div class="wx-c-head"><span class="wx-c-name">${CITY[c].name}</span>
          <span>${wxCode(w.code).text}　${deg(w.min)}–${deg(w.max)}　降雨 ${w.rain}%${cur ? `　現在 ${deg(cur.temperature_2m)}（體感 ${deg(cur.apparent_temperature)}）` : ''}</span></div>
        ${hrs.length ? `<div class="wx-hours">${hrs.map(h => `<div class="wx-h"><small>${+h.h}時</small>${wxIc(h.code)}<b>${deg(h.t)}</b>${h.rain >= 30 ? `<small class="wx-r">${h.rain}%</small>` : '<small>&nbsp;</small>'}</div>`).join('')}</div>` : ''}
      </div>`;
  }).join('');
  const strip = avail.length > 1 ? `<div class="wx-sub">整趟旅程</div><div class="wx-days">${avail.map(d => {
    const c = citiesOn(d, t).filter(x => wxDay(x, d)).pop(), w = wxDay(c, d);
    return `<button type="button" class="wx-day ${d === sel ? 'on' : ''}" data-wxday="${d}">
      <small>${d === today ? '今天' : `D${dayDiff(d, t.start) + 1}`}</small>${wxIc(w.code)}
      <b>${deg(w.max)}</b><small>${deg(w.min)}</small><i class="dot ${c}"></i></button>`;
  }).join('')}</div>` : '';
  const at = new Date(wxData.at);
  box.innerHTML = `${line}<div class="wx-panel">
    ${cityRows}
    <div class="wx-sub">穿衣建議</div><ul class="wx-tips">${wear.tips.map(s => `<li>${s}</li>`).join('')}</ul>
    ${strip}
    <div class="wx-foot">${wxFailed || !navigator.onLine ? '離線中，顯示' : '更新於'} ${fmtDate(todayStr(at)).replace(/（.）/, '')} ${pad(at.getHours())}:${pad(at.getMinutes())}・Open-Meteo</div>
  </div>`;
}
// 行程頁：每天日期列旁加一個小小的天氣
function renderPlanWeather() {
  const t = trip();
  $$('#planList .day-head').forEach(h => {
    const d = (h.id || '').slice(4); let el = h.querySelector('.wx-mini');
    const c = d && citiesOn(d, t).filter(x => wxDay(x, d)).pop(), w = c && wxDay(c, d);
    if (!w) { el?.remove(); return; }
    if (!el) { el = document.createElement('span'); el.className = 'wx-mini'; h.querySelector('.day-badge')?.parentNode === h && h.children[1] ? h.children[1].after(el) : h.append(el); }
    el.innerHTML = `${wxIc(w.code)}${deg(w.max)}`; el.title = `${wxCode(w.code).text} ${deg(w.min)}–${deg(w.max)}`;
  });
}
document.addEventListener('click', e => {
  const d = e.target.closest('[data-wxday]');
  if (d) { wxPick = d.dataset.wxday; renderWeather(); return; }
  if (e.target.closest('[data-wxtoggle]')) { wxOpen = !wxOpen; renderWeather(); }
});
window.addEventListener('online', () => fetchWeather(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderWeather(); });

// ===== 介面輔助（2026-12 改版）：只管畫面，不動資料 =====
// 底部列只留 5 個主分頁；「準備清單」在行程頁上方切換、「統計」在記帳頁上方切換
document.body.dataset.tab = $('#tabs button.active')?.dataset.tab || 'live';
document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]')?.dataset.go;
  if (go) goTab(go);
});
// 頂部：出發倒數 / 旅程第幾天；準備清單剩幾項
function renderChrome() {
  const t = trip(), today = todayStr(), el = $('#tripDday');
  let txt = '';
  if (t.start && today < t.start) txt = `D-${dayDiff(t.start, today)}`;
  else if (t.start && t.end && today <= t.end) txt = `Day ${dayDiff(today, t.start) + 1}`;
  el.textContent = txt; el.hidden = !txt;
  const left = t.prep.filter(p => !p.done).length;
  $$('[data-n=prep]').forEach(x => { x.textContent = left || ''; });
  document.body.classList.toggle('multi-trip', db.trips.length > 1);
  renderWeather();
}
const _render = render;
render = function () { _render(); renderChrome(); };

// ===== 2026-12 大改版：首頁封面、底部面板、記帳總覽（只管畫面，不動資料） =====
// 首頁最上面的封面：出發前是倒數，旅程中是今天第幾天，結束後是回顧
function renderCover(now = new Date()) {
  const t = trip(), today = todayStr(now), box = $('#todayCover'); if (!box) return;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (document.body.dataset.tab === 'live') $('#pageTitle').textContent = greeting(now.getHours());
  let html;
  if (t.start && today < t.start) {
    const d = dayDiff(t.start, today), left = t.prep.filter(p => !p.done).length, all = t.prep.length;
    const pct = all ? Math.round((all - left) / all * 100) : 0;
    html = `<div class="cover ds pre">
      <div class="ds-top"><span class="ds-k">還有 <b>${d}</b> 天出發</span><span class="ds-r">${fmtDate(t.start)}</span></div>
      ${all ? `<button type="button" class="ds-prep" data-go="prep"><span>${left ? `準備清單還剩 ${left} 項` : '準備清單全部完成'}</span><i class="ds-pbar"><i style="width:${pct}%"></i></i>${ic('arrow')}</button>` : ''}
    </div>`;
  } else if (t.start && t.end && today <= t.end) {
    const n = dayDiff(today, t.start) + 1, total = dayDiff(t.end, t.start) + 1;
    let cities = []; try { cities = citiesOn(today); } catch {}
    const segs = Array.from({ length: Math.min(total, 21) }, (_, i) => {
      let c = ''; try { c = citiesOn(addDays(t.start, i)).slice(-1)[0] || ''; } catch {}
      return `<i class="${c} ${i + 1 < n ? 'past' : i + 1 === n ? 'now' : ''}"></i>`;
    }).join('');
    html = `<div class="cover ds on">
      <div class="ds-top"><span class="ds-k">DAY <b>${n}</b> / ${total}</span>
        <span class="ds-city">${cities.map(c => `<span class="stamp ${c}">${CITY[c].name}</span>`).join('')}</span>
        <span class="ds-r">${fmtDate(today)}・${time}</span></div>
      <div class="ds-bar">${segs}</div>
    </div>`;
  } else if (t.end && today > t.end) {
    html = `<div class="cover ds done">
      <div class="ds-top"><span class="ds-k">${dayDiff(t.end, t.start) + 1} 天的回憶</span><span class="ds-r">旅程結束</span></div>
      <button type="button" class="ds-prep" data-go="settle"><span>一共花了 ${money(computeSettle().expense - computeSettle().income)}</span>${ic('arrow')}</button>
    </div>`;
  } else {
    html = `<div class="cover ds"><div class="ds-top"><span class="ds-k">${fmtDate(today)}</span><span class="ds-r">${time}</span></div></div>`;
  }
  box.innerHTML = html;
}

// 記帳頁最上面：已花多少、預算還剩多少、花在哪
function renderMoneySummary() {
  const box = $('#moneySummary'); if (!box) return;
  const t = trip(), { expense, income } = computeSettle(), net = expense - income, today = todayStr();
  if (!t.money.length) { box.innerHTML = ''; return; }
  const todaySum = t.money.filter(r => r.date === today && r.type !== 'income').reduce((s, r) => s + toBase(r), 0);
  const days = new Set(t.money.filter(r => r.type !== 'income' && r.cat !== '前置費用').map(r => r.date)).size;
  const tripSpend = t.money.filter(r => r.type !== 'income' && r.cat !== '前置費用').reduce((s, r) => s + toBase(r), 0);
  const cats = {}; t.money.forEach(r => { if (r.type !== 'income') cats[r.cat] = (cats[r.cat] || 0) + toBase(r); });
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  const pct = t.budget ? Math.min(100, net / t.budget * 100) : 0;
  box.innerHTML = `<div class="msum">
    <div class="ms-k">TOTAL SPENT<i>·</i>已花費</div>
    <div class="ms-big">${money(net)}</div>
    ${t.budget ? `<div class="ms-bar ${net > t.budget ? 'over' : ''}"><i style="width:${pct}%"></i></div>
      <div class="ms-row"><span>預算 ${money(t.budget)}</span><span>${net > t.budget ? '超出' : '還剩'} ${money(Math.abs(t.budget - net))}</span></div>` : ''}
    <div class="ms-grid">
      <div><small>今天</small><b>${money(todaySum)}</b></div>
      <div><small>平均每天</small><b>${days ? money(tripSpend / days) : '–'}</b></div>
      <div><small>筆數</small><b>${t.money.length}</b></div>
    </div>
    ${top.length ? `<div class="ms-cats"><div class="ms-stack">${top.map(([c, v], i) => `<i class="c${i % 6}" style="flex:${v}"></i>`).join('')}</div>
      <div class="ms-legend">${top.slice(0, 4).map(([c, v], i) => `<span><i class="c${i}"></i>${esc(c)} ${Math.round(v / expense * 100)}%</span>`).join('')}</div></div>` : ''}
    <button type="button" class="link ms-more" data-go="settle">看完整統計 ${ic('arrow')}</button>
  </div>`;
}

// 底部面板：新增行程、分享資訊、記一筆、匯率換算都從下方滑上來
const SHEETS = ['#planForm', '#infoForm', '#moneyForm', '#convSheet', '#detailSheet', '#dgForm', '#tfForm'];
SHEETS.forEach(sel => document.body.append($(sel))); // 移到最外層，才不會被頁面內容蓋住
function syncSheets() {
  const open = SHEETS.some(s => !$(s).classList.contains('collapsed'));
  $('#sheetBack').classList.toggle('on', open);
  document.body.classList.toggle('sheet-open', open);
}
function openMoneyForm(open = true) { $('#moneyForm').classList.toggle('collapsed', !open); syncSheets(); }
function openConv(open = true) { $('#convSheet').classList.toggle('collapsed', !open); syncSheets(); if (open) renderConverter(); }
const _openPlanForm = openPlanForm, _openInfoForm = openInfoForm;
openPlanForm = function (open = true) { _openPlanForm(open); syncSheets(); };
openInfoForm = function (open = true) { _openInfoForm(open); syncSheets(); };
function closeSheets() {
  // 編輯到一半關掉就取消編輯；新增到一半關掉，內容先留著，下次打開還在
  if (!$('#planForm').classList.contains('collapsed')) { if ($('#planForm').classList.contains('editing')) resetPlanForm(); openPlanForm(false); }
  if (!$('#infoForm').classList.contains('collapsed')) { if (!$('#infoCancel').hidden) resetInfoForm(); openInfoForm(false); }
  if (!$('#moneyForm').classList.contains('collapsed')) { if ($('#moneyForm').classList.contains('editing')) resetMoneyForm(); openMoneyForm(false); }
  $('#detailSheet').classList.add('collapsed');
  if (!$('#dgForm').classList.contains('collapsed')) { if ($('#dgForm').elements.id.value) resetDgForm(); $('#dgForm').classList.add('collapsed'); }
  if (!$('#tfForm').classList.contains('collapsed')) { if ($('#tfForm').elements.id.value) resetTfForm(); $('#tfForm').classList.add('collapsed'); }
  openConv(false);
}
$('#sheetBack').addEventListener('click', closeSheets);
document.addEventListener('click', e => { if (e.target.closest('[data-sheet-close]')) closeSheets(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('sheet-open')) closeSheets(); });
$('#moneyAdd').addEventListener('click', () => openMoneyForm(true));
$('#moneyList').addEventListener('click', e => { if (e.target.matches('.edit')) openMoneyForm(true); });
$('#moneyForm').addEventListener('submit', () => { if (!$('#moneyForm').elements.title.value) openMoneyForm(false); }); // 存好了（欄位已清空）才收起
let moneyWasEditing = false; // 「取消編輯」順便收起面板
document.addEventListener('click', e => { if (e.target.closest('#moneyReset')) moneyWasEditing = $('#moneyForm').classList.contains('editing'); }, true);
document.addEventListener('click', e => { if (e.target.closest('#moneyReset') && moneyWasEditing) openMoneyForm(false); });
// 首頁快捷鍵
$('#quickBar').addEventListener('click', e => {
  const q = e.target.closest('[data-quick]')?.dataset.quick; if (!q) return;
  if (q === 'money') { goTab('money'); setTimeout(() => openMoneyForm(true), 350); }
  if (q === 'conv') openConv(true);
  if (q === 'sos') { goTab('settings'); setTimeout(() => scrollToEl(document.getElementById('sec-sos')), 400); }
});

// ===== 2026-12 第三版：標題列、行程詳情、拖曳關閉（只管畫面，不動資料） =====
const PAGE_TITLE = { live: '今天', prep: '準備清單', plan: '行程', info: '旅遊資訊', money: '記帳', settle: '花費統計', daigou: '代購', settings: '更多' };
function greeting(h = new Date().getHours()) {
  return h < 5 ? '晚安' : h < 11 ? '早安' : h < 14 ? '午安' : h < 18 ? '午後好' : '晚安';
}
function setPageTitle(tab = document.body.dataset.tab) {
  $('#pageTitle').textContent = tab === 'live' ? greeting() : PAGE_TITLE[tab] || '';
  $('#abMini').textContent = PAGE_TITLE[tab] || '';
}
setPageTitle();
// 往下捲時，大標題收成上方一行小字
let scrolledOn = false;
const onScroll = () => { const on = scrollY > 36; if (on !== scrolledOn) { scrolledOn = on; document.body.classList.toggle('scrolled', on); } };
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// 行程詳情：點卡片從下方滑上來，地圖按鈕、備註、編輯刪除都在這裡
let detailId = '';
const KIND_NAME = { spot: '景點', flight: '航班', transit: '交通', stay: '住宿' };
function detailHtml(p) {
  const k = kindOf(p), planner = isPlanner(), [mName, mIc] = MODE[p.mode] || MODE.train;
  const url = /^https?:\/\//i.test(p.place || '');
  const gmap = p.place ? (url ? p.place : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.place)}`) : '';
  const row = (icon, label, html) => html ? `<div class="dt-row">${ic(icon)}<div><small>${label}</small><div>${html}</div></div></div>` : '';
  let main = '';
  if (k === 'flight' || k === 'transit') {
    main = `<div class="dt-route">
      <div><small>${k === 'flight' ? '起飛' : '出發'}</small><b>${esc(p.start)}</b><span>${esc(p.from || '—')}</span></div>
      <div class="dt-path">${ic(k === 'flight' ? 'plane' : mIc)}</div>
      <div class="r"><small>抵達</small><b>${esc(p.end || '—')}</b><span>${esc(p.to || '—')}</span></div>
    </div>`;
  }
  const nights = k === 'stay' && p.out ? dayDiff(p.out, p.date) : 0;
  const when = k === 'stay'
    ? `${fmtDate(p.date)} ${esc(p.start || '')} 入住${p.out ? `<br>${fmtDate(p.out)} ${esc(p.end || '')} 退房・住 ${nights} 晚` : ''}`
    : `${fmtDate(p.date)} ${esc(p.start)}${p.end && k === 'spot' ? ' – ' + esc(p.end) : ''}`;
  return `
    <div class="dt-top">
      <span class="dt-ic ${k}">${ic(kindIcon(p))}</span>
      <div class="dt-tags">${KIND_NAME[k] || '行程'}${k === 'transit' ? '・' + mName : ''}${CITY[p.city] ? `<span class="dt-city ${p.city}">${CITY[p.city].name}</span>` : ''}${surpriseOn() && planner && !isPublic(p) ? `<span class="dt-secret">${ic('lock')}旅伴前一天才看得到</span>` : ''}</div>
    </div>
    <h2 class="dt-title">${linkify(planTitle(p))}</h2>
    ${main}
    ${row('clock', k === 'stay' ? '入住 / 退房' : '時間', when)}
    ${row(url ? 'link' : 'pin', '地點', p.place ? esc(url ? urlHost(p.place) : p.place) : '')}
    ${gmap ? `<div class="dt-btns">
      <a class="btn primary" href="${esc(gmap)}" target="_blank" rel="noopener">${ic('compass')}${url ? '打開連結' : 'Google 地圖'}</a>
      ${naverLink(p) ? `<a class="btn naver" data-q="${esc(p.place)}" href="https://map.naver.com/p/search/${encodeURIComponent(p.place)}" target="_blank" rel="noopener">Naver 地圖</a>` : ''}
    </div>` : ''}
    ${p.code && k !== 'flight' && k !== 'transit' ? row('ticket', '代號', esc(p.code)) : ''}
    ${p.code && (k === 'flight' || k === 'transit') ? `<button type="button" class="dt-code" data-code="${esc(p.code)}">${ic('copy')}<span>${k === 'flight' ? '航班' : '班次'} ${esc(p.code)}</span><small>點一下複製</small></button>` : ''}
    ${p.note ? `<div class="dt-note"><small>備註</small><div>${linkify(p.note)}</div></div>` : ''}
    ${planner ? `<div class="dt-edit">
      <button type="button" class="ghost" data-dt="edit">${ic('pencil')}編輯</button>
      <button type="button" class="ghost danger-t" data-dt="del">${ic('x')}刪除</button>
    </div>` : ''}`;
}
function openDetail(id) {
  const p = trip().plan.find(x => x.id === id);
  if (!p || isLocked(p)) return;
  detailId = id;
  $('#detailKind').textContent = KIND_NAME[kindOf(p)] ? KIND_NAME[kindOf(p)] + '詳情' : '行程詳情';
  $('#detailBody').innerHTML = detailHtml(p);
  $('#detailSheet').scrollTop = 0;
  $('#detailSheet').classList.remove('collapsed'); syncSheets();
}
function closeDetail() { $('#detailSheet').classList.add('collapsed'); syncSheets(); }
$('#detailSheet').addEventListener('click', e => {
  const code = e.target.closest('[data-code]')?.dataset.code;
  if (code) return copyText(code, `已複製 ${esc(code)}`);
  const act = e.target.closest('[data-dt]')?.dataset.dt; if (!act) return;
  const p = trip().plan.find(x => x.id === detailId); if (!p) return closeDetail();
  closeDetail();
  if (act === 'edit') { if (!$('#tab-plan').classList.contains('active')) goTab('plan'); setTimeout(() => editPlan(p.id), 60); }
  if (act === 'del') removeWithUndo('plan', p.id, planTitle(p));
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-detail]'); if (b) return openDetail(b.dataset.detail);
  const up = e.target.closest('#liveBox .up[data-id]');
  if (up && !e.target.closest('a, button')) openDetail(up.dataset.id);
});
// 卡片上的網址小膠囊在卡片裡不另外打開，避免誤觸；詳情裡才可以點
document.addEventListener('click', e => {
  if (e.target.closest('#planList .pi a, #todayList .pi a')) e.preventDefault();
}, true);

// 記帳：編輯時直接刪除
$('#moneyDel').addEventListener('click', () => {
  const id = $('#moneyForm').elements.id.value, r = trip().money.find(x => x.id === id); if (!r) return;
  resetMoneyForm(); openMoneyForm(false);
  removeWithUndo('money', id, r.title);
});

// 面板往下拖就關掉（拉把手或標題列）
function sheetDrag(sh) {
  let y0 = 0, dy = 0, on = false;
  const head = sh.querySelector('.sheet-head'); if (!head) return;
  head.addEventListener('touchstart', e => {
    if (e.target.closest('button, input, select')) return;
    on = true; y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none';
  }, { passive: true });
  head.addEventListener('touchmove', e => {
    if (!on) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    sh.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  head.addEventListener('touchend', () => {
    if (!on) return; on = false;
    sh.style.transition = ''; sh.style.transform = '';
    if (dy > 90) { if (sh.id === 'detailSheet') closeDetail(); else closeSheets(); }
  });
}
SHEETS.forEach(s => sheetDrag($(s)));

// ===== 代購：要幫誰買什麼、在哪買，買到後拍價格牌，最後依人對帳 =====
// 資料存在 trip.daigou（跟著雲端同步）；照片跟資訊分頁一樣存在 photos/{代碼}
const DG_REGION = { kr: { name: '韓國', flag: 'kr', cur: 'KRW' }, jp: { name: '日本', flag: 'jp', cur: 'JPY' } };
const DG_CAT = { beauty: ['美妝保養', 'sparkle'], drug: ['藥品保健', 'heart'], food: ['零食食品', 'bowl'], fashion: ['服飾配件', 'bag'], tech: ['3C 家電', 'phone'], home: ['生活雜貨', 'gift'], other: ['其他', 'note'] };
let dgRegion = 'all', dgView = 'list', dgPhotos = [], dgTags = [], dgMultiItems = [], dgAiDone = false;
const dgForm = $('#dgForm');
const dgWho = x => (x.for || '').trim() || '未指定';
const dgCur = x => x.cur || DG_REGION[x.region]?.cur || base();
const dgSum = x => (+x.price || 0) * (+x.qty || 1);
const dgBase = x => dgSum(x) * rateOf(dgCur(x));
const dgThumb = (pid, cls = '') => `<img class="iph ${cls}" data-pid="${pid}" alt="" ${photoMem[pid + 't'] ? `src="${photoMem[pid + 't']}"` : ''}>`;
const dgPhotoPrev = (ids, rm) => ids.map((id, i) => `<span class="ip-w">${dgThumb(id)}<button type="button" class="ip-x" data-${rm}="${i}" title="移除">${ic('x')}</button></span>`).join('');
// 各幣別小計，例如「KRW 54,000 + JPY 3,280」
function dgCurText(items) {
  const by = {};
  items.forEach(x => { by[dgCur(x)] = (by[dgCur(x)] || 0) + dgSum(x); });
  return Object.entries(by).map(([c, v]) => fmtCur(v, c)).join(' + ');
}

function renderDaigou() {
  const t = trip(), all = t.daigou;
  const left = all.filter(x => !x.bought).length;
  $$('[data-n=dg]').forEach(x => { x.textContent = left || ''; });
  const names = [...new Set([...all.map(x => (x.for || '').trim()).filter(Boolean), ...t.members.map(m => m.name)])];
  $('#dgPeople').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
  const stores = [...new Set(all.map(x => (x.store || '').trim()).filter(Boolean))];
  $('#dgStores').innerHTML = stores.map(n => `<option value="${esc(n)}">`).join('');
  // 打過的名字變成可以直接點的選項
  const pick = (box, list) => { box.innerHTML = list.map(n => `<button type="button" class="dg-chip" data-pick="${esc(n)}">${esc(n)}</button>`).join(''); };
  pick($('#dgForPick'), names); pick($('#dgStorePick'), stores);

  const bought = all.filter(x => x.bought), due = bought.filter(x => !x.paid).reduce((s, x) => s + dgBase(x), 0);
  const got = bought.filter(x => x.paid).reduce((s, x) => s + dgBase(x), 0);
  const people = new Set(all.map(dgWho)).size;
  $('#dgSummary').innerHTML = !all.length ? '' : `<div class="msum dg-sum">
    <div class="ms-k">SHOPPING LIST<i>·</i>代購</div>
    <div class="ms-big">${left ? `還要買 ${left} 件` : '全部買齊了'}</div>
    <div class="ms-bar"><i style="width:${Math.round(bought.length / all.length * 100)}%"></i></div>
    <div class="ms-row"><span>已買 ${bought.length} / ${all.length}</span><span>幫 ${people} 個人買</span></div>
    <div class="ms-grid">
      <div><small>待收</small><b>${money(due)}</b></div>
      <div><small>已收</small><b>${money(got)}</b></div>
      <div><small>代墊總額</small><b>${money(due + got)}</b></div>
    </div>
  </div>`;

  const inR = r => all.filter(x => r === 'all' || (x.region || '') === r);
  const regs = [['all', '全部', ''], ['kr', '韓國', 'kr'], ['jp', '日本', 'jp'], ...(inR('').length ? [['', '未分區', '']] : [])];
  if (!regs.some(([v]) => v === dgRegion)) dgRegion = 'all';
  $('#dgRegions').innerHTML = all.length ? regs.map(([v, l, f]) => {
    const xs = inR(v), n = xs.filter(x => !x.bought).length;
    return `<button type="button" data-dgr="${v}" class="${dgRegion === v ? 'on' : ''}">${f ? ic(f) : ''}${l}<small>${n ? `${n} 待買` : xs.length ? '買齊' : '0'}</small></button>`;
  }).join('') : '';
  $$('#dgViews [data-dgv]').forEach(b => b.classList.toggle('on', b.dataset.dgv === dgView));
  const tax = dgView === 'tax';
  $('#dgRegions').hidden = tax || !all.length; $('#tfTop').hidden = !tax; $('#dgSummary').hidden = tax;
  $('#dgAdd').hidden = tax; $('#tab-daigou .photo-top').hidden = tax;
  const tfTodo = tfModel().cardTodo.length;
  $$('[data-n=tf]').forEach(x => { x.textContent = tfTodo || ''; });

  const list = inR(dgRegion);
  if (tax) {
    $('#dgList').innerHTML = tfHtml();
  } else if (!all.length) {
    $('#dgList').innerHTML = empty('還沒有要代購的東西～<br>拍商品照或朋友傳的截圖，AI 幫你填好', 'suitcase');
  } else if (!list.length) {
    $('#dgList').innerHTML = empty(`${DG_REGION[dgRegion]?.name || '這一區'}還沒有要買的東西`, 'suitcase');
  } else if (dgView === 'people') {
    $('#dgList').innerHTML = dgPeopleHtml(list);
  } else {
    const order = dgRegion === 'all' ? ['kr', 'jp', ''] : [dgRegion];
    $('#dgList').innerHTML = order.map(r => {
      const xs = list.filter(x => (x.region || '') === r); if (!xs.length) return '';
      const todo = xs.filter(x => !x.bought), done = xs.filter(x => x.bought);
      const stores = {};
      todo.forEach(x => (stores[(x.store || '').trim() || '還沒決定在哪買'] ||= []).push(x));
      const head = `<div class="dg-rh">${DG_REGION[r] ? ic(DG_REGION[r].flag) : ''}<b>${DG_REGION[r]?.name || '未分區'}</b><small>${todo.length ? `還要買 ${todo.length}` : '買齊了'}${done.length ? `・已買 ${done.length}` : ''}</small></div>`;
      return head + Object.entries(stores).map(([st, ys]) => `<div class="dg-store">${ic('pin')}${esc(st)}<small>${ys.length}</small></div>${ys.map(dgRow).join('')}`).join('') +
        (done.length ? `<div class="dg-store done">${ic('check')}已買到<small>${done.length}</small></div>${done.map(dgRow).join('')}` : '');
    }).join('');
  }
  hydratePhotos($('#dgList'));
}
function dgRow(x) {
  const [cn, cic] = DG_CAT[x.cat] || DG_CAT.other, pid = (x.photos || [])[0];
  const cur = dgCur(x);
  return `<div class="item mrow dg-row ${x.bought ? 'got' : ''}" data-dg="${x.id}">
    <button type="button" class="dg-check" data-dgbuy title="${x.bought ? '已買到' : '買到了'}">${ic('check')}</button>
    <span class="m-ic dg-pic">${pid ? dgThumb(pid) : ic(cic)}</span>
    <div class="main">
      <div class="title">${esc(x.name)}${(+x.qty || 1) > 1 ? ` <small>×${+x.qty}</small>` : ''}</div>
      <div class="sub">幫 ${esc(dgWho(x))}・${cn}${x.bought && x.store ? `・${esc(x.store)}` : ''}</div>
    </div>
    <div class="amt">${x.bought
      ? `${+x.price ? fmtCur(dgSum(x), cur) : '<span class="dg-warn">價格未填</span>'}${+x.price && cur !== base() ? `<small>≈ ${money(dgBase(x))}</small>` : ''}${x.paid ? '<small class="dg-paid">已收款</small>' : ''}`
      : '<span class="dg-todo">待買</span>'}</div>
  </div>`;
}
function dgPeopleHtml(list) {
  const by = {};
  list.forEach(x => (by[dgWho(x)] ||= []).push(x));
  const rows = Object.entries(by).map(([who, xs]) => {
    const bought = xs.filter(x => x.bought), unpaid = bought.filter(x => !x.paid);
    return { who, xs, bought, unpaid, due: unpaid.reduce((s, x) => s + dgBase(x), 0) };
  }).sort((a, b) => b.due - a.due || a.who.localeCompare(b.who, 'zh-Hant'));
  return `<p class="muted small dg-rate">換算台幣用「更多 → 匯率」：${['KRW', 'JPY'].filter(c => c !== base() && trip().rates?.[c]).map(c => `1 ${c} = ${rateOf(c)} ${base()}`).join('、') || '還沒設定'}</p>` +
    rows.map(({ who, xs, bought, unpaid, due }) => {
      const status = !bought.length ? '<span class="dgp-st">還沒買</span>'
        : unpaid.length ? `<span class="dgp-due">待收 ${money(due)}</span>` : '<span class="dgp-st ok">已收齊</span>';
      return `<div class="card dg-person" data-who="${esc(who)}">
        <div class="dgp-top"><span class="dgp-av">${esc([...who][0] || '?')}</span><b>${esc(who)}</b>${status}</div>
        <div class="dgp-lines">${xs.map(x => `<div class="dgp-line ${x.bought ? '' : 'todo'} ${x.paid ? 'paid' : ''}" data-dg="${x.id}">
          ${(x.tags || [])[0] ? dgThumb(x.tags[0], 'dgp-tag') : `<span class="dgp-tag none">${ic(x.bought ? 'receipt' : 'bag')}</span>`}
          <span class="dgp-name">${esc(x.name)}${(+x.qty || 1) > 1 ? ` ×${+x.qty}` : ''}<small>${DG_REGION[x.region]?.name || ''}${x.store ? `・${esc(x.store)}` : ''}${x.paid ? '・已收款' : ''}</small></span>
          <span class="dgp-amt">${x.bought ? (+x.price ? fmtCur(dgSum(x), dgCur(x)) : '價格未填') : '還沒買'}</span>
        </div>`).join('')}</div>
        ${bought.length ? `<div class="dgp-sum"><span>已買合計</span><b>${dgCurText(bought)}</b><small>≈ ${money(bought.reduce((s, x) => s + dgBase(x), 0))}</small></div>` : ''}
        ${bought.length ? `<div class="dgp-act">
          <button type="button" class="ghost" data-dgcopy>${ic('copy')} 複製明細</button>
          ${unpaid.length ? `<button type="button" data-dgpaid>${ic('check')} 收到錢了</button>` : `<button type="button" class="ghost" data-dgunpaid>改回未收</button>`}
        </div>` : ''}
      </div>`;
    }).join('');
}
// 複製給朋友的明細（貼到 LINE 用）
function dgPersonText(who) {
  const t = trip(), xs = t.daigou.filter(x => dgWho(x) === who && x.bought);
  const lines = xs.map(x => `・${x.name}${(+x.qty || 1) > 1 ? ` ×${+x.qty}` : ''}　${+x.price ? fmtCur(dgSum(x), dgCur(x)) : '價格未填'}${x.paid ? '（已收）' : ''}`);
  const unpaid = xs.filter(x => !x.paid), due = unpaid.reduce((s, x) => s + dgBase(x), 0);
  const rates = [...new Set(xs.map(dgCur))].filter(c => c !== base()).map(c => `1 ${c} = ${rateOf(c)} ${base()}`).join('、');
  const out = [`${who} 的代購明細`, ...lines, '', `合計 ${dgCurText(xs)}`,
    unpaid.length ? `待付 ${dgCurText(unpaid)} ≈ ${money(Math.round(due))}` : '都已經付清了，謝謝！'];
  if (rates) out.push(`（匯率 ${rates}）`);
  return out.join('\n');
}

// --- 表單（底部面板） ---
function openDgForm(open = true) { dgForm.classList.toggle('collapsed', !open); syncSheets(); }
function dgBoughtUi() {
  const el = dgForm.elements, on = el.bought.checked;
  $('#dgBought').hidden = !on;
  const x = { price: el.price.value, qty: el.qty.value, cur: el.cur.value };
  const jp = el.region.value === 'jp';
  $('#dgPtype').hidden = !jp;
  $('#dgTotal').textContent = on && +x.price ? `共 ${fmtCur(dgSum(x), x.cur)}${x.cur !== base() ? `　≈ ${money(dgSum(x) * rateOf(x.cur))}` : ''}` : '';
}
function dgRegionCur() {
  const r = dgForm.elements.region.value, c = DG_REGION[r]?.cur;
  if (c && CURS().includes(c) && !+dgForm.elements.price.value) dgForm.elements.cur.value = c;
}
function renderDgPhotos() {
  $('#dgPhotoPrev').innerHTML = dgPhotoPrev(dgPhotos, 'dgrm');
  $('#dgTagPrev').innerHTML = dgPhotoPrev(dgTags, 'dgtrm');
  hydratePhotos($('#dgPhotoPrev')); hydratePhotos($('#dgTagPrev'));
  $('#dgAiBtn').hidden = !dgPhotos.length;
}
function resetDgForm() {
  dgForm.reset();
  const el = dgForm.elements;
  el.id.value = ''; el.qty.value = 1;
  if (DG_REGION[dgRegion]) el.region.value = dgRegion;
  dgPhotos = []; dgTags = []; dgMultiItems = []; dgAiDone = false;
  el.ptype.value = 'in'; el.rate.value = '10';
  $('#dgMulti').innerHTML = ''; $('#dgStatus').textContent = '';
  $('#dgTagStatus').textContent = '拍價格牌或收據，AI 會讀出價格，之後對帳有照片可看';
  $('#dgFormTitle').textContent = '新增代購'; $('#dgSubmit').textContent = '加入清單'; $('#dgDel').hidden = true;
  renderDgPhotos(); dgRegionCur(); dgBoughtUi();
}
function editDg(id, buy = false) {
  const x = trip().daigou.find(y => y.id === id); if (!x) return;
  resetDgForm();
  const el = dgForm.elements;
  for (const k of ['name', 'store', 'for', 'note', 'id']) el[k].value = x[k] || '';
  el.region.value = x.region || 'kr'; el.cat.value = DG_CAT[x.cat] ? x.cat : 'other'; el.qty.value = x.qty || 1;
  el.price.value = +x.price || ''; el.cur.value = dgCur(x); el.bought.checked = !!x.bought || buy; el.paid.checked = !!x.paid;
  el.ptype.value = TF_PTYPE[x.ptype] ? x.ptype : 'in'; el.rate.value = String(tfRateOf(x));
  dgPhotos = [...(x.photos || [])]; dgTags = [...(x.tags || [])];
  $('#dgFormTitle').textContent = buy && !x.bought ? '買到了！' : '編輯代購'; $('#dgSubmit').textContent = '儲存'; $('#dgDel').hidden = false;
  renderDgPhotos(); dgBoughtUi(); openDgForm(true);
  if (buy && !x.bought) setTimeout(() => $('#dgBuy').scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
}
['input', 'change'].forEach(ev => dgForm.addEventListener(ev, e => {
  if (e.target.name === 'region') dgRegionCur();
  if (e.target.name === 'cat' && !dgForm.elements.id.value) dgForm.elements.rate.value = e.target.value === 'food' ? '8' : '10';
  dgBoughtUi();
}));
$('#dgAdd').addEventListener('click', () => { if (dgForm.elements.id.value) resetDgForm(); openDgForm(true); });

// --- 上傳照片 + AI 辨識 ---
async function dgUpload(files, into, statusEl, max = 6) {
  let n = 0;
  for (const [i, file] of files.entries()) {
    if (into.length >= max) { toast(`最多 ${max} 張照片`); break; }
    statusEl.textContent = `上傳中 ${i + 1} / ${files.length}…`;
    try { into.push(await uploadPhoto(file)); n++; renderDgPhotos(); }
    catch { toast('照片上傳失敗，請確認網路後再試'); }
  }
  statusEl.textContent = '';
  return n;
}
async function dgAi(kind, pids) {
  const code = trip().sync;
  if (!code) throw new Error('nosync');
  const images = [];
  for (const id of pids.slice(0, 3)) { const v = await photoGet(id); if (v) images.push(v); }
  const r = await withTimeout(fetch(AI_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, images, kind }) }), 50000);
  if (r.status === 429) throw new Error('limit');
  if (r.status === 402) throw new Error('credit');
  if (!r.ok) throw new Error('bad ' + r.status);
  return r.json();
}
const dgAiErr = e => e.message === 'nosync' ? '這個旅程還沒同步到雲端，同步後才能用 AI 辨識，先手動填也可以'
  : e.message === 'limit' ? '今天的 AI 辨識次數用完了，明天再試，先手動填也可以'
  : e.message === 'credit' ? 'AI 額度用完了，請管理員儲值後再試，先手動填也可以'
  : `AI 辨識失敗（${e.message}），可以按「用 AI 重新辨識」再試，或直接手動填`;
// 新版雲端函式回傳 items；還沒部署新版時，舊版回傳 title / note，先湊合用
function dgItemsFrom(o) {
  if (Array.isArray(o?.items)) return o.items.filter(x => x && x.name);
  if (o?.title) return [{ name: o.title, note: o.note || '', region: o.city === 'busan' ? 'kr' : o.city === 'fukuoka' ? 'jp' : '', cat: { drug: 'drug', food: 'food' }[o.cat] || '' }];
  return [];
}
function dgTagFrom(o) {
  if (o && 'price' in o) return o;
  const text = `${o?.title || ''} ${o?.note || ''}`;
  const m = /(?:₩|￦)\s*([\d,]+)|([\d,]+)\s*(?:원|韓元|韓幣)/.exec(text), j = /(?:¥|￥)\s*([\d,]+)|([\d,]+)\s*(?:円|日圓|日幣)/.exec(text);
  const num = mm => +String(mm[1] || mm[2]).replace(/,/g, '');
  return m ? { price: num(m), cur: 'KRW', name: o?.title || '' } : j ? { price: num(j), cur: 'JPY', name: o?.title || '' } : { price: 0, cur: '', name: o?.title || '' };
}
function dgFill(x) {
  const el = dgForm.elements;
  if (x.name) el.name.value = x.name;
  if (DG_CAT[x.cat]) el.cat.value = x.cat;
  if (DG_REGION[x.region]) el.region.value = x.region;
  if (x.store && !el.store.value.trim()) el.store.value = x.store;
  if (x.for && !el.for.value.trim()) el.for.value = x.for;
  if (+x.qty > 1) el.qty.value = +x.qty;
  if (x.note && !el.note.value.includes(x.note)) el.note.value = el.note.value.trim() ? `${el.note.value.trim()}\n${x.note}` : x.note;
  dgRegionCur(); dgBoughtUi();
}
async function dgRecognize(auto = false) {
  if (!dgPhotos.length) { if (!auto) toast('請先加商品照片'); return; }
  const st = $('#dgStatus'), btn = $('#dgAiBtn');
  btn.disabled = true; st.textContent = 'AI 辨識中…（約 5–15 秒）';
  try {
    const items = dgItemsFrom(await dgAi('dg-item', dgPhotos));
    if (!items.length) { st.textContent = '照片裡看不出商品，請手動填寫'; return; }
    dgFill(items[0]);
    dgMultiItems = dgForm.elements.id.value ? [] : items;
    $('#dgMulti').innerHTML = dgMultiItems.length > 1 ? `<div class="dg-multi">
      <b>AI 找到 ${items.length} 樣商品</b>
      <ul>${items.map(x => `<li>${esc(x.name)}${+x.qty > 1 ? ` ×${+x.qty}` : ''}${x.for ? `<small>幫 ${esc(x.for)}</small>` : ''}</li>`).join('')}</ul>
      <button type="button" id="dgAddAll">${ic('plus')} 全部加入清單（${items.length} 項）</button>
      <small>只想加一樣就改下面的欄位，按「加入清單」</small></div>` : '';
    st.textContent = 'AI 已填好，確認一下再加入清單';
  } catch (e) { st.textContent = dgAiErr(e); }
  finally { btn.disabled = false; }
}
async function dgReadTag() {
  const st = $('#dgTagStatus');
  st.textContent = 'AI 讀價格中…';
  try {
    const o = dgTagFrom(await dgAi('dg-tag', dgTags.slice(-1)));
    const el = dgForm.elements;
    if (+o.price) { el.price.value = +o.price; if (o.cur && CURS().includes(o.cur)) el.cur.value = o.cur; }
    dgBoughtUi();
    st.textContent = +o.price
      ? `價格牌：${fmtCur(o.price, o.cur || el.cur.value)}${o.name ? `・${o.name}` : ''}${o.note ? `（${o.note}）` : ''}，跟商品對得上再儲存`
      : '看不出價格，請手動填單價';
  } catch (e) { st.textContent = dgAiErr(e).replace('「用 AI 重新辨識」再試', '重新上傳價格牌'); }
}
$('#dgPhotoTop').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  if (dgForm.elements.id.value) resetDgForm();
  openDgForm(true);
  if (await dgUpload(files, dgPhotos, $('#dgStatus')) && !dgAiDone) { dgAiDone = true; dgRecognize(true); }
});
$('#dgPhotoAdd').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (files.length && await dgUpload(files, dgPhotos, $('#dgStatus')) && !dgForm.elements.id.value && !dgAiDone) { dgAiDone = true; dgRecognize(true); }
});
$('#dgTagInput').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (files.length && await dgUpload(files, dgTags, $('#dgTagStatus'), 4)) { dgForm.elements.bought.checked = true; dgBoughtUi(); dgReadTag(); }
});
$('#dgAiBtn').addEventListener('click', () => dgRecognize(false));
dgForm.addEventListener('click', e => {
  const c = e.target.closest('.dg-chip'); if (!c) return;
  const f = dgForm.elements[c.parentElement.dataset.field];
  f.value = f.value === c.dataset.pick ? '' : c.dataset.pick; // 再點一次取消
  dgForm.dispatchEvent(new Event('change', { bubbles: true }));
});
dgForm.addEventListener('click', e => {
  const r = e.target.closest('[data-dgrm]')?.dataset.dgrm, rt = e.target.closest('[data-dgtrm]')?.dataset.dgtrm;
  if (r != null) { dgPhotos.splice(+r, 1); return renderDgPhotos(); }
  if (rt != null) { dgTags.splice(+rt, 1); return renderDgPhotos(); }
  if (e.target.closest('.iph')) return openLightbox(e.target.closest('.iph').dataset.pid);
  if (e.target.closest('#dgAddAll')) {
    const t = trip(), now = Date.now(), el = dgForm.elements, region = el.region.value;
    // 截圖裡都沒寫是誰要的 / 在哪買，就用表單上填的（套用到每一樣）
    const who = dgMultiItems.some(x => x.for) ? '' : el.for.value.trim(), store = dgMultiItems.some(x => x.store) ? '' : el.store.value.trim();
    dgMultiItems.forEach((x, i) => t.daigou.push({ id: uid(), region: DG_REGION[x.region] ? x.region : region, name: x.name, cat: DG_CAT[x.cat] ? x.cat : 'other',
      store: x.store || store, for: x.for || who, qty: Math.max(1, +x.qty || 1), note: x.note || '', photos: [...dgPhotos], bought: false, at: now + i }));
    const n = dgMultiItems.length;
    save(); resetDgForm(); openDgForm(false); render();
    toast(`已加入 ${n} 項代購`);
  }
});
$('#dgDel').addEventListener('click', () => {
  const id = dgForm.elements.id.value, x = trip().daigou.find(y => y.id === id); if (!x) return;
  resetDgForm(); openDgForm(false);
  removeWithUndo('daigou', id, x.name);
});
dgForm.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(dgForm)), t = trip();
  const name = (f.name || '').trim();
  if (!name) return toast('請填商品名稱（或拍照讓 AI 填）');
  const old = f.id ? t.daigou.find(x => x.id === f.id) : null;
  const rec = { region: DG_REGION[f.region] ? f.region : '', name, cat: DG_CAT[f.cat] ? f.cat : 'other', store: (f.store || '').trim(), for: (f.for || '').trim(),
    qty: Math.max(1, Math.round(+f.qty || 1)), note: (f.note || '').trim(), photos: [...dgPhotos], tags: [...dgTags],
    bought: !!f.bought, price: +f.price || 0, cur: f.cur || DG_REGION[f.region]?.cur || base(), at: old?.at || Date.now() };
  if (rec.bought) { rec.boughtAt = old?.boughtAt || Date.now(); rec.paid = !!f.paid; }
  if (rec.region === 'jp') { rec.ptype = TF_PTYPE[f.ptype] ? f.ptype : 'in'; rec.rate = +f.rate === 8 ? 8 : 10; }
  if (old) { for (const k of Object.keys(old)) if (k !== 'id') delete old[k]; Object.assign(old, rec); }
  else t.daigou.push({ id: uid(), ...rec });
  if (rec.region && dgRegion !== 'all' && dgRegion !== rec.region) dgRegion = rec.region;
  save(); resetDgForm(); openDgForm(false); render();
  toast(rec.bought && !old?.bought ? `買到了「${esc(name)}」` : `${old ? '已更新' : '已加入'}「${esc(name)}」`);
});

// --- 清單上的操作 ---
$('#dgRegions').addEventListener('click', e => {
  const r = e.target.closest('[data-dgr]')?.dataset.dgr; if (r == null || r === dgRegion) return;
  dgRegion = r; renderDaigou();
});
$('#dgViews').addEventListener('click', e => {
  const v = e.target.closest('[data-dgv]')?.dataset.dgv; if (!v || v === dgView) return;
  dgView = v; renderDaigou();
});
$('#dgList').addEventListener('click', e => {
  if (e.target.closest('.iph') && e.target.closest('.dg-person')) return openLightbox(e.target.closest('.iph').dataset.pid);
  const person = e.target.closest('.dg-person')?.dataset.who, t = trip();
  if (person != null && e.target.closest('[data-dgcopy]')) return copyText(dgPersonText(person), `已複製 ${esc(person)} 的明細`);
  if (person != null && (e.target.closest('[data-dgpaid]') || e.target.closest('[data-dgunpaid]'))) {
    const pay = !!e.target.closest('[data-dgpaid]');
    const xs = t.daigou.filter(x => dgWho(x) === person && x.bought && !!x.paid !== pay);
    xs.forEach(x => { x.paid = pay; });
    save(); render(); navigator.vibrate?.(10);
    return toast(pay ? `${esc(person)} 的錢收到了` : `已改回未收`, '復原', () => { xs.forEach(x => { x.paid = !pay; }); save(); render(); });
  }
  const id = e.target.closest('[data-dg]')?.dataset.dg; if (!id) return;
  editDg(id, !!e.target.closest('[data-dgbuy]'));
});

// ===== 日本退稅對帳：收據照片 + 現金退稅畫面 → 哪些還要申請信用卡退稅、每樣商品退多少、每個人該付多少 =====
// 收據存在 trip.taxfree（跟著雲端同步）。每張收據：
//   { id, no 免稅單號, store, date, photos, cashPhotos, method 'card'|'cash', status 'todo'|'applied'|'done',
//     refund 現金退稅實際退款, fee 現金退稅手續費, total 收據含稅合計, tax 收據上的稅額, lines: [{ id, name, price 含稅小計, qty, rate, dg 對應的代購 id, for 幫誰 }] }
// 每樣商品：退稅 = 含稅 × 稅率 ÷ (100 + 稅率)；整張收據有實際退稅金額時，依比例分到每一行。
// 現金退稅的手續費依各行退稅金額比例分攤。朋友要付 = 含稅 − 退稅 + 手續費。
const TF_PTYPE = { in: '含稅', ex: '未稅', net: '退稅後', none: '沒退稅' };
const TF_STATUS = { todo: '信用卡待申請', applied: '已申請', done: '已入帳' };
const TF_METHODS = ['card', 'cash', 'duty']; // 信用卡退稅、現金已退、免稅店（價格本來就沒稅，不會再退）
const tfMethod = r => TF_METHODS.includes(r?.method) ? r.method : 'card';
const isCard = r => tfMethod(r) === 'card';
const tfRateOf = x => +x.rate === 8 || +x.rate === 10 ? +x.rate : x.cat === 'food' ? 8 : 10;
const yen = n => fmtCur(Math.round(n || 0), 'JPY');
const toTwd = n => Math.round((n || 0) * rateOf('JPY'));
const twd = n => money(toTwd(n));
const tfNo = s => String(s || '').replace(/[^0-9a-z]/gi, '').toUpperCase();
const cashFeeRule = refund => refund > 0 ? Math.max(100, Math.floor(refund / 10)) : 0; // Cash Japan：退稅 10%（無條件捨去），最少 ¥100
let tfPhotos = [], tfCashShots = [], tfLines = [], tfBusy = false;
const tfForm = $('#tfForm');

// 把 total 依 weights 比例分成整數（最大餘數法），加總剛好等於 total
function alloc(weights, total) {
  total = Math.round(total || 0);
  const n = weights.length; if (!n) return [];
  let w = weights.map(v => Math.max(0, +v || 0));
  let sum = w.reduce((a, b) => a + b, 0);
  if (!sum) { w = w.map(() => 1); sum = n; }
  const raw = w.map(v => v / sum * total), out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return out;
}
// 代購商品（還沒對到收據）的含稅總價（日幣，數量乘過）與退稅
function tfFromItem(x) {
  const cur = dgCur(x), rate = tfRateOf(x);
  let total = dgSum(x);
  if (cur !== 'JPY') total = total * rateOf(cur) / (rateOf('JPY') || 1);
  if (x.ptype === 'none') return { incl: Math.round(total), refund: 0, rate, none: true }; // 沒辦免稅（例如機場免稅店、小店、超市）
  const ex = (x.ptype === 'ex' || x.ptype === 'net') ? total : total * 100 / (100 + rate);
  const incl = (x.ptype === 'ex' || x.ptype === 'net') ? Math.round(total * (100 + rate) / 100) : Math.round(total);
  return { incl, refund: Math.floor(incl - ex + 1e-6), rate };
}
function tfReceiptCalc(r) {
  const ls = r.lines || [];
  if (tfMethod(r) === 'duty') return { ref: ls.map(() => 0), fee: ls.map(() => 0), est: 0, sum: ls.reduce((s, l) => s + (+l.price || 0), 0), refund: 0, feeTotal: 0, warn: ls.length ? [] : [(r.photos || []).length ? '還沒填品項' : '還沒拍收據'], base: 0, cut: 0, duty: true };
  const raw = ls.map(l => { const rt = tfRateOf(l); return (+l.price || 0) * rt / (100 + rt); });
  const est = Math.floor(raw.reduce((a, b) => a + b, 0));
  const sum = ls.reduce((s, l) => s + (+l.price || 0), 0);
  const cash = r.method === 'cash';
  const target = cash && +r.refund ? +r.refund : +r.tax || est;
  const ref = alloc(raw, target);
  const fee = cash ? alloc(ref, +r.fee || 0) : ls.map(() => 0);
  const warn = [];
  if (!ls.length) warn.push((r.photos || []).length ? '還沒填品項' : '還沒拍收據');
  if (ls.length && +r.total && Math.abs(sum - +r.total) > 1) warn.push(`品項加總 ${yen(sum)}，收據合計 ${yen(+r.total)}`);
  // 店家（退稅公司）會先扣一點，實際退款常比收據稅額少 3–15%，這不算錯
  const base = +r.tax || est, cut = cash && +r.refund && base ? base - +r.refund : 0;
  if (ls.length && cash && +r.refund && base && (+r.refund > base + 2 || +r.refund < base * .8)) warn.push(`收據稅額 ${yen(base)}，實際退 ${yen(+r.refund)}，差太多請檢查`);
  return { ref, fee, est, sum, refund: target, feeTotal: cash ? +r.fee || 0 : 0, warn, base, cut: cut > 0 ? cut : 0 };
}
function tfModel() {
  const t = trip(), rs = t.taxfree || [];
  const jp = t.daigou.filter(x => x.region === 'jp');
  const jpIds = new Set(jp.map(x => x.id)), link = new Map(), calc = new Map();
  rs.forEach(r => { calc.set(r.id, tfReceiptCalc(r)); (r.lines || []).forEach((l, i) => { if (l.dg && jpIds.has(l.dg) && !link.has(l.dg)) link.set(l.dg, { r, l, i }); }); });
  const items = [];
  jp.forEach(x => {
    const m = link.get(x.id);
    if (m) {
      const c = calc.get(m.r.id);
      items.push({ key: x.id, dg: x, who: dgWho(x), name: x.name, qty: +m.l.qty || +x.qty || 1, incl: +m.l.price || 0, refund: c.ref[m.i], fee: c.fee[m.i], r: m.r, none: !!c.duty, duty: !!c.duty });
    } else if (x.bought || +x.price) {
      const v = tfFromItem(x);
      items.push({ key: x.id, dg: x, who: dgWho(x), name: x.name, qty: +x.qty || 1, incl: v.incl, refund: v.refund, fee: 0, r: null, est: !v.none, none: v.none });
    }
  });
  rs.forEach(r => (r.lines || []).forEach((l, i) => {
    if (l.dg && link.get(l.dg)?.l === l) return;
    const c = calc.get(r.id);
    items.push({ key: l.id, line: l, who: (l.for || '').trim() || '自己', name: l.name || '（未命名品項）', qty: +l.qty || 1, incl: +l.price || 0, refund: c.ref[i], fee: c.fee[i], r, none: !!c.duty, duty: !!c.duty });
  }));
  items.forEach(it => { it.pay = it.incl - it.refund + it.fee; });
  const unmatched = jp.filter(x => !link.has(x.id) && x.ptype !== 'none' && (x.bought || +x.price));
  const noRefund = jp.filter(x => !link.has(x.id) && x.ptype === 'none' && (x.bought || +x.price));
  const cardTodo = rs.filter(r => isCard(r) && (r.status || 'todo') === 'todo');
  return { rs, calc, items, unmatched, noRefund, cardTodo, link };
}

// --- 退稅頁畫面 ---
function tfHtml() {
  const M = tfModel(), { rs, calc, items, unmatched, noRefund, cardTodo } = M;
  const rate = trip().rates?.JPY ? `1 JPY = ${rateOf('JPY')} ${base()}` : '還沒設定';
  if (!rs.length && !items.length && !trip().daigou.some(x => x.region === 'kr' && x.bought)) return empty('拍退稅收據，或退稅機的現金退稅畫面<br>AI 會整理出還要申請哪些信用卡退稅、每個人該付多少', 'suitcase');
  const sumR = xs => xs.reduce((s, r) => s + calc.get(r.id).refund, 0);
  const cash = rs.filter(r => r.method === 'cash'), applied = rs.filter(r => isCard(r) && r.status === 'applied'), done = rs.filter(r => isCard(r) && r.status === 'done'), duty = rs.filter(r => tfMethod(r) === 'duty');
  const cashFee = cash.reduce((s, r) => s + (+r.fee || 0), 0);
  const warnN = rs.filter(r => calc.get(r.id).warn.some(w => !/還沒/.test(w))).length;
  const noPic = rs.filter(r => !(r.lines || []).length).length;
  const sum = `<div class="msum tf-sum">
    <div class="ms-k">TAX REFUND<i>·</i>日本退稅</div>
    <div class="ms-big">${cardTodo.length ? `信用卡還要申請 ${cardTodo.length} 張` : !rs.length ? '還沒有收據' : !rs.some(isCard) ? '全部退好了，沒有要申請的' : '信用卡退稅都申請了'}</div>
    ${cardTodo.length ? `<div class="tf-sub">共 ${yen(sumR(cardTodo))}，出境過海關後用收據上的 QR code 申請</div>` : ''}
    <div class="ms-grid tf-grid">
      <div><small>現金實拿 ${cash.length} 張</small><b>${yen(sumR(cash) - cashFee)}</b><small>退 ${sumR(cash).toLocaleString()} − 手續費 ${cashFee.toLocaleString()}</small></div>
      <div class="${cardTodo.length ? 'hot' : ''}"><small>信用卡待申請 ${cardTodo.length} 張</small><b>${yen(sumR(cardTodo))}</b></div>
      <div><small>已申請／已入帳 ${applied.length + done.length} 張</small><b>${yen(sumR(applied) + sumR(done))}</b></div>
    </div>
    ${warnN || noPic || unmatched.length ? `<div class="tf-warns">${warnN ? `<span>${ic('note')}${warnN} 張收據金額對不上</span>` : ''}${noPic ? `<span>${ic('receipt')}${noPic} 張還沒拍收據</span>` : ''}${unmatched.length ? `<span>${ic('bag')}${unmatched.length} 樣日本代購還沒對到收據</span>` : ''}</div>` : ''}
  </div>`;
  const order = [...cardTodo, ...applied, ...done, ...cash];
  const card = r => {
    const c = calc.get(r.id), pid = (r.photos || [])[0] || (r.cashPhotos || [])[0];
    const st = r.method === 'cash' ? '<span class="tf-badge cash">現金已退</span>' : tfMethod(r) === 'duty' ? '<span class="tf-badge cash">免稅店</span>'
      : `<button type="button" class="tf-badge ${r.status || 'todo'}" data-tfst title="點一下換狀態">${TF_STATUS[r.status || 'todo']}</button>`;
    return `<div class="tf-rc ${c.warn.length ? 'warn' : ''}" data-tfr="${r.id}">
      <span class="tf-pic">${pid ? dgThumb(pid) : ic('receipt')}</span>
      <div class="tf-main">
        <div class="tf-t">${esc(r.store || '收據')}${r.no ? `<small>#${esc(r.no)}</small>` : ''}</div>
        <div class="tf-s">${r.date ? fmtDate(r.date) + '・' : ''}${(r.lines || []).length} 個品項${c.sum ? `・含稅 ${yen(c.sum)}` : ''}${c.cut ? `・收據稅額 ${yen(c.base)}，店家先扣 ${yen(c.cut)}` : ''}</div>
        ${c.warn.map(w => `<div class="tf-w">${esc(w)}</div>`).join('')}
      </div>
      <div class="tf-r"><b>${yen(c.refund)}</b>${r.method === 'cash' && c.feeTotal ? `<small>手續費 ${yen(c.feeTotal)}</small>` : c.duty ? '<small>已免稅，不退</small>' : '<small>退稅</small>'}${st}</div>
    </div>`;
  };
  const group = (title, xs, cls = '') => xs.length ? `<div class="dg-store tf-gh ${cls}">${title}<small>${xs.length}</small></div>${xs.map(card).join('')}` : '';
  const um = unmatched.map(x => {
    const v = tfFromItem(x);
    return `<div class="tf-um" data-tfdg="${x.id}">
      <div class="tf-main"><div class="tf-t">${esc(x.name)}${(+x.qty || 1) > 1 ? ` <small>×${+x.qty}</small>` : ''}</div>
        <div class="tf-s">幫 ${esc(dgWho(x))}${+x.price ? `・填的是 ${fmtCur(dgSum(x), dgCur(x))}` : '・價格未填'}</div></div>
      <div class="tf-chips">
        <button type="button" class="tf-chip" data-tfpt title="點一下換">${TF_PTYPE[x.ptype] || '含稅'}</button>
        <button type="button" class="tf-chip" data-tfrate title="點一下換">${v.rate}%</button>
      </div>
      <div class="tf-r"><b>${+x.price ? yen(v.incl) : '—'}</b><small>${!+x.price ? '' : v.none ? '不退稅' : `退 ${yen(v.refund)}（估）`}</small></div>
    </div>`;
  }).join('');
  const nr = noRefund.map(x => `<div class="tf-um none" data-tfdg="${x.id}">
      <div class="tf-main"><div class="tf-t">${esc(x.name)}${(+x.qty || 1) > 1 ? ` <small>×${+x.qty}</small>` : ''}</div><div class="tf-s">幫 ${esc(dgWho(x))}</div></div>
      <div class="tf-chips"><button type="button" class="tf-chip" data-tfpt title="點一下換">沒退稅</button></div>
      <div class="tf-r"><b>${yen(tfFromItem(x).incl)}</b></div>
    </div>`).join('');
  return sum
    + `<div class="sec-h tf-h"><h3>收據</h3><span class="muted small">點狀態可以換：待申請 → 已申請 → 已入帳</span></div>`
    + (rs.length ? group(`${ic('refund')}信用卡待申請`, cardTodo, 'todo') + group(`${ic('clock')}已申請`, applied) + group(`${ic('check')}已入帳`, done, 'done') + group(`${ic('coins')}現金已退`, cash, 'done') + group(`${ic('plane')}機場免稅店（已免稅）`, duty, 'done')
      : '<p class="muted small tf-none">還沒有收據，按上面「拍退稅收據」</p>')
    + `<button type="button" class="plan-add tf-manual" id="tfNew">${ic('plus')} 手動新增收據</button>`
    + (unmatched.length ? `<div class="sec-h tf-h"><h3>還沒對到收據的日本代購</h3></div>
      <p class="muted small tf-tip">先用你填的價格估算。點標籤告訴我你當時填的是「含稅／未稅／退稅後」，沒辦免稅的（機場免稅店、小店、超市）選「沒退稅」。拍到那張收據後會自動改用收據上的價格。</p>${um}` : '')
    + (noRefund.length ? `<div class="sec-h tf-h"><h3>沒有退稅的日本代購</h3></div>${nr}` : '')
    + `<div class="sec-h tf-h"><h3>每個人的明細（日本＋韓國）</h3><span class="muted small">匯率 ${rate}${krRateText() ? `、${krRateText()}` : ''}</span></div>`
    + tfPeopleHtml(items);
}
// 每個人的明細：日本（扣掉退稅、加手續費）＋ 韓國（照填的價格），最後合成台幣
function tfPeopleData(items = tfModel().items) {
  const by = {};
  const P = w => (by[w] ||= { who: w, jp: [], kr: [] });
  items.forEach(it => P(it.who).jp.push(it));
  trip().daigou.filter(x => x.region === 'kr' && x.bought).forEach(x => P(dgWho(x)).kr.push({ x, name: x.name, qty: +x.qty || 1, amt: dgSum(x), cur: dgCur(x), tw: dgBase(x), noPrice: !+x.price }));
  return Object.values(by).map(p => {
    const s = (a, k) => a.reduce((t, x) => t + x[k], 0);
    p.jpPay = s(p.jp, 'pay'); p.jpIncl = s(p.jp, 'incl'); p.jpRefund = s(p.jp, 'refund'); p.jpFee = s(p.jp, 'fee');
    p.jpTwd = toTwd(p.jpPay); p.krTwd = Math.round(s(p.kr, 'tw'));
    p.krText = dgCurText(p.kr.map(k => k.x)); p.twd = p.jpTwd + p.krTwd;
    return p;
  }).sort((a, b) => (a.who === '自己') - (b.who === '自己') || b.twd - a.twd);
}
const krRateText = () => trip().rates?.KRW && base() !== 'KRW' ? `1 KRW = ${rateOf('KRW')} ${base()}` : '';
function tfPeopleHtml(items) {
  const ps = tfPeopleData(items);
  if (!ps.length) return '<p class="muted small tf-none">日本代購或收據品項有價格、韓國代購買到後，這裡就會列出每個人的明細</p>';
  return ps.map(p => `<div class="card tf-person" data-tfwho="${esc(p.who)}">
      <div class="dgp-top"><span class="dgp-av">${esc([...p.who][0] || '?')}</span><b>${esc(p.who)}</b><span class="dgp-due">${money(p.twd)}</span></div>
      ${p.jp.length ? `<div class="tf-region">${ic('jp')}日本<small>扣掉退稅</small><b>${yen(p.jpPay)}</b></div>
      <div class="tf-lines">
        ${p.jp.map(x => `<div class="tf-pl">
          <div class="tf-p1"><span class="tf-nm">${esc(x.name)}${x.qty > 1 ? ` ×${x.qty}` : ''}</span><b>${yen(x.pay)}</b></div>
          <div class="tf-p2">${x.duty ? '<span>免稅店，已免稅</span>' : x.none ? '<span>沒有退稅</span>' : `<span>含稅 ${yen(x.incl)}</span><span class="neg">退稅 −${Math.round(x.refund).toLocaleString()}</span>${x.fee ? `<span class="pos">手續費 +${x.fee.toLocaleString()}</span>` : ''}`}<span class="tw">≈ ${twd(x.pay)}</span></div>
          <div class="tf-p3">${x.r ? `${esc(x.r.store || '收據')}${x.r.no ? ` #${esc(x.r.no)}` : ''}・${x.r.method === 'cash' ? '現金已退' : x.duty ? '免稅店價格，已經沒有稅' : TF_STATUS[x.r.status || 'todo']}` : (x.none ? '照你填的價格' : '<em>還沒對到收據，先用你填的價格估算</em>')}</div>
        </div>`).join('')}
      </div>
      <div class="tf-tot">
        <div><span>含稅合計</span><b>¥${Math.round(p.jpIncl).toLocaleString()}</b></div>
        <div><span>退稅</span><b class="neg">−¥${Math.round(p.jpRefund).toLocaleString()}</b></div>
        <div><span>手續費</span><b class="${p.jpFee ? 'pos' : ''}">${p.jpFee ? '+¥' + p.jpFee.toLocaleString() : '—'}</b></div>
      </div>` : ''}
      ${p.kr.length ? `<div class="tf-region">${ic('kr')}韓國<b>${p.krText}</b></div>
      <div class="tf-lines">
        ${p.kr.map(k => `<div class="tf-pl">
          <div class="tf-p1"><span class="tf-nm">${esc(k.name)}${k.qty > 1 ? ` ×${k.qty}` : ''}</span><b>${k.noPrice ? '<span class="dg-warn">價格未填</span>' : fmtCur(k.amt, k.cur)}</b></div>
          <div class="tf-p2"><span class="tw">≈ ${money(k.tw)}</span></div>
        </div>`).join('')}
      </div>` : ''}
      <div class="tf-twd"><span>${[p.jp.length ? `日本 ${money(p.jpTwd)}` : '', p.kr.length ? `韓國 ${money(p.krTwd)}` : ''].filter(Boolean).join(' ＋ ')}<b class="jp">合計台幣</b></span><b>${money(p.twd)}</b></div>
      <div class="dgp-act">
        <button type="button" class="ghost" data-tfcopy>${ic('copy')} 複製明細</button>
        <button type="button" data-tfimg>${ic('download')} 存成圖片</button>
      </div>
    </div>`).join('');
}
const tfPersonData = who => tfPeopleData().find(p => p.who === who) || { who, jp: [], kr: [], jpPay: 0, jpTwd: 0, krTwd: 0, twd: 0, krText: '' };
// 貼到 LINE 用的文字
function tfPersonText(who) {
  const p = tfPersonData(who), out = [`${who} 的代購明細`];
  if (p.jp.length) {
    out.push('', `【日本】扣掉退稅`);
    p.jp.forEach(x => {
      out.push(`・${x.name}${x.qty > 1 ? ` ×${x.qty}` : ''}${x.est ? '（估）' : ''}`);
      out.push(x.duty ? `  ${yen(x.pay)}（免稅店，已免稅）` : x.none ? `  ${yen(x.pay)}（沒有退稅）` : `  含稅 ${yen(x.incl)} − 退稅 ${yen(x.refund)}${x.fee ? ` + 手續費 ${yen(x.fee)}` : ''} = ${yen(x.pay)}`);
    });
    out.push(`日本小計 ${yen(p.jpPay)} ≈ ${money(p.jpTwd)}`);
  }
  if (p.kr.length) {
    out.push('', '【韓國】');
    p.kr.forEach(k => out.push(`・${k.name}${k.qty > 1 ? ` ×${k.qty}` : ''}　${k.noPrice ? '價格未填' : fmtCur(k.amt, k.cur)}`));
    out.push(`韓國小計 ${p.krText} ≈ ${money(p.krTwd)}`);
  }
  out.push('', `合計 ${money(p.twd)}`);
  const rates = [p.jp.length ? `1 JPY = ${rateOf('JPY')} ${base()}` : '', p.kr.length ? krRateText() : ''].filter(Boolean).join('、');
  out.push(`（匯率 ${rates}${p.jpFee ? '；日本現金退稅的手續費依退稅金額比例分攤' : ''}）`);
  return out.join('\n');
}
// 存成圖片：自己畫在 canvas 上
function tfPersonImage(who) {
  const p = tfPersonData(who), W = 1080, P = 64, rowH = 118, headH = 96;
  const c = document.createElement('canvas'), H = 320 + (p.jp.length + p.kr.length) * rowH + (p.jp.length ? headH : 0) + (p.kr.length ? headH : 0) + 280;
  c.width = W; c.height = H;
  const g = c.getContext('2d'), css = getComputedStyle(document.documentElement), v = k => css.getPropertyValue(k).trim() || '#0e5f5c';
  const font = (w, px) => `${w} ${px}px -apple-system, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
  const fit = (s, max) => { s = String(s); while (g.measureText(s).width > max && s.length > 1) s = s.slice(0, -2) + '…'; return s; };
  const right = (s, y) => { g.textAlign = 'right'; g.fillText(s, W - P, y); g.textAlign = 'left'; };
  g.fillStyle = v('--bg'); g.fillRect(0, 0, W, H);
  g.fillStyle = v('--navy'); g.fillRect(0, 0, W, 220);
  g.fillStyle = '#fff'; g.font = font(700, 58); g.fillText(fit(`${who} 的代購明細`, W - P * 2), P, 112);
  const rates = [p.jp.length ? `1 JPY = ${rateOf('JPY')}` : '', p.kr.length && trip().rates?.KRW ? `1 KRW = ${rateOf('KRW')}` : ''].filter(Boolean).join('・');
  g.font = font(400, 32); g.globalAlpha = .85; g.fillText(`日本已扣退稅・匯率 ${rates} ${base()}`, P, 168); g.globalAlpha = 1;
  let y = 250;
  const row = (name, amt, sub, subR) => {
    g.fillStyle = v('--line-2'); g.fillRect(P, y, W - P * 2, 2); y += 52;
    g.fillStyle = v('--ink'); g.font = font(600, 36); g.fillText(fit(name, W - P * 2 - 320), P, y); right(amt, y);
    y += 44; g.font = font(400, 27); g.fillStyle = v('--muted'); g.fillText(fit(sub, W - P * 2 - 300), P, y); right(subR, y);
    y += 22;
  };
  const head = (label, total) => { y += 40; g.fillStyle = v('--navy'); g.font = font(700, 34); g.fillText(label, P, y); right(total, y); y += 26; };
  if (p.jp.length) {
    head('日本（扣掉退稅）', `${yen(p.jpPay)} ≈ ${money(p.jpTwd)}`);
    p.jp.forEach(x => row(`${x.name}${x.qty > 1 ? ` ×${x.qty}` : ''}`, yen(x.pay),
      x.duty ? '免稅店，已免稅' : x.none ? '沒有退稅' : `含稅 ${yen(x.incl)} − 退稅 ${yen(x.refund)}${x.fee ? ` + 手續費 ${yen(x.fee)}` : ''}${x.est ? '（估算）' : ''}`, `≈ ${twd(x.pay)}`));
  }
  if (p.kr.length) {
    head('韓國', `≈ ${money(p.krTwd)}`);
    p.kr.forEach(k => row(`${k.name}${k.qty > 1 ? ` ×${k.qty}` : ''}`, k.noPrice ? '價格未填' : fmtCur(k.amt, k.cur), '', `≈ ${money(k.tw)}`));
  }
  y += 40; g.fillStyle = v('--surface-2'); g.beginPath(); g.roundRect?.(P, y, W - P * 2, 170, 28); g.fill();
  g.fillStyle = v('--ink-2'); g.font = font(500, 32); g.fillText('合計台幣', P + 36, y + 70);
  g.font = font(400, 26); g.fillText([p.jp.length ? `日本 ${money(p.jpTwd)}` : '', p.kr.length ? `韓國 ${money(p.krTwd)}` : ''].filter(Boolean).join(' ＋ '), P + 36, y + 122);
  g.fillStyle = v('--navy'); g.font = font(800, 64); g.textAlign = 'right'; g.fillText(money(p.twd), W - P - 36, y + 112); g.textAlign = 'left';
  c.toBlob(async blob => {
    const file = new File([blob], `${who}-代購明細.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: `${who} 的明細` }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('圖片已下載');
  }, 'image/png');
}

// --- 收據表單（底部面板） ---
function openTfForm(open = true) { tfForm.classList.toggle('collapsed', !open); syncSheets(); }
function tfCandidates(cur) {
  // 可以對應的日本代購：還沒被其他收據用掉的，加上這張收據已經選的
  const t = trip(), id = tfForm.elements.id.value, used = new Set();
  t.taxfree.forEach(r => { if (r.id !== id) (r.lines || []).forEach(l => l.dg && used.add(l.dg)); });
  tfLines.forEach(l => { if (l.dg && l !== cur) used.add(l.dg); });
  return t.daigou.filter(x => x.region === 'jp' && (!used.has(x.id) || x.id === cur?.dg));
}
function renderTfLines() {
  const names = [...new Set([...trip().daigou.map(x => (x.for || '').trim()), ...trip().members.map(m => m.name)].filter(Boolean))];
  $('#tfPeople').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
  $('#tfLines').innerHTML = tfLines.length ? tfLines.map((l, i) => {
    const dg = l.dg && trip().daigou.find(x => x.id === l.dg);
    return `<div class="tf-line" data-i="${i}">
      <div class="tf-l1"><input data-k="name" value="${esc(l.name || '')}" placeholder="品名"><button type="button" class="icon" data-tfrm title="刪除這個品項">${ic('x')}</button></div>
      <div class="tf-l2">
        <label>含稅<input data-k="price" type="number" min="0" step="1" inputmode="numeric" value="${+l.price || ''}" placeholder="0"></label>
        <label>數量<input data-k="qty" type="number" min="1" step="1" inputmode="numeric" value="${+l.qty || 1}"></label>
        <label>稅率<select data-k="rate"><option value="10" ${tfRateOf(l) === 10 ? 'selected' : ''}>10%</option><option value="8" ${tfRateOf(l) === 8 ? 'selected' : ''}>8%</option></select></label>
      </div>
      <label class="tf-l3">對應代購<select data-k="dg"><option value="">不是代購清單裡的</option>${tfCandidates(l).map(x => `<option value="${x.id}" ${x.id === l.dg ? 'selected' : ''}>${esc(x.name)}（幫 ${esc(dgWho(x))}）</option>`).join('')}</select></label>
      ${dg ? `<div class="tf-l4">${l.auto ? `${ic('sparkle')}AI 配對，` : ''}幫 <b>${esc(dgWho(dg))}</b> 買的</div>` : `<label class="tf-l3">幫誰買<input data-k="for" list="tfPeople" value="${esc(l.for || '')}" placeholder="空白＝自己的"></label>`}
    </div>`;
  }).join('') : '<p class="muted small">還沒有品項，拍收據讓 AI 讀，或按下面加一個</p>';
  tfCheckUi();
}
function tfDraft() {
  const f = Object.fromEntries(new FormData(tfForm));
  return { method: TF_METHODS.includes(f.method) ? f.method : 'card', refund: +f.refund || 0, fee: f.fee === '' ? cashFeeRule(+f.refund || 0) : +f.fee || 0, total: +f.total || 0, tax: +f.tax || 0, lines: tfLines, photos: tfPhotos };
}
function tfCheckUi() {
  const el = tfForm.elements, cash = el.method.value === 'cash', duty = el.method.value === 'duty';
  $('#tfCashBox').hidden = !cash; $('#tfStatusSeg').hidden = cash || duty;
  el.fee.placeholder = cash && +el.refund.value ? `自動 ${cashFeeRule(+el.refund.value)}` : '自動';
  $('#tfFeeHint').textContent = cash ? '手續費空白會用 Cash Japan 的算法：退稅 10%、最少 ¥100' : duty ? '機場免稅店的價格本來就沒有稅，不會再扣退稅' : '信用卡退稅沒有手續費';
  const d = tfDraft(), c = tfReceiptCalc(d);
  $('#tfCheck').innerHTML = !tfLines.length ? '' : `<div class="${c.warn.filter(w => !/還沒/.test(w)).length ? 'bad' : 'ok'}">
    ${ic(c.warn.length ? 'note' : 'check')}<span>品項含稅加總 <b>${yen(c.sum)}</b>${d.total ? `・收據 ${yen(d.total)}` : ''}<br>算出退稅 <b>${yen(c.est)}</b>${cash && d.refund ? `・實際退 ${yen(d.refund)}・手續費 ${yen(d.fee)}` : ''}</span></div>
    ${c.warn.filter(w => !/還沒/.test(w)).map(w => `<small>${esc(w)}</small>`).join('')}`;
}
function renderTfPhotos() {
  $('#tfPhotoPrev').innerHTML = dgPhotoPrev(tfPhotos, 'tfrm') + tfCashShots.map(id => `<span class="ip-w cashshot">${dgThumb(id)}</span>`).join('');
  hydratePhotos($('#tfPhotoPrev'));
  $('#tfAiBtn').hidden = !tfPhotos.length;
}
function resetTfForm() {
  tfForm.reset();
  const el = tfForm.elements; el.id.value = '';
  tfPhotos = []; tfCashShots = []; tfLines = [];
  $('#tfStatus').textContent = ''; $('#tfFormTitle').textContent = '新增退稅收據'; $('#tfSubmit').textContent = '儲存收據'; $('#tfDel').hidden = true;
  renderTfPhotos(); renderTfLines();
}
function editTf(id) {
  const r = trip().taxfree.find(x => x.id === id); if (!r) return;
  resetTfForm();
  const el = tfForm.elements;
  for (const k of ['id', 'no', 'store', 'date']) el[k].value = r[k] || '';
  for (const k of ['refund', 'fee', 'total', 'tax']) el[k].value = +r[k] || (k === 'fee' && r.method === 'cash' && r.fee === 0 ? 0 : '');
  el.method.value = tfMethod(r); el.status.value = TF_STATUS[r.status] ? r.status : 'todo';
  tfPhotos = [...(r.photos || [])]; tfCashShots = [...(r.cashPhotos || [])];
  tfLines = (r.lines || []).map(l => ({ ...l }));
  $('#tfFormTitle').textContent = r.store || (r.no ? `收據 #${r.no}` : '退稅收據'); $('#tfDel').hidden = false;
  if (!(r.photos || []).length) $('#tfStatus').textContent = r.method === 'cash' ? '這筆是從現金退稅畫面來的，加收據照片讓 AI 讀品項' : '';
  renderTfPhotos(); renderTfLines(); openTfForm(true);
}
// 新收據的單號跟已經登記的（例如現金退稅畫面來的）一樣：改成編輯那一筆，品項和照片合在一起
function tfAdopt(r) {
  const el = tfForm.elements;
  el.id.value = r.id; el.method.value = tfMethod(r); el.status.value = TF_STATUS[r.status] ? r.status : 'todo';
  el.refund.value = +r.refund || ''; el.fee.value = r.method === 'cash' ? +r.fee || 0 : '';
  for (const k of ['store', 'date']) if (!el[k].value && r[k]) el[k].value = r[k];
  for (const k of ['total', 'tax']) if (!+el[k].value && +r[k]) el[k].value = +r[k];
  tfCashShots = [...(r.cashPhotos || [])]; tfPhotos = [...new Set([...(r.photos || []), ...tfPhotos])];
  const have = new Set(tfLines.map(l => l.id));
  tfLines = [...(r.lines || []).filter(l => !have.has(l.id)).map(l => ({ ...l })), ...tfLines];
  $('#tfDel').hidden = false;
  renderTfPhotos(); renderTfLines();
  return r;
}
tfForm.elements.no.addEventListener('change', () => {
  const el = tfForm.elements, no = tfNo(el.no.value); if (el.id.value || !no) return;
  const r = trip().taxfree.find(x => tfNo(x.no) === no); if (!r) return;
  tfAdopt(r);
  $('#tfStatus').textContent = `#${r.no} 已經登記過${r.method === 'cash' ? `（現金已退 ${yen(r.refund)}）` : ''}，會合併在同一筆`;
});
const tfDate = s => {
  s = String(s || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(s); if (!m) return '';
  const y = (trip().start || todayStr()).slice(0, 4);
  return `${y}-${pad(+m[1])}-${pad(+m[2])}`;
};
// 收據品項 ↔ 代購清單：比品名（兩兩字元重疊）和價格
const tfNorm = s => String(s || '').toLowerCase().replace(/[\s\u3000（）()「」【】\[\]・･.,，、\-ー_/]/g, '');
function tfSim(a, b) {
  a = tfNorm(a); b = tfNorm(b); if (!a || !b) return 0;
  if (a.includes(b) || b.includes(a)) return 1;
  const bi = s => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const A = bi(a), B = bi(b); let n = 0;
  A.forEach((v, k) => { n += Math.min(v, B.get(k) || 0); });
  return 2 * n / Math.max(1, a.length - 1 + b.length - 1);
}
function tfAutoMatch() {
  tfLines.forEach(l => {
    if (l.dg) return;
    let best = null, bs = 0;
    tfCandidates(l).forEach(x => {
      let sc = tfSim(l.name, x.name);
      const v = +x.price ? tfFromItem(x) : null;
      if (v && +l.price && Math.abs(v.incl - +l.price) <= Math.max(2, +l.price * .02)) sc += .35;
      if (sc > bs) { bs = sc; best = x; }
    });
    if (best && bs >= .45) { l.dg = best.id; l.auto = true; }
  });
}
async function tfReadReceipt() {
  if (!tfPhotos.length || tfBusy) return;
  const st = $('#tfStatus'), btn = $('#tfAiBtn'); tfBusy = true; btn.disabled = true;
  st.textContent = 'AI 讀收據中…（約 10–20 秒）';
  try {
    const o = await dgAi('tf-receipt', tfPhotos);
    if (!o || !Array.isArray(o.lines)) throw new Error('old');
    const el = tfForm.elements;
    if (o.no && !el.no.value) el.no.value = o.no;
    if (o.store && !el.store.value) el.store.value = o.store;
    if (o.dutyfree && !el.id.value) el.method.value = 'duty';
    if (tfDate(o.date) && !el.date.value) el.date.value = tfDate(o.date);
    if (+o.total) el.total.value = +o.total;
    if (+o.tax) el.tax.value = +o.tax;
    // 這張單號已經從現金退稅畫面登記過：直接合併進那一筆
    let same = !el.id.value && tfNo(el.no.value) && trip().taxfree.find(r => tfNo(r.no) === tfNo(el.no.value));
    if (!same && !el.id.value) { // 現金退稅畫面先登記過、還沒拍收據的那一筆：用日期和金額配
      const base = +o.tax || Math.floor(o.lines.reduce((s, l) => s + (+l.price || 0) * (+l.rate === 8 ? 8 : 10) / (+l.rate === 8 ? 108 : 110), 0));
      same = tfBestByAmount(trip().taxfree.filter(r => !(r.lines || []).length && r.method === 'cash'), el.date.value, r => +r.refund, () => base) || null;
    }
    if (same) tfAdopt(same);
    if (!tfLines.some(l => l.name || +l.price)) {
      tfLines = o.lines.map(l => ({ id: uid(), name: l.name, price: +l.price || 0, qty: +l.qty || 1, rate: +l.rate === 8 ? 8 : 10 }));
      // AI 有時把「單價」當成小計：加總對不上收據合計，而把數量乘進去剛好對上，就自動修正
      const sum = tfLines.reduce((a, l) => a + l.price, 0), fixed = tfLines.reduce((a, l) => a + l.price * (l.qty > 1 ? l.qty : 1), 0);
      if (+o.total && Math.abs(sum - +o.total) > 2 && Math.abs(fixed - +o.total) <= 2) tfLines.forEach(l => { if (l.qty > 1) l.price *= l.qty; });
    }
    tfAutoMatch();
    const n = tfLines.filter(l => l.dg).length;
    st.textContent = `AI 讀到 ${o.lines.length} 個品項${n ? `，${n} 個對到代購清單` : ''}${same ? `；這張 #${same.no} 已經在現金退稅登記過，會合併` : ''}。確認一下再儲存`;
    renderTfPhotos(); renderTfLines();
  } catch (e) {
    st.textContent = /bad 400|old/.test(e.message) ? '收據辨識要先部署新版雲端函式（firebase deploy --only functions），現在可以先手動填' : dgAiErr(e).replace('「用 AI 重新辨識」', '「用 AI 重新讀收據」');
  } finally { tfBusy = false; btn.disabled = false; }
}
// 收據上通常沒有印退稅機的表單號碼：用「同一天 + 退款金額接近收據稅額（店家可能先扣 0–20%）」來配對
function tfBestByAmount(list, date, refund, baseOf) {
  let best = null, bd = Infinity;
  list.forEach(r => {
    if (date && r.date && r.date !== date) return;
    const base = baseOf(r), rf = refund(r); if (!base || !rf) return;
    if (rf > base + 2 || rf < base * .8) return;
    const d = (base - rf) / base; if (d < bd) { bd = d; best = r; }
  });
  return best;
}
// 現金退稅畫面：每一筆表單號碼對到收據；對不到就先建一筆「還沒拍收據」
async function tfReadCash(pids) {
  toast('AI 讀現金退稅畫面中…（約 10–20 秒）', '', null, 20000);
  try {
    const o = await dgAi('tf-cash', pids);
    if (!o || !Array.isArray(o.forms)) throw new Error('old');
    if (!o.forms.length) return toast('畫面上看不出退稅表單，請拍清楚一點');
    const t = trip(); let hit = 0, add = 0;
    o.forms.forEach(fm => {
      const no = tfNo(fm.no); if (!no && !+fm.refund) return;
      let r = no && t.taxfree.find(x => tfNo(x.no) === no);
      if (!r) r = tfBestByAmount(t.taxfree.filter(x => (x.lines || []).length && !(x.method === 'cash' && +x.refund)), tfDate(fm.date), () => +fm.refund, x => +x.tax || tfReceiptCalc(x).est);
      if (r && no && !r.no) r.no = no;
      if (r) hit++; else { r = { id: uid(), no, store: fm.store || '', date: tfDate(fm.date), photos: [], lines: [], at: Date.now() }; t.taxfree.push(r); add++; }
      r.method = 'cash'; r.refund = +fm.refund || 0; r.fee = +fm.fee >= 0 && fm.fee !== '' ? +fm.fee : cashFeeRule(r.refund);
      if (!r.date) r.date = tfDate(fm.date);
      if (!r.store && fm.store) r.store = fm.store;
      r.cashPhotos = [...new Set([...(r.cashPhotos || []), ...pids])];
    });
    save(); render();
    const chk = +o.refund && Math.abs(o.forms.reduce((s, f) => s + (+f.refund || 0), 0) - +o.refund) > 1 ? '；畫面合計跟各筆加總對不上，請檢查' : '';
    toast(`現金退稅 ${hit + add} 筆：${hit} 筆對到收據${add ? `，${add} 筆還沒拍收據` : ''}${chk}`, '', null, 7000);
  } catch (e) {
    toast(/bad 400|old/.test(e.message) ? '要先部署新版雲端函式（firebase deploy --only functions）才能讀現金退稅畫面，也可以在收據裡手動填' : dgAiErr(e), '', null, 7000);
  }
}
$('#tfReceiptIn').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  resetTfForm(); openTfForm(true);
  if (await dgUpload(files, tfPhotos, $('#tfStatus'), 3)) { renderTfPhotos(); tfReadReceipt(); }
});
$('#tfPhotoAdd').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (files.length && await dgUpload(files, tfPhotos, $('#tfStatus'), 3)) { renderTfPhotos(); if (!tfLines.length) tfReadReceipt(); }
});
$('#tfCashIn').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  const pids = [];
  for (const f of files.slice(0, 3)) { try { pids.push(await uploadPhoto(f)); } catch { toast('照片上傳失敗，請確認網路後再試'); } }
  if (pids.length) tfReadCash(pids);
});
$('#tfAiBtn').addEventListener('click', () => { tfLines = []; tfReadReceipt(); });
$('#tfAddLine').addEventListener('click', () => { tfLines.push({ id: uid(), name: '', price: 0, qty: 1, rate: 10 }); renderTfLines(); $$('#tfLines .tf-line input[data-k=name]').pop()?.focus(); });
['input', 'change'].forEach(ev => tfForm.addEventListener(ev, e => {
  const row = e.target.closest('.tf-line');
  if (row && e.target.dataset.k) {
    const l = tfLines[+row.dataset.i], k = e.target.dataset.k;
    l[k] = ['price', 'qty', 'rate'].includes(k) ? +e.target.value || 0 : e.target.value;
    if (k === 'dg') { delete l.auto; if (ev === 'change') return renderTfLines(); }
  }
  tfCheckUi();
}));
tfForm.addEventListener('click', e => {
  const rm = e.target.closest('[data-tfrm]');
  if (rm && rm.closest('.tf-line')) { tfLines.splice(+rm.closest('.tf-line').dataset.i, 1); return renderTfLines(); }
  const p = e.target.closest('[data-tfrm]')?.dataset.tfrm;
  if (p != null) { tfPhotos.splice(+p, 1); return renderTfPhotos(); }
  if (e.target.closest('.iph')) return openLightbox(e.target.closest('.iph').dataset.pid);
});
$('#tfDel').addEventListener('click', () => {
  const id = tfForm.elements.id.value, r = trip().taxfree.find(x => x.id === id); if (!r) return;
  resetTfForm(); openTfForm(false);
  removeWithUndo('taxfree', id, r.store || `#${r.no}` || '收據');
});
tfForm.addEventListener('submit', e => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(tfForm)), t = trip();
  let old = f.id ? t.taxfree.find(x => x.id === f.id) : null;
  if (!old && tfNo(f.no)) { const same = t.taxfree.find(x => tfNo(x.no) === tfNo(f.no)); if (same) { tfAdopt(same); return tfForm.requestSubmit(); } } // 同一張單號就合併
  const lines = tfLines.filter(l => (l.name || '').trim() || +l.price).map(l => {
    const o = { id: l.id || uid(), name: (l.name || '').trim(), price: Math.round(+l.price || 0), qty: Math.max(1, Math.round(+l.qty || 1)), rate: +l.rate === 8 ? 8 : 10 };
    if (l.dg) o.dg = l.dg; else if ((l.for || '').trim()) o.for = l.for.trim();
    return o;
  });
  if (!lines.length && !tfPhotos.length && !tfCashShots.length && !f.no && !+f.refund) return toast('請拍收據，或至少填單號／品項');
  const cash = f.method === 'cash', method = TF_METHODS.includes(f.method) ? f.method : 'card';
  const rec = { no: (f.no || '').trim(), store: (f.store || '').trim(), date: f.date || '', photos: [...tfPhotos], cashPhotos: [...new Set([...(old?.cashPhotos || []), ...tfCashShots])],
    method, total: +f.total || 0, tax: +f.tax || 0, lines, at: old?.at || Date.now() };
  if (cash) { rec.refund = +f.refund || 0; rec.fee = f.fee === '' ? cashFeeRule(rec.refund) : +f.fee || 0; }
  else if (method === 'card') rec.status = TF_STATUS[f.status] ? f.status : 'todo';
  if (old) { for (const k of Object.keys(old)) if (k !== 'id') delete old[k]; Object.assign(old, rec); }
  else t.taxfree.push({ id: uid(), ...rec });
  // 收據上有的代購 = 已經買到了
  lines.forEach(l => { const x = l.dg && t.daigou.find(y => y.id === l.dg); if (x && !x.bought) { x.bought = true; x.boughtAt = Date.now(); } });
  save(); resetTfForm(); openTfForm(false); render();
  toast(`${old ? '已更新' : '已加入'}收據${rec.no ? ` #${esc(rec.no)}` : ''}`);
});
// 退稅頁上的操作
$('#dgList').addEventListener('click', e => {
  if (dgView !== 'tax') return;
  const t = trip();
  if (e.target.closest('#tfNew')) { resetTfForm(); return openTfForm(true); }
  const who = e.target.closest('.tf-person')?.dataset.tfwho;
  if (who != null && e.target.closest('[data-tfcopy]')) return copyText(tfPersonText(who), `已複製 ${esc(who)} 的明細`);
  if (who != null && e.target.closest('[data-tfimg]')) return tfPersonImage(who);
  const rid = e.target.closest('[data-tfr]')?.dataset.tfr;
  if (rid && e.target.closest('[data-tfst]')) {
    const r = t.taxfree.find(x => x.id === rid), seq = ['todo', 'applied', 'done'], prev = r.status || 'todo';
    r.status = seq[(seq.indexOf(prev) + 1) % 3]; save(); render(); navigator.vibrate?.(10);
    return toast(`#${esc(r.no || '')} 改成「${TF_STATUS[r.status]}」`, '復原', () => { r.status = prev; save(); render(); });
  }
  if (rid) return editTf(rid);
  const did = e.target.closest('[data-tfdg]')?.dataset.tfdg, x = did && t.daigou.find(y => y.id === did);
  if (x && e.target.closest('[data-tfpt]')) { const seq = ['in', 'ex', 'net', 'none']; x.ptype = seq[(seq.indexOf(x.ptype || 'in') + 1) % 4]; save(); return render(); }
  if (x && e.target.closest('[data-tfrate]')) { x.rate = tfRateOf(x) === 10 ? 8 : 10; save(); return render(); }
  if (x) editDg(x.id);
});

resetForms();
resetInfoForm();
resetDgForm();
resetTfForm();
openInfoForm(false);
openPlanForm(false);
cloudInit();
navigator.storage?.persist?.().catch(() => {});

// ===== 自動偵測更新 =====
// APP_VERSION 由 git pre-commit hook 自動蓋上，不用手動改
const APP_VERSION = '20261226132947';
let swReg = null, updating = false;

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(r => { swReg = r; })
    .catch(() => {});
}

function isBusy() {
  const a = document.activeElement;
  return a && a.matches('input:not([type=checkbox]), select, textarea');
}
const ss = {
  get: k => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
};

async function applyUpdate(version) {
  if (updating) return;
  updating = true;
  showUpdateToast(version, '更新中…', false);
  try {
    if (swReg) {
      await swReg.update();
      swReg.waiting?.postMessage('skipWaiting');
    }
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
  // 帶上版本參數，避開 GitHub CDN 上還沒過期的舊 index.html
  location.replace(`${location.pathname}?v=${encodeURIComponent(version)}`);
}

function showUpdateToast(version, text = '有新版本囉！', withBtn = true) {
  let t = $('#updateToast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'updateToast';
    t.className = 'update-toast';
    document.body.appendChild(t);
  }
  t.innerHTML = `${ic('sparkle')}<span>${text}</span>` +
    (withBtn ? `<button type="button" id="updateNow">立即更新</button><button type="button" class="icon" id="updateLater" title="稍後">${ic('x')}</button>` : '');
  $('#updateNow')?.addEventListener('click', () => applyUpdate(version));
  $('#updateLater')?.addEventListener('click', () => t.remove());
}

async function checkUpdate(auto = false) {
  if (APP_VERSION === 'dev' || !navigator.onLine || updating) return;
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = await res.json();
    if (!version || version === APP_VERSION) return;
    // 自動更新同一版本只試一次，避免 CDN 還沒更新時無限重新整理
    if (auto && !isBusy() && ss.get('tl-update') !== version) {
      ss.set('tl-update', version);
      applyUpdate(version);
    } else if (!$('#updateToast')) showUpdateToast(version);
  } catch {}
}

checkUpdate(true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(true); });
window.addEventListener('online', () => checkUpdate(true));
setInterval(() => { if (!document.hidden) checkUpdate(false); }, 60000);

// 第一次打開（開場動畫結束後）也讓首頁卡片一張張浮上來
(function firstEnter() {
  const go = () => { const s = $('.tab.active'); if (!s) return; s.classList.add('entering'); setTimeout(() => s.classList.remove('entering'), 1400); };
  if (!$('#splash')) return go();
  const mo = new MutationObserver(() => { if (!$('#splash')) { mo.disconnect(); go(); } });
  mo.observe(document.body, { childList: true });
})();
