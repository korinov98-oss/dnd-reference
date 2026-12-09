// --- Инициализация ---
const DB_NAME = 'dnd-db';
const DB_VERSION = 1;
const STORE_DATA = 'data';
const STORE_IMAGES = 'images';
const STORE_TRASH = 'trash';
const STORE_SETTINGS = 'settings';

let db = null;
let selectedFolderHandle = null;
let autoSaveTimeout = null;

// --- IndexedDB ---
const request = indexedDB.open(DB_NAME, DB_VERSION);

request.onupgradeneeded = (e) => {
  const dbNew = e.target.result;
  if (!dbNew.objectStoreNames.contains(STORE_DATA)) dbNew.createObjectStore(STORE_DATA, { keyPath: 'id' });
  if (!dbNew.objectStoreNames.contains(STORE_IMAGES)) dbNew.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
  if (!dbNew.objectStoreNames.contains(STORE_TRASH)) dbNew.createObjectStore(STORE_TRASH, { keyPath: 'id' });
  if (!dbNew.objectStoreNames.contains(STORE_SETTINGS)) dbNew.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
};

request.onsuccess = (e) => { db = e.target.result; initApp(); };
request.onerror = (e) => console.error('DB Error', e);

// --- Основные данные и состояние ---
const views = {
  dashboard: { title: 'Панель управления', template: () => `<div class="card"><h2>Добро пожаловать!</h2><p>Выберите раздел в меню слева, чтобы начать работу.</p></div>` },
  races: { title: 'Расы', type: 'races' },
  subraces: { title: 'Подрасы', type: 'subraces' },
  classes: { title: 'Классы', type: 'classes' },
  subclasses: { title: 'Подклассы', type: 'subclasses' },
  deities: { title: 'Божества', type: 'deities' },
  creatures: { title: 'Существа', type: 'creatures' },
  skills: { title: 'Навыки', type: 'skills' },
  traits: { title: 'Черты', type: 'traits' },
  poisons: { title: 'Яды', type: 'poisons' },
  trash: { title: 'Корзина', type: 'trash' }
};

let currentView = 'dashboard';
let currentPage = 1;
let itemsPerPage = 20;
let searchQuery = '';
let activeTags = {};

// --- Инициализация приложения ---
function initApp() {
  renderNav();
  renderView();
  setupEventListeners();
  checkAutoSaveStatus();
  showToast('Приложение готово. Данные хранятся в браузере.');
}

function renderNav() {
  const links = Object.keys(views).map(k => {
    const v = views[k];
    const active = currentView === k ? 'class="active"' : '';
    return `<li><a href="#" ${active} data-view="${k}">\${v.title}</a></li>`;
  }).join('');
  document.querySelector('.sidebar ul').innerHTML = links;
}

function renderView() {
  const v = views[currentView];
  document.querySelector('#main-content').innerHTML = '';
  
  if (v.template) {
    document.querySelector('#main-content').innerHTML = v.template();
    return;
  }

  // Заголовок
  const header = `<div class="card"><h2>\${v.title}</h2>`;
  
  // Панель фильтров (теги)
  let tagsHtml = '';
  if (v.type) {
    tagsHtml = `<div style="margin-bottom:1rem"><strong>Теги:</strong> <span id="tags-container"></span></div>`;
  }
  
  // Список карточек
  const listHtml = `<div class="grid-3" id="list-container"></div>`;
  
  // Пагинация
  const pagHtml = `<div style="margin-top:1rem; display:flex; gap:0.5rem; align-items:center;">
    <button id="prev-page" class="btn btn-sm" \${currentPage === 1 ? 'disabled' : ''}>←</button>
    <span>Страница ${currentPage} из ${Math.ceil(getCount(v.type) / itemsPerPage)}</span>
    <button id="next-page" class="btn btn-sm" \${currentPage === Math.ceil(getCount(v.type) / itemsPerPage) ? 'disabled' : ''}>→</button>
    <select id="per-page-select" style="padding:0.4rem; background:var(--bg-card); color:white; border:1px solid var(--border);">
      <option value="10">10 на странице</option>
      <option value="20" selected>20 на странице</option>
      <option value="50">50 на странице</option>
    </select>
  </div>`;

  document.querySelector('#main-content').innerHTML = header + tagsHtml + listHtml + pagHtml + '</div>';
  renderList(v.type);
  renderTags(v.type);
  setupPagination();
}

