"use strict";
/* ========= Данные и утилиты ========= */
let DB = null, RECS = [], CHARS = [], LINKS = [], TRASH = [];
let INIT = { id: "main", participants: [], current: null, round: 1 };
let FOLDER_HANDLE = null;
const STATE = { view: "dashboard", refKind: "race", refQ: "", refTag: null, refPage: 1, refPer: 12, charFilter: "all", addSrc: "char" };
const STORES = ["records", "characters", "links", "initiative", "trash", "settings"];
const KINDS = {
  race: { n: "Расы", i: "🧝" },
  subrace: { n: "Подрасы", i: "🧬", parent: "race" },
  cls: { n: "Классы", i: "⚔" },
  subclass: { n: "Подклассы", i: "✨", parent: "cls" },
  deity: { n: "Божества", i: "🕊" },
  creature: { n: "Существа", i: "🐉" },
  map: { n: "Карты", i: "🗺" },
  skill: { n: "Навыки", i: "📚" },
  trait: { n: "Черты", i: "💠" },
  poison: { n: "Яды", i: "🧪" }
};
const KIND_KEYS = Object.keys(KINDS);
const STATS = [
  ["str", "Сила", "СИЛ"], ["dex", "Ловкость", "ЛОВ"], ["con", "Телосложение", "ТЕЛ"],
  ["int", "Интеллект", "ИНТ"], ["wis", "Мудрость", "МДР"], ["cha", "Характер", "ХАР"], ["att", "Внимание", "ВНИ"]
];
function $(s) { return document.querySelector(s); }
function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function uid() { return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9); }
function fmt(t) { return esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/\*([^*]+)\*/g, "<i>$1</i>").replace(/\n/g, "<br>"); }
function parseTags(s) { return (s || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean); }
function recsOfKind(k) { return RECS.filter(function (r) { return r.kind === k; }); }
function recById(k, id) { return RECS.find(function (r) { return r.kind === k && r.id === id; }) || null; }
function charById(id) { return CHARS.find(function (c) { return c.id === id; }) || null; }
function linkTargetName(t, i) { if (t === "char") { const c = charById(i); return c ? c.name : "(удалён)"; } const r = recById(t, i); return r ? r.name : "(удалена)"; }
function linksOf(type, id) { return LINKS.filter(function (l) { return (l.aType === type && l.aId === id) || (l.bType === type && l.bId === id); }); }
function modOf(v) { if (v === "" || v == null || isNaN(Number(v))) return null; return Math.floor((Number(v) - 10) / 2); }
function modStr(m) { return m == null ? "" : (m >= 0 ? "+" + m : String(m)); }
function selVal(id) { const el = document.getElementById(id); return el ? el.value : ""; }
function toast(msg) {
  let t = document.getElementById("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add("show");
  clearTimeout(t._tm); t._tm = setTimeout(function () { t.classList.remove("show"); }, 2200);
}
function navTo(v) { STATE.view = v; closeSidebar(); window.scrollTo(0, 0); render(); }
function toggleSidebar() { document.getElementById("sidebar").classList.toggle("open"); }
function closeSidebar() { document.getElementById("sidebar").classList.remove("open"); }
function openRef(k) { STATE.refKind = k; STATE.refPage = 1; STATE.refTag = null; STATE.view = "refs"; render(); }

/* ========= IndexedDB ========= */
function openDB() {
  return new Promise(function (res, rej) {
    const o = indexedDB.open("dnd-ref");
    o.onupgradeneeded = function (e) {
      const db = e.target.result;
      STORES.forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: "id" }); });
    };
    o.onsuccess = function (e) { DB = e.target.result; ensureStores().then(res, rej); };
    o.onerror = function () { rej(o.error); };
    o.onblocked = function () { rej(new Error("База заблокирована другой вкладкой — закрой остальные вкладки приложения")); };
  });
}
function ensureStores() {
  const missing = STORES.filter(function (s) { return !DB.objectStoreNames.contains(s); });
  if (!missing.length) return Promise.resolve();
  const v = DB.version + 1; DB.close();
  return new Promise(function (res, rej) {
    const o = indexedDB.open("dnd-ref", v);
    o.onupgradeneeded = function (e) {
      const db = e.target.result;
      missing.forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: "id" }); });
    };
    o.onsuccess = function (e) { DB = e.target.result; res(); };
    o.onerror = function () { rej(o.error); };
    o.onblocked = function () { rej(new Error("База заблокирована другой вкладкой")); };
  });
}
function dbPut(st, val) { return new Promise(function (res, rej) { const tx = DB.transaction(st, "readwrite"); tx.objectStore(st).put(val); tx.oncomplete = res; tx.onerror = function () { rej(tx.error); }; }); }
function dbDel(st, key) { return new Promise(function (res, rej) { const tx = DB.transaction(st, "readwrite"); tx.objectStore(st).delete(key); tx.oncomplete = res; tx.onerror = function () { rej(tx.error); }; }); }
function dbGetAll(st) { return new Promise(function (res, rej) { const rq = DB.transaction(st, "readonly").objectStore(st).getAll(); rq.onsuccess = function () { res(rq.result || []); }; rq.onerror = function () { rej(rq.error); }; }); }
function migrateLegacy() {
  /* старые сборки могли оставить данные в тех же хранилищах — они уже здесь; проверим дубликаты */
  const seen = new Set(); RECS = RECS.filter(function (r) { const k = r.kind + "|" + r.id; if (seen.has(k)) return false; seen.add(k); return true; });
  const sc = new Set(); CHARS = CHARS.filter(function (c) { if (sc.has(c.id)) return false; sc.add(c.id); return true; });
  return Promise.resolve();
}
async function loadAll() {
  const arr = await Promise.all(STORES.map(dbGetAll));
  RECS = arr[0] || []; CHARS = arr[1] || []; LINKS = arr[2] || []; TRASH = arr[3] || [];
  INIT = arr[4] && arr[4][0] ? arr[4][0] : { id: "main", participants: [], current: null, round: 1 };
  INIT.participants = INIT.participants || []; INIT.round = INIT.round || 1;
  const app = (arr[5] || []).find(function (x) { return x.id === "app"; });
  FOLDER_HANDLE = app && app.folder || null;
}
function exportData() {
  return { app: "dnd-reference", exported: new Date().toISOString(), records: RECS, characters: CHARS, links: LINKS, initiative: { participants: INIT.participants, current: INIT.current, round: INIT.round }, trash: TRASH };
}
let _fsT = null;
function fsDebounce() { clearTimeout(_fsT); _fsT = setTimeout(syncFolder, 1200); }
async function syncFolder() {
  try {
    if (!FOLDER_HANDLE) return;
    const fh = await FOLDER_HANDLE.getFileHandle("data.json", { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(exportData(), null, 2));
    await w.close();
  } catch (e) { console.warn("[app] папка данных:", e); }
}

/* ========= Рендер ========= */
function render() {
  document.querySelectorAll(".sidebar a").forEach(function (a) { a.classList.toggle("active", a.dataset.view === STATE.view); });
  const m = document.getElementById("main-content");
  let html = "";
  try {
    if (STATE.view === "dashboard") html = viewDashboard();
    else if (STATE.view === "refs") html = viewRefs();
    else if (STATE.view === "characters") html = viewCharacters();
    else if (STATE.view === "initiative") html = viewInitiative();
    else if (STATE.view === "trash") html = viewTrash();
    else if (STATE.view === "settings") html = viewSettings();
  } catch (e) {
    html = '<div class="card"><h2>Ошибка отрисовки</h2><p class="muted">' + esc(e && e.message || String(e)) + "</p></div>";
  }
  m.innerHTML = html;
  if (STATE.view === "initiative") { fillCharSelect("i-char"); fillSelect("i-creature", "creature", null); }
}
function viewDashboard() {
  const cards = KIND_KEYS.map(function (k) {
    return '<div class="dash-card" onclick="openRef(\'' + k + '\')"><div class="dash-num">' + recsOfKind(k).length + '</div><div class="dash-name">' + KINDS[k].i + " " + KINDS[k].n + "</div></div>";
  }).join("")
    + '<div class="dash-card" onclick="navTo(\'characters\')"><div class="dash-num">' + CHARS.length + '</div><div class="dash-name">🎭 Персонажи</div></div>'
    + '<div class="dash-card" onclick="navTo(\'initiative\')"><div class="dash-num">' + INIT.participants.length + '</div><div class="dash-name">⚔️ Инициатива</div></div>';
  return '<div class="view-head"><h2>🏠 Главная</h2><p class="muted">D&D Справочник — материалы кампании в одном месте.</p></div><div class="dash-grid">' + cards + "</div>";
}

/* ========= Справочники ========= */
function setRefKind(k) { STATE.refKind = k; STATE.refPage = 1; STATE.refTag = null; render(); }
function setRefQ(v) { STATE.refQ = v; STATE.refPage = 1; render(); const el = document.getElementById("ref-q"); if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } }
function setRefTag(ix) { const t = (window._refTags || [])[ix]; if (t == null) return; STATE.refTag = (STATE.refTag === t) ? null : t; STATE.refPage = 1; render(); }
function refPage(d) { const all = RECS.filter(function (r) { return r.kind === STATE.refKind; }); const pages = Math.max(1, Math.ceil(all.length / STATE.refPer)); STATE.refPage = Math.min(Math.max(1, STATE.refPage + d), pages); render(); }

