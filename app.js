'use strict';
// ====== Ядро: база, кеш, утилиты ======
const DB_NAME='dnd-db', DB_VERSION=1;
const STORES=['races','subraces','classes','subclasses','deities','creatures','maps','skills','traits','poisons','characters','links','initiative','trash','settings'];
let db=null;
const DBK={}; const S={};

const REF_TYPES=[
  {key:'races',name:'Расы',icon:'🧝'},
  {key:'subraces',name:'Подрасы',icon:'👥',parent:'races',parentName:'Раса'},
  {key:'classes',name:'Классы',icon:'🧙'},
  {key:'subclasses',name:'Подклассы',icon:'📜',parent:'classes',parentName:'Класс'},
  {key:'deities',name:'Божества',icon:'🙏'},
  {key:'creatures',name:'Существа',icon:'🐉'},
  {key:'maps',name:'Карты',icon:'🗺️'},
  {key:'skills',name:'Навыки',icon:'🎮'},
  {key:'traits',name:'Черты',icon:'✨'},
  {key:'poisons',name:'Яды',icon:'☠️'}
];
const TYPE_NAMES={}; REF_TYPES.forEach(t=>TYPE_NAMES[t.key]=t.name); TYPE_NAMES.characters='Персонажи';

let currentView='dashboard';
let refSub='races', refSearch='', refTags=new Set(), refPage=1;
let charFilter='all', charSearch='';
let pendingImages=[], removedImages=[];

