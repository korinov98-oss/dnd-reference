"use strict";
/* ===== Константы и состояние ===== */
const DB_NAME = "dnd-db", DB_VERSION = 1;
const S_DATA = "data", S_TRASH = "trash", S_SETTINGS = "settings";
let db = null;
let CACHE = {};
let currentView = "dashboard";
let currentRef = "races";
let charFilter = "all";
let refSearch = "";
let refTags = [];
let refPage = 1;
let charPage = 1;
let perPage = parseInt(localStorage.getItem("perPage") || "20", 10);
if (![10, 20, 50].includes(perPage)) perPage = 20;

const KINDS = {
  races:      { title: "Расы",      images: true },
  subraces:   { title: "Подрасы",   parent: "races" },
  classes:    { title: "Классы" },
  subclasses: { title: "Подклассы", parent: "classes" },
  deities:    { title: "Божества",  images: true },
  creatures:  { title: "Существа",  images: true },
  maps:       { title: "Карты",     images: true, location: true },
  skills:     { title: "Навыки" },
  traits:     { title: "Черты" },
  poisons:    { title: "Яды" }
};
const LINK_TYPES = Object.assign({}, KINDS, { characters: { title: "Персонажи" } });
const ABILS = [
  ["str", "Сила", "СИЛ"],
  ["dex", "Ловкость", "ЛОВ"],
  ["con", "Телосложение", "ТЕЛ"],
  ["int", "Интеллект", "ИНТ"],
  ["wis", "Мудрость", "МДР"],
  ["cha", "Характер", "ХАР"],
  ["per", "Внимание", "ВНИ"]
];
let initState = { participants: [], current: -1, round: 1 };
let folderHandle = null;
let saveTimer = null;
let lbArr = [], lbIdx = 0, lbName = "";

