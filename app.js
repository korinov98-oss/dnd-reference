'use strict';

/* ================= База данных ================= */
const DB_NAME = 'dnd-ref-db';
const DB_VERSION = 1;
const STORES = ['races','subraces','classes','subclasses','deities','creatures','maps','skills','traits','poisons','characters','initiative','images','trash','settings'];

let db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = e => {
      const d = e.target.result;
      STORES.forEach(s => { if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' }); });
    };
    r.onsuccess = e => resolve(e.target.result);
    r.onerror = () => reject(r.error);
  });
}
function st(name, mode) { return db.transaction(name, mode || 'readonly').objectStore(name); }
function dbPut(name, val) { return new Promise((res, rej) => { const r = st(name, 'readwrite').put(val); r.onsuccess = () => res(val); r.onerror = () => rej(r.error); }); }
function dbGet(name, id) { return new Promise((res, rej) => { const r = st(name).get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function dbAll(name) { return new Promise((res, rej) => { const r = st(name).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }); }
function dbDel(name, id) { return new Promise((res, rej) => { const r = st(name, 'readwrite').delete(id); r.onsuccess = () => res(); r.onerror = () => rej(r.error); }); }
function dbClear(name) { return new Promise((res, rej) => { const r = st(name, 'readwrite').clear(); r.onsuccess = () => res(); r.onerror = () => rej(r.error); }); }

/* ================= Утилиты ================= */
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtDate(ts) { try { return new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } }
function plainText(html) { const d = document.createElement('div'); d.innerHTML = String(html || ''); return (d.textContent || '').trim(); }

function sanitizeHtml(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html || '');
  t.content.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,img,video,audio').forEach(n => n.remove());
  const OK = ['P','BR','B','I','U','STRONG','EM','UL','OL','LI','A','H3','H4','BLOCKQUOTE'];
  const walk = root => {
    let node = root.firstElementChild;
    while (node) {
      const next = node.nextElementSibling;
      if (OK.includes(node.tagName)) {
        Array.from(node.attributes).forEach(a => {
          if (a.name.toLowerCase().indexOf('on') === 0) node.removeAttribute(a.name);
          else if (a.name === 'href' && !/^(https?:|mailto:)/i.test(a.value)) node.removeAttribute(a.name);
        });
        walk(node);
      } else {
        while (node.firstChild) root.insertBefore(node.firstChild, node);
        root.removeChild(node);
      }
      node = next;
    }
  };
  walk(t.content);
  return t.innerHTML;
}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.getElementById('toast-host').appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 350); }, 2800);
}

let confirmResolve = null;
function confirmBox(title, text, okLabel) {
  return new Promise(res => {
    confirmResolve = res;
    document.getElementById('confirm-title').textContent = title || 'Подтверждение';
    document.getElementById('confirm-text').textContent = text || '';
    document.getElementById('confirm-ok').textContent = okLabel || 'Подтвердить';
    document.getElementById('confirm-box').classList.remove('hidden');
  });
}
function closeConfirm(v) {
  document.getElementById('confirm-box').classList.add('hidden');
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(v); }
}

/* ================= Справочники ================= */
const DIRS = {
  races:      { title: 'Расы',      fields: [['size', 'Размер'], ['speed', 'Скорость']], parent: null },
  subraces:   { title: 'Подрасы',   fields: [['size', 'Размер'], ['speed', 'Скорость']], parent: 'races', parentLabel: 'Родительская раса' },
  classes:    { title: 'Классы',    fields: [['hitdie', 'Кость хитов'], ['ability', 'Осн. характеристика']], parent: null },
  subclasses: { title: 'Подклассы', fields: [['hitdie', 'Кость хитов'], ['ability', 'Осн. характеристика']], parent: 'classes', parentLabel: 'Родительский класс' },
  deities:    { title: 'Божества',  fields: [['domain', 'Домен']], parent: null },
  creatures:  { title: 'Существа',  fields: [['cr', 'Опасность (CR)'], ['ctype', 'Тип']], parent: null, images: true },
  maps:       { title: 'Карты',     fields: [['location', 'Локация']], parent: null, images: true, imgOnly: true },
  skills:     { title: 'Навыки',    fields: [['ability', 'Характеристика']], parent: null },
  traits:     { title: 'Черты',     fields: [], parent: null },
  poisons:    { title: 'Яды',       fields: [['dc', 'Сложность (DC)'], ['effect', 'Эффект']], parent: null }
};
const REF_ORDER = ['races','subraces','classes','subclasses','deities','creatures','maps','skills','traits','poisons'];
const CHAR_TYPES = { pc: 'Игровой персонаж', npc: 'Неигровой персонаж' };
const ORIGIN_LABELS = Object.assign(
  REF_ORDER.reduce((m, k) => { m[k] = DIRS[k].title; return m; }, {}),
  { characters: 'Персонажи' }
);

const state = { view: 'dashboard', dir: 'races', page: 1, perPage: 20, q: '', charFilter: 'all', tags: {} };

function savePrefs() {
  return dbGet('settings', 'prefs').then(p => {
    p = p || {};
    p.id = 'prefs';
    p.perPage = state.perPage;
    p.tags = state.tags;
    return dbPut('settings', p);
  });
}

/* ================= Навигация ================= */
function go(view) {
  state.view = view; state.page = 1; state.q = '';
  document.querySelectorAll('.sidebar a').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  render();
}
function closeSidebar() { document.getElementById('sidebar').classList.remove('open'); }
function render() {
  const m = document.getElementById('main-content');
  m.innerHTML = '';
  if (state.view === 'dashboard') renderDashboard(m);
  else if (state.view === 'reference') renderReference(m);
  else if (state.view === 'characters') renderCharacters(m);
  else if (state.view === 'initiative') renderInitiative(m);
  else if (state.view === 'trash') renderTrash(m);
  else if (state.view === 'settings') renderSettings(m);
}

function renderDashboard(m) {
  m.innerHTML = '<div class="card"><h2>Добро пожаловать!</h2><p class="muted">Личный справочник для вашей кампании. Данные хранятся в этом браузере — регулярно делайте экспорт или подключите папку данных в настройках.</p></div><div class="grid" id="dash-grid"></div>';
  const tiles = [
    { icon: '📚', label: 'Справочники', desc: 'Расы, классы, божества, существа, карты и другие разделы', view: 'reference' },
    { icon: '🧝', label: 'Персонажи', desc: 'Карточки игровых и неигровых персонажей', view: 'characters' },
    { icon: '⚔️', label: 'Боевая инициатива', desc: 'Порядок ходов в бою', view: 'initiative' },
    { icon: '🗑', label: 'Корзина', desc: 'Удалённые записи можно восстановить', view: 'trash' }
  ];
  const g = document.getElementById('dash-grid');
  tiles.forEach(t => {
    const d = document.createElement('div');
    d.className = 'card tile';
    d.innerHTML = '<div class="tile-icon">' + t.icon + '</div><h3>' + t.label + '</h3><p class="muted small">' + t.desc + '</p>';
    d.addEventListener('click', () => go(t.view));
    g.appendChild(d);
  });
}