function openDB(){ return new Promise((res,rej)=>{ const r=indexedDB.open(DB_NAME,DB_VERSION); r.onupgradeneeded=e=>{ const d=e.target.result; STORES.forEach(s=>{ if(!d.objectStoreNames.contains(s)) d.createObjectStore(s,{keyPath:'id'}); }); }; r.onsuccess=e=>res(e.target.result); r.onerror=e=>rej(r.error); }); }
function txs(name,mode){ return db.transaction(name,mode||'readonly').objectStore(name); }
function reqP(r){ return new Promise((res,rej)=>{ r.onsuccess=e=>res(e.target.result); r.onerror=()=>rej(r.error); }); }
async function loadAll(){ for(const s of STORES){ if(s==='settings') continue; const arr=await reqP(txs(s).getAll()); DBK[s]={}; arr.forEach(it=>{ DBK[s][it.id]=it; }); } const st=await reqP(txs('settings').getAll()); st.forEach(r=>{ S[r.key]=r.value; }); }
function getSt(n){ return Object.values(DBK[n]||{}); }
function getRec(n,id){ return (DBK[n]||{})[id]; }
function uid(){ return 'id-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9); }
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
async function putRec(name,item){ if(!DBK[name]) DBK[name]={}; DBK[name][item.id]=item; await reqP(txs(name,'readwrite').put(item)); scheduleAutoSave(); }
async function purgeLinks(type,id){ const rm=getSt('links').filter(l=>(l.a.type===type&&l.a.id===id)||(l.b.type===type&&l.b.id===id)); for(const l of rm){ delete DBK.links[l.id]; await reqP(txs('links','readwrite').delete(l.id)); } if(rm.length) scheduleAutoSave(); }
async function delRec(name,id,permanent){
  const it=DBK[name]&&DBK[name][id]; if(!it) return;
  delete DBK[name][id];
  if(permanent){ await reqP(txs(name,'readwrite').delete(id)); await purgeLinks(name,id); }
  else { const d=Object.assign({},it,{_src:name,_delAt:Date.now()}); DBK.trash[d.id]=d; await reqP(txs('trash','readwrite').put(d)); await reqP(txs(name,'readwrite').delete(id)); }
  scheduleAutoSave();
}
async function restoreRec(id){ const d=DBK.trash[id]; if(!d) return; const c=Object.assign({},d); delete c._src; delete c._delAt; DBK[d._src][c.id]=c; await reqP(txs(d._src,'readwrite').put(c)); delete DBK.trash[id]; await reqP(txs('trash','readwrite').delete(id)); scheduleAutoSave(); }
async function setSetting(k,v){ S[k]=v; await reqP(txs('settings','readwrite').put({key:k,value:v})); scheduleAutoSave(); }
function recName(type,id){ const r=getRec(type,id); return r?r.name:''; }
function dispRef(type,val){ if(!val) return ''; const r=getRec(type,val); return r?r.name:val; }

function showToast(msg){ document.querySelectorAll('.toast').forEach(t=>t.remove()); const t=document.createElement('div'); t.className='toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>{ t.remove(); },2600); }
function openModal(html){ document.getElementById('modal').innerHTML=html; document.getElementById('modal-overlay').classList.add('active'); document.getElementById('modal-overlay').scrollTop=0; }
function closeModal(){ document.getElementById('modal-overlay').classList.remove('active'); document.getElementById('modal').innerHTML=''; }

// ====== Навигация ======
function navTo(view){
  currentView=view;
  document.querySelectorAll('.sidebar a').forEach(a=>{ a.classList.toggle('active',a.dataset.view===view); });
  const sb=document.getElementById('sidebar'); if(sb) sb.classList.remove('open');
  renderView(); window.scrollTo(0,0);
}
function toggleSidebar(){ document.getElementById('sidebar').classList.toggle('open'); }
function renderView(){
  if(currentView==='dashboard') renderDashboard();
  else if(currentView==='refs') renderRefs();
  else if(currentView==='characters') renderCharacters();
  else if(currentView==='initiative') renderInitiative();
  else if(currentView==='trash') renderTrash();
  else if(currentView==='settings') renderSettings();
  else renderDashboard();
}

// ====== Главная ======
function dashCard(view,icon,name,sub){ return '<div class="dash-card" onclick="navTo(\''+view+'\')"><div class="dash-icon">'+icon+'</div><div class="dash-num">'+esc(sub)+'</div><div class="dash-name">'+name+'</div></div>'; }
function renderDashboard(){
  const m=document.getElementById('main-content');
  const refCount=REF_TYPES.reduce((s,t)=>s+getSt(t.key).length,0);
  const chars=getSt('characters');
  const pc=chars.filter(c=>c.type==='player').length;
  const npc=chars.filter(c=>c.type!=='player').length;
  const ini=getRec('initiative','current')||{list:[]};
  m.innerHTML='<div class="view-head"><h2>🏠 Главная</h2></div>'
    +'<div class="dash-grid">'
    +dashCard('refs','📚','Справочники',refCount+' записей')
    +dashCard('characters','🎭','Персонажи',pc+' игровых · '+npc+' НПС')
    +dashCard('initiative','⚔️','Инициатива',ini.list.length+' участников')
    +dashCard('trash','🗑','Корзина',getSt('trash').length+' записей')
    +'</div>'
    +'<div class="card"><h3>Быстрые действия</h3><div class="popup-actions">'
    +'<button class="btn" onclick="navTo(\'refs\')">Справочники</button>'
    +'<button class="btn" onclick="navTo(\'characters\')">Персонажи</button>'
    +'<button class="btn" onclick="navTo(\'initiative\')">Инициатива</button>'
    +'<button class="btn" onclick="openGlobalSearch()">Глобальный поиск</button>'
    +'</div></div>';
}

// ====== Справочники ======
function refSetSub(key){ refSub=key; refSearch=''; refTags=new Set(); refPage=1; renderRefs(); }
function refSearchInput(v){ refSearch=v; refPage=1; renderRefList(); const inp=document.getElementById('ref-search'); if(inp&&document.activeElement!==inp) inp.value=v; }

function renderRefs(){
  const m=document.getElementById('main-content');
  const t=REF_TYPES.find(x=>x.key===refSub)||REF_TYPES[0]; refSub=t.key;
  m.innerHTML='<div class="view-head"><h2>📚 Справочники</h2></div>'
    +'<div class="subtabs">'+REF_TYPES.map(x=>'<button class="subtab'+(x.key===refSub?' active':'')+'" onclick="refSetSub(\''+x.key+'\')">'+x.icon+' '+x.name+'</button>').join('')+'</div>'
    +'<div class="card">'
    +'<div class="list-controls"><button class="btn" onclick="openRecForm(\''+refSub+'\')">+ Добавить</button><input id="ref-search" placeholder="Поиск по разделу..." value="'+esc(refSearch)+'" oninput="refSearchInput(this.value)"></div>'
    +'<div class="tags-row" id="ref-tags"></div>'
    +'<div class="grid" id="ref-list"></div>'
    +'<div class="pagination" id="ref-pag"></div>'
    +'</div>';
  renderRefTags(); renderRefList();
}
function allTagsOf(type){ const s=new Set(); getSt(type).forEach(r=>(r.tags||[]).forEach(t=>s.add(t))); return Array.from(s).sort(); }
function renderRefTags(){
  const el=document.getElementById('ref-tags'); if(!el) return;
  const tags=allTagsOf(refSub);
  if(!tags.length){ el.innerHTML='<span class="muted small">Теги появятся после добавления записей</span>'; return; }
  el.innerHTML='<span class="muted small" style="margin-right:0.4rem">Фильтр:</span>'+tags.map(t=>'<span class="tag-chip'+(refTags.has(t)?' active':'')+'" onclick="refTagClick(\''+esc(t)+'\')">'+esc(t)+'</span>').join('');
}
function refTagClick(t){ if(refTags.has(t)) refTags.delete(t); else refTags.add(t); refPage=1; renderRefTags(); renderRefList(); }

function refFiltered(){
  let items=getSt(refSub);
  if(refSearch){ const q=refSearch.toLowerCase(); items=items.filter(r=>(r.name||'').toLowerCase().includes(q)||(r.desc||'').toLowerCase().includes(q)||(r.tags||[]).join(' ').toLowerCase().includes(q)); }
  if(refTags.size){ items=items.filter(r=>{ const ts=new Set(r.tags||[]); for(const t of refTags){ if(!ts.has(t)) return false; } return true; }); }
  items.sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  return items;
}
function miniImgsHtml(r){
  const imgs=r.images||[];
  if(!imgs.length) return '';
  return '<div class="mini-row">'+imgs.slice(0,3).map((im,i)=>'<img class="mini-img" src="'+im.data+'" onclick="event.stopPropagation(); lbOpenRec(\''+refSub+'\',\''+r.id+'\','+i+')" alt="">').join('')+(imgs.length>3?'<span class="mini-more">… и ещё '+(imgs.length-3)+'</span>':'')+'</div>';
}
function refCardHtml(r){
  const t=REF_TYPES.find(x=>x.key===refSub);
  let parent='';
  if(t.parent){ const pn=recName(t.parent,r.parent); if(pn) parent='<div class="muted small">Родитель: '+esc(pn)+'</div>'; }
  if(refSub==='maps'&&r.loc) parent='<div class="muted small">Локация: '+esc(r.loc)+'</div>';
  const tags=(r.tags||[]).length?'<div class="tags-row small-tags">'+r.tags.map(tg=>'<span class="tag-chip passive">'+esc(tg)+'</span>').join('')+'</div>':'';
  const desc=r.desc?'<div class="card-desc">'+r.desc.replace(/<[^>]+>/g,' ').slice(0,120)+(r.desc.replace(/<[^>]+>/g,' ').length>120?'…':'')+'</div>':'';
  return '<div class="card rec-card" onclick="openRecPopup(\''+refSub+'\',\''+r.id+'\')">'+miniImgsHtml(r)+'<h3>'+esc(r.name||'Без названия')+'</h3>'+parent+desc+tags+'</div>';
}
function renderRefList(){
  const el=document.getElementById('ref-list'); if(!el) return;
  const items=refFiltered();
  const perPage=parseInt(S.perPage)||20;
  const pages=Math.max(1,Math.ceil(items.length/perPage));
  if(refPage>pages) refPage=pages;
  const slice=items.slice((refPage-1)*perPage,refPage*perPage);
  el.innerHTML=slice.length?slice.map(refCardHtml).join(''):'<div class="muted">Записей нет. Нажмите «+ Добавить».</div>';
  const pg=document.getElementById('ref-pag');
  pg.innerHTML='<button class="btn btn-sm" onclick="refPageNav(-1)"'+(refPage<=1?' disabled':'')+'>←</button>'
    +'<span>Страница '+refPage+' из '+pages+' · всего '+items.length+'</span>'
    +'<button class="btn btn-sm" onclick="refPageNav(1)"'+(refPage>=pages?' disabled':'')+'>→</button>'
    +'<select class="per-page" onchange="refPerPage(this.value)"><option value="10"'+(perPage===10?' selected':'')+'>10 на стр.</option><option value="20"'+(perPage===20?' selected':'')+'>20 на стр.</option><option value="50"'+(perPage===50?' selected':'')+'>50 на стр.</option></select>';
}
function refPageNav(d){ refPage+=d; renderRefList(); }
function refPerPage(v){ setSetting('perPage',parseInt(v)); refPage=1; renderRefList(); }

// ====== Попап записи ======
function linksBlock(ownerType,ownerId){
  const links=getSt('links').filter(l=>{
    if(l.a.type===ownerType&&l.a.id===ownerId) return true;
    if(l.b.type===ownerType&&l.b.id===ownerId) return true;
    return false;
  }).filter(l=>{
    const ot=l.a.type===ownerType&&l.a.id===ownerId?l.b:l.a;
    return !!getRec(ot.type,ot.id);
  });
  return '<div class="popup-links"><div class="links-head"><h4>Связи</h4><button class="btn btn-sm" onclick="linkAddOpen(\''+ownerType+'\',\''+ownerId+'\')">+ Добавить связь</button></div>'
    +'<div class="links-list">'+(links.length?links.map(l=>{
      const other=l.a.type===ownerType&&l.a.id===ownerId?l.b:l.a;
      const openFn=other.type==='characters'?'openCharPopup':'openRecPopup';
      return '<div class="link-chip"><span class="link-type">'+esc(TYPE_NAMES[other.type]||other.type)+'</span><a class="link-name" href="#" onclick="'+openFn+'(\''+other.id+'\'); return false;">'+esc(recName(other.type,other.id)||'')+'</a>'+(l.note?'<span class="link-note">'+esc(l.note)+'</span>':'')+'<button class="chip-x" onclick="linkDel(\''+l.id+'\')">✕</button></div>';
    }).join(''):'<span class="muted small">Связей пока нет</span>')+'</div><div id="link-form-box" class="hidden"></div></div>';
}
function linkAddOpen(ownerType,ownerId){
  const box=document.getElementById('link-form-box'); if(!box) return;
  const opts=REF_TYPES.map(t=>'<option value="'+t.key+'">'+t.name+'</option>').join('<option value="characters">Персонажи</option>');
  box.innerHTML='<div class="form-row"><div><label>Тип</label><select id="lf-type" onchange="linkTypeChange()">'+opts+'</select></div><div><label>Запись</label><select id="lf-rec"></select></div></div><label>Примечание (необязательно)</label><input id="lf-note" placeholder="Например: наставник"><div class="popup-actions"><button class="btn btn-sm" onclick="linkAddConfirm(\''+ownerType+'\',\''+ownerId+'\')">Связать</button><button class="btn btn-sm" onclick="linkAddCancel()">Отмена</button></div>';
  box.classList.remove('hidden');
  linkTypeChange();
}
function linkTypeChange(){
  const type=document.getElementById('lf-type').value;
  const items=getSt(type).filter(r=>r.id);
  document.getElementById('lf-rec').innerHTML=items.map(r=>'<option value="'+r.id+'">'+esc(r.name)+'</option>').join('')||'<option value="">— нет записей —</option>';
}
function linkAddCancel(){ const box=document.getElementById('link-form-box'); if(box){ box.innerHTML=''; box.classList.add('hidden'); } }
async function linkAddConfirm(ownerType,ownerId){
  const type=document.getElementById('lf-type').value;
  const rid=document.getElementById('lf-rec').value;
  const note=document.getElementById('lf-note').value.trim();
  if(!rid){ showToast('Выберите запись'); return; }
  if(type===ownerType&&rid===ownerId){ showToast('Нельзя связать запись с ней же'); return; }
  const dup=getSt('links').some(l=>(l.a.type===type&&l.a.id===rid&&l.b.type===ownerType&&l.b.id===ownerId)||(l.b.type===type&&l.b.id===rid&&l.a.type===ownerType&&l.a.id===ownerId));
  if(dup){ showToast('Такая связь уже есть'); return; }
  await putRec('links',{id:uid(),a:{type:ownerType,id:ownerId},b:{type:type,id:rid},note:note});
  linkAddCancel();
  if(ownerType==='characters') openCharPopup(ownerId); else openRecPopup(ownerType,ownerId);
  showToast('Связь добавлена');
}
async function linkDel(linkId){
  delete DBK.links[linkId]; await reqP(txs('links','readwrite').delete(linkId)); scheduleAutoSave();
  const owner=window._popupOwner||{};
  if(owner.type==='characters') openCharPopup(owner.id); else openRecPopup(owner.type,owner.id);
}

function galHtml(images){
  if(!images||!images.length) return '';
  return '<div class="gallery">'+images.map((im,i)=>'<img class="gal-img" src="'+im.data+'" alt="'+esc(im.name)+'" onclick="openLightbox(\''+'__GAL__\','+i+')">').join('')+'</div>';
}
let _galImages=[];
function openRecPopup(type,id){
  const r=getRec(type,id); if(!r){ showToast('Запись не найдена'); return; }
  window._popupOwner={type:type,id:id};
  const t=REF_TYPES.find(x=>x.key===type);
  let rows='';
  if(t&&t.parent) rows+='<div class="muted small" style="margin-bottom:0.4rem">'+t.parentName+': <a class="link-name" href="#" onclick="openRecPopup(\''+t.parent+'\',\''+(r.parent||'')+'\'); return false;">'+esc(recName(t.parent,r.parent)||'—')+'</a></div>';
  if(type==='maps'&&r.loc) rows+='<div class="muted small" style="margin-bottom:0.4rem">Локация: '+esc(r.loc)+'</div>';
  if(r.tags&&r.tags.length) rows+='<div class="tags-row">'+r.tags.map(x=>'<span class="tag-chip passive">'+esc(x)+'</span>').join('')+'</div>';
  if(r.desc) rows+='<div class="popup-desc">'+r.desc+'</div>';
  _galImages=(r.images||[]).slice();
  const gal=_galImages.length?'<div class="gallery">'+_galImages.map((im,i)=>'<img class="gal-img" src="'+im.data+'" alt="'+esc(im.name)+'" data-lb="'+i+'" onclick="lbOpenImages('+i+')">').join('')+'</div>':'';
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>'
    +'<div class="popup-type">'+esc(TYPE_NAMES[type]||'')+'</div><h2>'+esc(r.name||'Без названия')+'</h2>'
    +rows+gal+linksBlock(type,id)
    +'<div class="popup-actions"><button class="btn" onclick="openRecForm(\''+type+'\',\''+id+'\')">Изменить</button><button class="btn btn-danger" onclick="delRecConfirm(\''+type+'\',\''+id+'\')">Удалить</button></div></div>');
}
function delRecConfirm(type,id){
  const r=getRec(type,id); if(!r) return;
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button><h2>Удалить «'+esc(r.name)+'»?</h2><p class="muted">Запись переместится в корзину. Связи и изображения сохранятся и вернутся при восстановлении.</p><div class="popup-actions"><button class="btn btn-danger" onclick="delRecDo(\''+type+'\',\''+id+'\')">В корзину</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
}
async function delRecDo(type,id){ await delRec(type,id,false); closeModal(); if(currentView==='refs') renderRefList(); if(currentView==='trash') renderTrash(); showToast('Перемещено в корзину'); }
function lbOpenImages(idx){ openLightboxArr(_galImages.map(x=>x.data),idx); }

// ====== Форма записи ======
function descToolbar(){ return '<div class="editor-toolbar"><button type="button" onclick="dCmd(\'bold\')" title="Жирный">Ж</button><button type="button" onclick="dCmd(\'italic\')" title="Курсив">К</button><button type="button" onclick="dCmd(\'underline\')" title="Подчёркнутый">Ч</button><button type="button" onclick="dCmd(\'formatBlock\',\'h3\')" title="Заголовок">З</button><button type="button" onclick="dCmd(\'insertUnorderedList\')" title="Список">• —</button></div>'; }
function dCmd(c,v){ document.execCommand(c,false,v||null); }

function pendingHtml(){
  return pendingImages.map((im,i)=>'<div class="img-manage-item"><img class="mini-img" src="'+im.data+'"><span class="img-manage-name">'+esc(im.name)+'</span><button class="chip-x" onclick="pendDel('+i+')">✕</button></div>').join('');
}
function pendDel(i){ pendingImages.splice(i,1); const el=document.getElementById('pending-box'); if(el) el.innerHTML=pendingHtml(); }
function imgPick(input){
  const files=Array.from(input.files||[]);
  let left=files.length;
  if(!left){ return; }
  files.forEach(f=>{
    const rd=new FileReader();
    rd.onload=e=>{ pendingImages.push({id:uid(),name:f.name,data:e.target.result}); left--; if(!left){ const el=document.getElementById('pending-box'); if(el) el.innerHTML=pendingHtml(); } };
    rd.readAsDataURL(f);
  });
}
function openRecForm(type,id){
  const r=id?getRec(type,id):null;
  pendingImages=[]; removedImages=[];
  if(r&&r.images) pendingImages=r.images.map(im=>Object.assign({},im));
  const t=REF_TYPES.find(x=>x.key===type);
  let extra='';
  if(t&&t.parent){
    const items=getSt(t.parent).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
    extra+='<label>'+t.parentName+'</label><select id="f-parent"><option value="">— не выбрано —</option>'+items.map(p=>'<option value="'+p.id+'"'+(r&&r.parent===p.id?' selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select>';
  }
  if(type==='maps') extra+='<label>Локация</label><input id="f-loc" value="'+esc(r?r.loc:'')+'">';
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button>'
    +'<h2>'+(id?'Изменить':'Новая запись')+' — '+esc(t?t.name:'')+'</h2>'
    +'<label>Название</label><input id="f-name" value="'+esc(r?r.name:'')+'">'
    +extra
    +'<label>Теги (через запятую)</label><input id="f-tags" value="'+esc(r?(r.tags||[]).join(', '):'')+'">'
    +'<div class="form-subhead">Описание</div>'+descToolbar()
    +'<div id="f-desc" class="desc-editor" contenteditable="true">'+(r?r.desc||'':'')+'</div>'
    +'<div class="form-subhead">Изображения</div>'
    +'<label class="file-label">Загрузить изображения<input type="file" accept="image/*" multiple onchange="imgPick(this)"></label>'
    +'<div class="img-manage" id="pending-box">'+pendingHtml()+'</div>'
    +'<div class="popup-actions"><button class="btn" onclick="saveRecForm(\''+type+'\','+(id?'\''+id+'\'':'null')+')">Сохранить</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
}
async function saveRecForm(type,id){
  const name=document.getElementById('f-name').value.trim();
  if(!name){ showToast('Введите название'); return; }
  const tags=document.getElementById('f-tags').value.split(',').map(x=>x.trim()).filter(x=>x);
  const desc=document.getElementById('f-desc').innerHTML;
  const images=pendingImages.map(im=>Object.assign({},im));
  const item=id?Object.assign({},getRec(type,id)):{id:uid()};
  item.name=name; item.tags=tags; item.desc=desc; item.images=images;
  const t=REF_TYPES.find(x=>x.key===type);
  if(t&&t.parent){ const ps=document.getElementById('f-parent'); item.parent=ps?ps.value:''; }
  if(type==='maps'){ item.loc=document.getElementById('f-loc').value.trim(); }
  await putRec(type,item);
  closeModal();
  if(currentView==='refs'){ renderRefTags(); renderRefList(); }
  showToast('Сохранено');
}

// ====== Персонажи ======
const STATS=[['str','Сила'],['dex','Ловкость'],['con','Телосложение'],['int','Интеллект'],['wis','Мудрост'],['cha','Характер'],['per','Внимание']];
const STAT_SHORT={str:'СИЛ',dex:'ЛОВ',con:'ТЕЛ',int:'ИНТ',wis:'МДР',cha:'ХАР',per:'ВНИ'};
function mod(v){ const n=parseInt(v); if(isNaN(n)) return null; return Math.floor((n-10)/2); }
function modStr(m){ return m==null?'—':(m>=0?'+'+m:''+m); }

const CHAR_REF_MAP={race:'races',subrace:'subraces',cls:'classes',subclass:'subclasses'};
function charRefDisplay(c,type){ return c[type]?dispRef(CHAR_REF_MAP[type]||type,c[type]):''; }

function renderCharacters(){
  const m=document.getElementById('main-content');
  m.innerHTML='<div class="view-head"><h2>🎭 Персонажи</h2></div>'
    +'<div class="card">'
    +'<div class="list-controls"><button class="btn" onclick="openCharForm()">+ Добавить персонажа</button>'
    +'<div class="seg"><button class="seg-btn'+(charFilter==='all'?' active':'')+'" onclick="charSetFilter(\'all\')">Все</button>'
    +'<button class="seg-btn'+(charFilter==='player'?' active':'')+'" onclick="charSetFilter(\'player\')">Игровые</button>'
    +'<button class="seg-btn'+(charFilter==='npc'?' active':'')+'" onclick="charSetFilter(\'npc\')">Неигровые</button></div>'
    +'<input id="char-search" placeholder="Поиск по персонажам..." value="'+esc(charSearch)+'" oninput="charSearchInput(this.value)"></div>'
    +'<div class="grid" id="char-list"></div>'
    +'</div>';
  renderCharList();
}
function charSetFilter(f){ charFilter=f; renderCharacters(); }
function charSearchInput(v){ charSearch=v; renderCharList(); }
function charFiltered(){
  let items=getSt('characters');
  if(charFilter!=='all') items=items.filter(c=>(c.type==='player')===charFilter==='player');
  if(charSearch){ const q=charSearch.toLowerCase(); items=items.filter(c=>(c.name||'').toLowerCase().includes(q)||(c.player||'').toLowerCase().includes(q)); }
  items.sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  return items;
}
function genderBadge(c){ if(c.gender==='male') return '<span class="chip chip-male">♂</span>'; if(c.gender==='female') return '<span class="chip chip-female">♀</span>'; return ''; }
function charCardHtml(c){
  const badge=c.type==='player'?'<span class="badge b-player">игровой</span>':'<span class="badge b-npc">НПС</span>';
  const bits=[charRefDisplay(c,'race'),charRefDisplay(c,'subrace'),charRefDisplay(c,'cls')+(charRefDisplay(c,'subclass')?' ('+charRefDisplay(c,'subclass')+')':''),c.level?('ур. '+c.level):''].filter(Boolean).join(' · ');
  const trait=c.trait&&getRec('traits',c.trait)?'<span class="chip chip-trait">✨ '+esc(getRec('traits',c.trait).name)+'</span>':(typeof c.trait==='string'&&c.trait&&!getRec('traits',c.trait)?'<span class="chip chip-trait">✨ '+esc(c.trait)+'</span>':'');
  const chips=[];
  if(c.hp) chips.push('<span class="chip chip-hp">HP '+esc(c.hp)+'</span>');
  if(c.ac) chips.push('<span class="chip chip-ac">КД '+esc(c.ac)+'</span>');
  const stats=STATS.map(s=>{ const mval=mod(c[s.key]); return mval==null?'':'<span class="stat-mini"><b>'+STAT_SHORT[s.key]+'</b>'+modStr(mval)+'</span>'; }).filter(Boolean).join('');
  const imgs=(c.images||[]).slice(0,3).map((im,i)=>'<img class="mini-img" src="'+im.data+'" onclick="event.stopPropagation(); lbOpenChar(\''+c.id+'\','+i+')" alt="">').join('');
  const tags=(c.tags||[]).length?'<div class="tags-row small-tags">'+c.tags.map(t=>'<span class="tag-chip passive">'+esc(t)+'</span>').join('')+'</div>':'';
  return '<div class="card rec-card" onclick="openCharPopup(\''+c.id+'\')">'
    +(imgs?'<div class="mini-row">'+imgs+'</div>':'')
    +'<div class="char-head"><h3>'+esc(c.name||'Без имени')+'</h3><span>'+genderBadge(c)+badge+'</span></div>'
    +(c.player?'<div class="muted small">Игрок: '+esc(c.player)+'</div>':'')
    +(bits?'<div class="muted small">'+esc(bits)+'</div>':'')
    +(trait?'<div class="tags-row small-tags">'+trait+'</div>':'')
    +'<div class="chips-row">'+chips.join('')+'</div>'
    +(stats?'<div class="stats-mini">'+stats+'</div>':'')
    +tags+'</div>';
}
function renderCharList(){
  const el=document.getElementById('char-list'); if(!el) return;
  const items=charFiltered();
  el.innerHTML=items.length?items.map(charCardHtml).join(''):'<div class="muted">Персонажей нет. Нажмите «+ Добавить персонажа».</div>';
}

function fillSub(type,parentSelId,targetId,selValue,allowOrphans){
  const parent=document.getElementById(parentSelId)?document.getElementById(parentSelId).value:'';
  let items=getSt(type);
  if(parent) items=items.filter(s=>!s.parent||s.parent===parent);
  const sel=document.getElementById(targetId);
  if(!sel) return;
  const hasSel=items.some(s=>s.id===selValue);
  sel.innerHTML='<option value="">— не выбрано —</option>'+items.map(s=>'<option value="'+s.id+'"'+(s.id===selValue&&hasSel?' selected':'')+'>'+esc(s.name)+'</option>').join('');
}
function onRaceChange(){ const cur=document.getElementById('f-subrace').dataset.cur||''; fillSub('subraces','f-race','f-subrace',cur); }
function onClassChange(){ const cur=document.getElementById('f-subclass').dataset.cur||''; fillSub('subclasses','f-cls','f-subclass',cur); }

function statRowsHtml(c){
  return STATS.map(s=>{
    const v=c?c[s.key]||'':'';
    const m=c?mod(c[s.key]):null;
    return '<div class="ab-row"><label class="ab-label">'+s.name+'</label><input class="stat-inp" id="f-'+s.key+'" type="number" min="1" max="30" value="'+esc(v)+'" oninput="statUpd(\''+s.key+'\')"><div class="mod-cell" id="mod-'+s.key+'">'+(c?modStr(m):'—')+'</div></div>';
  }).join('');
}
function statUpd(key){ const v=document.getElementById('f-'+key).value; document.getElementById('mod-'+key).textContent=modStr(mod(v)); }

function genderSegHtml(c){
  const g=c?c.gender||'':'';
  return '<div class="seg" id="f-gender-seg">'
    +'<button type="button" class="seg-btn'+(!g?' active':'')+'" onclick="setGender(\'\')">— не указан</button>'
    +'<button type="button" class="seg-btn'+(g==='male'?' active':'')+'" onclick="setGender(\'male\')">♂ Мужской</button>'
    +'<button type="button" class="seg-btn'+(g==='female'?' active':'')+'" onclick="setGender(\'female\')">♀ Женский</button></div>';
}
function setGender(g){ window._formGender=g; document.querySelectorAll('#f-gender-seg .seg-btn').forEach(b=>b.classList.remove('active')); document.querySelectorAll('#f-gender-seg .seg-btn').forEach(b=>{ if(b.getAttribute('onclick').indexOf('\''+g+'\'')!==-1) b.classList.add('active'); }); }

function traitsOptions(sel){
  const items=getSt('traits').sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  return '<option value="">— не выбрано —</option>'+items.map(t=>'<option value="'+t.id+'"'+(t.id===sel?' selected':'')+'>'+esc(t.name)+'</option>').join('');
}

function openCharForm(id){
  const c=id?getRec('characters',id):null;
  pendingImages=[]; removedImages=[];
  if(c&&c.images) pendingImages=c.images.map(im=>Object.assign({},im));
  window._formGender=c?(c.gender||''):'';
  const isP=c?c.type!=='npc':true;
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button>'
    +'<h2>'+(id?'Изменить персонажа':'Новый персонаж')+'</h2>'
    +'<div class="form-row"><div><label>Имя</label><input id="f-name" value="'+esc(c?c.name:'')+'"></div>'
    +'<div><label>Тип</label><select id="f-type" onchange="charTypeToggle()"><option value="player"'+(isP?' selected':'')+'>Игровой</option><option value="npc"'+(c&&c.type==='npc'?' selected':'')+'>Неигровой (НПС)</option></select></div></div>'
    +'<div id="f-player-box"'+(c&&c.type==='npc'?' class="hidden"':'')+'><label>Игрок</label><input id="f-player" value="'+esc(c?c.player||'':'')+'"></div>'
    +'<div class="form-row"><div><label>Раса</label><select id="f-race" onchange="onRaceChange()"><option value="">— не выбрано —</option>'+getSt('races').sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru')).map(r=>'<option value="'+r.id+'"'+(c&&c.race===r.id?' selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select></div>'
    +'<div><label>Подраса</label><select id="f-subrace" data-cur="'+esc(c?(c.subrace||''):'')+'"></select></div></div>'
    +'<div class="form-row"><div><label>Класс</label><select id="f-cls" onchange="onClassChange()"><option value="">— не выбрано —</option>'+getSt('classes').sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru')).map(r=>'<option value="'+r.id+'"'+(c&&c.cls===r.id?' selected':'')+'>'+esc(r.name)+'</option>').join('')+'</select></div>'
    +'<div><label>Подкласс</label><select id="f-subclass" data-cur="'+esc(c?(c.subclass||''):'')+'"></select></div></div>'
    +'<div class="form-row"><div><label>Уровень</label><input id="f-level" type="number" min="1" max="20" value="'+esc(c?c.level||'':'')+'"></div>'
    +'<div><label>Пол</label>'+genderSegHtml(c)+'</div></div>'
    +'<label>Черта</label><select id="f-trait">'+traitsOptions(c?(c.trait||''):'')+'</select>'
    +'<div class="form-row"><div><label>HP (хиты)</label><input id="f-hp" type="number" min="0" value="'+esc(c?c.hp||'':'')+'"></div>'
    +'<div><label>Класс брони (КД)</label><input id="f-ac" type="number" min="0" value="'+esc(c?c.ac||'':'')+'"></div></div>'
    +'<div class="form-subhead">Характеристики</div>'+statRowsHtml(c)
    +'<label>Теги (через запятую)</label><input id="f-tags" value="'+esc(c?(c.tags||[]).join(', '):'')+'">'
    +'<div class="form-subhead">Описание</div>'+descToolbar()
    +'<div id="f-desc" class="desc-editor" contenteditable="true">'+(c?c.desc||'':'')+'</div>'
    +'<div class="form-subhead">Изображения</div>'
    +'<label class="file-label">Загрузить изображения<input type="file" accept="image/*" multiple onchange="imgPick(this)"></label>'
    +'<div class="img-manage" id="pending-box">'+pendingHtml()+'</div>'
    +'<div class="popup-actions"><button class="btn" onclick="saveCharForm('+(id?'\''+id+'\'':'null')+')">Сохранить</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
  fillSub('subraces','f-race','f-subrace',c?(c.subrace||''):'');
  fillSub('subclasses','f-cls','f-subclass',c?(c.subclass||''):'');
}
function charTypeToggle(){ const t=document.getElementById('f-type').value; document.getElementById('f-player-box').classList.toggle('hidden',t!=='player'); }
async function saveCharForm(id){
  const name=document.getElementById('f-name').value.trim();
  if(!name){ showToast('Введите имя'); return; }
  const item=id?Object.assign({},getRec('characters',id)):{id:uid()};
  item.name=name;
  item.type=document.getElementById('f-type').value;
  item.player=item.type==='player'?document.getElementById('f-player').value.trim():'';
  item.race=document.getElementById('f-race').value;
  item.subrace=document.getElementById('f-subrace').value;
  item.cls=document.getElementById('f-cls').value;
  item.subclass=document.getElementById('f-subclass').value;
  item.level=document.getElementById('f-level').value;
  item.gender=window._formGender||'';
  item.trait=document.getElementById('f-trait').value;
  item.hp=document.getElementById('f-hp').value;
  item.ac=document.getElementById('f-ac').value;
  STATS.forEach(s=>{ const v=document.getElementById('f-'+s.key).value; item[s.key]=v===''?'':parseInt(v); });
  item.tags=document.getElementById('f-tags').value.split(',').map(x=>x.trim()).filter(x=>x);
  item.desc=document.getElementById('f-desc').innerHTML;
  item.images=pendingImages.map(im=>Object.assign({},im));
  await putRec('characters',item);
  closeModal();
  if(currentView==='characters') renderCharList();
  showToast('Сохранено');
}
function openCharPopup(id){
  const c=getRec('characters',id); if(!c){ showToast('Персонаж не найден'); return; }
  window._popupOwner={type:'characters',id:id};
  const gender=c.gender==='male'?'♂ Мужской':(c.gender==='female'?'♀ Женский':'— не указан');
  const rows=[];
  if(c.player) rows.push('<div class="muted small">Игрок: '+esc(c.player)+'</div>');
  const bits=[charRefDisplay(c,'race'),charRefDisplay(c,'subrace'),charRefDisplay(c,'cls')+(charRefDisplay(c,'subclass')?' ('+charRefDisplay(c,'subclass')+')':''),c.level?('Уровень: '+c.level):''].filter(Boolean).join(' · ');
  if(bits) rows.push('<div class="muted small">'+esc(bits)+'</div>');
  rows.push('<div class="muted small">Пол: '+gender+'</div>');
  let traitHtml='— не выбрано';
  if(c.trait&&getRec('traits',c.trait)) traitHtml='<a class="link-name" href="#" onclick="openRecPopup(\'traits\',\''+c.trait+'\'); return false;">'+esc(getRec('traits',c.trait).name)+'</a>';
  else if(typeof c.trait==='string'&&c.trait) traitHtml=esc(c.trait);
  rows.push('<div class="muted small" style="margin-bottom:0.4rem">Черта: '+traitHtml+'</div>');
  rows.push('<div class="muted small" style="margin-bottom:0.4rem">HP: '+esc(c.hp||'—')+' · КД: '+esc(c.ac||'—')+'</div>');
  if(c.tags&&c.tags.length) rows.push('<div class="tags-row">'+c.tags.map(x=>'<span class="tag-chip passive">'+esc(x)+'</span>').join('')+'</div>');
  rows.push('<table class="stats-table"><tr><th>Характеристика</th><th>Значение</th><th>Модификатор</th></tr>'+STATS.map(s=>{
    const v=c[s.key]; if(v===''||v==null) return '';
    return '<tr><td>'+s.name+'</td><td>'+v+'</td><td class="'+(mod(v)>=0?'mod-pos':'mod-neg')+'">'+modStr(mod(v))+'</td></tr>';
  }).join('')+'</table>');
  if(c.desc) rows.push('<div class="popup-desc">'+c.desc+'</div>');
  const imgs=(c.images||[]).slice();
  const gal=imgs.length?'<div class="gallery">'+imgs.map((im,i)=>'<img class="gal-img" src="'+im.data+'" alt="'+esc(im.name)+'" onclick="lbOpenChar(\''+c.id+'\','+i+')">').join('')+'</div>':'';
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()" title="Закрыть">✕</button>'
    +'<div class="popup-type">Персонаж · '+(c.type==='player'?'игровой':'неигровой')+'</div><h2>'+esc(c.name||'Без имени')+'</h2>'
    +rows.join('')+gal+linksBlock('characters',id)
    +'<div class="popup-actions"><button class="btn" onclick="openCharForm(\''+id+'\')">Изменить</button><button class="btn btn-danger" onclick="delCharConfirm(\''+id+'\')">Удалить</button></div></div>');
}
function delCharConfirm(id){
  const c=getRec('characters',id); if(!c) return;
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button><h2>Удалить «'+esc(c.name)+'»?</h2><p class="muted">Персонаж переместится в корзину.</p><div class="popup-actions"><button class="btn btn-danger" onclick="delCharDo(\''+id+'\')">В корзину</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
}
async function delCharDo(id){ await delRec('characters',id,false); closeModal(); if(currentView==='characters') renderCharList(); showToast('Перемещено в корзину'); }
function lbOpenChar(id,idx){ const c=getRec('characters',id); if(c) openLightboxArr((c.images||[]).map(x=>x.data),idx); }
function lbOpenRec(type,id,idx){ const r=getRec(type,id); if(r) openLightboxArr((r.images||[]).map(x=>x.data),idx); }

// ====== Боевая инициатива ======
let iniState=null, iniSaveT=null;
function getIni(){ if(!iniState) iniState=getRec('initiative','current')||{id:'current',list:[],turn:-1,round:1}; return iniState; }
function iniSaveSoon(){ clearTimeout(iniSaveT); iniSaveT=setTimeout(async()=>{ await putRec('initiative',getIni()); },300); }

function renderInitiative(){
  const m=document.getElementById('main-content');
  const ini=getIni();
  const cur=ini.turn>=0&&ini.list[ini.turn]?ini.list[ini.turn]:null;
  m.innerHTML='<div class="view-head"><h2>⚔️ Боевая инициатива</h2></div>'
    +'<div class="card">'
    +'<div class="init-head"><div class="round-badge" id="round-badge">Раунд: '+(ini.round||1)+(cur?' · Ход: '+esc(cur.name):'')+'</div>'
    +'<div class="init-controls"><button class="btn" onclick="nextTurn()"'+(ini.list.length?'':' disabled')+'>▶ Следующий ход</button>'
    +'<button class="btn" onclick="resetCombat()"'+(ini.list.length?'':' disabled')+'>⟲ Сброс</button>'
    +'<button class="btn btn-danger" onclick="initClear()">Очистить</button></div></div>'
    +'<div class="form-subhead">Добавить участника</div>'
    +'<div class="seg" id="ini-src-seg"><button class="seg-btn active" onclick="iniSrcSet(\'char\',this)">Персонаж</button><button class="seg-btn" onclick="iniSrcSet(\'creature\',this)">Существо</button><button class="seg-btn" onclick="iniSrcSet(\'custom\',this)">Своё имя</button></div>'
    +'<div id="ini-src-box" style="margin-top:0.6rem"></div>'
    +'<div class="init-cols" style="margin-top:1rem"><span>#</span><span>Участник</span><span>Иниц.</span><span>HP</span><span>КД</span><span></span><span></span><span></span></div>'
    +'<div id="ini-list">'+(ini.list.length?ini.list.map((p,i)=>iniRowHtml(p,i,ini)).join(''):'<div class="muted">Участников нет. Добавьте первым в списке выше.</div>')+'</div>'
    +'</div>';
  iniSrcSet('char');
}
function iniRowHtml(p,i,ini){
  const active=ini.turn===i;
  return '<div class="init-row'+(active?' active':'')+'" id="ini-row-'+i+'">'
    +'<div class="init-num">'+(active?'<span class="turn-arrow">→</span> ':'')+(i+1)+'</div>'
    +'<div class="init-name"><div class="init-name-text" title="'+esc(p.name)+'">'+esc(p.name)+(p.srcType==='custom'?' <span class="muted small">(своё имя)</span>':'')+'</div></div>'
    +'<div><input class="init-inp" type="number" value="'+esc(p.ini==null?'':p.ini)+'" oninput="iniField('+i+',\'ini\',this.value)"></div>'
    +'<div><input class="init-inp" type="number" value="'+esc(p.hp==null?'':p.hp)+'" oninput="iniField('+i+',\'hp\',this.value)"></div>'
    +'<div><input class="init-inp" type="number" value="'+esc(p.ac==null?'':p.ac)+'" oninput="iniField('+i+',\'ac\',this.value)"></div>'
    +'<button class="btn btn-sm" onclick="initMove('+i+',-1)" title="Вверх">↑</button>'
    +'<button class="btn btn-sm" onclick="initMove('+i+',1)" title="Вниз">↓</button>'
    +'<button class="chip-x" onclick="initRemove('+i+')" title="Убрать">✕</button></div>';
}
let iniSrc='char';
function iniSrcSet(s,btn){ iniSrc=s; document.querySelectorAll('#ini-src-seg .seg-btn').forEach(b=>b.classList.remove('active')); if(btn) btn.classList.add('active'); const box=document.getElementById('ini-src-box'); if(!box) return;
  if(s==='custom') box.innerHTML='<input id="ini-name" placeholder="Имя участника" style="max-width:260px">';
  else { const type=s==='char'?'characters':'creatures'; const items=getSt(type).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
    box.innerHTML='<div class="form-row"><div><select id="ini-rec"><option value="">— выберите —</option>'+items.map(r=>'<option value="'+r.id+'">'+esc(r.name)+'</option>').join('')+'</select></div><div style="max-width:120px"><input id="ini-new" type="number" placeholder="Иниц."></div><div><button class="btn" onclick="iniAddFrom(\''+s+'\')">Добавить</button></div></div>'; }
}
async function iniAddFrom(src){
  const ini=getIni();
  let name='',hp='',ac='';
  if(src==='custom'){ name=document.getElementById('ini-name').value.trim(); if(!name){ showToast('Введите имя'); return; } }
  else { const rid=document.getElementById('ini-rec').value; if(!rid){ showToast('Выберите запись'); return; }
    const r=getRec(src==='char'?'characters':'creatures',rid); name=r.name; hp=r.hp||''; ac=r.ac||''; }
  const iniVal=src==='custom'?(document.getElementById('ini-new')?document.getElementById('ini-new').value:''):(document.getElementById('ini-new')?document.getElementById('ini-new').value:'');
  ini.list.push({id:uid(),name:name,srcType:src,srcId:src==='custom'?null:(document.getElementById('ini-rec').value),ini:iniVal===''?null:parseInt(iniVal),hp:hp===''?null:parseInt(hp),ac:ac===''?null:parseInt(ac)});
  await putRec('initiative',ini);
  renderInitiative();
}
async function iniField(i,field,val){
  const ini=getIni(); const p=ini.list[i]; if(!p) return;
  p[field]=val===''?null:parseInt(val);
  iniSaveSoon();
}
async function initMove(i,d){
  const ini=getIni(); const j=i+d; if(j<0||j>=ini.list.length) return;
  const tmp=ini.list[i]; ini.list[i]=ini.list[j]; ini.list[j]=tmp;
  if(ini.turn===i) ini.turn=j; else if(ini.turn===j) ini.turn=i;
  await putRec('initiative',ini); renderInitiative();
}
async function initSort(){
  const ini=getIni();
  ini.list.sort((a,b)=>(b.ini==null?-1e9:b.ini)-(a.ini==null?-1e9:a.ini));
  await putRec('initiative',ini); renderInitiative();
}
async function nextTurn(){
  const ini=getIni(); if(!ini.list.length) return;
  if(ini.turn<0){ ini.turn=0; }
  else { ini.turn++; if(ini.turn>=ini.list.length){ ini.turn=0; ini.round=(ini.round||1)+1; } }
  await putRec('initiative',ini); renderInitiative();
  const row=document.getElementById('ini-row-'+ini.turn); if(row) row.scrollIntoView({block:'nearest',behavior:'smooth'});
}
async function resetCombat(){ const ini=getIni(); ini.turn=-1; ini.round=1; await putRec('initiative',ini); renderInitiative(); showToast('Бой сброшен'); }
async function initRemove(i){
  const ini=getIni(); ini.list.splice(i,1);
  if(ini.turn>=ini.list.length) ini.turn=ini.list.length?0:-1;
  else if(ini.turn>i) ini.turn--;
  await putRec('initiative',ini); renderInitiative();
}
async function initClear(){
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button><h2>Очистить список боя?</h2><p class="muted">Участники будут убраны из боя. Записи в справочниках и персонажи не пострадают.</p><div class="popup-actions"><button class="btn btn-danger" onclick="initClearDo()">Очистить</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
}
async function initClearDo(){ const ini=getIni(); ini.list=[]; ini.turn=-1; ini.round=1; await putRec('initiative',ini); closeModal(); renderInitiative(); showToast('Список очищен'); }

// ====== Корзина ======
function renderTrash(){
  const m=document.getElementById('main-content');
  const items=getSt('trash').sort((a,b)=>(b._delAt||0)-(a._delAt||0));
  m.innerHTML='<div class="view-head"><h2>🗑 Корзина</h2></div>'
    +'<div class="card">'+(items.length?items.map(d=>
      '<div class="trash-row"><div><b>'+esc(d.name||'Без названия')+'</b> <span class="badge b-npc">'+esc(TYPE_NAMES[d._src]||d._src)+'</span><div class="muted small">Удалено: '+(d._delAt?new Date(d._delAt).toLocaleString():'—')+'</div></div>'
      +'<div class="trash-actions"><button class="btn btn-sm" onclick="trashRestoreDo(\''+d.id+'\')">Восстановить</button><button class="btn btn-sm btn-danger" onclick="trashPurgeConfirm(\''+d.id+'\')">Удалить навсегда</button></div></div>'
    ).join(''):'<div class="muted">Корзина пуста.</div>')+'</div>';
}
async function trashRestoreDo(id){ await restoreRec(id); renderTrash(); showToast('Восстановлено'); }
function trashPurgeConfirm(id){
  const d=DBK.trash[id]; if(!d) return;
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button><h2>Удалить навсегда?</h2><p class="muted">«'+esc(d.name)+'» будет удалена безвозвратно, вместе со связями.</p><div class="popup-actions"><button class="btn btn-danger" onclick="trashPurgeDo(\''+id+'\')">Удалить навсегда</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
}
async function trashPurgeDo(id){ const d=DBK.trash[id]; await delRec(d._src,id,true); delete DBK.trash[id]; await reqP(txs('trash','readwrite').delete(id)); closeModal(); renderTrash(); showToast('Удалено навсегда'); }

// ====== Глобальный поиск ======
function openGlobalSearch(){ document.getElementById('global-search-panel').classList.remove('hidden'); const i=document.getElementById('global-search-input'); i.value=''; i.focus(); document.getElementById('global-search-results').innerHTML='<div class="gs-hint muted">Начните вводить запрос — поиск по всем справочникам и персонажам</div>'; }
function closeGlobalSearch(){ document.getElementById('global-search-panel').classList.add('hidden'); }
function onGlobalSearchInput(v){
  const res=document.getElementById('global-search-results');
  if(!v.trim()){ res.innerHTML='<div class="gs-hint muted">Начните вводить запрос — поиск по всем справочникам и персонажам</div>'; return; }
  const q=v.toLowerCase(); let out='';
  const scan=(type,label)=>getSt(type).filter(r=>((r.name||'').toLowerCase().includes(q)||(r.desc||'').toLowerCase().includes(q)||(r.tags||[]).join(' ').toLowerCase().includes(q))).slice(0,8).forEach(r=>{ out+='<div class="gs-item" onclick="gsOpen(\''+type+'\',\''+r.id+'\')"><span class="link-type">'+label+'</span>'+esc(r.name)+'</div>'; });
  REF_TYPES.forEach(t=>scan(t.key,t.name));
  getSt('characters').filter(c=>((c.name||'').toLowerCase().includes(q)||(c.player||'').toLowerCase().includes(q))).slice(0,8).forEach(c=>{ out+='<div class="gs-item" onclick="gsOpen(\'characters\',\''+c.id+'\')"><span class="link-type">Персонажи</span>'+esc(c.name)+'</div>'; });
  res.innerHTML=out||'<div class="gs-hint muted">Ничего не найдено</div>';
}
function gsOpen(type,id){
  closeGlobalSearch();
  if(type==='characters') openCharPopup(id); else openRecPopup(type,id);
}

// ====== Лайтбокс ======
let lbList=[], lbIdx=0;
function openLightboxArr(list,idx){ if(!list||!list.length) return; lbList=list; lbIdx=idx||0; document.getElementById('lightbox').classList.remove('hidden'); lbShow(); }
function lbShow(){ document.getElementById('lb-image').src=lbList[lbIdx]; document.getElementById('lb-counter').textContent=(lbIdx+1)+' / '+lbList.length; }
function lbNav(d){ if(!lbList.length) return; lbIdx=(lbIdx+d+lbList.length)%lbList.length; lbShow(); }
async function lbDownload(){
  try{ const r=await fetch(lbList[lbIdx]); const b=await r.blob(); const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='image-'+(lbIdx+1)+'.png'; a.click(); URL.revokeObjectURL(a.href); }catch(e){ showToast('Не удалось скачать'); }
}
function closeLightbox(){ document.getElementById('lightbox').classList.add('hidden'); document.getElementById('lb-image').src=''; lbList=[]; }

// ====== Настройки, экспорт, папка данных ======
function collectAll(){
  const out={};
  ['races','subraces','classes','subclasses','deities','creatures','maps','skills','traits','poisons','characters','links','initiative','trash'].forEach(s=>{
    out[s]=getSt(s).map(x=>{ const c=Object.assign({},x); delete c._src; delete c._delAt; return c; });
  });
  return {version:2,exportedAt:new Date().toISOString(),data:out};
}
function renderSettings(){
  const m=document.getElementById('main-content');
  const counts=collectAll().data; const total=Object.values(counts).reduce((s,a)=>s+a.length,0);
  m.innerHTML='<div class="view-head"><h2>⚙ Настройки</h2></div>'
    +'<div class="card"><h3>Экспорт и импорт</h3>'
    +'<p class="muted small">Полная копия всех данных: справочники, персонажи, связи, инициатива, корзина и изображения.</p>'
    +'<div class="popup-actions"><button class="btn" onclick="exportData()">Экспорт в JSON</button>'
    +'<label class="file-label btn">Импорт из JSON<input type="file" accept=".json,application/json" onchange="importData(this)"></label></div>'
    +'<p class="muted small" style="margin-top:0.6rem">Всего записей: '+total+'</p></div>'
    +'<div class="card"><h3>Папка данных</h3>'
    +'<p class="muted small">Приложение будет автоматически сохранять файл <b>data.json</b> с полной копией данных в выбранную папку (работает в Chrome/Edge на компьютере). Права действуют до перезагрузки страницы — после неё выберите папку заново.</p>'
    +'<div class="popup-actions"><button class="btn" onclick="pickFolder()">Выбрать папку данных</button></div>'
    +'<p id="fs-status" class="small" style="margin-top:0.6rem">'+(folderHandle?('Папка: '+esc(folderHandle.name)+' · автосохранение активно'):'Папка не выбрана. Данные хранятся в браузере.')+'</p></div>'
    +'<div class="card"><h3>Опасная зона</h3>'
    +'<div class="popup-actions"><button class="btn btn-danger" onclick="wipeAll()">Стереть все данные</button></div></div>';
}
function exportData(){
  const blob=new Blob([JSON.stringify(collectAll(),null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob);
  a.download='dnd-data-'+new Date().toISOString().slice(0,10)+'.json'; a.click(); URL.revokeObjectURL(a.href);
  showToast('Экспорт готов');
}
function importData(input){
  const f=input.files&&input.files[0]; if(!f) return;
  const rd=new FileReader();
  rd.onload=async e=>{
    try{
      const j=JSON.parse(e.target.result);
      if(!j.data) throw new Error('bad format');
      if(!confirm('Импорт заменит все текущие данные. Продолжить?')) return;
      for(const s of Object.keys(j.data)){
        await reqP(txs(s,'readwrite').clear());
        DBK[s]={};
        for(const it of j.data[s]){ DBK[s][it.id]=it; await reqP(txs(s,'readwrite').put(it)); }
      }
      scheduleAutoSave();
      renderView(); showToast('Импорт завершён');
    }catch(err){ showToast('Ошибка импорта: файл не распознан'); }
  };
  rd.readAsText(f);
}
let folderHandle=null, autoT=null;
function scheduleAutoSave(){ if(!folderHandle) return; clearTimeout(autoT); autoT=setTimeout(saveFolderData,2000); }
async function saveFolderData(){
  if(!folderHandle) return;
  try{
    const fh=await folderHandle.getFileHandle('data.json',{create:true});
    const w=await fh.createWritable();
    await w.write(JSON.stringify(collectAll(),null,2));
    await w.close();
    const el=document.getElementById('fs-status');
    if(el) el.textContent='Папка: '+folderHandle.name+' · Сохранено '+new Date().toLocaleTimeString();
  }catch(e){ const el=document.getElementById('fs-status'); if(el) el.textContent='Ошибка сохранения в папку'; }
}
async function pickFolder(){
  try{
    folderHandle=await window.showDirectoryPicker();
    scheduleAutoSave();
    if(currentView==='settings') renderSettings();
    showToast('Папка выбрана, автосохранение включено');
  }catch(e){ if(e&&e.name!=='AbortError') showToast('Выбор папки недоступен в этом браузере'); }
}
async function wipeAll(){
  openModal('<div class="popup"><button class="modal-close" onclick="closeModal()">✕</button><h2>Стереть ВСЕ данные?</h2><p class="muted">Будут удалены справочники, персонажи, связи, инициатива, корзина и изображения. Это нельзя отменить — сначала сделайте экспорт.</p><div class="popup-actions"><button class="btn btn-danger" onclick="wipeAllDo()">Стереть всё</button><button class="btn" onclick="closeModal()">Отмена</button></div></div>');
}
async function wipeAllDo(){
  for(const s of ['races','subraces','classes','subclasses','deities','creatures','maps','skills','traits','poisons','characters','links','initiative','trash']){
    await reqP(txs(s,'readwrite').clear()); DBK[s]={};
  }
  closeModal(); renderView(); showToast('Все данные стёрты');
}

// ====== Клавиатура и запуск ======
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    const lb=document.getElementById('lightbox');
    if(lb&&!lb.classList.contains('hidden')){ closeLightbox(); return; }
    if(document.getElementById('modal-overlay').classList.contains('active')){ closeModal(); return; }
    closeGlobalSearch();
  }
  const lb=document.getElementById('lightbox');
  if(lb&&!lb.classList.contains('hidden')){
    if(e.key==='ArrowLeft') lbNav(-1);
    if(e.key==='ArrowRight') lbNav(1);
  }
});
document.getElementById('modal-overlay').addEventListener('click',e=>{ if(e.target.id==='modal-overlay') closeModal(); });

if('serviceWorker' in navigator){ navigator.serviceWorker.register('./sw.js').catch(()=>{}); }

(async function(){
  try{
    db=await openDB();
    await loadAll();
    renderView();
  }catch(e){
    document.getElementById('main-content').innerHTML='<div class="card"><h2>Ошибка запуска</h2><p>'+esc(String(e))+'</p></div>';
  }
})();
