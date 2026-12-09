// ================== КОНФИГУРАЦИЯ И СОСТОЯНИЕ ==================
const DB_NAME = 'dnd-db';
const DB_VERSION = 2;
const TYPES = ['races','subraces','classes','subclasses','deities','creatures','skills','traits','poisons'];
const TRASH = 'trash';
const SETTINGS = 'settings';

let db = null;
let currentView = 'dashboard';
let currentPage = 1;
let itemsPerPage = 20;
let searchQuery = '';
let activeTags = {};
let folderHandle = null;
let folderName = '';
let saveTimer = null;

const ICONS = {
  dashboard:'🏠', races:'🧝', subraces:'🧝‍♂️', classes:'🧙', subclasses:'🧙‍♂️',
  deities:'🙏', creatures:'🐉', skills:'🎮', traits:'✨', poisons:'☠️',
  trash:'🗑️', settings:'⚙️'
};

const VIEWS = {
  dashboard: { title:'Главная' },
  races:     { title:'Расы',      type:'races' },
  subraces:  { title:'Подрасы',   type:'subraces',   parent:'races' },
  classes:   { title:'Классы',    type:'classes' },
  subclasses:{ title:'Подклассы', type:'subclasses', parent:'classes' },
  deities:   { title:'Божества',  type:'deities' },
  creatures: { title:'Существа',  type:'creatures' },
  skills:    { title:'Навыки',    type:'skills' },
  traits:    { title:'Черты',     type:'traits' },
  poisons:   { title:'Яды',       type:'poisons' },
  trash:     { title:'Корзина',   type:'trash' },
  settings:  { title:'Настройки' }
};

// ================== IndexedDB ==================
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = (e) => {
      const d = e.target.result;
      TYPES.forEach(t => { if (!d.objectStoreNames.contains(t)) d.createObjectStore(t, { keyPath:'id' }); });
      if (!d.objectStoreNames.contains(TRASH)) d.createObjectStore(TRASH, { keyPath:'id' });
      if (!d.objectStoreNames.contains(SETTINGS)) d.createObjectStore(SETTINGS, { keyPath:'key' });
    };
    r.onsuccess = (e) => resolve(e.target.result);
    r.onerror = () => reject(r.error);
  });
}
function idbAll(store) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readonly');
    const rq = t.objectStore(store).getAll();
    rq.onsuccess = e => res(e.target.result);
    rq.onerror = () => rej(rq.error);
  });
}
function idbPut(store, val) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).put(val);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}
function idbDel(store, key) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).delete(key);
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}
function clearStore(store) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite');
    t.objectStore(store).clear();
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

// ================== УТИЛИТЫ ==================
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
function uid() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,8); }
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3000);
}
async function saveSetting(key, val) { await idbPut(SETTINGS, { key: key, value: val }); }
async function getSetting(key) {
  const all = await idbAll(SETTINGS);
  const f = all.find(s => s.key === key);
  return f ? f.value : null;
}
function savePrefs() { saveSetting('prefs', { itemsPerPage: itemsPerPage }); }

// ================== ИНИЦИАЛИЗАЦИЯ ==================
openDB().then(async (d) => {
  db = d;
  const prefs = await getSetting('prefs');
  if (prefs && prefs.itemsPerPage) itemsPerPage = prefs.itemsPerPage;
  folderName = (await getSetting('folderName')) || '';
  renderNav();
  wireGlobalEvents();
  showView('dashboard');
}).catch(err => console.error('Ошибка базы данных:', err));

// ================== НАВИГАЦИЯ ==================
function renderNav() {
  const ul = document.querySelector('.sidebar ul');
  ul.innerHTML = Object.keys(VIEWS).map(k =>
    '<li><a href="#" data-view="' + k + '" class="' + (k === currentView ? 'active' : '') + '">' +
    ICONS[k] + ' ' + esc(VIEWS[k].title) + '</a></li>'
  ).join('');
}