/* ================= Запуск ================= */
async function init() {
  db = await openDB();
  const prefs = (await dbGet('settings', 'prefs')) || {};
  state.perPage = prefs.perPage || 20;
  state.tags = prefs.tags || {};

  document.getElementById('burger').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
  document.querySelectorAll('.sidebar a[data-view]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.dataset.view); closeSidebar(); }));
  document.getElementById('settings-btn').addEventListener('click', () => { go('settings'); closeSidebar(); });
  document.getElementById('search-btn').addEventListener('click', openSearch);
  document.getElementById('search-close').addEventListener('click', closeSearch);
  document.getElementById('search-input').addEventListener('input', onSearchInput);

  document.getElementById('modal-overlay').addEventListener('click', closeModal);
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('confirm-ok').addEventListener('click', () => closeConfirm(true));
  document.getElementById('confirm-cancel').addEventListener('click', () => closeConfirm(false));
  document.getElementById('confirm-box').addEventListener('click', e => { if (e.target.id === 'confirm-box') closeConfirm(false); });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!document.getElementById('lightbox').classList.contains('hidden')) closeLightbox();
      else if (!document.getElementById('confirm-box').classList.contains('hidden')) closeConfirm(false);
      else if (!document.getElementById('search-box').classList.contains('hidden')) closeSearch();
      else closeModal();
    }
  });

  initFolderLink();
  go('dashboard');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (!prefs.seen) {
    toast('Данные хранятся в этом браузере. Загляните в настройки.');
    prefs.id = 'prefs'; prefs.seen = true;
    dbPut('settings', prefs);
  }
}
document.addEventListener('DOMContentLoaded', init);

/* ================= Раздел «Справочники» ================= */
function renderReference(m) {
  if (!DIRS[state.dir]) state.dir = 'races';
  const dir = state.dir;
  m.innerHTML =
    '<h2 class="page-title">Справочники</h2>' +
    '<div class="subtabs" id="ref-subtabs">' +
    REF_ORDER.map(k => '<button class="subtab' + (k === dir ? ' active' : '') + '" data-dir="' + k + '">' + DIRS[k].title + '</button>').join('') +
    '</div>' +
    '<div class="toolbar">' +
    '<input id="dir-search" type="text" placeholder="Поиск в разделе..." value="' + esc(state.q) + '">' +
    '<button class="btn primary" id="btn-add">+ Добавить</button>' +
    '</div>' +
    '<div class="chipbar" id="tag-bar"></div>' +
    '<div class="grid" id="dir-grid"></div>' +
    '<div class="pager" id="dir-pager"></div>';

  m.querySelectorAll('.subtab').forEach(b => b.addEventListener('click', () => {
    state.dir = b.dataset.dir; state.page = 1; state.q = '';
    renderReference(document.getElementById('main-content'));
  }));
  document.getElementById('dir-search').addEventListener('input', e => { state.q = e.target.value; state.page = 1; renderDirList(); });
  document.getElementById('btn-add').addEventListener('click', () => openItemForm(dir, null));

  renderTagBar(dir);
  renderDirList();
}

function renderTagBar(dir) {
  const bar = document.getElementById('tag-bar');
  if (!bar) return;
  dbAll(dir).then(items => {
    const set = new Set();
    items.forEach(it => (it.tags || []).forEach(t => set.add(t)));
    const tags = Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
    const act = state.tags[dir] || [];
    if (!tags.length) { bar.innerHTML = '<span class="muted small">Теги появятся, когда вы добавите их записям.</span>'; return; }
    bar.innerHTML = '<span class="muted small">Фильтр: </span>' +
      tags.map(t => '<button class="chip' + (act.includes(t) ? ' active' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>').join('') +
      (act.length ? ' <button class="chip chip-clear" id="tag-clear">сбросить</button>' : '');
    bar.querySelectorAll('.chip[data-tag]').forEach(ch => ch.addEventListener('click', () => {
      const t = ch.dataset.tag;
      const cur = state.tags[dir] || [];
      state.tags[dir] = cur.includes(t) ? cur.filter(x => x !== t) : cur.concat(t);
      savePrefs(); state.page = 1; renderTagBar(dir); renderDirList();
    }));
    const clr = document.getElementById('tag-clear');
    if (clr) clr.addEventListener('click', () => { state.tags[dir] = []; savePrefs(); renderTagBar(dir); renderDirList(); });
  });
}

async function renderDirList() {
  const dir = state.dir, d = DIRS[dir];
  const grid = document.getElementById('dir-grid');
  if (!grid) return;
  const all = await dbAll(dir);
  const imgs = await dbAll('images');
  const byOwner = {};
  imgs.forEach(i => { (byOwner[i.owner] = byOwner[i.owner] || []).push(i); });
  let parentMap = {};
  if (d.parent) (await dbAll(d.parent)).forEach(p => { parentMap[p.id] = p; });

  const q = state.q.trim().toLowerCase();
  const act = state.tags[dir] || [];
  let items = all.filter(it => {
    if (q && !(((it.name || '') + ' ' + plainText(it.description) + ' ' + (it.tags || []).join(' ')).toLowerCase().includes(q))) return false;
    if (act.length && !act.every(t => (it.tags || []).includes(t))) return false;
    return true;
  });
  items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));

  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / state.perPage));
  if (state.page > pages) state.page = pages;
  const slice = items.slice((state.page - 1) * state.perPage, state.page * state.perPage);

  if (!total) {
    grid.innerHTML = '<div class="empty">' + (all.length
      ? 'Ничего не найдено — измените поиск или сбросьте фильтр тегов.'
      : 'Раздел пуст. Нажмите «+ Добавить», чтобы создать первую запись.') + '</div>';
  } else {
    grid.innerHTML = '';
    slice.forEach(it => grid.appendChild(dirCard(dir, it, byOwner[dir + ':' + it.id] || [], it.parent ? parentMap[it.parent] : null)));
  }
  renderPager('dir-pager', total, pages, renderDirList);
}

function dirCard(dir, it, imgs, parentObj) {
  const d = DIRS[dir];
  const el = document.createElement('div');
  el.className = 'card item-card';
  let minis = '';
  if (imgs.length) {
    minis = '<div class="minis">' +
      imgs.slice(0, 3).map(im => '<img class="mini" alt="" src="' + URL.createObjectURL(im.blob) + '">').join('') +
      (imgs.length > 3 ? '<span class="mini more">+' + (imgs.length - 3) + '</span>' : '') +
      '</div>';
  }
  const vals = d.fields.map(f => {
    let v = it[f[0]];
    let inh = '';
    if ((v == null || v === '') && parentObj && parentObj[f[0]] != null && parentObj[f[0]] !== '') { v = parentObj[f[0]]; inh = ' <span class="inh">унаследовано</span>'; }
    return v ? '<div class="kv"><span>' + f[1] + ':</span> ' + esc(v) + inh + '</div>' : '';
  }).join('');
  const tags = (it.tags || []).map(t => '<span class="chip mini-chip">' + esc(t) + '</span>').join('');
  const snip = plainText(it.description).slice(0, 120);

  el.innerHTML =
    minis +
    '<h3>' + esc(it.name || 'Без названия') + '</h3>' +
    (d.parent && it.parentName ? '<div class="muted small">' + esc(d.parentLabel || 'Родитель') + ': ' + esc(it.parentName) + '</div>' : '') +
    vals +
    (tags ? '<div class="card-tags">' + tags + '</div>' : '') +
    (snip ? '<p class="snippet">' + esc(snip) + '…</p>' : '') +
    '<div class="card-actions">' +
    '<button class="btn-sm ghost act-edit">✏ Изменить</button>' +
    '<button class="btn-sm danger act-del">🗑</button>' +
    '</div>';
  el.addEventListener('click', () => openItemView(dir, it.id));
  el.querySelector('.act-edit').addEventListener('click', e => { e.stopPropagation(); openItemForm(dir, it.id); });
  el.querySelector('.act-del').addEventListener('click', e => { e.stopPropagation(); deleteToTrash(dir, it.id); });
  return el;
}