function viewRefs() {
  const k = STATE.refKind;
  const all = recsOfKind(k);
  let list = all;
  if (STATE.refQ) {
    const q = STATE.refQ.toLowerCase();
    list = list.filter(function (r) {
      return (r.name || "").toLowerCase().includes(q) || (r.desc || "").toLowerCase().includes(q) || (r.tags || []).some(function (t) { return t.toLowerCase().includes(q); });
    });
  }
  if (STATE.refTag) list = list.filter(function (r) { return (r.tags || []).includes(STATE.refTag); });
  const pages = Math.max(1, Math.ceil(list.length / STATE.refPer));
  if (STATE.refPage > pages) STATE.refPage = pages;
  window._refTags = Array.from(new Set(all.flatMap(function (r) { return r.tags || []; })));
  const tagChips = window._refTags.map(function (t, ix) {
    return '<span class="tag-chip' + (STATE.refTag === t ? " active" : "") + '" onclick="setRefTag(' + ix + ')">' + esc(t) + "</span>";
  }).join("");
  const shown = list.slice((STATE.refPage - 1) * STATE.refPer, STATE.refPage * STATE.refPer);
  const subtabs = KIND_KEYS.map(function (kk) {
    return '<button class="subtab' + (kk === k ? " active" : "") + '" onclick="setRefKind(\'' + kk + '\')">' + KINDS[kk].i + " " + KINDS[kk].n + "</button>";
  }).join("");
  return '<div class="view-head"><h2>📚 Справочники</h2></div>'
    + '<div class="subtabs">' + subtabs + "</div>"
    + '<div class="list-controls"><input id="ref-q" placeholder="Поиск по названию, описанию и тегам" value="' + esc(STATE.refQ) + '" oninput="setRefQ(this.value)"><button class="btn" onclick="openRecordForm(\'' + k + '\',null)">＋ Добавить</button></div>'
    + '<div class="tags-row">' + tagChips + "</div>"
    + '<div class="grid">' + (shown.map(refCard).join("") || '<div class="muted">Записей нет.</div>') + "</div>"
    + (list.length > STATE.refPer ? '<div class="pagination"><button class="btn btn-sm" onclick="refPage(-1)">←</button><span>Стр. ' + STATE.refPage + " из " + pages + '</span><button class="btn btn-sm" onclick="refPage(1)">→</button></div>' : "");
}
function refCard(r) {
  const mini = (r.images || []).slice(0, 3).map(function (im, ix) {
    return '<img class="mini-img" src="' + im.data + '" alt="" onclick="event.stopPropagation();openLightboxById(\'' + r.kind + "','" + r.id + "'," + ix + ')">';
  }).join("");
  const more = (r.images || []).length > 3 ? '<span class="mini-more">… и ещё ' + ((r.images || []).length - 3) + "</span>" : "";
  const tags = (r.tags || []).map(function (t) { return '<span class="tag-chip passive">' + esc(t) + "</span>"; }).join("");
  const loc = r.kind === "map" && r.location ? '<div class="muted small">📍 ' + esc(r.location) + "</div>" : "";
  const d = r.desc || "";
  return '<div class="card rec-card" onclick="openRecordPopup(\'' + r.kind + "','" + r.id + '\')"><h3>' + esc(r.name) + "</h3>" + loc
    + '<div class="mini-row">' + mini + more + '</div><div class="tags-row small-tags">' + tags + "</div>"
    + '<div class="card-desc">' + fmt(d.slice(0, 140)) + (d.length > 140 ? "…" : "") + "</div></div>";
}

/* ========= Модальные окна ========= */
function openModal(html) { document.getElementById("modal").innerHTML = html; document.getElementById("modal-overlay").classList.add("active"); }
function closeModal() { document.getElementById("modal-overlay").classList.remove("active"); document.getElementById("modal").innerHTML = ""; }
function parentName(kind, r) {
  const pk = KINDS[kind].parent; if (!pk) return "";
  const p = recById(pk, r.parent); return p ? p.name : "— не выбран —";
}
function openRecordPopup(kind, id) {
  const r = recById(kind, id); if (!r) return;
  window._popup = { t: "rec", kind: kind, id: id };
  renderRecPopup();
}
function renderRecPopup() {
  const p = window._popup; const r = recById(p.kind, p.id);
  if (!r) { closeModal(); render(); return; }
  const gal = (r.images || []).map(function (im, ix) {
    return '<img class="gal-img" src="' + im.data + '" onclick="openLightboxById(\'' + p.kind + "','" + r.id + "'," + ix + ')">';
  }).join("");
  const tags = (r.tags || []).map(function (t) { return '<span class="tag-chip passive">' + esc(t) + "</span>"; }).join("");
  const extra = p.kind === "map" && r.location ? '<p class="muted">📍 Локация: ' + esc(r.location) + "</p>" : "";
  const parentLbl = KINDS[p.kind].parent ? '<p class="muted">Родитель: ' + esc(parentName(p.kind, r)) + "</p>" : "";
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>'
    + '<div class="popup-type">' + KINDS[p.kind].i + " " + KINDS[p.kind].n + '</div><h2>' + esc(r.name) + "</h2>"
    + extra + parentLbl
    + (tags ? '<div class="tags-row">' + tags + "</div>" : "")
    + (r.desc ? '<div class="popup-desc">' + fmt(r.desc) + "</div>" : "")
    + (gal ? '<div class="gallery">' + gal + '</div><button class="btn btn-sm" style="margin-top:.6rem" onclick="downloadAllImages(\'' + p.kind + "','" + r.id + '\')">⬇ Скачать все</button>' : "")
    + linksBlock(p.kind, r.id)
    + '<div class="popup-actions"><button class="btn" onclick="openRecordForm(\'' + p.kind + "','" + r.id + '\')">✎ Изменить</button>'
    + '<button class="btn btn-danger" onclick="moveToTrash(\'' + p.kind + "','" + r.id + '\')">🗑 В корзину</button></div></div>');
}