async function showView(key) {
  currentView = key;
  currentPage = 1;
  searchQuery = '';
  renderNav();
  const main = document.getElementById('main-content');
  if (key === 'dashboard') {
    main.innerHTML = '<div class="card"><h2>Добро пожаловать!</h2>' +
      '<p>Выберите раздел в меню слева. Данные хранятся в этом браузере — настройте «Папку данных» в настройках для автосохранения в файл.</p>' +
      '<div id="dash-stats" class="grid-3" style="margin-top:1rem"></div></div>';
    renderDashboard();
  } else if (key === 'trash') {
    main.innerHTML = '<div class="card"><h2>Корзина</h2><div id="trash-list"></div>' +
      '<div class="row"><button class="btn btn-danger" id="trash-clear">Очистить корзину</button></div></div>';
    document.getElementById('trash-clear').addEventListener('click', clearTrash);
    renderTrash();
  } else if (key === 'settings') {
    renderSettings();
  } else {
    renderDir(key);
  }
}

// ================== ГЛАВНАЯ ==================
async function renderDashboard() {
  const el = document.getElementById('dash-stats');
  if (!el) return;
  let html = '';
  for (const t of TYPES) {
    const arr = await idbAll(t);
    html += '<div class="card stat"><b>' + esc(VIEWS[t].title) + '</b><div class="muted">записей: ' + arr.length + '</div></div>';
  }
  el.innerHTML = html;
}

// ================== СПРАВОЧНИК ==================
function renderDir(key) {
  const v = VIEWS[key];
  const main = document.getElementById('main-content');
  main.innerHTML =
    '<div class="dir-head"><h2>' + esc(v.title) + '</h2>' +
    '<button class="btn" id="add-btn">+ Добавить запись</button></div>' +
    '<div class="card"><input type="text" id="dir-search" class="input" placeholder="Поиск в разделе...">' +
    '<div id="tags-line" class="tags-line"></div></div>' +
    '<div class="grid-3" id="list-container"></div>' +
    '<div class="pager" id="pager"></div>';
  document.getElementById('add-btn').addEventListener('click', () => openForm(key, null));
  document.getElementById('dir-search').addEventListener('input', (e) => {
    searchQuery = e.target.value; currentPage = 1; renderList(key);
  });
  renderList(key);
}