function renderPager(containerId, total, pages, rerender) {
  const p = document.getElementById(containerId);
  if (!p) return;
  if (total === 0) { p.innerHTML = ''; return; }
  p.innerHTML =
    '<button class="btn-sm" id="pg-prev"' + (state.page <= 1 ? ' disabled' : '') + '>←</button>' +
    '<span class="pg-label">Страница ' + state.page + ' из ' + pages + '</span>' +
    '<button class="btn-sm" id="pg-next"' + (state.page >= pages ? ' disabled' : '') + '>→</button>' +
    '<select id="pg-size">' +
    '<option value="10">10 на странице</option><option value="20">20 на странице</option><option value="50">50 на странице</option>' +
    '</select>';
  document.getElementById('pg-prev').addEventListener('click', () => { if (state.page > 1) { state.page--; rerender(); } });
  document.getElementById('pg-next').addEventListener('click', () => { if (state.page < pages) { state.page++; rerender(); } });
  const sel = document.getElementById('pg-size');
  sel.value = String(state.perPage);
  sel.addEventListener('change', e => { state.perPage = parseInt(e.target.value, 10); state.page = 1; savePrefs(); rerender(); });
}

/* ================= Модальные окна ================= */
function openModal(html, wide) {
  const m = document.getElementById('modal');
  document.getElementById('modal-body').innerHTML = html;
  m.classList.remove('hidden');
  m.classList.toggle('wide', !!wide);
  document.getElementById('modal-overlay').classList.add('open');
}
function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  document.getElementById('modal-overlay').classList.remove('open');
  document.getElementById('modal-body').innerHTML = '';
}

/* ================= Редактор описания ================= */
function editorHtml(id, val) {
  return '<div class="editor">' +
    '<div class="ed-bar">' +
    '<button type="button" class="btn-sm" data-cmd="bold"><b>Ж</b></button>' +
    '<button type="button" class="btn-sm" data-cmd="italic"><i>К</i></button>' +
    '<button type="button" class="btn-sm" data-cmd="formatBlock" data-val="h3">Заголовок</button>' +
    '<button type="button" class="btn-sm" data-cmd="insertUnorderedList">Список</button>' +
    '<button type="button" class="btn-sm" data-cmd="createLink">Ссылка</button>' +
    '</div>' +
    '<div id="' + id + '" class="ed-area" contenteditable="true">' + sanitizeHtml(val) + '</div>' +
    '</div>';
}
function bindEditor() {
  document.querySelectorAll('#modal-body .ed-bar button').forEach(b => b.addEventListener('click', e => {
    e.preventDefault();
    const area = document.querySelector('#modal-body .ed-area');
    if (!area) return;
    area.focus();
    if (b.dataset.cmd === 'createLink') {
      const u = prompt('URL ссылки:');
      if (u) document.execCommand('createLink', false, u);
    } else {
      document.execCommand(b.dataset.cmd, false, b.dataset.val || null);
    }
  }));
}

/* ================= Изображения ================= */
function imagesFormHtml() {
  return '<div class="imgform"><label>Изображения</label>' +
    '<input type="file" id="f-imgs" accept="image/*" multiple>' +
    '<div class="img-preview" id="f-img-preview"></div></div>';
}
async function refreshImgPreview(owner) {
  const box = document.getElementById('f-img-preview');
  if (!box) return;
  const imgs = (await dbAll('images')).filter(i => i.owner === owner);
  box.innerHTML = imgs.map(im =>
    '<div class="pv"><img src="' + URL.createObjectURL(im.blob) + '">' +
    '<button class="pv-del" data-iid="' + im.id + '">✕</button>' +
    '<span class="pv-name">' + esc(im.name) + '</span></div>').join('');
  box.querySelectorAll('.pv-del').forEach(b => b.addEventListener('click', async () => {
    await dbDel('images', b.dataset.iid);
    refreshImgPreview(owner);
    scheduleFolderSave();
  }));
}
function bindImagesInput(owner) {
  refreshImgPreview(owner);
  const inp = document.getElementById('f-imgs');
  inp.addEventListener('change', async e => {
    const files = Array.from(e.target.files || []);
    for (const f of files) await dbPut('images', { id: uid(), owner: owner, blob: f, name: f.name, added: Date.now() });
    e.target.value = '';
    refreshImgPreview(owner);
    scheduleFolderSave();
  });
}
async function cleanupOrphanImages(owner) {
  const all = await dbAll('images');
  for (const im of all) if (im.owner === owner) await dbDel('images', im.id);
}
function downloadURL(url, name) {
  const a = document.createElement('a');
  a.href = url; a.download = name || 'file';
  document.body.appendChild(a); a.click(); a.remove();
}

/* ================= Просмотр записи (попап) ================= */
async function openItemView(dir, id) {
  const d = DIRS[dir];
  const it = await dbGet(dir, id);
  if (!it) return;
  let parentObj = null;
  if (d.parent && it.parent) parentObj = (await dbGet(d.parent, it.parent)) || null;
  const imgs = (await dbAll('images')).filter(i => i.owner === dir + ':' + id);

  let html = '<div class="view-head"><h2>' + esc(it.name || 'Без названия') + '</h2><span class="badge">' + esc(d.title) + '</span></div>';
  const rows = [];
  d.fields.forEach(f => {
    let v = it[f[0]], inh = false;
    if ((v == null || v === '') && parentObj && parentObj[f[0]]) { v = parentObj[f[0]]; inh = true; }
    if (v) rows.push('<div class="kv"><span>' + f[1] + ':</span> ' + esc(v) + (inh ? ' <span class="inh">унаследовано от ' + esc(parentObj.name) + '</span>' : '') + '</div>');
  });
  if (d.parent) rows.push('<div class="kv"><span>' + esc(d.parentLabel) + ':</span> ' + esc(it.parentName || (parentObj ? parentObj.name : '—')) + '</div>');
  if (rows.length) html += '<div class="kv-list">' + rows.join('') + '</div>';
  if ((it.tags || []).length) html += '<div class="card-tags">' + it.tags.map(t => '<span class="chip mini-chip">' + esc(t) + '</span>').join('') + '</div>';
  const desc = sanitizeHtml(it.description);
  if (desc) html += '<div class="view-desc">' + desc + '</div>';
  if (imgs.length) {
    html += '<h3>Изображения (' + imgs.length + ')</h3><div class="img-grid">' +
      imgs.map((im, i) => '<img class="thumb" data-gi="' + i + '" src="' + URL.createObjectURL(im.blob) + '" alt="' + esc(im.name) + '">').join('') +
      '</div><button class="btn" id="dl-all">⬇ Скачать все изображения</button>';
  }
  html += '<div class="meta muted small">Создано: ' + fmtDate(it.created) + (it.updated ? ' · Обновлено: ' + fmtDate(it.updated) : '') + '</div>';
  html += '<div class="modal-actions"><button class="btn ghost" id="v-edit">✏ Изменить</button><button class="btn danger" id="v-del">🗑 Удалить</button></div>';
  openModal(html, true);

  if (imgs.length) {
    const gallery = imgs.map(im => ({ url: URL.createObjectURL(im.blob), name: im.name }));
    document.querySelectorAll('#modal-body .thumb').forEach(t => t.addEventListener('click', () => openLightbox(gallery, Number(t.dataset.gi))));
    document.getElementById('dl-all').addEventListener('click', () => gallery.forEach(g => downloadURL(g.url, g.name)));
  }
  document.getElementById('v-edit').addEventListener('click', () => openItemForm(dir, id));
  document.getElementById('v-del').addEventListener('click', () => deleteToTrash(dir, id));
}