/* ========= Форма записи ========= */
function openRecordForm(kind, id) {
  const r = id ? recById(kind, id) : null;
  window._form = { type: "rec", kind: kind, id: id || null, imgs: (r && r.images || []).slice() };
  const pk = KINDS[kind].parent;
  let parentField = "";
  if (pk) {
    const opts = recsOfKind(pk).slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); })
      .map(function (x) { return '<option value="' + x.id + '"' + (r && r.parent === x.id ? " selected" : "") + ">" + esc(x.name) + "</option>"; }).join("");
    parentField = '<label>' + (pk === "race" ? "Раса (родительская)" : "Класс (родительский)") + '</label><select id="f-parent"><option value="">— не выбран —</option>' + opts + "</select>";
  }
  const locField = kind === "map" ? '<label>Локация</label><input id="f-loc" value="' + esc(r && r.location || "") + '">' : "";
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>'
    + "<h2>" + (r ? "Изменить: " : "Новая запись: ") + KINDS[kind].n + "</h2>"
    + '<label>Название</label><input id="f-name" value="' + esc(r ? r.name : "") + '">'
    + parentField + locField
    + '<label>Описание</label><textarea id="f-desc" rows="5">' + esc(r ? r.desc || "" : "") + "</textarea>"
    + '<div class="editor-toolbar"><button type="button" onclick="descSurround(\'f-desc\',\'**\',\'**\')">Ж — жирный</button><button type="button" onclick="descSurround(\'f-desc\',\'*\',\'*\')">К — курсив</button></div>'
    + '<div class="desc-preview" id="f-desc-prev"></div>'
    + '<label>Теги (через запятую)</label><input id="f-tags" value="' + esc(r ? (r.tags || []).join(", ") : "") + '">'
    + '<label>Изображения</label><div class="img-manage" id="f-imgs"></div>'
    + '<label class="file-label">＋ Загрузить изображения<input type="file" accept="image/*" multiple onchange="addFormImages(this)"></label>'
    + '<div class="popup-actions"><button class="btn" onclick="saveRecord()">💾 Сохранить</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
  renderFormImgs(); updateDescPrev("f-desc");
  document.getElementById("f-desc").addEventListener("input", function () { updateDescPrev("f-desc"); });
}
function descSurround(id, a, b) {
  const el = document.getElementById(id); const s = el.selectionStart, e2 = el.selectionEnd; const v = el.value;
  el.value = v.slice(0, s) + a + v.slice(s, e2) + b + v.slice(e2); el.focus(); updateDescPrev(id);
}
function updateDescPrev(id) {
  const el = document.getElementById(id); const pv = document.getElementById(id + "-prev");
  if (pv && el) pv.innerHTML = fmt(el.value).slice(0, 300);
}
function addFormImages(input) {
  const fs = Array.from(input.files || []);
  fs.forEach(function (f) {
    const rd = new FileReader();
    rd.onload = function () { window._form.imgs.push({ name: f.name, data: rd.result }); renderFormImgs(); };
    rd.readAsDataURL(f);
  });
  input.value = "";
}
function renderFormImgs() {
  const box = document.getElementById("f-imgs"); if (!box) return;
  box.innerHTML = window._form.imgs.map(function (im, ix) {
    return '<div class="img-manage-item"><img class="mini-img" src="' + im.data + '"><span class="img-manage-name">' + esc(im.name) + '</span><button class="chip-x" onclick="rmFormImg(' + ix + ')">✕</button></div>';
  }).join("") || '<span class="muted small">Пока ничего не загружено.</span>';
}
function rmFormImg(ix) { window._form.imgs.splice(ix, 1); renderFormImgs(); }
function saveRecord() {
  const f = window._form; if (!f) return;
  const name = document.getElementById("f-name").value.trim();
  if (!name) { toast("Введите название"); return; }
  let r = f.id ? recById(f.kind, f.id) : null; const isNew = !r;
  if (!r) { r = { id: uid(), kind: f.kind }; RECS.push(r); }
  r.name = name; r.desc = document.getElementById("f-desc").value;
  r.tags = parseTags(document.getElementById("f-tags").value); r.images = f.imgs.slice();
  const pk = KINDS[f.kind].parent;
  if (pk) { r.parent = selVal("f-parent") || null; }
  if (f.kind === "map") r.location = (document.getElementById("f-loc") || { value: "" }).value.trim();
  dbPut("records", r).then(function () {
    fsDebounce(); closeModal(); render();
    if (window._popup && window._popup.t === "rec" && window._popup.kind === f.kind && window._popup.id === r.id) renderRecPopup();
    toast(isNew ? "Создано" : "Сохранено");
  });
}