async function renderList(key) {
  const v = VIEWS[key];
  const items = await idbAll(v.type);
  let parentMap = {};
  if (v.parent) (await idbAll(v.parent)).forEach(x => { parentMap[x.id] = x.name; });

  const q = searchQuery.trim().toLowerCase();
  const tagsForView = activeTags[key] || [];
  const filtered = items.filter(it => {
    if (q && !((it.name || '').toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q))) return false;
    if (tagsForView.length && !(it.tags || []).some(t => tagsForView.includes(t))) return false;
    return true;
  }).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ru'));

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
  if (currentPage > totalPages) currentPage = totalPages;
  const slice = filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  // строка тегов
  const tagSet = new Set();
  items.forEach(it => (it.tags || []).forEach(t => tagSet.add(t)));
  const tagsLine = document.getElementById('tags-line');
  tagsLine.innerHTML = tagSet.size
    ? Array.from(tagSet).sort().map(t => {
        const on = tagsForView.includes(t);
        return '<span class="tag-chip' + (on ? ' active' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</span>';
      }).join('')
    : '<span class="muted small">Теги появятся, когда добавите их записям</span>';
  tagsLine.querySelectorAll('.tag-chip[data-tag]').forEach(ch => ch.addEventListener('click', () => {
    const t = ch.dataset.tag;
    const arr = activeTags[key] || [];
    const i = arr.indexOf(t);
    if (i >= 0) arr.splice(i, 1); else arr.push(t);
    activeTags[key] = arr;
    currentPage = 1;
    renderList(key);
  }));

  // карточки
  const container = document.getElementById('list-container');
  container.innerHTML = slice.length ? slice.map(it => {
    const parent = parentMap[it.parentId]
      ? '<div class="muted small">наследует: ' + esc(parentMap[it.parentId]) + '</div>' : '';
    const tags = (it.tags || []).length
      ? '<div class="chips">' + it.tags.map(t => '<span class="tag-chip sm">' + esc(t) + '</span>').join('') + '</div>' : '';
    const desc = it.description ? esc(String(it.description).replace(/<[^>]*>/g, ' ').slice(0, 120)) : '';
    return '<div class="card entry"><h3>' + esc(it.name || 'Без имени') + '</h3>' + parent + tags +
      '<p>' + desc + '</p>' +
      '<div class="row"><button class="btn btn-sm" data-act="edit" data-id="' + it.id + '">✏️ Изменить</button>' +
      '<button class="btn btn-sm btn-danger" data-act="del" data-id="' + it.id + '">🗑 Удалить</button></div></div>';
  }).join('')
  : '<div class="card empty">' + (items.length ? 'Ничего не найдено по фильтрам.' : 'Пока пусто. Нажмите «Добавить запись», чтобы создать первую.') + '</div>';

  // пагинация
  const pager = document.getElementById('pager');
  pager.innerHTML = totalPages > 1
    ? '<button class="btn btn-sm" id="prev-page"' + (currentPage === 1 ? ' disabled' : '') + '>←</button>' +
      '<span>Страница ' + currentPage + ' из ' + totalPages + '</span>' +
      '<button class="btn btn-sm" id="next-page"' + (currentPage === totalPages ? ' disabled' : '') + '>→</button>' +
      '<select id="per-page-select" class="input" style="width:auto">' +
      '<option value="10">10 на странице</option><option value="20">20 на странице</option><option value="50">50 на странице</option></select>'
    : '';
  const sel = document.getElementById('per-page-select');
  if (sel) {
    sel.value = String(itemsPerPage);
    sel.addEventListener('change', (e) => { itemsPerPage = +e.target.value; currentPage = 1; savePrefs(); renderList(key); });
  }
  const prev = document.getElementById('prev-page');
  if (prev) prev.addEventListener('click', () => { if (currentPage > 1) { currentPage--; renderList(key); } });
  const next = document.getElementById('next-page');
  if (next) next.addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; renderList(key); } });

  // кнопки карточек
  container.querySelectorAll('[data-act="edit"]').forEach(b => b.addEventListener('click', () => {
    const it = filtered.find(x => x.id === b.dataset.id);
    if (it) openForm(key, it);
  }));
  container.querySelectorAll('[data-act="del"]').forEach(b => b.addEventListener('click', () => {
    const it = filtered.find(x => x.id === b.dataset.id);
    if (it) moveToTrash(key, it);
  }));
}