/* ================= Форма записи ================= */
async function openItemForm(dir, id) {
  const d = DIRS[dir];
  const isNew = !id;
  const it = id ? (await dbGet(dir, id)) : { id: uid(), name: '', description: '', tags: [], created: Date.now() };
  let parents = [];
  if (d.parent) parents = (await dbAll(d.parent)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));

  const edId = 'ed-' + it.id;
  let html = '<h2>' + (isNew ? 'Новая запись — ' : 'Редактирование — ') + esc(d.title) + '</h2><form id="item-form">';
  html += '<label>Название *<input id="f-name" required value="' + esc(it.name || '') + '"></label>';
  if (d.parent) {
    html += '<label>' + esc(d.parentLabel) + '<select id="f-parent"><option value="">— не выбрано —</option>' +
      parents.map(p => '<option value="' + p.id + '"' + (it.parent === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
      '</select></label>';
  }
  d.fields.forEach(f => { html += '<label>' + f[1] + '<input id="f-' + f[0] + '" value="' + esc(it[f[0]] || '') + '"></label>'; });
  html += '<label>Теги (через запятую)<input id="f-tags" value="' + esc((it.tags || []).join(', ')) + '"></label>';
  html += '<label>Описание</label>' + editorHtml(edId, it.description);
  if (d.images) html += imagesFormHtml();
  html += '<div class="modal-actions"><button type="button" class="btn ghost" id="f-cancel">Отмена</button><button type="submit" class="btn primary">Сохранить</button></div></form>';
  openModal(html, true);

  bindEditor();
  if (d.images) bindImagesInput(dir + ':' + it.id);
  document.getElementById('f-cancel').addEventListener('click', () => {
    if (isNew) cleanupOrphanImages(dir + ':' + it.id);
    closeModal();
  });
  document.getElementById('item-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = document.getElementById('f-name').value.trim();
    if (!name) { toast('Укажите название'); return; }
    it.name = name;
    if (d.parent) {
      const pid = document.getElementById('f-parent').value;
      it.parent = pid || null;
      it.parentName = pid ? ((parents.find(p => p.id === pid) || {}).name || '') : '';
    }
    d.fields.forEach(f => { it[f[0]] = document.getElementById('f-' + f[0]).value.trim(); });
    it.tags = document.getElementById('f-tags').value.split(',').map(s => s.trim()).filter(Boolean);
    it.description = sanitizeHtml(document.getElementById(edId).innerHTML);
    it.updated = Date.now();
    await dbPut(dir, it);
    scheduleFolderSave();
    toast(isNew ? 'Запись создана' : 'Запись обновлена');
    closeModal();
    renderDirList();
  });
}

/* ================= Удаление в корзину ================= */
async function deleteToTrash(origin, id) {
  const it = await dbGet(origin, id);
  if (!it) return;
  const label = ORIGIN_LABELS[origin] || origin;
  const ok = await confirmBox('Удалить запись?', '«' + (it.name || '') + '» (' + label + ') переместится в корзину. Её можно будет восстановить.', 'Удалить');
  if (!ok) return;
  await dbPut('trash', { id: uid(), origin: origin, data: it, deletedAt: Date.now() });
  await dbDel(origin, id);
  scheduleFolderSave();
  toast('Перемещено в корзину');
  closeModal();
  if (state.view === 'reference') renderDirList();
  if (state.view === 'characters') renderCharList();
}

/* ================= Лайтбокс ================= */
let lbList = [], lbIdx = 0;
function openLightbox(list, idx) {
  lbList = list; lbIdx = idx;
  showLb();
  document.getElementById('lightbox').classList.remove('hidden');
}
function showLb() {
  const g = lbList[lbIdx];
  if (!g) return;
  document.getElementById('lb-img').src = g.url;
  document.getElementById('lb-name').textContent = g.name || '';
}
function closeLightbox() { document.getElementById('lightbox').classList.add('hidden'); }
function bindLightbox() {
  document.getElementById('lb-close').addEventListener('click', closeLightbox);
  document.getElementById('lb-prev').addEventListener('click', () => { lbIdx = (lbIdx - 1 + lbList.length) % lbList.length; showLb(); });
  document.getElementById('lb-next').addEventListener('click', () => { lbIdx = (lbIdx + 1) % lbList.length; showLb(); });
  document.getElementById('lb-download').addEventListener('click', () => { const g = lbList[lbIdx]; if (g) downloadURL(g.url, g.name); });
  document.getElementById('lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') closeLightbox(); });
}

/* ================= Персонажи ================= */
function renderCharacters(m) {
  m.innerHTML =
    '<h2 class="page-title">Персонажи</h2>' +
    '<div class="toolbar">' +
    '<div class="seg" id="char-seg">' +
    '<button data-f="all"' + (state.charFilter === 'all' ? ' class="active"' : '') + '>Все</button>' +
    '<button data-f="pc"' + (state.charFilter === 'pc' ? ' class="active"' : '') + '>Игровые</button>' +
    '<button data-f="npc"' + (state.charFilter === 'npc' ? ' class="active"' : '') + '>Неигровые</button>' +
    '</div>' +
    '<input id="char-search" type="text" placeholder="Поиск..." value="' + esc(state.q) + '">' +
    '<button class="btn primary" id="btn-add-char">+ Добавить персонажа</button>' +
    '</div>' +
    '<div class="grid" id="char-grid"></div>' +
    '<div class="pager" id="char-pager"></div>';
  m.querySelectorAll('#char-seg button').forEach(b => b.addEventListener('click', () => {
    state.charFilter = b.dataset.f; state.page = 1;
    renderCharacters(document.getElementById('main-content'));
  }));
  document.getElementById('char-search').addEventListener('input', e => { state.q = e.target.value; state.page = 1; renderCharList(); });
  document.getElementById('btn-add-char').addEventListener('click', () => openCharForm(null));
  renderCharList();
}

