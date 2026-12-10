
'use strict';

// ==================== БАЗА ДАННЫХ ====================
const DB_NAME = 'dnd-reference-db';
const DB_VERSION = 1;
const STORE_DATA = 'data';
const STORE_IMAGES = 'images';
const STORE_TRASH = 'trash';
const STORE_SETTINGS = 'settings';
const STORE_INITIATIVE = 'initiative';
let db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const d = e.target.result;
      [STORE_DATA, STORE_IMAGES, STORE_TRASH, STORE_SETTINGS, STORE_INITIATIVE].forEach((s) => {
        if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
      });
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}
function st(name, mode) { return db.transaction(name, mode || 'readonly').objectStore(name); }
const dbGet = (s, k) => new Promise((res, rej) => { const r = st(s).get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbGetAll = (s) => new Promise((res, rej) => { const r = st(s).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); });
const dbPut = (s, v) => new Promise((res, rej) => { const r = st(s, 'readwrite').put(v); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
const dbDelete = (s, k) => new Promise((res, rej) => { const r = st(s, 'readwrite').delete(k); r.onsuccess = () => res(); r.onerror = () => rej(r.error); });

// ==================== УТИЛИТЫ ====================
const uid = () => 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function parseTags(str) { return String(str || '').split(',').map((t) => t.trim()).filter(Boolean); }
function fmtMod(v) { const m = Math.floor((Number(v || 10) - 10) / 2); return (m >= 0 ? '+' : '') + m; }

let toastTimer = null;
function toast(msg) {
  const box = document.getElementById('toast');
  box.textContent = msg;
  box.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove('show'), 3000);
}

let _confirmResolve = null;
function openModal(html) {
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-overlay').classList.remove('hidden');
}
function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  if (_confirmResolve) { _confirmResolve(false); _confirmResolve = null; }
}
window.confirmResolve = (v) => {
  const r = _confirmResolve; _confirmResolve = null;
  document.getElementById('modal-overlay').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  if (r) r(v);
};
function confirmBox(text, btnLabel) {
  return new Promise((res) => {
    _confirmResolve = res;
    openModal(`<p class="confirm-text">${esc(text)}</p>
      <div class="modal-actions">
        <button class="btn btn-danger" id="confirm-yes">${esc(btnLabel || 'Удалить')}</button>
        <button class="btn btn-ghost" id="confirm-no">Отмена</button>
      </div>`);
    document.getElementById('confirm-yes').onclick = () => window.confirmResolve(true);
    document.getElementById('confirm-no').onclick = () => window.confirmResolve(false);
  });
}

// ==================== ЗАПИСИ ====================
async function getData(type) {
  const all = await dbGetAll(STORE_DATA);
  return all.filter((r) => r.type === type).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
}
const getRecord = (id) => dbGet(STORE_DATA, id);
async function saveRecord(rec) { await dbPut(STORE_DATA, rec); scheduleAutoSave(); }
async function moveToTrash(id) {
  const rec = await dbGet(STORE_DATA, id);
  if (!rec) return;
  await dbPut(STORE_TRASH, Object.assign({}, rec, { deletedAt: Date.now() }));
  await dbDelete(STORE_DATA, id);
  scheduleAutoSave();
}
async function restoreFromTrash(id) {
  const rec = await dbGet(STORE_TRASH, id);
  if (!rec) return;
  const copy = Object.assign({}, rec); delete copy.deletedAt;
  await dbPut(STORE_DATA, copy);
  await dbDelete(STORE_TRASH, id);
  scheduleAutoSave();
}
async function purgeTrashItem(id) {
  const imgs = await dbGetAll(STORE_IMAGES);
  for (const im of imgs) { if (im.refId === id) await dbDelete(STORE_IMAGES, im.id); }
  await dbDelete(STORE_TRASH, id);
  scheduleAutoSave();
}
async function emptyTrash() {
  const all = await dbGetAll(STORE_TRASH);
  for (const r of all) await purgeTrashItem(r.id);
}

// ==================== ИЗОБРАЖЕНИЯ ====================
async function imagesFor(refId) {
  const all = await dbGetAll(STORE_IMAGES);
  return all.filter((i) => i.refId === refId).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
}
function readAsDataURL(file) {
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
}
async function saveImage(refId, file) {
  const data = await readAsDataURL(file);
  await dbPut(STORE_IMAGES, { id: uid(), refId, name: file.name, data, addedAt: Date.now() });
  scheduleAutoSave();
}
async function deleteImage(imgId) { await dbDelete(STORE_IMAGES, imgId); scheduleAutoSave(); }

// ==================== НАСТРОЙКИ ====================
const getSetting = (k, d) => dbGet(STORE_SETTINGS, k).then((r) => (r ? r.value : (d === undefined ? null : d)));
async function setSetting(k, v) { await dbPut(STORE_SETTINGS, { key: k, value: v }); scheduleAutoSave(); }

// pending-изображения формы (новые, ещё не сохранённые)
let pendingImages = [];
function resetPendingImages() { pendingImages = []; }

// ==================== ПАПКА ДАННЫХ ====================
let folderHandle = null;
async function verifyPermission(handle, request) {
  const opts = { mode: 'readwrite' };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  if (request && (await handle.requestPermission(opts)) === 'granted') return true;
  return false;
}
async function initFolder() {
  const name = await getSetting('folderName', null);
  if (!name) return;
  const status = document.getElementById('fs-status');
  if (status) status.textContent = 'Папка «' + name + '» — требуется разрешение';
}
window.pickFolder = async () => {
  if (!window.showDirectoryPicker) { toast('Ваш браузер не поддерживает выбор папки'); return; }
  try {
    folderHandle = await window.showDirectoryPicker();
    await setSetting('folderName', folderHandle.name);
    await verifyPermission(folderHandle, true);
    renderView();
    await writeDataFile();
    toast('Папка данных подключена');
  } catch (e) { /* отмена пользователем */ }
};
window.reconnectFolder = async () => {
  if (!folderHandle) return;
  const ok = await verifyPermission(folderHandle, true);
  if (ok) { renderView(); await writeDataFile(); }
};
window.disableFolder = async () => {
  const ok = await confirmBox('Отключить папку данных? Данные в браузере останутся на месте.', 'Отключить');
  if (!ok) return;
  folderHandle = null;
  await setSetting('folderName', null);
  renderView();
  toast('Папка данных отключена');
};
window.saveNow = async () => { await writeDataFile(); };

async function buildExport() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    data: await dbGetAll(STORE_DATA),
    images: await dbGetAll(STORE_IMAGES),
    trash: await dbGetAll(STORE_TRASH),
    settings: await dbGetAll(STORE_SETTINGS),
    initiative: await dbGetAll(STORE_INITIATIVE)
  };
}
let autoSaveTimer = null;
function scheduleAutoSave() {
  if (autoSaveTimer) clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => { autoSaveTimer = null; writeDataFile(); }, 2000);
}
async function writeDataFile() {
  if (!folderHandle) return;
  try {
    if (!(await verifyPermission(folderHandle, false))) { updateFolderStatus('permission'); return; }
    const payload = await buildExport();
    const fh = await folderHandle.getFileHandle('data.json', { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(payload, null, 2));
    await w.close();
    updateFolderStatus('saved');
  } catch (e) { console.error('save error', e); }
}
function updateFolderStatus(kind) {
  const el = document.getElementById('fs-last-save');
  if (!el) return;
  if (kind === 'saved') el.textContent = 'Последнее сохранение: ' + new Date().toLocaleTimeString();
  else if (kind === 'permission') el.textContent = 'Требуется разрешение на папку';
}
window.exportData = async () => {
  const payload = await buildExport();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dnd-reference-export.json';
  a.click();
  URL.revokeObjectURL(a.href);
};
window.importFile = async (input) => {
  const file = input.files && input.files[0];
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    if (!payload || !Array.isArray(payload.data)) throw new Error('bad file');
    const ok = await confirmBox('Импорт заменит все текущие данные. Продолжить?', 'Заменить');
    if (!ok) { input.value = ''; return; }
    for (const s of [STORE_DATA, STORE_IMAGES, STORE_TRASH, STORE_SETTINGS, STORE_INITIATIVE]) {
      const all = await dbGetAll(s);
      for (const r of all) await dbDelete(s, r.id);
    }
    for (const r of payload.data) await dbPut(STORE_DATA, r);
    for (const r of payload.images || []) await dbPut(STORE_IMAGES, r);
    for (const r of payload.trash || []) await dbPut(STORE_TRASH, r);
    for (const r of payload.settings || []) await dbPut(STORE_SETTINGS, r);
    for (const r of payload.initiative || []) await dbPut(STORE_INITIATIVE, r);
    folderHandle = null;
    await initFolder();
    renderView();
    toast('Импорт завершён');
  } catch (e) {
    toast('Не удалось прочитать файл: ' + e.message);
  }
  input.value = '';
};
window.wipeAll = async () => {
  const ok = await confirmBox('Стереть ВСЕ данные безвозвратно? Сначала сделайте экспорт или подключите папку данных.', 'Стереть всё');
  if (!ok) return;
  for (const s of [STORE_DATA, STORE_IMAGES, STORE_TRASH, STORE_SETTINGS, STORE_INITIATIVE]) {
    const all = await dbGetAll(s);
    for (const r of all) await dbDelete(s, r.id);
  }
  folderHandle = null;
  renderView();
  toast('Данные стёрты');
};