// ================== ФОРМА ЗАПИСИ ==================
async function openForm(key, item) {
  const v = VIEWS[key];
  const isEdit = !!item;
  const data = item || { id: uid(), name: '', description: '', tags: [], parentId: '' };
  let parentOptions = '';
  if (v.parent) {
    const parents = await idbAll(v.parent);
    parentOptions = '<label>Родитель (' + esc(VIEWS[v.parent].title.toLowerCase()) + ')</label>' +
      '<select id="form-parent" class="input"><option value="">— не выбран —</option>' +
      parents.map(p => '<option value="' + p.id + '"' + (p.id === data.parentId ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') +
      '</select>';
  }
  showModal((isEdit ? 'Редактирование: ' : 'Новая запись: ') + v.title,
    '<label>Название *</label><input id="form-name" class="input" value="' + esc(data.name) + '">' +
    '<label>Описание</label><textarea id="form-desc" class="input" rows="6">' + esc(data.description) + '</textarea>' +
    '<label>Теги (через запятую)</label><input id="form-tags" class="input" value="' + esc((data.tags || []).join(', ')) + '">' +
    parentOptions +
    '<div class="row right"><button class="btn btn-ghost" id="form-cancel">Отмена</button>' +
    '<button class="btn" id="form-save">Сохранить</button></div>');
  document.getElementById('form-cancel').addEventListener('click', closeModal);
  document.getElementById('form-save').addEventListener('click', async () => {
    const name = document.getElementById('form-name').value.trim();
    if (!name) { toast('Введите название'); return; }
    data.name = name;
    data.description = document.getElementById('form-desc').value;
    data.tags = document.getElementById('form-tags').value.split(',').map(s => s.trim()).filter(Boolean);
    const pSel = document.getElementById('form-parent');
    if (pSel) data.parentId = pSel.value;
    await idbPut(v.type, data);
    closeModal();
    toast(isEdit ? 'Запись обновлена' : 'Запись создана');
    renderList(key);
    scheduleAutoSave();
  });
}

// ================== МОДАЛЬНОЕ ОКНО ==================
function showModal(title, html) {
  const overlay = document.getElementById('modal-overlay');
  const content = document.getElementById('modal-content');
  content.innerHTML = '<button class="modal-close" id="modal-x">×</button><h2>' + esc(title) + '</h2><div>' + html + '</div>';
  overlay.classList.add('active');
  content.classList.add('active');
  document.getElementById('modal-x').addEventListener('click', closeModal);
}
function closeModal() {
  document.getElementById('modal-overlay').classList.remove('active');
  const content = document.getElementById('modal-content');
  content.classList.remove('active');
  content.innerHTML = '';
}

// ================== КОРЗИНА ==================
async function moveToTrash(key, item) {
  if (!confirm('Удалить «' + (item.name || '') + '»? Запись попадёт в корзину.')) return;
  await idbPut(TRASH, { id: item.id, type: VIEWS[key].type, item: item, deletedAt: Date.now() });
  await idbDel(VIEWS[key].type, item.id);
  toast('Перемещено в корзину');
  renderList(key);
  scheduleAutoSave();
}
async function renderTrash() {
  const list = await idbAll(TRASH);
  const el = document.getElementById('trash-list');
  el.innerHTML = list.length ? list.map(t =>
    '<div class="card entry"><h3>' + esc(t.item.name || 'Без имени') + '</h3>' +
    '<div class="muted small">удалено: ' + new Date(t.deletedAt).toLocaleDateString('ru') + '</div>' +
    '<div class="row"><button class="btn btn-sm" data-act="restore" data-id="' + t.id + '">Восстановить</button>' +
    '<button class="btn btn-sm btn-danger" data-act="purge" data-id="' + t.id + '">Удалить навсегда</button></div></div>'
  ).join('') : '<div class="card empty">Корзина пуста.</div>';
  el.querySelectorAll('[data-act="restore"]').forEach(b => b.addEventListener('click', async () => {
    const rec = list.find(x => x.id === b.dataset.id);
    await idbPut(rec.type, rec.item);
    await idbDel(TRASH, rec.id);
    toast('Восстановлено');
    renderTrash();
    scheduleAutoSave();
  }));
  el.querySelectorAll('[data-act="purge"]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Удалить навсегда? Действие необратимо.')) return;
    await idbDel(TRASH, b.dataset.id);
    renderTrash();
    scheduleAutoSave();
  }));
}
async function clearTrash() {
  if (!confirm('Очистить корзину полностью?')) return;
  const list = await idbAll(TRASH);
  for (const rec of list) await idbDel(TRASH, rec.id);
  toast('Корзина очищена');
  renderTrash();
  scheduleAutoSave();
}