async function renderCharList() {
  const grid = document.getElementById('char-grid');
  if (!grid) return;
  const all = (await dbAll('characters')).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
  const imgs = await dbAll('images');
  const byOwner = {};
  imgs.forEach(i => { (byOwner[i.owner] = byOwner[i.owner] || []).push(i); });
  const q = state.q.trim().toLowerCase();
  let items = all.filter(c => {
    if (state.charFilter !== 'all' && (c.ctype || 'pc') !== state.charFilter) return false;
    if (q && !(((c.name || '') + ' ' + plainText(c.description) + ' ' + (c.tags || []).join(' ')).toLowerCase().includes(q))) return false;
    return true;
  });
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / state.perPage));
  if (state.page > pages) state.page = pages;
  const slice = items.slice((state.page - 1) * state.perPage, state.page * state.perPage);
  if (!total) {
    grid.innerHTML = '<div class="empty">' + (all.length ? 'Ничего не найдено.' : 'Пока ни одного персонажа. Нажмите «+ Добавить персонажа».') + '</div>';
  } else {
    grid.innerHTML = '';
    slice.forEach(c => grid.appendChild(charCard(c, byOwner['characters:' + c.id] || [])));
  }
  renderPager('char-pager', total, pages, renderCharList);
}

function charCard(c, imgs) {
  const el = document.createElement('div');
  el.className = 'card item-card';
  const minis = imgs.length
    ? '<div class="minis">' + imgs.slice(0, 3).map(im => '<img class="mini" alt="" src="' + URL.createObjectURL(im.blob) + '">').join('') +
      (imgs.length > 3 ? '<span class="mini more">+' + (imgs.length - 3) + '</span>' : '') + '</div>'
    : '';
  const info = [c.race, c.dclass, c.level ? 'ур. ' + c.level : ''].filter(Boolean).join(' · ');
  el.innerHTML = minis +
    '<h3>' + esc(c.name || 'Без имени') + '</h3>' +
    '<span class="badge ' + ((c.ctype || 'pc') === 'npc' ? 'badge-npc' : 'badge-pc') + '">' + CHAR_TYPES[c.ctype || 'pc'] + '</span>' +
    ((c.ctype || 'pc') === 'pc' && c.player ? '<div class="muted small">Игрок: ' + esc(c.player) + '</div>' : '') +
    (info ? '<div class="muted small">' + esc(info) + '</div>' : '') +
    ((c.tags || []).length ? '<div class="card-tags">' + c.tags.map(t => '<span class="chip mini-chip">' + esc(t) + '</span>').join('') + '</div>' : '') +
    (plainText(c.description) ? '<p class="snippet">' + esc(plainText(c.description).slice(0, 120)) + '…</p>' : '') +
    '<div class="card-actions"><button class="btn-sm ghost act-edit">✏ Изменить</button><button class="btn-sm danger act-del">🗑</button></div>';
  el.addEventListener('click', () => openCharView(c.id));
  el.querySelector('.act-edit').addEventListener('click', e => { e.stopPropagation(); openCharForm(c.id); });
  el.querySelector('.act-del').addEventListener('click', e => { e.stopPropagation(); deleteToTrash('characters', c.id); });
  return el;
}

async function openCharForm(id) {
  const isNew = !id;
  const c = id ? (await dbGet('characters', id)) : { id: uid(), ctype: 'pc', name: '', player: '', race: '', dclass: '', level: '', description: '', tags: [], created: Date.now() };
  const edId = 'ced-' + c.id;
  openModal(
    '<h2>' + (isNew ? 'Новый персонаж' : 'Редактирование персонажа') + '</h2><form id="char-form">' +
    '<label>Имя *<input id="c-name" required value="' + esc(c.name || '') + '"></label>' +
    '<label>Тип персонажа<select id="c-ctype">' +
    '<option value="pc"' + (c.ctype !== 'npc' ? ' selected' : '') + '>Игровой персонаж</option>' +
    '<option value="npc"' + (c.ctype === 'npc' ? ' selected' : '') + '>Неигровой персонаж</option>' +
    '</select></label>' +
    '<label>Игрок (для игровых)<input id="c-player" value="' + esc(c.player || '') + '"></label>' +
    '<div class="row2">' +
    '<label>Раса<input id="c-race" value="' + esc(c.race || '') + '"></label>' +
    '<label>Класс<input id="c-dclass" value="' + esc(c.dclass || '') + '"></label>' +
    '<label>Уровень<input id="c-level" type="number" min="1" max="20" value="' + esc(c.level || '') + '"></label>' +
    '</div>' +
    '<label>Теги (через запятую)<input id="c-tags" value="' + esc((c.tags || []).join(', ')) + '"></label>' +
    '<label>Описание</label>' + editorHtml(edId, c.description) +
    '<div class="modal-actions"><button type="button" class="btn ghost" id="c-cancel">Отмена</button><button type="submit" class="btn primary">Сохранить</button></div></form>', true);
  bindEditor();
  document.getElementById('c-cancel').addEventListener('click', () => { if (isNew) cleanupOrphanImages('characters:' + c.id); closeModal(); });
  document.getElementById('char-form').addEventListener('submit', async e => {
    e.preventDefault();
    const name = document.getElementById('c-name').value.trim();
    if (!name) { toast('Укажите имя'); return; }
    c.name = name;
    c.ctype = document.getElementById('c-ctype').value;
    c.player = document.getElementById('c-player').value.trim();
    c.race = document.getElementById('c-race').value.trim();
    c.dclass = document.getElementById('c-dclass').value.trim();
    c.level = document.getElementById('c-level').value;
    c.tags = document.getElementById('c-tags').value.split(',').map(s => s.trim()).filter(Boolean);
    c.description = sanitizeHtml(document.getElementById(edId).innerHTML);
    c.updated = Date.now();
    await dbPut('characters', c);
    scheduleFolderSave();
    closeModal();
    renderCharList();
    toast(isNew ? 'Персонаж создан' : 'Персонаж обновлён');
  });
}

async function openCharView(id) {
  const c = await dbGet('characters', id);
  if (!c) return;
  const imgs = (await dbAll('images')).filter(i => i.owner === 'characters:' + id);
  let html = '<div class="view-head"><h2>' + esc(c.name || 'Без имени') + '</h2><span class="badge ' + ((c.ctype || 'pc') === 'npc' ? 'badge-npc' : 'badge-pc') + '">' + CHAR_TYPES[c.ctype || 'pc'] + '</span></div>';
  const rows = [];
  if ((c.ctype || 'pc') === 'pc' && c.player) rows.push('<div class="kv"><span>Игрок:</span> ' + esc(c.player) + '</div>');
  if (c.race) rows.push('<div class="kv"><span>Раса:</span> ' + esc(c.race) + '</div>');
  if (c.dclass) rows.push('<div class="kv"><span>Класс:</span> ' + esc(c.dclass) + '</div>');
  if (c.level) rows.push('<div class="kv"><span>Уровень:</span> ' + esc(c.level) + '</div>');
  if (rows.length) html += '<div class="kv-list">' + rows.join('') + '</div>';
  if ((c.tags || []).length) html += '<div class="card-tags">' + c.tags.map(t => '<span class="chip mini-chip">' + esc(t) + '</span>').join('') + '</div>';
  const desc = sanitizeHtml(c.description);
  if (desc) html += '<div class="view-desc">' + desc + '</div>';
  html += '<div class="meta muted small">Создан: ' + fmtDate(c.created) + (c.updated ? ' · Обновлён: ' + fmtDate(c.updated) : '') + '</div>';
  html += '<div class="modal-actions"><button class="btn ghost" id="cv-edit">✏ Изменить</button><button class="btn danger" id="cv-del">🗑 Удалить</button></div>';
  openModal(html, true);
  document.getElementById('cv-edit').addEventListener('click', () => openCharForm(id));
  document.getElementById('cv-del').addEventListener('click', () => deleteToTrash('characters', id));
}