function getCount(type) {
  // Упрощенный подсчет для примера, в реальном коде лучше отдельный запрос
  return db.transaction(type || STORE_DATA).objectStore(type || STORE_DATA).getAll().onsuccess = (e) => e.target.result.length;
}

// --- Рендеринг списка ---
function renderList(type) {
  const container = document.getElementById('list-container');
  container.innerHTML = '';
  
  const tx = db.transaction(type);
  const store = tx.objectStore(type);
  const request = store.getAll();
  
  request.onsuccess = (e) => {
    const items = e.target.result;
    const start = (currentPage - 1) * itemsPerPage;
    const end = start + itemsPerPage;
    const paginated = items.slice(start, end);

    if (paginated.length === 0) {
      container.innerHTML = '<p>Здесь пока пусто. Создайте первую запись!</p>';
      return;
    }

    paginated.forEach(item => {
      const parentName = item.parent ? getParentName(type, item.parent) : '';
      const inheritedHtml = type.includes('sub') && parentName ? `<div style="font-size:0.8em; color:var(--accent); margin-top:0.5rem;">Наследовано от: \${parentName}</div>` : '';
      
      const imgHtml = item.images && item.images.length > 0 
        ? `<img src="\${item.images}" class="mini-img" style="float:left; margin-right:1rem;">` 
        : `<div class="mini-img" style="float:left; margin-right:1rem; background:#333; display:flex; align-items:center; justify-content:center; font-size:0.8em;">Нет фото</div>`;

      const card = `
        <div class="card" style="display:flex; align-items:center;">
          \${imgHtml}
          <div>
            <h3>\${item.name}</h3>
            <p>\${item.description ? item.description.substring(0, 100) : ''}...</p>
            <div style="margin-top:0.5rem;">
              <button class="btn btn-sm" onclick="editItem('${type}', '${item.id}')">✏️</button>
              <button class="btn btn-sm btn-danger" onclick="deleteItem('${type}', '${item.id}')">🗑️</button>
            </div>
          </div>
        </div>
      `;
      container.innerHTML += card;
    });
  };
}

function getParentName(type, parentId) {
  // Заглушка для примера, в полной версии нужно делать отдельный запрос
  return 'Родитель'; 
}

// --- CRUD Операции (Упрощенно) ---
window.editItem = (type, id) => showModal(`Редактирование ${type}`, `<p>Форма редактирования для ID: ${id} (тип: \${type})</p>`);
window.deleteItem = (type, id) => {
  if(!confirm('Удалить эту запись?')) return;
  // Логика удаления в корзину
  showToast('Запись перемещена в корзину');
};

// --- Папка данных (File System Access API) ---
async function selectFolder() {
  try {
    [selectedFolderHandle] = await window.showDirectoryPicker();
    await saveSettings('folder_path', selectedFolderHandle.name);
    checkAutoSaveStatus();
    triggerAutoSave(); // Первое сохранение сразу
  } catch (e) {
    if (e.name !== 'AbortError') showToast('Доступ к папке отменен или не поддерживается браузером');
  }
}