/* ========= Связи ========= */
function linksBlock(type, id) {
  const ls = linksOf(type, id);
  const items = ls.map(function (l) {
    const other = (l.aType === type && l.aId === id) ? { t: l.bType, i: l.bId } : { t: l.aType, i: l.aId };
    return '<div class="link-chip"><span class="link-type">' + (other.t === "char" ? "Персонаж" : esc(KINDS[other.t].n)) + "</span>"
      + '<a href="#" class="link-name" onclick="openLinkTarget(\'' + other.t + "','" + other.i + '\');return false;">' + esc(linkTargetName(other.t, other.i)) + "</a>"
      + (l.note ? '<span class="link-note">' + esc(l.note) + "</span>" : "")
      + '<button class="chip-x" onclick="delLink(\'' + l.id + "','" + type + "','" + id + '\')">✕</button></div>';
  }).join("");
  return '<div class="popup-links"><div class="links-head"><h4>🔗 Связи</h4><button class="btn btn-sm" onclick="showLinkForm(\'' + type + "','" + id + '\')">＋ Связь</button></div>'
    + '<div class="links-list">' + (items || '<div class="muted small">Связей пока нет.</div>') + '</div><div id="link-form-box"></div></div>';
}
function openLinkTarget(t, i) { if (t === "char") openCharPopup(i); else openRecordPopup(t, i); }
function showLinkForm(type, id) {
  const opts = [];
  KIND_KEYS.forEach(function (k) { recsOfKind(k).forEach(function (r) { if (!(k === type && r.id === id)) opts.push({ v: k + "|" + r.id, l: KINDS[k].i + " " + r.name + " — " + KINDS[k].n }); }); });
  CHARS.forEach(function (c) { if (!(type === "char" && c.id === id)) opts.push({ v: "char|" + c.id, l: "🎭 " + c.name + " — Персонаж" }); });
  window._linkOpts = opts;
  const box = document.getElementById("link-form-box"); if (!box) return;
  box.innerHTML = '<div class="card" style="margin-top:.6rem"><h3>Новая связь</h3>'
    + '<label>С чем связать</label><select id="l-target">' + opts.map(function (o, ix) { return '<option value="' + ix + '">' + esc(o.l) + "</option>"; }).join("") + "</select>"
    + '<label>Примечание</label><input id="l-note" placeholder="например: наставник">'
    + '<div class="popup-actions"><button class="btn btn-sm" onclick="addLink(\'' + type + "','" + id + '\')">🔗 Связать</button><button class="btn btn-sm" onclick="hideLinkForm()">Отмена</button></div></div>';
}
function hideLinkForm() { const b = document.getElementById("link-form-box"); if (b) b.innerHTML = ""; }
function addLink(type, id) {
  const sel = document.getElementById("l-target");
  if (!sel || !window._linkOpts || !window._linkOpts.length) { toast("Нет доступных записей"); return; }
  const o = window._linkOpts[Number(sel.value)]; if (!o) return;
  const parts = o.v.split("|"); const bt = parts[0], bi = parts[1];
  const note = (document.getElementById("l-note").value || "").trim();
  if (type === bt && id === bi) { toast("Нельзя связать запись с ней же"); return; }
  const dup = LINKS.some(function (l) {
    return (l.aType === type && l.aId === id && l.bType === bt && l.bId === bi) || (l.aType === bt && l.aId === bi && l.bType === type && l.bId === id);
  });
  if (dup) { toast("Такая связь уже есть"); return; }
  const l = { id: uid(), aType: type, aId: id, bType: bt, bId: bi, note: note };
  LINKS.push(l);
  dbPut("links", l).then(function () { fsDebounce(); refreshPopup(); toast("Связь добавлена"); });
}
function delLink(lid, type, id) { LINKS = LINKS.filter(function (l) { return l.id !== lid; }); dbDel("links", lid).then(function () { fsDebounce(); refreshPopup(); }); }
function refreshPopup() { const p = window._popup; if (!p) return; if (p.t === "char") renderCharPopup(); else renderRecPopup(); }