/* ================= Боевая инициатива ================= */
function renderInitiative(m) {
  m.innerHTML =
    '<h2 class="page-title">Боевая инициатива</h2>' +
    '<div class="toolbar">' +
    '<button class="btn primary" id="btn-add-part">+ Добавить участника</button>' +
    '<button class="btn ghost" id="btn-sort-init">⇅ Сортировать по инициативе</button>' +
    '<button class="btn danger ghost" id="btn-clear-init">Очистить</button>' +
    '</div>' +
    '<div id="init-list"></div>';
  document.getElementById('btn-add-part').addEventListener('click', () => openPartForm(null));
  document.getElementById('btn-sort-init').addEventListener('click', sortByInitiative);
  document.getElementById('btn-clear-init').addEventListener('click', async () => {
    const ok = await confirmBox('Очистить инициативу?', 'Все участники будут убраны из боя. Сами записи персонажей и существ не пострадают.', 'Очистить');
    if (!ok) return;
    await dbClear('initiative');
    scheduleFolderSave();
    renderInitList();
    toast('Инициализация очищена');
  });
  renderInitList();
}

async function renderInitList() {
  const list = document.getElementById('init-list');
  if (!list) return;
  const items = (await dbAll('initiative')).sort((a, b) => (a.order || 0) - (b.order || 0));
  if (!items.length) {
    list.innerHTML = '<div class="empty">Пока никто не добавлен в бой. Нажмите «+ Добавить участника».</div>';
    return;
  }
  list.innerHTML = items.map((p, i) =>
    '<div class="init-row" data-id="' + p.id + '">' +
    '<div class="init-num">' + (i + 1) + '</div>' +
    '<div class="init-info"><div class="init-name">' + esc(p.name || 'Участник') + '</div>' +
    '<div class="muted small">' + esc(p.sourceLabel || '') + '</div></div>' +
    '<label class="init-val">Инициатива <input type="number" step="any" class="init-input" data-id="' + p.id + '" value="' + (p.value != null ? p.value : 0) + '"></label>' +
    '<div class="init-actions">' +
    '<button class="btn-sm" data-act="up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
    '<button class="btn-sm" data-act="down"' + (i === items.length - 1 ? ' disabled' : '') + '>↓</button>' +
    '<button class="btn-sm danger" data-act="del">🗑</button>' +
    '</div></div>').join('');

  list.querySelectorAll('.init-row').forEach(row => {
    const id = row.dataset.id;
    row.querySelectorAll('.init-actions button').forEach(b => b.addEventListener('click', async e => {
      e.stopPropagation();
      const act = b.dataset.act;
      if (act === 'up') await movePart(id, -1);
      else if (act === 'down') await movePart(id, 1);
      else if (act === 'del') {
        const ok = await confirmBox('Убрать участника?', 'Участник будет удалён из боя. Запись в справочнике не пострадает.', 'Убрать');
        if (ok) { await dbDel('initiative', id); scheduleFolderSave(); renderInitList(); }
      }
    }));
    row.querySelector('.init-input').addEventListener('change', async e => {
      const p = await dbGet('initiative', id);
      if (!p) return;
      p.value = parseFloat(e.target.value) || 0;
      await dbPut('initiative', p);
      scheduleFolderSave();
    });
  });
}

async function movePart(id, delta) {
  const items = (await dbAll('initiative')).sort((a, b) => (a.order || 0) - (b.order || 0));
  const i = items.findIndex(p => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= items.length) return;
  const tmp = items[i].order || 0;
  items[i].order = items[j].order || 0;
  items[j].order = tmp;
  await dbPut('initiative', items[i]);
  await dbPut('initiative', items[j]);
  scheduleFolderSave();
  renderInitList();
}

async function sortByInitiative() {
  const items = (await dbAll('initiative')).sort((a, b) => (b.value || 0) - (a.value || 0));
  for (let i = 0; i < items.length; i++) { items[i].order = i + 1; await dbPut('initiative', items[i]); }
  scheduleFolderSave();
  renderInitList();
  toast('Отсортировано по инициативе');
}

async function openPartForm(entry) {
  const isNew = !entry;
  if (!entry) entry = { id: uid(), value: 10 };
  const chars = await dbAll('characters');
  const creatures = await dbAll('creatures');
  const charOpts = chars.map(c =>
    '<option value="characters:' + c.id + '"' + (entry.sourceType === 'characters' && entry.refId === c.id ? ' selected' : '') + '>' +
    esc(c.name) + ' (' + ((c.ctype || 'pc') === 'npc' ? 'неигровой' : 'игровой') + ')</option>').join('');
  const creatOpts = creatures.map(c =>
    '<option value="creatures:' + c.id + '"' + (entry.sourceType === 'creatures' && entry.refId === c.id ? ' selected' : '') + '>' +
    esc(c.name) + '</option>').join('');
  const isCustom = entry.sourceType === 'custom';
  openModal(
    '<h2>' + (isNew ? 'Новый участник боя' : 'Участник боя') + '</h2><form id="part-form">' +
    '<label>Источник<select id="p-src">' +
    '<option value="custom"' + (isCustom ? ' selected' : '') + '>Своё имя</option>' +
    (charOpts ? '<optgroup label="Персонажи">' + charOpts + '</optgroup>' : '') +
    (creatOpts ? '<optgroup label="Существа">' + creatOpts + '</optgroup>' : '') +
    '</select></label>' +
    '<label id="p-name-wrap" class="hidden">Имя<input id="p-name" value="' + esc(entry.name || '') + '"></label>' +
    '<label>Инициатива<input id="p-init" type="number" step="any" value="' + (entry.value != null ? entry.value : 10) + '"></label>' +
    '<div class="modal-actions"><button type="button" class="btn ghost" id="p-cancel">Отмена</button><button type="submit" class="btn primary">Сохранить</button></div></form>'
  );
  const src = document.getElementById('p-src');
  const wrap = document.getElementById('p-name-wrap');
  const toggleName = () => wrap.classList.toggle('hidden', src.value !== 'custom');
  src.addEventListener('change', toggleName);
  toggleName();
  document.getElementById('p-cancel').addEventListener('click', closeModal);
  document.getElementById('part-form').addEventListener('submit', async e => {
    e.preventDefault();
    const v = src.value;
    let name = '', sourceType = '', refId = null, sourceLabel = '';
    if (v === 'custom') {
      name = document.getElementById('p-name').value.trim();
      if (!name) { toast('Укажите имя'); return; }
      sourceType = 'custom'; sourceLabel = 'Своё имя';
    } else {
      const sep = v.indexOf(':');
      sourceType = v.slice(0, sep); refId = v.slice(sep + 1);
      const obj = await dbGet(sourceType, refId);
      if (!obj) { toast('Запись не найдена'); return; }
      name = obj.name;
      sourceLabel = sourceType === 'characters' ? (CHAR_TYPES[obj.ctype || 'pc'] || 'Персонаж') : 'Существо';
    }
    entry.name = name; entry.sourceType = sourceType; entry.refId = refId; entry.sourceLabel = sourceLabel;
    entry.value = parseFloat(document.getElementById('p-init').value) || 0;
    if (entry.order == null) {
      const all = await dbAll('initiative');
      entry.order = all.reduce((mx, p) => Math.max(mx, p.order || 0), 0) + 1;
    }
    await dbPut('initiative', entry);
    scheduleFolderSave();
    closeModal();
    renderInitList();
    toast('Участник сохранён');
  });
}