// ================== ГЛОБАЛЬНЫЙ ПОИСК ==================
async function doGlobalSearch() {
  const q = document.getElementById('global-search-input').value.trim().toLowerCase();
  const box = document.getElementById('global-search-results');
  if (q.length < 2) { box.innerHTML = ''; return; }
  const results = [];
  for (const t of TYPES) {
    const arr = await idbAll(t);
    arr.forEach(it => {
      if (((it.name || '').toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q)) && results.length < 30)
        results.push({ type: t, item: it });
    });
  }
  box.innerHTML = results.length ? results.map(r => {
    const key = Object.keys(VIEWS).find(k => VIEWS[k].type === r.type);
    return '<div class="search-result" data-view="' + key + '"><b>' + esc(r.item.name) + '</b> <span class="muted small">— ' + esc(VIEWS[key].title) + '</span></div>';
  }).join('') : '<div class="muted">Ничего не найдено</div>';
  box.querySelectorAll('.search-result').forEach(el => el.addEventListener('click', () => {
    document.getElementById('global-search-box').classList.add('hidden');
    showView(el.dataset.view);
  }));
}

// ================== НАСТРОЙКИ ==================
function renderSettings() {
  const main = document.getElementById('main-content');
  const fsSupported = 'showDirectoryPicker' in window;
  const fsStatus = folderHandle ? ('Папка: ' + esc(folderName) + ' — автосохранение активно')
    : (folderName ? 'Требуется разрешение — нажмите «Выбрать папку» заново' : 'Папка не выбрана');
  main.innerHTML =
    '<div class="card"><h2>Настройки</h2>' +
    '<label>Записей на странице</label>' +
    '<select id="pref-perpage" class="input" style="width:auto">' +
    '<option value="10">10</option><option value="20">20</option><option value="50">50</option></select></div>' +
    '<div class="card"><h2>Резервные копии</h2>' +
    '<p class="muted">Экспорт сохраняет все записи и корзину в JSON-файл. Регулярно копируйте его в облако.</p>' +
    '<div class="row"><button class="btn" id="export-btn">Экспортировать данные</button>' +
    '<label class="btn btn-ghost" for="import-file">Импортировать данные</label>' +
    '<input type="file" id="import-file" accept=".json,application/json" class="hidden-input"></div></div>' +
    '<div class="card"><h2>Папка данных</h2>' +
    '<p class="muted">Приложение будет автоматически сохранять файл data.json в выбранную папку. Положите её в облачное хранилище — получится бэкап без сервера.</p>' +
    '<div class="row"><button class="btn" id="fs-btn"' + (fsSupported ? '' : ' disabled') + '>' +
    (fsSupported ? 'Выбрать папку' : 'Недоступно в этом браузере') + '</button>' +
    (folderHandle ? '<button class="btn btn-ghost" id="fs-save-now">Сохранить сейчас</button>' +
    '<button class="btn btn-danger" id="fs-off">Отключить папку</button>' : '') + '</div>' +
    '<p class="muted" id="fs-status">' + fsStatus + '</p>' +
    '<p class="muted" id="fs-last-save"></p></div>' +
    '<div class="card"><h2>Опасная зона</h2>' +
    '<button class="btn btn-danger" id="wipe-btn">Стереть все данные</button></div>';

  const perSel = document.getElementById('pref-perpage');
  perSel.value = String(itemsPerPage);
  perSel.addEventListener('change', (e) => { itemsPerPage = +e.target.value; savePrefs(); toast('Сохранено'); });

  document.getElementById('export-btn').addEventListener('click', exportData);
  document.getElementById('import-file').addEventListener('change', (e) => {
    if (e.target.files[0]) importData(e.target.files[0]);
    e.target.value = '';
  });
  document.getElementById('fs-btn').addEventListener('click', selectFolder);
  const saveNow = document.getElementById('fs-save-now');
  if (saveNow) saveNow.addEventListener('click', triggerAutoSave);
  const fsOff = document.getElementById('fs-off');
  if (fsOff) fsOff.addEventListener('click', async () => {
    if (!confirm('Отключить папку данных? Данные в браузере не пострадают.')) return;
    folderHandle = null;
    await saveSetting('folderName', '');
    folderName = '';
    renderSettings();
    toast('Папка отключена');
  });
  document.getElementById('wipe-btn').addEventListener('click', wipeAll);
}