/* ========= Персонажи ========= */
function setCharFilter(v) { STATE.charFilter = v; render(); }
function viewCharacters() {
  const seg = '<div class="seg">'
    + '<button class="seg-btn' + (STATE.charFilter === "all" ? " active" : "") + '" onclick="setCharFilter(\'all\')">Все</button>'
    + '<button class="seg-btn' + (STATE.charFilter === "player" ? " active" : "") + '" onclick="setCharFilter(\'player\')">Игровые</button>'
    + '<button class="seg-btn' + (STATE.charFilter === "npc" ? " active" : "") + '" onclick="setCharFilter(\'npc\')">Неигровые</button></div>';
  let list = CHARS.slice().sort(function (a, b) { return (a.name || "").localeCompare(b.name || "", "ru"); });
  if (STATE.charFilter !== "all") list = list.filter(function (c) { return c.type === STATE.charFilter; });
  return '<div class="view-head"><h2>🎭 Персонажи</h2><button class="btn" onclick="openCharForm(null)">＋ Новый персонаж</button></div>'
    + '<div class="list-controls">' + seg + "</div>"
    + '<div class="grid">' + (list.map(charCard).join("") || '<div class="muted">Персонажей пока нет.</div>') + "</div>";
}
function charLine(c) {
  const race = c.raceId ? linkTargetName("race", c.raceId) : "";
  const sub = c.subraceId ? linkTargetName("subrace", c.subraceId) : "";
  const cls = c.classId ? linkTargetName("cls", c.classId) : "";
  const scl = c.subclassId ? linkTargetName("subclass", c.subclassId) : "";
  return [race, sub, cls, scl, c.level ? "ур. " + c.level : ""].filter(Boolean).join(" · ");
}
function charCard(c) {
  const g = c.gender === "m" ? " ♂" : c.gender === "f" ? " ♀" : "";
  const badge = c.type === "player" ? '<span class="badge b-player">Игровой</span>' : '<span class="badge b-npc">НПС</span>';
  const stats = STATS.map(function (s) {
    const m = modOf(c.stats && c.stats[s[0]] != null ? c.stats[s[0]] : "");
    return m != null ? '<span class="stat-mini"><b>' + s[2] + "</b>" + modStr(m) + "</span>" : "";
  }).join("");
  const chips = (c.hp ? '<span class="chip chip-hp">HP ' + esc(c.hp) + "</span>" : "")
    + (c.ac ? '<span class="chip chip-ac">КД ' + esc(c.ac) + "</span>" : "")
    + (c.traitId ? '<span class="chip" style="color:var(--success)">💠 ' + esc(linkTargetName("trait", c.traitId)) + "</span>" : "");
  const mini = (c.images || []).slice(0, 3).map(function (im, ix) {
    return '<img class="mini-img" src="' + im.data + '" onclick="event.stopPropagation();openLightboxById(\'char\',\'' + c.id + "'," + ix + ')">';
  }).join("");
  const more = (c.images || []).length > 3 ? '<span class="mini-more">… и ещё ' + ((c.images || []).length - 3) + "</span>" : "";
  return '<div class="card rec-card" onclick="openCharPopup(\'' + c.id + '\')"><div class="char-head"><h3>' + esc(c.name) + g + "</h3>" + badge + "</div>"
    + '<div class="mini-row">' + mini + more + '</div><div class="muted small">' + esc(charLine(c)) + "</div>"
    + (chips ? '<div class="tags-row small-tags">' + chips + "</div>" : "")
    + '<div class="stats-mini">' + stats + "</div></div>";
}
function openCharPopup(id) { const c = charById(id); if (!c) return; window._popup = { t: "char", id: id }; renderCharPopup(); }
function renderCharPopup() {
  const p = window._popup; const c = charById(p.id);
  if (!c) { closeModal(); render(); return; }
  const g = c.gender === "m" ? "♂ мужской" : c.gender === "f" ? "♀ женский" : "— не указан";
  const stats = STATS.map(function (s) {
    const v = c.stats && c.stats[s[0]] != null ? c.stats[s[0]] : "";
    const m = modOf(v);
    return "<tr><td>" + s[1] + "</td><td>" + (esc(String(v)) || "—") + '</td><td class="' + (m == null ? "" : m >= 0 ? "ok" : "mod-neg") + '">' + (modStr(m) || "—") + "</td></tr>";
  }).join("");
  const gal = (c.images || []).map(function (im, ix) {
    return '<img class="gal-img" src="' + im.data + '" onclick="openLightboxById(\'char\',\'' + c.id + "'," + ix + ')">';
  }).join("");
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>'
    + '<div class="popup-type">🎭 Персонаж · ' + (c.type === "player" ? "игровой" : "неигровой") + "</div><h2>" + esc(c.name) + "</h2>"
    + (c.type === "player" && c.player ? '<p class="muted">Игрок: ' + esc(c.player) + "</p>" : "")
    + "<p class=\"muted\">Пол: " + g + (c.level ? " · Уровень: " + esc(c.level) : "") + "</p>"
    + '<p class="muted">' + (esc(charLine(c)) || "Раса и класс не указаны") + "</p>"
    + (c.traitId ? '<p class="muted">Черта: <a href="#" class="link-name" onclick="openLinkTarget(\'trait\',\'' + c.traitId + '\');return false;">' + esc(linkTargetName("trait", c.traitId)) + "</a></p>" : "")
    + ((c.hp || c.ac) ? '<div class="chips-row">' + (c.hp ? '<span class="chip chip-hp">HP ' + esc(c.hp) + "</span>" : "") + (c.ac ? '<span class="chip chip-ac">КД ' + esc(c.ac) + "</span>" : "") + "</div>" : "")
    + (c.stats && Object.keys(c.stats).length ? '<table class="stats-table"><tr><th>Характеристика</th><th>Значение</th><th>Модификатор</th></tr>' + stats + "</table>" : "")
    + (c.desc ? '<div class="popup-desc">' + fmt(c.desc) + "</div>" : "")
    + (gal ? '<div class="gallery">' + gal + '</div><button class="btn btn-sm" style="margin-top:.6rem" onclick="downloadAllImages(\'char\',\'' + c.id + '\')">⬇ Скачать все</button>' : "")
    + linksBlock("char", c.id)
    + '<div class="popup-actions"><button class="btn" onclick="openCharForm(\'' + c.id + '\')">✎ Изменить</button>'
    + '<button class="btn btn-danger" onclick="moveToTrashChar(\'' + c.id + '\')">🗑 В корзину</button></div></div>');
}
function fillSelect(elId, kind, selId) {
  const el = document.getElementById(elId); if (!el) return;
  el.innerHTML = '<option value="">— не выбрано —</option>' + recsOfKind(kind).slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); })
    .map(function (r) { return '<option value="' + r.id + '"' + (r.id === selId ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("");
}
function fillSubSelect(elId, kind, parentId, selId) {
  const el = document.getElementById(elId); if (!el) return;
  const opts = recsOfKind(kind).filter(function (r) { return !r.parent || r.parent === parentId; });
  el.innerHTML = '<option value="">— не выбрано —</option>' + opts.map(function (r) { return '<option value="' + r.id + '"' + (r.id === selId ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("");
}
function fillCharSelect(elId) {
  const el = document.getElementById(elId); if (!el) return;
  el.innerHTML = '<option value="">— выберите —</option>' + CHARS.slice().sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); })
    .map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + "</option>"; }).join("");
}
function onRaceChange() { fillSubSelect("c-subrace", "race", selVal("c-race"), ""); }
function onClassChange() { fillSubSelect("c-subclass", "cls", selVal("c-cls"), ""); }
function setCharType(t) {
  window._charType = t;
  document.getElementById("c-type-player").classList.toggle("active", t === "player");
  document.getElementById("c-type-npc").classList.toggle("active", t === "npc");
  const w = document.getElementById("c-player-wrap"); if (w) w.classList.toggle("hidden", t !== "player");
}
function setCharGender(g) {
  window._charGender = g;
  document.getElementById("c-g-m").classList.toggle("active", g === "m");
  document.getElementById("c-g-f").classList.toggle("active", g === "f");
  document.getElementById("c-g-x").classList.toggle("active", g === "");
}
function updateMod(k) {
  const v = document.getElementById("st-" + k).value;
  document.getElementById("mod-" + k).textContent = modStr(modOf(v)) || "—";
}
function openCharForm(id) {
  const c = id ? charById(id) : null;
  window._form = { type: "char", id: id || null, imgs: (c && c.images || []).slice() };
  window._charType = c ? c.type || "player" : "player";
  window._charGender = c ? c.gender || "" : "";
  const statRows = STATS.map(function (s) {
    const v = c && c.stats && c.stats[s[0]] != null ? c.stats[s[0]] : "";
    return '<div class="ab-row"><label class="ab-label">' + s[1] + '</label><input class="stat-inp" id="st-' + s[0] + '" type="number" min="1" max="30" value="' + esc(String(v)) + '" oninput="updateMod(\'' + s[0] + '\')"><div class="mod-cell" id="mod-' + s[0] + '">—</div></div>';
  }).join("");
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>'
    + "<h2>" + (c ? "Изменить персонажа" : "Новый персонаж") + "</h2>"
    + '<label>Имя</label><input id="c-name" value="' + esc(c ? c.name : "") + '">'
    + '<div class="form-row"><div><label>Тип</label><div class="seg">'
    + '<button type="button" class="seg-btn' + (window._charType === "player" ? " active" : "") + '" id="c-type-player" onclick="setCharType(\'player\')">Игровой</button>'
    + '<button type="button" class="seg-btn' + (window._charType === "npc" ? " active" : "") + '" id="c-type-npc" onclick="setCharType(\'npc\')">Неигровой</button></div></div>'
    + '<div id="c-player-wrap" class="' + (window._charType === "player" ? "" : "hidden") + '"><label>Игрок</label><input id="c-player" value="' + esc(c ? c.player || "" : "") + '" placeholder="Имя игрока"></div></div>'
    + '<div class="form-row"><div><label>Пол</label><div class="seg">'
    + '<button type="button" class="seg-btn' + (window._charGender === "m" ? " active" : "") + '" id="c-g-m" onclick="setCharGender(\'m\')">♂ М</button>'
    + '<button type="button" class="seg-btn' + (window._charGender === "f" ? " active" : "") + '" id="c-g-f" onclick="setCharGender(\'f\')">♀ Ж</button>'
    + '<button type="button" class="seg-btn' + (window._charGender === "" ? " active" : "") + '" id="c-g-x" onclick="setCharGender(\'\')">—</button></div></div>'
    + '<div><label>Уровень</label><input id="c-level" type="number" min="1" value="' + esc(c ? c.level || "" : "") + '"></div></div>'
    + '<div class="form-row"><div><label>Раса</label><select id="c-race" onchange="onRaceChange()"></select></div>'
    + '<div><label>Подраса</label><select id="c-subrace"></select></div></div>'
    + '<div class="form-row"><div><label>Класс</label><select id="c-cls" onchange="onClassChange()"></select></div>'
    + '<div><label>Подкласс</label><select id="c-subclass"></select></div></div>'
    + '<label>Черта (из справочника)</label><select id="c-trait"></select>'
    + '<div class="form-row"><div><label>HP (хиты)</label><input id="c-hp" type="number" min="0" value="' + esc(c ? c.hp || "" : "") + '"></div>'
    + '<div><label>Класс брони (КД)</label><input id="c-ac" type="number" min="0" value="' + esc(c ? c.ac || "" : "") + '"></div></div>'
    + '<div class="form-subhead">Характеристики</div>' + statRows
    + '<label style="margin-top:.8rem">Описание</label><textarea id="c-desc" rows="4">' + esc(c ? c.desc || "" : "") + "</textarea>"
    + '<div class="editor-toolbar"><button type="button" onclick="descSurround(\'c-desc\',\'**\',\'**\')">Ж — жирный</button><button type="button" onclick="descSurround(\'c-desc\',\'*\',\'*\')">К — курсив</button></div>'
    + '<div class="desc-preview" id="c-desc-prev"></div>'
    + '<label>Теги (через запятую)</label><input id="c-tags" value="' + esc(c ? (c.tags || []).join(", ") : "") + '">'
    + '<label>Изображения</label><div class="img-manage" id="f-imgs"></div>'
    + '<label class="file-label">＋ Загрузить изображения<input type="file" accept="image/*" multiple onchange="addFormImages(this)"></label>'
    + '<div class="popup-actions"><button class="btn" onclick="saveChar()">💾 Сохранить</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
  fillSelect("c-race", "race", c ? c.raceId : null);
  fillSubSelect("c-subrace", "race", selVal("c-race"), c ? c.subraceId : null);
  fillSelect("c-cls", "cls", c ? c.classId : null);
  fillSubSelect("c-subclass", "cls", selVal("c-cls"), c ? c.subclassId : null);
  fillSelect("c-trait", "trait", c ? c.traitId : null);
  STATS.forEach(function (s) { updateMod(s[0]); });
  renderFormImgs(); updateDescPrev("c-desc");
  document.getElementById("c-desc").addEventListener("input", function () { updateDescPrev("c-desc"); });
}
function saveChar() {
  const f = window._form; if (!f) return;
  const name = document.getElementById("c-name").value.trim();
  if (!name) { toast("Введите имя"); return; }
  let c = f.id ? charById(f.id) : null; const isNew = !c;
  if (!c) { c = { id: uid() }; CHARS.push(c); }
  c.name = name; c.type = window._charType || "player"; c.gender = window._charGender || "";
  c.player = (document.getElementById("c-player").value || "").trim();
  c.level = document.getElementById("c-level").value;
  c.hp = document.getElementById("c-hp").value; c.ac = document.getElementById("c-ac").value;
  c.raceId = selVal("c-race") || null; c.subraceId = selVal("c-subrace") || null;
  c.classId = selVal("c-cls") || null; c.subclassId = selVal("c-subclass") || null; c.traitId = selVal("c-trait") || null;
  c.stats = {};
  STATS.forEach(function (s) { const v = document.getElementById("st-" + s[0]).value; if (v !== "") c.stats[s[0]] = Number(v); });
  c.desc = document.getElementById("c-desc").value;
  c.tags = parseTags(document.getElementById("c-tags").value);
  c.images = f.imgs.slice();
  dbPut("characters", c).then(function () {
    fsDebounce(); closeModal(); render();
    if (window._popup && window._popup.t === "char" && window._popup.id === c.id) renderCharPopup();
    toast(isNew ? "Создан" : "Сохранено");
  });
}