/* ================= Корзина ================= */
async function renderTrash(m) {
  m.innerHTML =
    '<h2 class="page-title">Корзина</h2>' +
    '<div class="toolbar"><span class="muted small">Удалённые записи хранятся здесь, пока вы не удалите их окончательно.</span>' +
    '<button class="btn danger ghost" id="btn-empty-trash">Очистить корзину</button></div>' +
    '<div id="trash-list"></div>';
  document.getElementById('btn-empty-trash').addEventListener('click', async () => {
    const ok = await confirmBox('Очистить корзину?', 'Все записи будут удалены окончательно. Восстановить их будет невозможно.', 'Очистить');
    if (!ok) return;
    await dbClear('trash');
    scheduleFolderSave();
    renderTrash(document.getElementById('main-content'));
    toast('Корзина очищена');
  });
  const list = document.getElementById('trash-list');
  const items = (await dbAll('trash')).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  if (!items.length) { list.innerHTML = '<div class="empty">Корзина пуста — и это хорошие новости.</div>'; return; }
  list.innerHTML = items.map(t =>
    '<div class="trash-row" data-id="' + t.id + '">' +
    '<div class="trash-info"><b>' + esc((t.data || {}).name || 'Без названия') + '</b>' +
    '<span class="badge">' + esc(ORIGIN_LABELS[t.origin] || t.origin) + '</span>' +
    '<span class="muted small">удалено: ' + fmtDate(t.deletedAt) + '</span></div>' +
    '<div class="trash-actions">' +
    '<button class="btn-sm primary" data-act="restore">Восстановить</button>' +
    '<button class="btn-sm danger" data-act="purge">Удалить навсегда</button>' +
    '</div></div>').join('');
  list.querySelectorAll('.trash-row').forEach(row => {
    const id = row.dataset.id;
    row.querySelectorAll('button').forEach(b => b.addEventListener('click', async () => {
      const t = await dbGet('trash', id);
      if (!t) return;
      if (b.dataset.act === 'restore') {
        if (STORES.includes(t.origin)) {
          await dbPut(t.origin, t.data);
          await dbDel('trash', id);
          scheduleFolderSave();
          toast('Восстановлено');
          renderTrash(document.getElementById('main-content'));
        }
      } else {
        const ok = await confirmBox('Удалить навсегда?', 'Запись «' + ((t.data || {}).name || '') + '» будет удалена безвозвратно.', 'Удалить');
        if (!ok) return;
        await dbDel('trash', id);
        scheduleFolderSave();
        renderTrash(document.getElementById('main-content'));
      }
    }));
  });
}

/* ================= Глобальный поиск ================= */
function openSearch() {
  document.getElementById('search-box').classList.remove('hidden');
  document.getElementById('search-input').focus();
}
function closeSearch() {
  document.getElementById('search-box').classList.add('hidden');
  document.getElementById('search-results').innerHTML = '';
  document.getElementById('search-input').value = '';
}
async function onSearchInput() {
  const q = document.getElementById('search-input').value.trim().toLowerCase();
  const box = document.getElementById('search-results');
  if (q.length < 2) { box.innerHTML = ''; return; }
  const match = it => (((it.name || '') + ' ' + plainText(it.description) + ' ' + (it.tags || []).join(' ')).toLowerCase().includes(q));
  const results = [];
  for (const dir of REF_ORDER) (await dbAll(dir)).forEach(it => { if (match(it)) results.push({ kind: dir, label: DIRS[dir].title, it }); });
  (await dbAll('characters')).forEach(c => { if (match(c)) results.push({ kind: 'characters', label: 'Персонажи', it: c }); });
  box.innerHTML = results.length
    ? results.slice(0, 20).map(r =>
      '<div class="sr-row" data-kind="' + r.kind + '" data-id="' + r.it.id + '">' +
      '<span class="badge">' + esc(r.label) + '</span><b>' + esc(r.it.name) + '</b>' +
      '<span class="muted small">' + esc(plainText(r.it.description).slice(0, 80)) + '</span></div>').join('')
    : '<div class="muted small pad">Ничего не найдено</div>';
  box.querySelectorAll('.sr-row').forEach(row => row.addEventListener('click', () => {
    closeSearch();
    if (row.dataset.kind === 'characters') openCharView(row.dataset.id);
    else openItemView(row.dataset.kind, row.dataset.id);
  }));
}