async function triggerAutoSave() {
  if (!selectedFolderHandle) return;
  
  // Собираем все данные
  const allData = {};
  const stores = ['races', 'subraces', 'classes', 'subclasses', 'deities', 'creatures', 'skills', 'traits', 'poisons'];
  
  stores.forEach(async (storeName) => {
    const tx = db.transaction(storeName);
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = (e) => { allData[storeName] = e.target.result; };
  });

  // Ждем немного, пока заполнится (в идеале Promise.all)
  setTimeout(async () => {
    const fileHandle = await selectedFolderHandle.getFileHandle('data.json', { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(allData, null, 2));
    await writable.close();
    updateSaveStatus('Сохранено: ' + new Date().toLocaleTimeString());
  }, 500);
}

function scheduleAutoSave() {
  if (autoSaveTimeout) clearTimeout(autoSaveTimeout);
  autoSaveTimeout = setTimeout(triggerAutoSave, 2000); // Сохранять через 2 сек после последнего действия
}

function checkAutoSaveStatus() {
  const statusEl = document.getElementById('fs-status');
  const btnEl = document.getElementById('fs-btn');
  if (selectedFolderHandle) {
    statusEl.textContent = `Папка: \${selectedFolderHandle.name} (Автосохранение активно)`;
    statusEl.style.color = 'var(--success)';
    btnEl.textContent = 'Сменить папку';
  } else {
    statusEl.textContent = 'Папка не выбрана. Данные только в браузере.';
    statusEl.style.color = 'var(--danger)';
    btnEl.textContent = 'Выбрать папку данных';
  }
}

function updateSaveStatus(msg) {
  const el = document.getElementById('fs-last-save');
  if(el) el.textContent = msg;
}

// --- Настройки и UI ---
function setupEventListeners() {
  document.getElementById('burger').addEventListener('click', () => document.querySelector('.sidebar').classList.toggle('active'));
  
  document.querySelectorAll('a[data-view]').forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      currentView = a.dataset.view;
      currentPage = 1;
      renderView();
    });
  });

  // Кнопки пагинации
  document.getElementById('prev-page')?.addEventListener('click', () => { if(currentPage > 1) { currentPage--; renderList(views[currentView].type); setupPagination(); } });
  document.getElementById('next-page')?.addEventListener('click', () => { const max = Math.ceil(getCount(views[currentView].type) / itemsPerPage); if(currentPage < max) { currentPage++; renderList(views[currentView].type); setupPagination(); } });
  document.getElementById('per-page-select')?.addEventListener('change', (e) => { itemsPerPage = parseInt(e.target.value); currentPage = 1; renderList(views[currentView].type); setupPagination(); });

  // Кнопка папки данных
  document.getElementById('fs-btn')?.addEventListener('click', selectFolder);
  
  // Глобальный поиск
  document.getElementById('global-search-btn')?.addEventListener('click', () => document.getElementById('global-search-box').classList.toggle('hidden'));
  document.getElementById('global-search-close')?.addEventListener('click', () => document.getElementById('global-search-box').classList.add('hidden'));
}

function setupPagination() {
  const maxPage = Math.ceil(getCount(views[currentView].type) / itemsPerPage);
  document.getElementById('prev-page').disabled = currentPage === 1;
  document.getElementById('next-page').disabled = currentPage === maxPage;
}

function renderTags(type) {
  const container = document.getElementById('tags-container');
  if (!container) return;
  container.innerHTML = '';
  // Здесь должна быть логика сбора уникальных тегов из БД
  // Для демо просто заглушка
  container.innerHTML = '<span class="tag-chip">Магия</span><span class="tag-chip">Бой</span>';
}

function showModal(title, content) {
  const overlay = document.getElementById('modal-overlay');
  const body = document.getElementById('modal-content');
  overlay.classList.add('active');
  body.innerHTML = `<span class="modal-close" onclick="closeModal()">&times;</span><h2>${title}</h2><div>${content}</div>`;
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('active');
}

function showToast(msg) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed; bottom:20px; right:20px; background:var(--bg-card); padding:1rem; border-radius:8px; border:1px solid var(--border); z-index:3000;';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

// --- Service Worker регистрация ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(reg => console.log('SW registered:', reg.scope))
    .catch(err => console.log('SW registration failed:', err));
}