/* ========= Боевая инициатива ========= */
function setAddSrc(v) { STATE.addSrc = v; render(); }
let _initT = null;
function saveInit() { clearTimeout(_initT); _initT = setTimeout(saveInitNow, 300); }
function saveInitNow() { dbPut("initiative", INIT).then(fsDebounce); }
function viewInitiative() {
  const P = INIT.participants;
  const cur = P.find(function (x) { return x.uid === INIT.current; });
  const curName = cur ? cur.name : "";
  const srcBtns = [["char", "🎭 Персонаж"], ["creature", "🐉 Существо"], ["own", "✍ Своё имя"]].map(function (s) {
    return '<button class="seg-btn' + (STATE.addSrc === s[0] ? " active" : "") + '" onclick="setAddSrc(\'' + s[0] + '\')">' + s[1] + "</button>";
  }).join("");
  const srcField = STATE.addSrc === "char" ? '<select id="i-char"></select>'
    : STATE.addSrc === "creature" ? '<select id="i-creature"></select>'
    : '<input id="i-name" placeholder="Имя участника">';
  const addForm = '<div class="card"><h3>Добавить участника</h3><div class="seg" style="margin-bottom:.5rem">' + srcBtns + "</div>"
    + '<div class="list-controls">' + srcField + '<input id="i-ini" type="number" placeholder="Иниц." style="max-width:110px"><button class="btn" onclick="addInitParticipant()">＋ Добавить</button></div></div>';
  const rows = P.map(function (p, ix) {
    return '<div class="init-row' + (p.uid === INIT.current ? " active" : "") + '">'
      + '<div class="init-num">' + (p.uid === INIT.current ? '<span class="turn-arrow">→</span>' : ix + 1) + "</div>"
      + '<div class="init-name"><div class="init-name-text">' + esc(p.name) + "</div></div>"
      + '<div><input class="init-inp" type="number" value="' + esc(p.ini) + '" oninput="updP(\'' + p.uid + '\',\'ini\',this.value)"></div>'
      + '<div><input class="init-inp init-hp" type="number" placeholder="HP" value="' + esc(p.hp || "") + '" oninput="updP(\'' + p.uid + '\',\'hp\',this.value)"></div>'
      + '<div><input class="init-inp init-ac" type="number" placeholder="КД" value="' + esc(p.ac || "") + '" oninput="updP(\'' + p.uid + '\',\'ac\',this.value)"></div>'
      + '<button class="icon-btn" onclick="moveP(\'' + p.uid + '\',-1)">↑</button>'
      + '<button class="icon-btn" onclick="moveP(\'' + p.uid + '\',1)">↓</button>'
      + '<button class="icon-btn" onclick="delP(\'' + p.uid + '\')">✕</button></div>';
  }).join("");
  return '<div class="view-head"><h2>⚔️ Боевая инициатива</h2></div>'
    + '<div class="init-head"><div class="round-badge">Раунд: ' + (INIT.round || 1) + (curName ? " · Ход: " + esc(curName) : "") + "</div>"
    + '<div class="init-controls"><button class="btn btn-sm" onclick="sortInit()">⇅ Сортировать</button>'
    + '<button class="btn btn-sm" onclick="nextTurn()">▶ Следующий ход</button>'
    + '<button class="btn btn-sm" onclick="resetFight()">⟲ Сброс</button>'
    + '<button class="btn btn-sm btn-danger" onclick="clearFight()">🗑 Очистить</button></div></div>'
    + addForm
    + '<div class="init-cols"><span>#</span><span>Участник</span><span>Иниц.</span><span>HP</span><span>КД</span><span></span><span></span><span></span></div>'
    + (rows || '<div class="muted">Список боя пуст. Добавь участников.</div>');
}
function addInitParticipant() {
  const P = INIT.participants;
  let name = "", refType = null, refId = null, hp = "", ac = "";
  if (STATE.addSrc === "char") {
    const c = charById(selVal("i-char"));
    if (!c) { toast("Выберите персонажа"); return; }
    refType = "char"; refId = c.id; name = c.name; hp = c.hp || ""; ac = c.ac || "";
  } else if (STATE.addSrc === "creature") {
    const r = recById("creature", selVal("i-creature"));
    if (!r) { toast("Выберите существо"); return; }
    refType = "creature"; refId = r.id; name = r.name;
  } else {
    name = (document.getElementById("i-name").value || "").trim();
    if (!name) { toast("Введите имя"); return; }
  }
  const ini = document.getElementById("i-ini").value;
  P.push({ uid: uid(), refType: refType, refId: refId, name: name, ini: ini, hp: hp, ac: ac });
  saveInitNow(); render();
}
function updP(pu, k, v) { const p = INIT.participants.find(function (x) { return x.uid === pu; }); if (!p) return; p[k] = v; saveInit(); }
function moveP(pu, d) {
  const P = INIT.participants; const ix = P.findIndex(function (x) { return x.uid === pu; });
  const j = ix + d; if (ix < 0 || j < 0 || j >= P.length) return;
  const t = P[ix]; P[ix] = P[j]; P[j] = t;
  saveInitNow(); render();
}
function delP(pu) {
  INIT.participants = INIT.participants.filter(function (x) { return x.uid !== pu; });
  if (INIT.current === pu) INIT.current = null;
  saveInitNow(); render();
}
function sortInit() {
  if (!INIT.participants.length) return;
  INIT.participants = INIT.participants.map(function (p, i) { return { p: p, i: i }; })
    .sort(function (a, b) { return (Number(b.p.ini) || -999) - (Number(a.p.ini) || -999) || a.i - b.i; })
    .map(function (x) { return x.p; });
  if (INIT.current && !INIT.participants.some(function (x) { return x.uid === INIT.current; })) INIT.current = null;
  saveInitNow(); render();
}
function nextTurn() {
  const P = INIT.participants;
  if (!P.length) { toast("Список боя пуст"); return; }
  if (!INIT.current || !P.some(function (x) { return x.uid === INIT.current; })) {
    INIT.current = P[0].uid;
  } else {
    const ix = P.findIndex(function (x) { return x.uid === INIT.current; });
    if (ix === P.length - 1) { INIT.current = P[0].uid; INIT.round = (INIT.round || 1) + 1; }
    else INIT.current = P[ix + 1].uid;
  }
  saveInitNow(); render(); scrollActive();
}
function scrollActive() { const el = document.querySelector(".init-row.active"); if (el) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
function resetFight() {
  if (!confirm("Начать бой заново? Участники останутся, ход и раунды обнулятся.")) return;
  INIT.current = null; INIT.round = 1;
  saveInitNow(); render(); toast("Бой начат заново");
}
function clearFight() {
  if (!confirm("Полностью очистить список боя? Справочники и персонажи не пострадают.")) return;
  INIT.participants = []; INIT.current = null; INIT.round = 1;
  saveInitNow(); render(); toast("Список боя очищен");
}

/* ========= Корзина ========= */
function KIND_NAME(t) { return t === "char" ? "Персонаж" : (KINDS[t] ? KINDS[t].n : t); }
function viewTrash() {
  const rows = TRASH.slice().sort(function (a, b) { return b.at - a.at; }).map(function (it) {
    const d = new Date(it.at);
    return '<div class="card trash-row"><div><b>' + esc(it.data.name || "") + '</b><div class="muted small">' + KIND_NAME(it.type) + " · удалено " + d.toLocaleDateString("ru-RU") + "</div></div>"
      + '<div class="trash-actions"><button class="btn btn-sm" onclick="restoreItem(\'' + it.id + '\')">↩ Восстановить</button>'
      + '<button class="btn btn-sm btn-danger" onclick="purgeItem(\'' + it.id + '\')">✕ Удалить навсегда</button></div></div>';
  }).join("");
  return '<div class="view-head"><h2>🗑 Корзина</h2></div>' + (rows || '<div class="muted">Корзина пуста.</div>');
}
function restoreItem(tid) {
  const it = TRASH.find(function (x) { return x.id === tid; }); if (!it) return;
  TRASH = TRASH.filter(function (x) { return x.id !== tid; });
  if (it.type === "char") { if (!CHARS.some(function (c) { return c.id === it.data.id; })) CHARS.push(it.data); }
  else { if (!RECS.some(function (r) { return r.id === it.data.id; })) RECS.push(it.data); }
  dbDel("trash", tid).then(function () {
    const st = it.type === "char" ? dbPut("characters", it.data) : dbPut("records", it.data);
    st.then(function () { fsDebounce(); render(); toast("Восстановлено"); });
  });
}
function purgeItem(tid) {
  if (!confirm("Удалить навсегда?")) return;
  const it = TRASH.find(function (x) { return x.id === tid; }); if (!it) return;
  TRASH = TRASH.filter(function (x) { return x.id !== tid; });
  const affected = linksOf(it.type, it.data.id).map(function (l) { return l.id; });
  LINKS = LINKS.filter(function (l) { return affected.indexOf(l.id) < 0; });
  Promise.all([dbDel("trash", tid)].concat(affected.map(function (lid) { return dbDel("links", lid); })))
    .then(function () { fsDebounce(); render(); toast("Удалено навсегда"); });
}
function moveToTrash(kind, id) {
  const r = recById(kind, id); if (!r) return;
  if (!confirm("Убрать запись в корзину?")) return;
  const item = { id: uid(), type: kind, data: r, at: Date.now() };
  TRASH.push(item);
  RECS = RECS.filter(function (x) { return !(x.kind === kind && x.id === id); });
  Promise.all([dbPut("trash", item), dbDel("records", id)]).then(function () { fsDebounce(); closeModal(); render(); toast("В корзине"); });
}
function moveToTrashChar(id) {
  const c = charById(id); if (!c) return;
  if (!confirm("Убрать персонажа в корзину?")) return;
  const item = { id: uid(), type: "char", data: c, at: Date.now() };
  TRASH.push(item);
  CHARS = CHARS.filter(function (x) { return x.id !== id; });
  Promise.all([dbPut("trash", item), dbDel("characters", id)]).then(function () { fsDebounce(); closeModal(); render(); toast("В корзине"); });
}

/* ========= Глобальный поиск ========= */
function openGlobalSearch() { document.getElementById("global-search-panel").classList.remove("hidden"); document.getElementById("global-search-input").focus(); }
function closeGlobalSearch() { document.getElementById("global-search-panel").classList.add("hidden"); document.getElementById("global-search-results").innerHTML = ""; document.getElementById("global-search-input").value = ""; }
function onGlobalSearchInput(q) {
  const box = document.getElementById("global-search-results");
  q = (q || "").trim().toLowerCase();
  if (!q) { box.innerHTML = ""; return; }
  const hits = [];
  RECS.forEach(function (r) {
    if ((r.name || "").toLowerCase().includes(q) || (r.desc || "").toLowerCase().includes(q) || (r.tags || []).some(function (t) { return t.toLowerCase().includes(q); }))
      hits.push({ t: "rec", o: r, label: KINDS[r.kind].i + " " + r.name + " — " + KINDS[r.kind].n });
  });
  CHARS.forEach(function (c) {
    if ((c.name || "").toLowerCase().includes(q) || (c.desc || "").toLowerCase().includes(q))
      hits.push({ t: "char", o: c, label: "🎭 " + c.name + " — Персонаж" });
  });
  window._gsHits = hits;
  box.innerHTML = hits.slice(0, 20).map(function (h, ix) { return '<div class="gs-item" onclick="gsPick(' + ix + ')">' + esc(h.label) + "</div>"; }).join("")
    || '<div class="gs-hint muted">Ничего не найдено.</div>';
}
function gsPick(ix) {
  const h = (window._gsHits || [])[ix]; if (!h) return;
  closeGlobalSearch();
  if (h.t === "rec") openRecordPopup(h.o.kind, h.o.id); else openCharPopup(h.o.id);
}

/* ========= Настройки ========= */
const FS_SUPPORT = "showDirectoryPicker" in window;
function viewSettings() {
  return '<div class="view-head"><h2>⚙ Настройки</h2></div>'
    + '<div class="card"><h2>Данные</h2><div class="popup-actions">'
    + '<button class="btn" onclick="doExport()">⬇ Экспорт JSON</button>'
    + '<label class="file-label btn">⬆ Импорт JSON<input type="file" accept=".json,application/json" onchange="doImport(this)"></label></div>'
    + '<p class="muted small" style="margin-top:.5rem">Экспорт сохраняет все записи, персонажей, связи, инициативу и корзину в один файл.</p></div>'
    + (FS_SUPPORT ? '<div class="card"><h2>📁 Папка данных</h2><div class="muted small" style="margin-bottom:.5rem">' + (FOLDER_HANDLE ? "Автосохранение data.json включено." : "Папка не выбрана.") + "</div>"
      + '<div class="popup-actions"><button class="btn" onclick="pickFolder()">Выбрать папку</button></div>'
      + '<p class="muted small" style="margin-top:.5rem">После выбора в папке будет автоматически обновляться файл data.json с полным дампом данных.</p></div>' : "")
    + '<div class="card"><h2>Опасная зона</h2><button class="btn btn-danger" onclick="wipeAll()">🔥 Стереть все данные</button>'
    + '<p class="muted small" style="margin-top:.5rem">Удалит все записи, персонажей, связи и бой из этого браузера. Сначала сделай экспорт!</p></div>';
}
function pickFolder() {
  window.showDirectoryPicker().then(function (h) {
    FOLDER_HANDLE = h;
    dbPut("settings", { id: "app", folder: h }).then(function () { syncFolder(); render(); toast("Папка выбрана"); });
  }).catch(function () {});
}
function doExport() {
  const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "dnd-reference-" + new Date().toISOString().slice(0, 10) + ".json";
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  toast("Экспортировано");
}
function doImport(input) {
  const f = input.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = function () {
    let d;
    try { d = JSON.parse(rd.result); } catch (e) { toast("Файл не читается"); return; }
    if (!d || d.app !== "dnd-reference") { toast("Это не файл справочника"); return; }
    if (!confirm("Заменить все текущие данные импортируемыми?")) return;
    const stNames = ["records", "characters", "links", "initiative", "trash"];
    new Promise(function (res, rej) {
      const tx = DB.transaction(stNames, "readwrite");
      stNames.forEach(function (n) { tx.objectStore(n).clear(); });
      tx.oncomplete = res; tx.onerror = function () { rej(tx.error); };
    }).then(function () {
      RECS = d.records || []; CHARS = d.characters || []; LINKS = d.links || []; TRASH = d.trash || [];
      INIT = d.initiative || { participants: [], current: null, round: 1 };
      INIT.id = "main"; INIT.participants = INIT.participants || []; INIT.round = INIT.round || 1;
      const puts = RECS.map(function (r) { return dbPut("records", r); })
        .concat(CHARS.map(function (c) { return dbPut("characters", c); }))
        .concat(LINKS.map(function (l) { return dbPut("links", l); }))
        .concat(TRASH.map(function (t) { return dbPut("trash", t); }))
        .concat([dbPut("initiative", INIT)]);
      return Promise.all(puts);
    }).then(function () { fsDebounce(); render(); toast("Импорт завершён"); });
  };
  rd.readAsText(f);
}
async function wipeAll() {
  if (!confirm("Точно стереть ВСЕ данные безвозвратно?")) return;
  if (!confirm("Последнее предупреждение: экспорт сделан?")) return;
  const names = Array.from(DB.objectStoreNames);
  await new Promise(function (res, rej) {
    const tx = DB.transaction(names, "readwrite");
    names.forEach(function (n) { tx.objectStore(n).clear(); });
    tx.oncomplete = res; tx.onerror = function () { rej(tx.error); };
  });
  FOLDER_HANDLE = null;
  await loadAll(); render(); toast("Данные стёрты");
}

/* ========= Лайтбокс ========= */
let LB_IMAGES = [], LB_IX = 0;
function openLightboxById(kind, id, ix) {
  let src = null;
  if (kind === "char") src = (charById(id) || {}).images;
  else src = (recById(kind, id) || {}).images;
  if (!src || !src.length) return;
  LB_IMAGES = src.slice(); LB_IX = ix || 0;
  document.getElementById("lightbox").classList.remove("hidden");
  lbShow();
}
function lbShow() {
  const im = LB_IMAGES[LB_IX]; if (!im) return;
  document.getElementById("lb-image").src = im.data;
  document.getElementById("lb-counter").textContent = (LB_IX + 1) + " / " + LB_IMAGES.length;
}
function lbNav(d) { if (!LB_IMAGES.length) return; LB_IX = (LB_IX + d + LB_IMAGES.length) % LB_IMAGES.length; lbShow(); }
function closeLightbox() { document.getElementById("lightbox").classList.add("hidden"); document.getElementById("lb-image").src = ""; }
function lbDownload() {
  const im = LB_IMAGES[LB_IX]; if (!im) return;
  const a = document.createElement("a");
  a.href = im.data; a.download = im.name || "image" + LB_IX + ".png"; a.click();
}
function downloadAllImages(kind, id) {
  const src = kind === "char" ? (charById(id) || {}).images : (recById(kind, id) || {}).images;
  if (!src || !src.length) return;
  src.forEach(function (im, i) {
    setTimeout(function () {
      const a = document.createElement("a");
      a.href = im.data; a.download = im.name || "image" + (i + 1) + ".png";
      document.body.appendChild(a); a.click(); a.remove();
    }, i * 350);
  });
}

/* ========= События ========= */
document.addEventListener("click", function (e) { if (e.target.id === "modal-overlay") closeModal(); });
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    if (!document.getElementById("lightbox").classList.contains("hidden")) closeLightbox();
    else closeModal();
    return;
  }
  if (document.getElementById("lightbox").classList.contains("hidden")) return;
  if (e.key === "ArrowLeft") lbNav(-1);
  if (e.key === "ArrowRight") lbNav(1);
});

/* ========= Запуск ========= */
function showBootError(e) {
  const m = document.getElementById("main-content");
  if (m) m.innerHTML = '<div class="card"><h2>Ошибка запуска</h2><p class="muted">' + esc(e && e.message || String(e)) + "</p></div>";
}
async function boot() {
  console.log("[app] запуск: открытие базы");
  try { await openDB(); }
  catch (e) { console.error("[app] база:", e); showBootError(e); return; }
  try { await migrateLegacy(); } catch (e) { console.warn("[app] миграция:", e); }
  try { await loadAll(); } catch (e) { console.warn("[app] загрузка данных:", e); }
  console.log("[app] рендер");
  render();
  setTimeout(function () { if (!document.getElementById("main-content").innerHTML) showBootError(new Error("Отрисовка не дала результата")); }, 1500);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(function () {});
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