/* ================= Экспорт / импорт ================= */
function blobToDataURL(b) {
  return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
}
function dataURLtoBlob(u) {
  const parts = u.split(',');
  const mime = (parts[0].match(/data:(.*?);/) || [])[1] || 'application/octet-stream';
  const bin = atob(parts[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}
async function collectExport() {
  const keys = ['races','subraces','classes','subclasses','deities','creatures','maps','skills','traits','poisons','characters','initiative','trash','settings'];
  const out = { app: 'dnd-reference', version: 3, exported: Date.now(), stores: {} };
  for (const k of keys) out.stores[k] = await dbAll(k);
  out.images = [];
  for (const im of await dbAll('images')) out.images.push({ id: im.id, owner: im.owner, name: im.name, added: im.added, data: await blobToDataURL(im.blob) });
  return out;
}
async function exportData() {
  const data = await collectExport();
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  downloadURL(URL.createObjectURL(blob), 'dnd-backup-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.json');
  const p = (await dbGet('settings', 'prefs')) || {};
  p.id = 'prefs'; p.lastExport = Date.now();
  await dbPut('settings', p);
  updateExportInfo();
  toast('Экспорт готов');
}
async function importData(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('Файл повреждён'); return; }
  if (!data || !data.stores) { toast('Это не файл резервной копии'); return; }
  const ok = await confirmBox('Заменить все данные?', 'Текущие записи и настройки будут перезаписаны содержимым файла. Действие необратимо.', 'Заменить');
  if (!ok) return;
  for (const k of Object.keys(data.stores)) {
    if (!STORES.includes(k)) continue;
    await dbClear(k);
    for (const v of data.stores[k] || []) await dbPut(k, v);
  }
  await dbClear('images');
  let bad = 0;
  for (const im of data.images || []) {
    try { await dbPut('images', { id: im.id, owner: im.owner, name: im.name, added: im.added, blob: dataURLtoBlob(im.data) }); }
    catch (e) { bad++; }
  }
  toast('Импорт завершён' + (bad ? ' (изображений с ошибкой: ' + bad + ')' : ''));
  setTimeout(() => location.reload(), 800);
}

/* ================= Папка данных ================= */
let folderHandle = null, folderTimer = null;
const folderSupported = ('showDirectoryPicker' in window);

async function initFolderLink() {
  try {
    const rec = await dbGet('settings', 'folder');
    if (rec && rec.handle) {
      folderHandle = rec.handle;
      const perm = await folderHandle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') { updateFolderUI(); return; }
    }
  } catch (e) {}
  updateFolderUI();
}
async function pickFolder() {
  if (!folderSupported) { toast('Ваш браузер не поддерживает выбор папки (нужен Chrome или Edge)'); return; }
  try {
    const h = await window.showDirectoryPicker({ mode: 'readwrite' });
    folderHandle = h;
    await dbPut('settings', { id: 'folder', handle: h });
    await saveFolderNow();
    toast('Папка подключена');
  } catch (e) {
    if (e && e.name !== 'AbortError') toast('Не удалось открыть папку');
  }
  updateFolderUI();
}
async function requestFolderPerm() {
  if (!folderHandle) return;
  try { await folderHandle.requestPermission({ mode: 'readwrite' }); } catch (e) {}
  updateFolderUI();
}
async function disconnectFolder() {
  const ok = await confirmBox('Отключить папку?', 'Автосохранение прекратится. Данные в браузере останутся на месте.', 'Отключить');
  if (!ok) return;
  folderHandle = null;
  await dbDel('settings', 'folder');
  updateFolderUI();
  toast('Папка отключена');
}
function updateFolderUI() {
  const btnPick = document.getElementById('btn-folder-pick');
  if (!btnPick) return;
  const btnPerm = document.getElementById('btn-folder-perm');
  const btnOff = document.getElementById('btn-folder-off');
  const btnNow = document.getElementById('btn-folder-save');
  const status = document.getElementById('folder-status');
  if (!folderSupported) {
    btnPick.textContent = 'Недоступно в этом браузере';
    btnPick.disabled = true;
    status.textContent = 'Функция работает в Chrome и Edge.';
    return;
  }
  if (folderHandle) {
    btnPick.classList.add('hidden');
    btnPerm.classList.toggle('hidden', false);
    btnOff.classList.remove('hidden');
    btnNow.classList.remove('hidden');
    dbGet('settings', 'prefs').then(p => {
      const permName = folderHandle.name || 'папка';
      const last = p && p.lastFolderSave ? 'Последняя запись: ' + fmtDate(p.lastFolderSave) : 'Записей пока не было';
      status.textContent = 'Папка: ' + permName + '. ' + last + '.';
    });
  } else {
    btnPick.classList.remove('hidden');
    btnPerm.classList.add('hidden');
    btnOff.classList.add('hidden');
    btnNow.classList.add('hidden');
    status.textContent = 'Папка не выбрана. Данные хранятся только в браузере.';
  }
}
async function saveFolderNow() {
  if (!folderHandle) return;
  try {
    const perm = await folderHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') { updateFolderUI(); return; }
    const fh = await folderHandle.getFileHandle('data.json', { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(await collectExport(), null, 1));
    await w.close();
    const p = (await dbGet('settings', 'prefs')) || {};
    p.id = 'prefs'; p.lastFolderSave = Date.now();
    await dbPut('settings', p);
    updateFolderUI();
  } catch (e) { console.warn('folder save:', e); }
}
function scheduleFolderSave() {
  if (!folderHandle) return;
  clearTimeout(folderTimer);
  folderTimer = setTimeout(saveFolderNow, 2000);
}

/* ================= Настройки ================= */
function updateExportInfo() {
  dbGet('settings', 'prefs').then(p => {
    const el = document.getElementById('last-export-info');
    if (el) el.textContent = p && p.lastExport ? 'Последний экспорт: ' + fmtDate(p.lastExport) : 'Экспорта ещё не было.';
  });
}
function renderSettings(m) {
  m.innerHTML =
    '<h2 class="page-title">Настройки</h2>' +
    '<div class="card"><h3>Резервные копии</h3>' +
    '<p class="muted small">Экспорт сохраняет все записи, изображения, корзину и настройки в один JSON-файл. Импорт восстанавливает их из файла.</p>' +
    '<div class="row">' +
    '<button class="btn primary" id="btn-export">⬇ Экспортировать данные</button>' +
    '<label class="btn ghost" for="import-file">⬆ Импортировать данные</label>' +
    '<input type="file" id="import-file" accept="application/json" hidden>' +
    '</div><div class="muted small" id="last-export-info"></div></div>' +
    '<div class="card"><h3>Папка данных</h3>' +
    '<p class="muted small">Приложение может автоматически сохранять копию всех данных в файл data.json в выбранной папке. Положите папку в облако — и бэкап будет делаться сам.</p>' +
    '<div class="row">' +
    '<button class="btn primary" id="btn-folder-pick">📁 Выбрать папку</button>' +
    '<button class="btn ghost hidden" id="btn-folder-perm">Разрешить доступ</button>' +
    '<button class="btn ghost hidden" id="btn-folder-save">Сохранить сейчас</button>' +
    '<button class="btn danger ghost hidden" id="btn-folder-off">Отключить</button>' +
    '</div><div id="folder-status" class="muted small"></div></div>' +
    '<div class="card danger-zone"><h3>Опасная зона</h3>' +
    '<p class="muted small">Полностью стирает все записи, изображения и настройки в этом браузере. Перед этим сделайте экспорт!</p>' +
    '<button class="btn danger" id="btn-wipe">Стереть все данные</button></div>';

  document.getElementById('btn-export').addEventListener('click', exportData);
  document.getElementById('import-file').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) importData(f);
    e.target.value = '';
  });
  document.getElementById('btn-folder-pick').addEventListener('click', pickFolder);
  document.getElementById('btn-folder-perm').addEventListener('click', requestFolderPerm);
  document.getElementById('btn-folder-save').addEventListener('click', () => { saveFolderNow(); toast('Сохраняю...'); });
  document.getElementById('btn-folder-off').addEventListener('click', disconnectFolder);
  document.getElementById('btn-wipe').addEventListener('click', async () => {
    const ok1 = await confirmBox('Стереть все данные?', 'Будут удалены все записи, персонажи, изображения и настройки в этом браузере. Сначала сделайте экспорт!', 'Продолжить');
    if (!ok1) return;
    const ok2 = await confirmBox('Точно стереть?', 'Это последнее предупреждение. Восстановить данные будет невозможно.', 'Стереть безвозвратно');
    if (!ok2) return;
    for (const s of STORES) await dbClear(s);
    location.reload();
  });
  updateExportInfo();
  updateFolderUI();
}

/* Привязка лайтбокса (одноразовая) */
document.addEventListener('DOMContentLoaded', bindLightbox);