async function exportData() {
  const data = { exportedAt: new Date().toISOString(), entries: {}, trash: await idbAll(TRASH) };
  for (const t of TYPES) data.entries[t] = await idbAll(t);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dnd-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
  await saveSetting('lastExport', Date.now());
  toast('Данные экспортированы');
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      if (!confirm('Импорт перезапишет текущие данные. Продолжить?')) return;
      for (const s of TYPES.concat([TRASH])) await clearStore(s);
      for (const t of TYPES) { const arr = (data.entries && data.entries[t]) || []; for (const it of arr) await idbPut(t, it); }
      for (const tr of (data.trash || [])) await idbPut(TRASH, tr);
      toast('Данные импортированы');
      showView('dashboard');
      scheduleAutoSave();
    } catch (e) { toast('Файл повреждён или не подходит'); }
  };
  reader.readAsText(file);
}

async function wipeAll() {
  if (!confirm('Стереть ВСЕ данные без возможности восстановления?')) return;
  if (!confirm('Точно? Это действие необратимо.')) return;
  for (const s of TYPES.concat([TRASH])) await clearStore(s);
  toast('Данные стёрты');
  location.reload();
}

// ================== ПАПКА ДАННЫХ ==================
async function selectFolder() {
  if (!('showDirectoryPicker' in window)) { toast('Ваш браузер не поддерживает выбор папки — используйте Chrome или Edge'); return; }
  try {
    folderHandle = await window.showDirectoryPicker();
    folderName = folderHandle.name;
    await saveSetting('folderName', folderName);
    toast('Папка подключена: ' + folderName);
    renderSettings();
    triggerAutoSave();
  } catch (e) {
    if (e && e.name !== 'AbortError') toast('Не удалось получить доступ к папке');
  }
}
function scheduleAutoSave() {
  if (!folderHandle) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(triggerAutoSave, 2000);
}
async function triggerAutoSave() {
  if (!folderHandle) return;
  try {
    const perm = folderHandle.queryPermission ? await folderHandle.queryPermission({ mode: 'readwrite' }) : 'granted';
    if (perm !== 'granted') {
      const el = document.getElementById('fs-status');
      if (el) el.textContent = 'Требуется разрешение — нажмите «Выбрать папку» заново';
      return;
    }
    const data = { savedAt: new Date().toISOString(), entries: {}, trash: await idbAll(TRASH) };
    for (const t of TYPES) data.entries[t] = await idbAll(t);
    const fh = await folderHandle.getFileHandle('data.json', { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(data, null, 2));
    await w.close();
    const el = document.getElementById('fs-last-save');
    if (el) el.textContent = 'Последнее сохранение: ' + new Date().toLocaleTimeString('ru');
  } catch (e) { console.warn('Автосохранение:', e); }
}

// ================== ОБЩИЕ ОБРАБОТЧИКИ ==================
function wireGlobalEvents() {
  document.getElementById('burger').addEventListener('click', () =>
    document.querySelector('.sidebar').classList.toggle('active'));
  document.getElementById('settings-btn').addEventListener('click', () => showView('settings'));
  document.getElementById('global-search-btn').addEventListener('click', () =>
    document.getElementById('global-search-box').classList.toggle('hidden'));
  document.getElementById('global-search-close').addEventListener('click', () =>
    document.getElementById('global-search-box').classList.add('hidden'));
  document.getElementById('global-search-input').addEventListener('input', doGlobalSearch);
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-view]');
    if (a) { e.preventDefault(); showView(a.dataset.view); }
  });
}

// ================== SERVICE WORKER ==================
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => console.log('Service worker зарегистрирован'))
    .catch(err => console.log('SW registration failed:', err));
}