/* ===== Утилиты ===== */
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function modFor(v) {
  const n = parseInt(v, 10);
  if (isNaN(n)) return null;
  return Math.floor((n - 10) / 2);
}
function fmtMod(m) { return m === null ? "—" : (m >= 0 ? "+" + m : String(m)); }
function modCls(m) { return m === null ? "" : (m > 0 ? "mod-pos" : (m < 0 ? "mod-neg" : "")); }
function byName(a, b) { return String(a.name || "").localeCompare(String(b.name || ""), "ru"); }
function mdToHtml(src) {
  const lines = esc(src).split("\n");
  let out = "", inList = false, inPara = false;
  const inline = (t) => t
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<i>$2</i>");
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (/^###\s+/.test(line)) { if (inList) { out += "</ul>"; inList = false; } if (inPara) { out += "</p>"; inPara = false; } out += "<h4>" + inline(line.replace(/^###\s+/, "")) + "</h4>"; }
    else if (/^##\s+/.test(line)) { if (inList) { out += "</ul>"; inList = false; } if (inPara) { out += "</p>"; inPara = false; } out += "<h3>" + inline(line.replace(/^##\s+/, "")) + "</h3>"; }
    else if (/^#\s+/.test(line)) { if (inList) { out += "</ul>"; inList = false; } if (inPara) { out += "</p>"; inPara = false; } out += "<h3>" + inline(line.replace(/^#\s+/, "")) + "</h3>"; }
    else if (/^-\s+/.test(line)) { if (!inList) { out += "<ul>"; inList = true; } out += "<li>" + inline(line.replace(/^-\s+/, "")) + "</li>"; }
    else if (line === "") { if (inList) { out += "</ul>"; inList = false; } if (inPara) { out += "</p>"; inPara = false; } }
    else { if (inList) { out += "</ul>"; inList = false; } if (!inPara) { out += "<p>"; inPara = true; } out += inline(line) + "<br>"; }
  }
  if (inList) out += "</ul>";
  if (inPara) out += "</p>";
  return out;
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.style.animation = "toast-in 0.2s ease";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

/* ===== База данных ===== */
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = (e) => {
      const d = e.target.result;
      for (const s of [S_DATA, S_TRASH, S_SETTINGS]) {
        if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: s === S_SETTINGS ? "key" : "id" });
      }
    };
    r.onsuccess = (e) => res(e.target.result);
    r.onerror = () => rej(r.error);
  });
}
function dbAll(store) {
  return new Promise((res, rej) => {
    const r = db.transaction(store, "readonly").objectStore(store).getAll();
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}
function dbGet(store, key) {
  return new Promise((res, rej) => {
    const r = db.transaction(store, "readonly").objectStore(store).get(key);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function dbPut(store, val) {
  return new Promise((res, rej) => {
    const r = db.transaction(store, "readwrite").objectStore(store).put(val);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}
function dbDel(store, key) {
  return new Promise((res, rej) => {
    const r = db.transaction(store, "readwrite").objectStore(store).delete(key);
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}
function dbClear(store) {
  return new Promise((res, rej) => {
    const r = db.transaction(store, "readwrite").objectStore(store).clear();
    r.onsuccess = () => res();
    r.onerror = () => rej(r.error);
  });
}
async function getSetting(key) { const v = await dbGet(S_SETTINGS, key); return v ? v.value : undefined; }
async function setSetting(key, value) { await dbPut(S_SETTINGS, { key: key, value: value }); }

/* ===== Мутации и автосохранение ===== */
async function putItem(it) { CACHE[it.id] = it; await dbPut(S_DATA, it); markDirty(); }
async function softDelete(it) {
  await dbDel(S_DATA, it.id);
  delete CACHE[it.id];
  const t = Object.assign({}, it, { deletedAt: Date.now() });
  await dbPut(S_TRASH, t);
  markDirty();
  toast("Перемещено в корзину");
  render();
}
async function restoreTrash(id) {
  const t = await dbGet(S_TRASH, id);
  if (!t) return;
  await dbDel(S_TRASH, id);
  const copy = Object.assign({}, t);
  delete copy.deletedAt;
  await dbPut(S_DATA, copy);
  CACHE[copy.id] = copy;
  markDirty();
  toast("Восстановлено");
  render();
}
async function purgeTrash(id) {
  const t = await dbGet(S_TRASH, id);
  if (!t) return;
  await dbDel(S_TRASH, id);
  await cleanupLinks(t.kind, t.id);
  markDirty();
  toast("Удалено навсегда");
  render();
}
async function cleanupLinks(kind, id) {
  const all = await dbAll(S_DATA);
  let changed = false;
  for (const it of all) {
    if (it.links && it.links.some(l => l.t === kind && l.id === id)) {
      it.links = it.links.filter(l => !(l.t === kind && l.id === id));
      await dbPut(S_DATA, it);
      CACHE[it.id] = it;
      changed = true;
    }
  }
  if (changed) markDirty();
}
function markDirty() {
  if (!folderHandle) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autosaveFolder, 1500);
}

/* ===== Навигация ===== */
function navTo(view) {
  currentView = view;
  refPage = 1; charPage = 1;
  document.querySelectorAll(".sidebar a").forEach(a => a.classList.toggle("active", a.dataset.view === view));
  closeSidebar();
  render();
}
function toggleSidebar() { document.getElementById("sidebar").classList.toggle("open"); }
function closeSidebar() { document.getElementById("sidebar").classList.remove("open"); }
function render() {
  if (currentView === "dashboard") renderDashboard();
  else if (currentView === "refs") renderRefsShell();
  else if (currentView === "characters") renderCharsShell();
  else if (currentView === "initiative") renderInitiative();
  else if (currentView === "trash") renderTrash();
  else if (currentView === "settings") renderSettings();
}

/* ===== Главная ===== */
async function renderDashboard() {
  const all = await dbAll(S_DATA);
  const chars = all.filter(i => i.kind === "characters");
  const cards = Object.keys(KINDS).map(k =>
    '<div class="dash-card" onclick="openRef(\'' + k + '\')"><div class="dash-num">' + all.filter(i => i.kind === k).length + '</div><div class="dash-name">' + esc(KINDS[k].title) + '</div></div>'
  ).join("");
  document.getElementById("main-content").innerHTML =
    '<div class="view-head"><h2>Главная</h2></div>' +
    '<div class="card"><h3>Справочники</h3><div class="dash-grid">' + cards + '</div></div>' +
    '<div class="card"><h3>Персонажи</h3><div class="dash-grid">' +
      '<div class="dash-card" onclick="navTo(\'characters\')"><div class="dash-num">' + chars.length + '</div><div class="dash-name">Всего персонажей</div></div>' +
      '<div class="dash-card" onclick="navTo(\'characters\')"><div class="dash-num">' + chars.filter(c => c.ctype === "player").length + '</div><div class="dash-name">Игровые</div></div>' +
      '<div class="dash-card" onclick="navTo(\'characters\')"><div class="dash-num">' + chars.filter(c => c.ctype === "npc").length + '</div><div class="dash-name">Неигровые</div></div>' +
    '</div></div>' +
    '<div class="card"><h3>Бой</h3><p>' + (initState.participants.length ? 'Активный бой: ' + initState.participants.length + ' участников, раунд ' + initState.round + '. <a href="#" onclick="navTo(\'initiative\'); return false;">Открыть инициативу</a>' : 'Сейчас боя нет. <a href="#" onclick="navTo(\'initiative\'); return false;">Начать бой</a>') + '</p></div>';
}
function openRef(k) { currentRef = k; refPage = 1; navTo("refs"); }

/* ===== Справочники ===== */
async function renderRefsShell() {
  const tabs = Object.keys(KINDS).map(k =>
    '<button class="subtab' + (k === currentRef ? " active" : "") + '" onclick="switchRef(\'' + k + '\')">' + esc(KINDS[k].title) + '</button>'
  ).join("");
  document.getElementById("main-content").innerHTML =
    '<div class="view-head"><h2>Справочники</h2></div>' +
    '<div class="subtabs">' + tabs + '</div>' +
    '<div class="card">' +
      '<div class="list-controls">' +
        '<input id="ref-search" type="text" placeholder="Поиск в разделе..." value="' + esc(refSearch) + '" oninput="onRefSearch(this.value)">' +
        '<button class="btn" onclick="openForm(\'' + currentRef + '\')">+ Добавить</button>' +
      '</div>' +
      '<div id="ref-tags" class="tags-row"></div>' +
      '<div id="ref-list" class="grid"></div>' +
      '<div id="ref-pag" class="pagination"></div>' +
    '</div>';
  await updateRefList();
}
function switchRef(k) { currentRef = k; refPage = 1; refSearch = ""; refTags = []; renderRefsShell(); }
function onRefSearch(v) { refSearch = v; refPage = 1; updateRefList(); }
async function updateRefList() {
  const all = (await dbAll(S_DATA)).filter(i => i.kind === currentRef).sort(byName);
  refreshCache(all);
  let list = all;
  const q = refSearch.trim().toLowerCase();
  if (q) list = list.filter(i =>
    String(i.name || "").toLowerCase().includes(q) ||
    String(i.desc || "").toLowerCase().includes(q) ||
    (i.tags || []).some(t => String(t).toLowerCase().includes(q)));
  if (refTags.length) list = list.filter(i => (i.tags || []).some(t => refTags.includes(t)));
  const tagBox = document.getElementById("ref-tags");
  if (tagBox) {
    const allTags = [...new Set(all.flatMap(i => i.tags || []))].sort((a, b) => a.localeCompare(b, "ru"));
    tagBox.innerHTML = allTags.length
      ? allTags.map(t => '<span class="tag-chip' + (refTags.includes(t) ? " active" : "") + '" onclick="toggleRefTag(\'' + esc(t).replace(/'/g, "&#39;") + '\')">' + esc(t) + '</span>').join("")
      : '<span class="muted small">Теги появятся, когда добавите их записям</span>';
  }
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  if (refPage > pages) refPage = pages;
  const slice = list.slice((refPage - 1) * perPage, refPage * perPage);
  const listBox = document.getElementById("ref-list");
  listBox.innerHTML = slice.length
    ? slice.map(recordCard).join("")
    : '<p class="muted">Здесь пока пусто. Нажмите «+ Добавить».</p>';
  const pagBox = document.getElementById("ref-pag");
  pagBox.innerHTML =
    '<button class="btn btn-sm" ' + (refPage <= 1 ? "disabled" : "") + ' onclick="refPage--; updateRefList();">←</button>' +
    '<span>Страница ' + refPage + ' из ' + pages + '</span>' +
    '<button class="btn btn-sm" ' + (refPage >= pages ? "disabled" : "") + ' onclick="refPage++; updateRefList();">→</button>' +
    '<select class="per-page" onchange="perPage=parseInt(this.value,10); localStorage.setItem(\'perPage\',this.value); refPage=1; updateRefList();">' +
      [10, 20, 50].map(n => '<option value="' + n + '"' + (n === perPage ? " selected" : "") + '>' + n + ' на странице</option>').join("") +
    '</select>';
}
function toggleRefTag(t) {
  const i = refTags.indexOf(t);
  if (i >= 0) refTags.splice(i, 1); else refTags.push(t);
  refPage = 1;
  updateRefList();
}
function refreshCache(all) { for (const it of all) CACHE[it.id] = it; }

function recordCard(it) {
  const k = KINDS[it.kind];
  const imgs = (it.images || []).slice(0, 3).map((im, idx) =>
    '<img class="mini-img" src="' + im.src + '" alt="" onclick="event.stopPropagation();openItemImages(\'' + it.kind + '\',\'' + it.id + '\',' + idx + ')">'
  ).join("");
  const more = (it.images || []).length > 3 ? '<span class="mini-more">…и ещё ' + ((it.images || []).length - 3) + '</span>' : "";
  let parentLine = "";
  if (k.parent && it.parent) {
    const p = CACHE[it.parent];
    if (p) parentLine = '<div class="muted small">' + esc(KINDS[k.parent].title) + ': ' + esc(p.name) + '</div>';
  }
  const locLine = k.location && it.location ? '<div class="muted small">Локация: ' + esc(it.location) + '</div>' : "";
  const tags = (it.tags || []).length
    ? '<div class="small-tags">' + (it.tags || []).map(t => '<span class="tag-chip passive">' + esc(t) + '</span>').join("") + '</div>'
    : "";
  const imgsRow = (imgs || more) ? '<div class="mini-row">' + imgs + more + '</div>' : "";
  return '<div class="card rec-card" onclick="viewRecord(\'' + it.kind + '\',\'' + it.id + '\')">' +
    '<h3>' + esc(it.name) + '</h3>' + parentLine + locLine +
    (it.desc ? '<div class="card-desc">' + esc(String(it.desc).slice(0, 110)) + (String(it.desc).length > 110 ? "…" : "") + '</div>' : "") +
    imgsRow + tags +
  '</div>';
}
function openItemImages(kind, id, idx) {
  const it = CACHE[id];
  if (!it) return;
  lbArr = (it.images || []).map(im => im.src);
  lbName = it.name || "";
  lbIdx = idx || 0;
  lbShow();
}

/* ===== Попап записи ===== */
function linksFor(kind, id) {
  const out = [];
  const self = CACHE[id];
  if (self && self.links) for (const l of self.links) out.push({ side: kind + ":" + id, t: l.t, id: l.id, note: l.note || "" });
  for (const it of Object.values(CACHE)) {
    if (it.id === id || !it.links) continue;
    for (const l of it.links) if (l.t === kind && l.id === id) out.push({ side: it.kind + ":" + it.id, t: it.kind, id: it.id, note: l.note || "" });
  }
  return out;
}
function linksHtml(kind, id) {
  const links = linksFor(kind, id);
  const rows = links.map(l => {
    const target = CACHE[l.id];
    if (!target) return "";
    return '<div class="link-chip">' +
      '<span class="link-type">' + esc(LINK_TYPES[l.t] ? LINK_TYPES[l.t].title : l.t) + '</span>' +
      '<a href="#" class="link-name" onclick="viewRecord(\'' + l.t + '\',\'' + l.id + '\'); return false;">' + esc(target.name) + '</a>' +
      (l.note ? '<span class="link-note">' + esc(l.note) + '</span>' : "") +
      '<button class="chip-x" title="Убрать связь" onclick="removeLink(\'' + kind + '\',\'' + id + '\',\'' + l.t + '\',\'' + l.id + '\')">✕</button>' +
    '</div>';
  }).filter(Boolean).join("");
  return '<div class="popup-links"><div class="links-head"><h4>Связи</h4>' +
    '<button class="btn btn-sm" onclick="openLinkForm(\'' + kind + '\',\'' + id + '\')">+ Добавить связь</button></div>' +
    (rows ? '<div class="links-list">' + rows + '</div>' : '<div class="muted small">Связей пока нет</div>') +
  '</div>';
}
async function removeLink(kind, id, lt, lid) {
  const self = CACHE[id];
  if (self && self.links) {
    self.links = self.links.filter(l => !(l.t === lt && l.id === lid));
    await putItem(self);
  }
  const other = CACHE[lid];
  if (other && other.links) {
    other.links = other.links.filter(l => !(l.t === kind && l.id === id));
    await putItem(other);
  }
  render();
  if (kind === "characters") viewChar(id); else viewRecord(kind, id);
}
function viewRecord(kind, id) {
  const it = CACHE[id];
  if (!it) return;
  const k = KINDS[kind];
  let parentHtml = "";
  if (k.parent) {
    const p = CACHE[it.parent];
    parentHtml = '<p><span class="muted">' + esc(KINDS[k.parent].title) + ':</span> ' + (p ? esc(p.name) : '<span class="muted">— не выбрано —</span>') + '</p>';
  }
  const locHtml = k.location ? '<p><span class="muted">Локация:</span> ' + esc(it.location || "—") + '</p>' : "";
  const gal = (it.images || []).length
    ? '<div class="gallery">' + it.images.map((im, i) => '<img class="gal-img" src="' + im.src + '" alt="" title="' + esc(im.name) + '" onclick="openItemImages(\'' + kind + '\',\'' + id + '\',' + i + ')">').join("") + '</div>'
    : "";
  const tags = (it.tags || []).length
    ? '<div class="tags-row">' + it.tags.map(t => '<span class="tag-chip passive">' + esc(t) + '</span>').join("") + '</div>'
    : "";
  openModal(
    '<div class="popup">' +
      '<button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>' +
      '<div class="popup-type">' + esc(k.title) + '</div>' +
      '<h2>' + esc(it.name) + '</h2>' +
      parentHtml + locHtml +
      (it.desc ? '<div class="popup-desc">' + mdToHtml(it.desc) + '</div>' : "") +
      tags + gal + linksHtml(kind, id) +
      '<div class="popup-actions">' +
        '<button class="btn" onclick="closeModal(); openForm(\'' + kind + '\',\'' + id + '\')">✏️ Изменить</button>' +
        '<button class="btn btn-danger" onclick="askDeleteRecord(\'' + kind + '\',\'' + id + '\')">🗑 Удалить</button>' +
      '</div>' +
    '</div>'
  );
}
async function askDeleteRecord(kind, id) {
  const it = CACHE[id];
  if (!it) return;
  if (!confirm('Удалить «' + (it.name || "") + '»? Запись попадёт в корзину.')) return;
  closeModal();
  await softDelete(it);
}

/* ===== Форма записи ===== */
let formImages = [];
function openForm(kind, id) {
  const it = id ? CACHE[id] : null;
  formImages = it ? JSON.parse(JSON.stringify(it.images || [])) : [];
  const k = KINDS[kind];
  let parentHtml = "";
  if (k.parent) {
    const opts = '<option value="">— не выбрано —</option>' + allOf(k.parent).map(p =>
      '<option value="' + p.id + '"' + (it && it.parent === p.id ? " selected" : "") + '>' + esc(p.name) + '</option>').join("");
    parentHtml = '<label>' + esc(KINDS[k.parent].title) + '</label><select id="f-parent">' + opts + '</select>';
  }
  const locHtml = k.location ? '<label>Локация</label><input id="f-location" type="text" value="' + esc(it ? it.location : "") + '">' : "";
  openModal(
    '<div class="popup">' +
      '<button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>' +
      '<div class="popup-type">' + esc(k.title) + '</div>' +
      '<h2>' + (it ? "Изменение" : "Новая запись") + '</h2>' +
      '<label>Название</label><input id="f-name" type="text" value="' + esc(it ? it.name : "") + '">' +
      '<label>Описание</label>' +
      '<div class="editor-toolbar">' +
        '<button type="button" onclick="edWrap(\'**\',\'**\')" title="Жирный">Ж</button>' +
        '<button type="button" onclick="edWrap(\'*\',\'*\')" title="Курсив">К</button>' +
        '<button type="button" onclick="edLine(\'# \')" title="Заголовок">H</button>' +
        '<button type="button" onclick="edLine(\'- \')" title="Список">•</button>' +
      '</div>' +
      '<textarea id="f-desc" rows="6">' + esc(it ? it.desc : "") + '</textarea>' +
      '<label>Теги (через запятую)</label><input id="f-tags" type="text" value="' + esc(it ? (it.tags || []).join(", ") : "") + '">' +
      parentHtml + locHtml +
      '<div class="form-subhead">Изображения</div>' +
      '<div id="f-imgs" class="img-manage"></div>' +
      '<label class="file-label">+ Загрузить изображения<input type="file" accept="image/*" multiple onchange="onFormImages(this.files)"></label>' +
      '<div class="popup-actions">' +
        '<button class="btn" onclick="saveForm(\'' + kind + '\',' + (it ? '\'' + it.id + '\'' : "null") + ')">Сохранить</button>' +
        '<button class="btn btn-sm" onclick="closeModal()">Отмена</button>' +
      '</div>' +
    '</div>'
  );
  renderFormImages();
}
function allOf(kind) { return Object.values(CACHE).filter(i => i.kind === kind).sort(byName); }
function renderFormImages() {
  const box = document.getElementById("f-imgs");
  if (!box) return;
  box.innerHTML = formImages.map((im, i) =>
    '<div class="img-manage-item"><img class="mini-img" src="' + im.src + '" alt="">' +
    '<span class="img-manage-name">' + esc(im.name) + '</span>' +
    '<button class="chip-x" onclick="formImages.splice(' + i + ',1); renderFormImages();">✕</button></div>'
  ).join("") + (formImages.length ? "" : '<span class="muted small">Пока без изображений</span>');
}
function onFormImages(files) {
  const arr = Array.from(files || []);
  let pending = arr.length;
  arr.forEach(f => {
    const r = new FileReader();
    r.onload = () => { formImages.push({ id: uid(), name: f.name, src: r.result }); if (--pending === 0) renderFormImages(); };
    r.readAsDataURL(f);
  });
}
async function saveForm(kind, id) {
  const name = document.getElementById("f-name").value.trim();
  if (!name) { toast("Введите название"); return; }
  const tags = document.getElementById("f-tags").value.split(",").map(s => s.trim()).filter(Boolean);
  const it = id ? CACHE[id] : { id: uid(), kind: kind };
  it.name = name;
  it.desc = document.getElementById("f-desc").value;
  it.tags = tags;
  it.images = formImages;
  const k = KINDS[kind];
  if (k.parent) {
    const pv = document.getElementById("f-parent").value;
    it.parent = pv || null;
  }
  if (k.location) it.location = document.getElementById("f-location").value.trim();
  await putItem(it);
  closeModal();
  toast("Сохранено");
  refPage = 1;
  render();
}

/* ===== Окно связи ===== */
function openLinkForm(kind, id) {
  const typeOpts = Object.keys(LINK_TYPES).map(t =>
    '<option value="' + t + '">' + esc(LINK_TYPES[t].title) + '</option>').join("");
  openModal(
    '<div class="popup">' +
      '<button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>' +
      '<h2>Новая связь</h2>' +
      '<label>Тип связанной записи</label><select id="l-type" onchange="fillLinkTargets(\'' + kind + '\',\'' + id + '\')">' + typeOpts + '</select>' +
      '<label>Запись</label><select id="l-target"></select>' +
      '<label>Примечание (необязательно)</label><input id="l-note" type="text" placeholder="Например: наставник">' +
      '<div class="popup-actions">' +
        '<button class="btn" onclick="saveLink(\'' + kind + '\',\'' + id + '\')">Связать</button>' +
        '<button class="btn btn-sm" onclick="closeModal()">Отмена</button>' +
      '</div>' +
    '</div>'
  );
  fillLinkTargets(kind, id);
}
function fillLinkTargets(kind, id) {
  const t = document.getElementById("l-type").value;
  const box = document.getElementById("l-target");
  box.innerHTML = '<option value="">— выберите —</option>' + allOf(t).filter(i => !(t === kind && i.id === id)).map(i =>
    '<option value="' + i.id + '">' + esc(i.name) + '</option>').join("");
}
async function saveLink(kind, id) {
  const t = document.getElementById("l-type").value;
  const target = document.getElementById("l-target").value;
  if (!target) { toast("Выберите запись для связи"); return; }
  const note = document.getElementById("l-note").value.trim();
  const self = CACHE[id];
  const other = CACHE[target];
  if (!self || !other) return;
  self.links = self.links || [];
  other.links = other.links || [];
  const revIdx = other.links.findIndex(l => l.t === kind && l.id === id);
  if (revIdx >= 0) {
    other.links[revIdx].note = note;
    await putItem(other);
  } else {
    self.links.push({ t: t, id: target, note: note });
    await putItem(self);
  }
  closeModal();
  toast("Связь создана");
  render();
  if (kind === "characters") viewChar(id); else viewRecord(kind, id);
}

/* ===== Персонажи ===== */
async function renderCharsShell() {
  const seg =
    '<div class="seg">' +
      '<button class="seg-btn' + (charFilter === "all" ? " active" : "") + '" onclick="setCharFilter(\'all\')">Все</button>' +
      '<button class="seg-btn' + (charFilter === "player" ? " active" : "") + '" onclick="setCharFilter(\'player\')">Игровые</button>' +
      '<button class="seg-btn' + (charFilter === "npc" ? " active" : "") + '" onclick="setCharFilter(\'npc\')">Неигровые</button>' +
    '</div>';
  document.getElementById("main-content").innerHTML =
    '<div class="view-head"><h2>Персонажи</h2></div>' +
    '<div class="card">' +
      '<div class="list-controls">' + seg +
        '<input type="text" placeholder="Поиск..." oninput="onCharSearch(this.value)">' +
        '<button class="btn" onclick="openCharForm()">+ Добавить персонажа</button>' +
      '</div>' +
      '<div id="char-list" class="grid"></div>' +
      '<div id="char-pag" class="pagination"></div>' +
    '</div>';
  await updateCharList();
}
let charSearch = "";
function setCharFilter(f) { charFilter = f; charPage = 1; renderCharsShell(); }
function onCharSearch(v) { charSearch = v; charPage = 1; updateCharList(); }
async function updateCharList() {
  let list = (await dbAll(S_DATA)).filter(i => i.kind === "characters").sort(byName);
  refreshCache(list);
  if (charFilter !== "all") list = list.filter(c => c.ctype === charFilter);
  const q = charSearch.trim().toLowerCase();
  if (q) list = list.filter(c =>
    String(c.name || "").toLowerCase().includes(q) ||
    String(c.player || "").toLowerCase().includes(q) ||
    (c.tags || []).some(t => String(t).toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  if (charPage > pages) charPage = pages;
  const slice = list.slice((charPage - 1) * perPage, charPage * perPage);
  document.getElementById("char-list").innerHTML = slice.length
    ? slice.map(charCard).join("")
    : '<p class="muted">Персонажей пока нет. Нажмите «+ Добавить персонажа».</p>';
  document.getElementById("char-pag").innerHTML =
    '<button class="btn btn-sm" ' + (charPage <= 1 ? "disabled" : "") + ' onclick="charPage--; updateCharList();">←</button>' +
    '<span>Страница ' + charPage + ' из ' + pages + '</span>' +
    '<button class="btn btn-sm" ' + (charPage >= pages ? "disabled" : "") + ' onclick="charPage++; updateCharList();">→</button>' +
    '<select class="per-page" onchange="perPage=parseInt(this.value,10); localStorage.setItem(\'perPage\',this.value); charPage=1; updateCharList();">' +
      [10, 20, 50].map(n => '<option value="' + n + '"' + (n === perPage ? " selected" : "") + '>' + n + ' на странице</option>').join("") +
    '</select>';
}
function charCard(c) {
  const badge = '<span class="badge ' + (c.ctype === "player" ? "b-player" : "b-npc") + '">' + (c.ctype === "player" ? "Игровой" : "Неигровой") + '</span>';
  const who = c.ctype === "player" && c.player ? '<div class="muted small">Игрок: ' + esc(c.player) + '</div>' : "";
  const race = c.race ? (CACHE[c.race] ? CACHE[c.race].name : "") : "";
  const subr = c.subrace ? (CACHE[c.subrace] ? CACHE[c.subrace].name : "") : "";
  const cls = c.cls ? (CACHE[c.cls] ? CACHE[c.cls].name : "") : "";
  const subc = c.subclass ? (CACHE[c.subclass] ? CACHE[c.subclass].name : "") : "";
  const line = [race, subr, cls, subc].filter(Boolean).map(esc).join(" · ") + (c.level ? " · уровень " + esc(c.level) : "");
  const chips = [];
  if (c.hp != null && c.hp !== "") chips.push('<span class="chip chip-hp">HP ' + esc(c.hp) + '</span>');
  if (c.ac != null && c.ac !== "") chips.push('<span class="chip chip-ac">КД ' + esc(c.ac) + '</span>');
  const stats = '<div class="stats-mini">' + ABILS.map(a => {
    const m = modFor(c.abil && c.abil[a[0]]);
    return '<span class="stat-mini"><b>' + a[2] + '</b><span class="' + modCls(m) + '">' + fmtMod(m) + '</span></span>';
  }).join("") + '</div>';
  const tags = (c.tags || []).length
    ? '<div class="small-tags">' + c.tags.map(t => '<span class="tag-chip passive">' + esc(t) + '</span>').join("") + '</div>'
    : "";
  return '<div class="card rec-card" onclick="viewChar(\'' + c.id + '\')">' +
    '<div class="char-head"><h3>' + esc(c.name) + '</h3>' + badge + '</div>' + who +
    (line ? '<div class="muted small">' + line + '</div>' : "") +
    '<div class="chips-row">' + chips.join("") + '</div>' + stats + tags +
  '</div>';
}
function viewChar(id) {
  const c = CACHE[id];
  if (!c) return;
  const nm = (k, v) => {
    const it = v ? CACHE[v] : null;
    return '<p><span class="muted">' + k + ':</span> ' + (it ? esc(it.name) : '<span class="muted">— не выбрано —</span>') + '</p>';
  };
  const stats = '<table class="stats-table"><tr><th>Характеристика</th><th>Значение</th><th>Модификатор</th></tr>' +
    ABILS.map(a => {
      const v = c.abil ? c.abil[a[0]] : null;
      const m = modFor(v);
      return '<tr><td>' + a[1] + '</td><td>' + (v == null || v === "" ? "—" : esc(v)) + '</td><td class="' + modCls(m) + '">' + fmtMod(m) + '</td></tr>';
    }).join("") + '</table>';
  openModal(
    '<div class="popup">' +
      '<button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>' +
      '<div class="popup-type">Персонаж</div>' +
      '<h2>' + esc(c.name) + ' <span class="badge ' + (c.ctype === "player" ? "b-player" : "b-npc") + '">' + (c.ctype === "player" ? "Игровой" : "Неигровой") + '</span></h2>' +
      (c.ctype === "player" && c.player ? '<p><span class="muted">Игрок:</span> ' + esc(c.player) + '</p>' : "") +
      nm("Раса", c.race) + nm("Подраса", c.subrace) + nm("Класс", c.cls) + nm("Подкласс", c.subclass) +
      (c.level != null && c.level !== "" ? '<p><span class="muted">Уровень:</span> ' + esc(c.level) + '</p>' : "") +
      (c.hp != null && c.hp !== "" ? '<p><span class="muted">HP (хиты):</span> ' + esc(c.hp) + '</p>' : "") +
      (c.ac != null && c.ac !== "" ? '<p><span class="muted">Класс брони (КД):</span> ' + esc(c.ac) + '</p>' : "") +
      stats +
      (c.desc ? '<div class="popup-desc">' + mdToHtml(c.desc) + '</div>' : "") +
      ((c.tags || []).length ? '<div class="tags-row">' + c.tags.map(t => '<span class="tag-chip passive">' + esc(t) + '</span>').join("") + '</div>' : "") +
      linksHtml("characters", id) +
      '<div class="popup-actions">' +
        '<button class="btn" onclick="closeModal(); openCharForm(\'' + id + '\')">✏️ Изменить</button>' +
        '<button class="btn btn-danger" onclick="askDeleteChar(\'' + id + '\')">🗑 Удалить</button>' +
      '</div>' +
    '</div>'
  );
}
async function askDeleteChar(id) {
  const c = CACHE[id];
  if (!c) return;
  if (!confirm('Удалить персонажа «' + (c.name || "") + '»? Он попадёт в корзину.')) return;
  closeModal();
  await softDelete(c);
}
let formAbil = {};
function openCharForm(id) {
  const c = id ? CACHE[id] : null;
  formAbil = c ? Object.assign({}, c.abil) : {};
  openModal(
    '<div class="popup">' +
      '<button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>' +
      '<div class="popup-type">Персонаж</div>' +
      '<h2>' + (c ? "Изменение" : "Новый персонаж") + '</h2>' +
      '<div class="form-row"><div>' +
        '<label>Имя</label><input id="ch-name" type="text" value="' + esc(c ? c.name : "") + '">' +
      '</div><div>' +
        '<label>Тип</label><select id="ch-type" onchange="onCtypeChange()">' +
          '<option value="player"' + (!c || c.ctype === "player" ? " selected" : "") + '>Игровой</option>' +
          '<option value="npc"' + (c && c.ctype === "npc" ? " selected" : "") + '>Неигровой</option>' +
        '</select>' +
      '</div></div>' +
      '<div id="ch-player-wrap" class="ch-player-wrap"><label>Игрок</label><input id="ch-player" type="text" value="' + esc(c ? c.player : "") + '"></div>' +
      '<div class="form-row"><div>' +
        '<label>Раса</label><select id="ch-race" onchange="fillChSubraces()"><option value="">— не выбрано —</option></select>' +
      '</div><div>' +
        '<label>Подраса</label><select id="ch-subrace"><option value="">— не выбрано —</option></select>' +
      '</div></div>' +
      '<div class="form-row"><div>' +
        '<label>Класс</label><select id="ch-class" onchange="fillChSubclasses()"><option value="">— не выбрано —</option></select>' +
      '</div><div>' +
        '<label>Подкласс</label><select id="ch-subclass"><option value="">— не выбрано —</option></select>' +
      '</div></div>' +
      '<div class="form-row"><div>' +
        '<label>Уровень</label><input id="ch-level" type="number" min="1" max="20" value="' + esc(c && c.level != null ? c.level : "") + '">' +
      '</div><div>' +
        '<label>HP (хиты)</label><input id="ch-hp" type="number" min="0" value="' + esc(c && c.hp != null ? c.hp : "") + '">' +
      '</div></div>' +
      '<label>Класс брони (КД)</label><input id="ch-ac" type="number" min="0" value="' + esc(c && c.ac != null ? c.ac : "") + '">' +
      '<div class="form-subhead">Характеристики</div>' +
      '<div id="ch-abils"></div>' +
      '<label>Описание</label>' +
      '<div class="editor-toolbar">' +
        '<button type="button" onclick="edWrap(\'**\',\'**\')">Ж</button>' +
        '<button type="button" onclick="edWrap(\'*\',\'*\')">К</button>' +
        '<button type="button" onclick="edLine(\'# \')">H</button>' +
        '<button type="button" onclick="edLine(\'- \')">•</button>' +
      '</div>' +
      '<textarea id="ch-desc" rows="5">' + esc(c ? c.desc : "") + '</textarea>' +
      '<label>Теги (через запятую)</label><input id="ch-tags" type="text" value="' + esc(c ? (c.tags || []).join(", ") : "") + '">' +
      '<div class="popup-actions">' +
        '<button class="btn" onclick="saveChar(' + (c ? '\'' + c.id + '\'' : "null") + ')">Сохранить</button>' +
        '<button class="btn btn-sm" onclick="closeModal()">Отмена</button>' +
      '</div>' +
    '</div>'
  );
  buildAbilRows();
  document.getElementById("ch-race").dataset.cur = (c && c.race) || "";
  document.getElementById("ch-subrace").dataset.cur = (c && c.subrace) || "";
  document.getElementById("ch-class").dataset.cur = (c && c.cls) || "";
  document.getElementById("ch-subclass").dataset.cur = (c && c.subclass) || "";
  fillChRaces();
  fillChSubraces();
  fillChClasses();
  fillChSubclasses();
  onCtypeChange();
}
function onCtypeChange() {
  const t = document.getElementById("ch-type").value;
  const w = document.getElementById("ch-player-wrap");
  w.classList.toggle("hidden", t !== "player");
}
function buildAbilRows() {
  document.getElementById("ch-abils").innerHTML = ABILS.map(a =>
    '<div class="ab-row">' +
      '<label class="ab-label">' + a[1] + '</label>' +
      '<input class="ab-input" type="number" min="1" max="30" id="ab-' + a[0] + '" value="' + esc(formAbil[a[0]] != null ? formAbil[a[0]] : "") + '" oninput="onAbilInput(\'' + a[0] + '\')">' +
      '<div class="mod-cell" id="mod-' + a[0] + '">—</div>' +
    '</div>').join("");
  ABILS.forEach(a => onAbilInput(a[0]));
}
function onAbilInput(key) {
  const v = document.getElementById("ab-" + key).value;
  const m = modFor(v);
  const cell = document.getElementById("mod-" + key);
  cell.textContent = fmtMod(m);
  cell.classList.remove("mod-pos", "mod-neg");
  if (m > 0) cell.classList.add("mod-pos");
  if (m < 0) cell.classList.add("mod-neg");
}
function fillChRaces() {
  const sel = document.getElementById("ch-race");
  const cur = sel.dataset.cur || "";
  sel.innerHTML = '<option value="">— не выбрано —</option>' + allOf("races").map(r =>
    '<option value="' + r.id + '"' + (r.id === cur ? " selected" : "") + '>' + esc(r.name) + '</option>').join("");
}
function fillChSubraces() {
  const race = document.getElementById("ch-race").value;
  const sel = document.getElementById("ch-subrace");
  const cur = sel.dataset.cur || "";
  const subs = allOf("subraces").filter(s => !s.parent || s.parent === race);
  sel.innerHTML = '<option value="">— не выбрано —</option>' + subs.map(s =>
    '<option value="' + s.id + '"' + (s.id === cur ? " selected" : "") + '>' + esc(s.name) + '</option>').join("");
}
function fillChClasses() {
  const sel = document.getElementById("ch-class");
  const cur = sel.dataset.cur || "";
  sel.innerHTML = '<option value="">— не выбрано —</option>' + allOf("classes").map(k =>
    '<option value="' + k.id + '"' + (k.id === cur ? " selected" : "") + '>' + esc(k.name) + '</option>').join("");
}
function fillChSubclasses() {
  const cls = document.getElementById("ch-class").value;
  const sel = document.getElementById("ch-subclass");
  const cur = sel.dataset.cur || "";
  const subs = allOf("subclasses").filter(s => !s.parent || s.parent === cls);
  sel.innerHTML = '<option value="">— не выбрано —</option>' + subs.map(s =>
    '<option value="' + s.id + '"' + (s.id === cur ? " selected" : "") + '>' + esc(s.name) + '</option>').join("");
}
async function saveChar(id) {
  const name = document.getElementById("ch-name").value.trim();
  if (!name) { toast("Введите имя персонажа"); return; }
  const c = id ? CACHE[id] : { id: uid(), kind: "characters" };
  c.name = name;
  c.ctype = document.getElementById("ch-type").value;
  c.player = c.ctype === "player" ? document.getElementById("ch-player").value.trim() : "";
  c.race = document.getElementById("ch-race").value || null;
  c.subrace = document.getElementById("ch-subrace").value || null;
  c.cls = document.getElementById("ch-class").value || null;
  c.subclass = document.getElementById("ch-subclass").value || null;
  c.level = document.getElementById("ch-level").value;
  const hp = document.getElementById("ch-hp").value;
  const ac = document.getElementById("ch-ac").value;
  c.hp = hp === "" ? null : parseInt(hp, 10);
  c.ac = ac === "" ? null : parseInt(ac, 10);
  c.abil = {};
  ABILS.forEach(a => {
    const v = document.getElementById("ab-" + a[0]).value;
    c.abil[a[0]] = v === "" ? null : parseInt(v, 10);
  });
  c.desc = document.getElementById("ch-desc").value;
  c.tags = document.getElementById("ch-tags").value.split(",").map(s => s.trim()).filter(Boolean);
  await putItem(c);
  closeModal();
  toast("Персонаж сохранён");
  render();
}

/* ===== Боевая инициатива ===== */
let initSource = "characters";
async function loadInitState() {
  const s = await getSetting("initiative");
  if (s && Array.isArray(s.participants)) initState = s;
  if (!Array.isArray(initState.participants)) initState.participants = [];
  if (typeof initState.current !== "number") initState.current = -1;
  if (!initState.round || initState.round < 1) initState.round = 1;
}
async function saveInitState() { await setSetting("initiative", initState); markDirty(); }
function renderInitiative() {
  const st = initState;
  const cur = st.current >= 0 && st.current < st.participants.length ? st.participants[st.current] : null;
  const roundBadge = '<div class="round-badge">Раунд: ' + st.round + (cur ? ' · Ход: ' + esc(cur.name) : '') + '</div>';
  const srcSel =
    '<div class="seg">' +
      '<button class="seg-btn' + (initSource === "characters" ? " active" : "") + '" onclick="setInitSource(\'characters\')">Персонаж</button>' +
      '<button class="seg-btn' + (initSource === "creatures" ? " active" : "") + '" onclick="setInitSource(\'creatures\')">Существо</button>' +
      '<button class="seg-btn' + (initSource === "custom" ? " active" : "") + '" onclick="setInitSource(\'custom\')">Своё имя</button>' +
    '</div>';
  const picker = initSource === "custom"
    ? '<input id="init-custom" type="text" placeholder="Имя участника">'
    : '<select id="init-src">' +
        '<option value="">— выберите —</option>' +
        allOf(initSource).map(i => '<option value="' + i.id + '">' + esc(i.name) + '</option>').join("") +
      '</select>';
  const rows = st.participants.map((p, i) =>
    '<div class="init-row' + (i === st.current ? " active" : "") + '">' +
      '<div class="init-num">' + (i === st.current ? '<span class="turn-arrow">→</span>' : (i + 1)) + '</div>' +
      '<div class="init-name"><div class="init-name-text" title="' + esc(p.name) + '">' + esc(p.name) + '</div></div>' +
      '<div><input class="init-inp" type="number" value="' + esc(p.init != null ? p.init : "") + '" placeholder="Иниц." onchange="initChange(' + i + ',\'init\',this.value)"></div>' +
      '<div class="init-hp"><input class="init-inp" type="number" value="' + esc(p.hp != null ? p.hp : "") + '" placeholder="HP" onchange="initChange(' + i + ',\'hp\',this.value)"></div>' +
      '<div class="init-ac"><input class="init-inp" type="number" value="' + esc(p.ac != null ? p.ac : "") + '" placeholder="КД" onchange="initChange(' + i + ',\'ac\',this.value)"></div>' +
      '<button class="chip-x" title="Вверх" onclick="initMove(' + i + ',-1)">↑</button>' +
      '<button class="chip-x" title="Вниз" onclick="initMove(' + i + ',1)">↓</button>' +
      '<button class="chip-x" title="Убрать из боя" onclick="initRemove(' + i + ')">✕</button>' +
    '</div>'
  ).join("");
  document.getElementById("main-content").innerHTML =
    '<div class="view-head"><h2>Боевая инициатива</h2></div>' +
    '<div class="card">' +
      '<div class="init-head">' + roundBadge +
        '<div class="init-controls">' +
          '<button class="btn" ' + (st.participants.length ? "" : "disabled") + ' onclick="nextTurn()">▶ Следующий ход</button>' +
          '<button class="btn btn-sm" ' + (st.participants.length ? "" : "disabled") + ' onclick="sortInit()">Сортировать</button>' +
          '<button class="btn btn-sm" ' + (st.participants.length ? "" : "disabled") + ' onclick="resetInit()">⟲ Сброс</button>' +
          '<button class="btn btn-danger btn-sm" ' + (st.participants.length ? "" : "disabled") + ' onclick="clearInit()">Очистить</button>' +
        '</div>' +
      '</div>' +
      '<div class="init-cols"><span></span><span>Участник</span><span>Иниц.</span><span class="init-hp">HP</span><span class="init-ac">КД</span><span></span><span></span><span></span></div>' +
      (rows || '<p class="muted">Участников нет. Добавьте их ниже.</p>') +
    '</div>' +
    '<div class="card">' +
      '<h3>Добавить участника</h3>' +
      '<div class="list-controls">' + srcSel + picker +
        '<input id="init-val" type="number" placeholder="Инициатива" style="max-width:120px">' +
        '<button class="btn" onclick="addInitParticipant()">+ Добавить</button>' +
      '</div>' +
      '<p class="muted small">При добавлении из карточек HP и КД подставляются автоматически. Дальше их можно править прямо здесь — в карточке значения не изменятся.</p>' +
    '</div>';
}
function setInitSource(s) { initSource = s; renderInitiative(); }
async function addInitParticipant() {
  let name = "", hp = null, ac = null;
  if (initSource === "custom") {
    name = (document.getElementById("init-custom").value || "").trim();
    if (!name) { toast("Введите имя участника"); return; }
  } else {
    const id = document.getElementById("init-src").value;
    const it = id ? CACHE[id] : null;
    if (!it) { toast("Выберите участника из списка"); return; }
    name = it.name;
    hp = (it.hp != null && it.hp !== "") ? it.hp : null;
    ac = (it.ac != null && it.ac !== "") ? it.ac : null;
  }
  const iv = document.getElementById("init-val").value;
  const init = iv === "" ? 0 : parseInt(iv, 10);
  initState.participants.push({ name: name, sourceType: initSource, sourceId: initSource === "custom" ? null : document.getElementById("init-src").value, init: init, hp: hp, ac: ac });
  await saveInitState();
  renderInitiative();
}
async function initChange(i, field, value) {
  const p = initState.participants[i];
  if (!p) return;
  p[field] = value === "" ? null : (field === "init" ? (isNaN(parseInt(value, 10)) ? 0 : parseInt(value, 10)) : (isNaN(parseInt(value, 10)) ? null : parseInt(value, 10)));
  await saveInitState();
  renderInitiative();
}
async function initMove(i, dir) {
  const j = i + dir;
  if (j < 0 || j >= initState.participants.length) return;
  const arr = initState.participants;
  const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  if (initState.current === i) initState.current = j;
  else if (initState.current === j) initState.current = i;
  await saveInitState();
  renderInitiative();
}
async function initRemove(i) {
  initState.participants.splice(i, 1);
  if (initState.current === i) initState.current = initState.participants.length ? 0 : -1;
  else if (initState.current > i) initState.current--;
  await saveInitState();
  renderInitiative();
}
async function sortInit() {
  const arr = initState.participants.map((p, i) => ({ p: p, i: i }));
  arr.sort((a, b) => (b.p.init || 0) - (a.p.init || 0) || a.i - b.i);
  initState.participants = arr.map(x => x.p);
  await saveInitState();
  renderInitiative();
}
async function nextTurn() {
  const n = initState.participants.length;
  if (!n) return;
  if (initState.current < 0) { initState.current = 0; }
  else {
    initState.current++;
    if (initState.current >= n) { initState.current = 0; initState.round++; }
  }
  await saveInitState();
  renderInitiative();
  const act = document.querySelector(".init-row.active");
  if (act) act.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
async function resetInit() {
  if (!confirm("Начать бой заново? Участники останутся, ход и раунды обнулятся.")) return;
  initState.current = -1;
  initState.round = 1;
  await saveInitState();
  renderInitiative();
}
async function clearInit() {
  if (!confirm("Убрать всех участников из боя? Справочники и персонажи не пострадают.")) return;
  initState.participants = [];
  initState.current = -1;
  initState.round = 1;
  await saveInitState();
  renderInitiative();
}

/* ===== Корзина ===== */
async function renderTrash() {
  const items = (await dbAll(S_TRASH)).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  const rows = items.map(t =>
    '<div class="card trash-row">' +
      '<div><b>' + esc(t.name || "—") + '</b> <span class="badge b-npc">' + esc(LINK_TYPES[t.kind] ? LINK_TYPES[t.kind].title : t.kind) + '</span>' +
      '<div class="muted small">Удалено: ' + new Date(t.deletedAt || Date.now()).toLocaleString("ru") + '</div></div>' +
      '<div class="trash-actions">' +
        '<button class="btn btn-sm" onclick="restoreTrash(\'' + t.id + '\')">↩ Восстановить</button>' +
        '<button class="btn btn-danger btn-sm" onclick="if(confirm(\'Удалить навсегда? Связи с этой записью будут вычищены.\')) purgeTrash(\'' + t.id + '\')">✕ Навсегда</button>' +
      '</div>' +
    '</div>'
  ).join("");
  document.getElementById("main-content").innerHTML =
    '<div class="view-head"><h2>Корзина</h2></div>' +
    '<div class="card">' +
      (items.length ? '<div class="trash-row" style="margin-bottom:1rem"><span class="muted">Записей в корзине: ' + items.length + '</span><button class="btn btn-danger btn-sm" onclick="if(confirm(\'Очистить корзину целиком?\')) purgeAll();">Очистить всё</button></div>' + rows : '<p class="muted">Корзина пуста.</p>') +
    '</div>';
}
async function purgeAll() {
  await dbClear(S_TRASH);
  toast("Корзина очищена");
  render();
}

/* ===== Глобальный поиск ===== */
let gsTimer = null;
function openGlobalSearch() {
  document.getElementById("global-search-panel").classList.remove("hidden");
  document.getElementById("global-search-input").value = "";
  document.getElementById("global-search-results").innerHTML = "";
  document.getElementById("global-search-input").focus();
}
function closeGlobalSearch() { document.getElementById("global-search-panel").classList.add("hidden"); }
function onGlobalSearchInput(v) {
  clearTimeout(gsTimer);
  gsTimer = setTimeout(() => runGlobalSearch(v), 150);
}
async function runGlobalSearch(q) {
  const box = document.getElementById("global-search-results");
  q = q.trim().toLowerCase();
  if (!q) { box.innerHTML = ""; return; }
  const all = await dbAll(S_DATA);
  refreshCache(all);
  const hits = all.filter(i =>
    String(i.name || "").toLowerCase().includes(q) ||
    String(i.desc || "").toLowerCase().includes(q) ||
    (i.tags || []).some(t => String(t).toLowerCase().includes(q))).slice(0, 30);
  box.innerHTML = hits.length
    ? hits.map(h =>
        '<div class="gs-item" onclick="closeGlobalSearch(); viewRecord(\'' + h.kind + '\',\'' + h.id + '\')">' +
          '<span class="link-type">' + esc(LINK_TYPES[h.kind] ? LINK_TYPES[h.kind].title : h.kind) + '</span><b>' + esc(h.name) + '</b>' +
        '</div>').join("")
    : '<div class="gs-hint muted">Ничего не найдено</div>';
}

/* ===== Настройки ===== */
function buildExport() {
  return {
    app: "dnd-reference", version: 2, exportedAt: new Date().toISOString(),
    data: null, initiative: initState
  };
}
async function exportJSON() {
  const all = await dbAll(S_DATA);
  refreshCache(all);
  const obj = buildExport();
  obj.data = all;
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "dnd-reference-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
  toast("Экспортировано");
}
async function importJSONFile(file) {
  try {
    const text = await file.text();
    const obj = JSON.parse(text);
    if (!obj || !Array.isArray(obj.data)) { toast("Файл не похож на экспорт справочника"); return; }
    if (!confirm("Импорт заменит все текущие данные. Продолжить?")) return;
    await dbClear(S_DATA);
    CACHE = {};
    for (const it of obj.data) {
      if (!it || !it.id || !it.kind) continue;
      await dbPut(S_DATA, it);
      CACHE[it.id] = it;
    }
    if (obj.initiative && Array.isArray(obj.initiative.participants)) {
      initState = obj.initiative;
      await saveInitState();
    }
    markDirty();
    toast("Импорт завершён");
    render();
  } catch (e) {
    toast("Ошибка импорта: " + e.message);
  }
}
async function selectFolder() {
  if (!window.showDirectoryPicker) { toast("Браузер не поддерживает выбор папки. Работает в Chrome и Edge на компьютере."); return; }
  try {
    folderHandle = await window.showDirectoryPicker();
    localStorage.setItem("folderName", folderHandle.name);
    updateFolderStatus();
    markDirty();
    toast("Папка выбрана: " + folderHandle.name);
  } catch (e) {
    if (e && e.name !== "AbortError") toast("Не удалось открыть папку");
  }
}
function forgetFolder() {
  folderHandle = null;
  localStorage.removeItem("folderName");
  updateFolderStatus();
  toast("Папка отключена");
}
async function autosaveFolder() {
  if (!folderHandle) return;
  try {
    const all = await dbAll(S_DATA);
    refreshCache(all);
    const obj = buildExport();
    obj.data = all;
    const fh = await folderHandle.getFileHandle("data.json", { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(obj, null, 2));
    await w.close();
    const el = document.getElementById("folder-status");
    if (el) el.innerHTML = '<span class="ok">Папка: ' + esc(folderHandle.name) + ' · автосохранение data.json · последняя запись ' + new Date().toLocaleTimeString("ru") + '</span>';
  } catch (e) {
    const el = document.getElementById("folder-status");
    if (el) el.innerHTML = '<span class="warn">Не удалось записать data.json — переподключите папку</span>';
  }
}
function updateFolderStatus() {
  const el = document.getElementById("folder-status");
  if (!el) return;
  if (folderHandle) {
    el.innerHTML = '<span class="ok">Папка: ' + esc(folderHandle.name) + ' · автосохранение включено</span> <button class="btn btn-sm" onclick="forgetFolder()">Отключить</button>';
  } else {
    const name = localStorage.getItem("folderName");
    el.innerHTML = '<span class="warn">' + (name ? 'Ранее выбрана папка «' + esc(name) + '», после перезагрузки страницы нужно переподключить' : 'Папка не выбрана — данные только в браузере') + '</span> <button class="btn btn-sm" onclick="selectFolder()">Выбрать папку данных</button>';
  }
}
async function wipeAll() {
  if (!confirm("Удалить ВСЕ данные безвозвратно? Сначала сделайте экспорт.")) return;
  if (!confirm("Точно? Это необратимо.")) return;
  await dbClear(S_DATA);
  await dbClear(S_TRASH);
  CACHE = {};
  initState = { participants: [], current: -1, round: 1 };
  await saveInitState();
  toast("Все данные удалены");
  render();
}
function renderSettings() {
  document.getElementById("main-content").innerHTML =
    '<div class="view-head"><h2>Настройки</h2></div>' +
    '<div class="card"><h3>Резервные копии</h3>' +
      '<p class="small" style="margin-bottom:0.6rem">Экспорт сохраняет все записи, персонажей, связи, изображения (как base64) и состояние боя в один JSON-файл.</p>' +
      '<div class="list-controls">' +
        '<button class="btn" onclick="exportJSON()">⬇ Экспорт JSON</button>' +
        '<label class="file-label btn">⬆ Импорт JSON<input type="file" accept=".json,application/json" onchange="if(this.files[0]) importJSONFile(this.files[0])"></label>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h3>Папка данных</h3>' +
      '<p class="small" style="margin-bottom:0.6rem">Выберите папку на диске — приложение будет автоматически сохранять туда data.json после каждого изменения. Работает в Chrome и Edge на компьютере.</p>' +
      '<div id="folder-status"></div>' +
    '</div>' +
    '<div class="card"><h3>Опасная зона</h3>' +
      '<button class="btn btn-danger" onclick="wipeAll()">Стереть все данные</button>' +
    '</div>';
  updateFolderStatus();
}

/* ===== Лайтбокс ===== */
function lbShow() {
  if (!lbArr.length) return;
  if (lbIdx < 0) lbIdx = lbArr.length - 1;
  if (lbIdx >= lbArr.length) lbIdx = 0;
  document.getElementById("lb-image").src = lbArr[lbIdx];
  document.getElementById("lb-counter").textContent = (lbIdx + 1) + " / " + lbArr.length + (lbName ? " · " + lbName : "");
  document.getElementById("lightbox").classList.remove("hidden");
}
function closeLightbox() { document.getElementById("lightbox").classList.add("hidden"); }
function lbNav(d) { lbIdx += d; lbShow(); }
function lbDownload() {
  const a = document.createElement("a");
  a.href = lbArr[lbIdx];
  a.download = lbName ? (lbName + "-" + (lbIdx + 1) + ".png") : ("image-" + (lbIdx + 1) + ".png");
  a.click();
}

/* ===== Редактор описания ===== */
function edWrap(before, after) {
  const ta = document.getElementById("f-desc") || document.getElementById("ch-desc");
  if (!ta) return;
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e) || "текст";
  ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
  ta.focus();
  ta.selectionStart = s + before.length;
  ta.selectionEnd = s + before.length + sel.length;
}
function edLine(prefix) {
  const ta = document.getElementById("f-desc") || document.getElementById("ch-desc");
  if (!ta) return;
  const s = ta.selectionStart;
  const start = ta.value.lastIndexOf("\n", s - 1) + 1;
  ta.value = ta.value.slice(0, start) + prefix + ta.value.slice(start);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = s + prefix.length;
}

/* ===== Модальное окно ===== */
function openModal(html) {
  document.getElementById("modal").innerHTML = html;
  document.getElementById("modal-overlay").classList.add("active");
}
function closeModal() {
  document.getElementById("modal-overlay").classList.remove("active");
  document.getElementById("modal").innerHTML = "";
}

/* ===== Запуск ===== */
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!document.getElementById("lightbox").classList.contains("hidden")) closeLightbox();
    else closeModal();
  }
  if (e.key === "ArrowLeft" && !document.getElementById("lightbox").classList.contains("hidden")) lbNav(-1);
  if (e.key === "ArrowRight" && !document.getElementById("lightbox").classList.contains("hidden")) lbNav(1);
});
document.getElementById("modal-overlay").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) closeModal();
});
async function init() {
  db = await openDB();
  await loadInitState();
  const all = await dbAll(S_DATA);
  refreshCache(all);
  render();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}
init();
