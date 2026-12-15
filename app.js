
'use strict';
/* ===== D&D Справочник ===== */
const KINDS={races:{n:"Расы",i:"🧝"},subraces:{n:"Подрасы",i:"🧬"},classes:{n:"Классы",i:"⚔️"},subclasses:{n:"Подклассы",i:"🎓"},magic:{i:"✨",n:"Магия"},spells:{i:"🔥",n:"Заклинания"},traits:{n:"Черты",i:"✨"},locations:{n:"Локации",i:"🗺️"},orgs:{n:"Организации",i:"🏛️"},gods:{n:"Божества",i:"⚡"},items:{n:"Предметы",i:"🗡️"},creatures:{n:"Монстры",i:"🐉"}};
const STORES=["records","characters","links","initiative","trash","settings"];
const ABILS=[["str","Сила"],["dex","Ловкость"],["con","Телосложение"],["int","Интеллект"],["wis","Мудрость"],["cha","Харизма"]];
let DB=null,RECS=[],CHARS=[],LINKS=[],TRASH=[],INIT={id:"main",participants:[],current:null,round:1},FOLDER_HANDLE=null;
let CHAR_CAT="pc";
let VIEW="dashboard",REF_KIND="races",FS_TIMER=null,TOAST_T=null;
const $=s=>document.querySelector(s);
function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
function uid(){return "id"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);}
function KIND_NAME(t){return t==="char"?"Персонаж":(KINDS[t]?KINDS[t].n:t);}
function KIND_ICON(t){return t==="char"?"🎭":(KINDS[t]?KINDS[t].i:"📄");}
function recById(id){return RECS.find(r=>r.id===id);}
function charById(id){return CHARS.find(c=>c.id===id);}
function normRef(r,flatT,flatId){if(r)return r;return flatT?{t:(flatT==="char"?"char":"rec"),k:flatT,id:flatId}:null;}
function refAlive(ref,flatT,flatId){const r=normRef(ref,flatT,flatId);return r?(r.t==="char"?!!charById(r.id):!!recById(r.id)):false;}
function refKey(r,flatT,flatId){const rr=normRef(r,flatT,flatId);return rr?(rr.t+"|"+rr.id):"?";}
function linksOf(type,id){
  const key=(type==="char"?"char":"rec")+"|"+id;
  return LINKS.filter(l=>(refKey(l.a)===key||refKey(l.b)===key)&&refAlive(l.a)&&refAlive(l.b));
}
function otherEnd(l,type,id){
  const key=(type==="char"?"char":"rec")+"|"+id;
  return refKey(l.a)===key?normRef(l.b):normRef(l.a);
}
function kindLabel(ref){return ref.t==="char"?"Персонаж":KIND_NAME(ref.k);}
function linkName(ref){const o=ref.t==="char"?charById(ref.id):recById(ref.id);return o?(o.name||"(без названия)"):"?";}

function abilMod(v){return Math.floor((Number(v||10)-10)/2);}
function fmtMod(m){return (m>=0?"+":"")+m;}
function dbOpenNoVer(){return new Promise((res,rej)=>{const r=indexedDB.open("dnd-ref");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error||new Error("IndexedDB недоступна"));});}
async function openDB(){
  DB=await dbOpenNoVer();
  const have=new Set([...DB.objectStoreNames]);
  const missing=STORES.filter(s=>!have.has(s));
  if(!missing.length)return;
  DB.close();
  const ver=(DB.version||1)+1;
  DB=await new Promise((res,rej)=>{
    const r=indexedDB.open("dnd-ref",ver);
    r.onupgradeneeded=()=>{missing.forEach(s=>{if(!r.result.objectStoreNames.contains(s))r.result.createObjectStore(s,{keyPath:"id"});});};
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error||new Error("Не удалось открыть базу"));
    r.onblocked=()=>rej(new Error("База занята другой вкладкой — закройте их и обновите страницу"));
  });
}
async function migrateLegacy(){
  if(!DB.objectStoreNames.contains("refs"))return;
  let legacy=[];
  await new Promise(res=>{try{const tx=DB.transaction("refs","readonly");const rq=tx.objectStore("refs").getAll();rq.onsuccess=()=>{legacy=rq.result||[];res();};rq.onerror=()=>res();}catch(e){res();}});
  let moved=0;
  for(const it of legacy){
    if(!KINDS[it.kind])continue;
    if(RECS.some(r=>r.id===it.id))continue;
    const rec={id:it.id,kind:it.kind,name:it.name||"",desc:it.desc||"",tags:it.tags||[],images:[],parent:it.parent||""};
    RECS.push(rec);await dbPut("records",rec);moved++;
  }
  if(moved)console.log("[app] Migrated legacy records: "+moved);
}
function loadStore(name){return new Promise(res=>{try{const tx=DB.transaction(name,"readonly");const rq=tx.objectStore(name).getAll();rq.onsuccess=()=>res(rq.result||[]);rq.onerror=()=>res([]);}catch(e){res([]);}});}
async function loadAll(){
  RECS=await loadStore("records");
  CHARS=await loadStore("characters");
  LINKS=await loadStore("links");
  TRASH=await loadStore("trash");
  const ini=await loadStore("initiative");
  INIT=ini[0]||{id:"main",participants:[],current:null,round:1};
  INIT.id=INIT.id||"main";INIT.participants=INIT.participants||[];
  INIT.current=INIT.current===undefined?null:INIT.current;INIT.round=INIT.round||1;
  const st=await loadStore("settings");
  const app=st.find(s=>s.id==="app");
  FOLDER_HANDLE=(app&&app.folder)||null;
}
function dbPut(name,val){return new Promise((res,rej)=>{const tx=DB.transaction(name,"readwrite");tx.objectStore(name).put(val);tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});}
function dbDel(name,id){return new Promise(res=>{try{const tx=DB.transaction(name,"readwrite");tx.objectStore(name).delete(id);tx.oncomplete=res;tx.onerror=res;}catch(e){res();}});}
function saveInit(){return dbPut("initiative",INIT);}
function exportData(){return JSON.stringify({app:"dnd-ref",version:2,exported:new Date().toISOString(),records:RECS,characters:CHARS,links:LINKS,trash:TRASH,initiative:INIT},null,2);}
function toast(msg){
  let t=$("#toast");
  if(!t){t=document.createElement("div");t.id="toast";t.className="toast";document.body.appendChild(t);}
  t.textContent=msg;t.classList.add("show");
  clearTimeout(TOAST_T);TOAST_T=setTimeout(()=>t.classList.remove("show"),2600);
}
function fsDebounce(){if(!FOLDER_HANDLE)return;clearTimeout(FS_TIMER);FS_TIMER=setTimeout(writeFolderFile,3000);}
async function writeFolderFile(){
  if(!FOLDER_HANDLE)return;
  try{
    const fh=await FOLDER_HANDLE.getFileHandle("data.json",{create:true});
    const w=await fh.createWritable();
    await w.write(exportData());
    await w.close();
  }catch(e){console.warn("[app] folder write:",e);}
}
const VIEWS={dashboard:()=>viewDash(),refs:()=>viewRefs(),characters:()=>viewChars(),initiative:()=>viewInit(),graph:()=>viewGraph(),trash:()=>viewTrash(),settings:()=>viewSettings()};
function render(){
  try{
    document.querySelectorAll(".sidebar a").forEach(a=>a.classList.toggle("active",a.dataset.view===VIEW));
    const m=$("#main-content");
    if(!m)return;
    m.innerHTML=(VIEWS[VIEW]||viewDash)();
    if(VIEW==="refs")renderRefCards();
    if(VIEW==="characters")renderCharCards();
    if(VIEW==="graph")startGraph();else stopGraph();
  }catch(e){
    console.error("[app] render:",e);
    const m=$("#main-content");
    if(m)m.innerHTML='<div class="card"><h2>Ошибка отрисовки</h2><p class="muted">'+esc(e&&e.message||String(e))+'</p></div>';
  }
}
function navTo(v){VIEW=v;render();window.scrollTo(0,0);if(window.innerWidth<900)$("#sidebar").classList.remove("open");}
function toggleSidebar(){const s=$("#sidebar");if(s)s.classList.toggle("open");}
function viewDash(){
  const cards=[
    {ico:"📚",n:RECS.length,t:"Справочники",d:"Создайте первую запись",v:"refs"},
    {ico:"🎭",n:CHARS.length,t:"Персонажи",d:"Создайте персонажа",v:"characters"},
    {ico:"⚔️",n:INIT.participants.length,t:"Инициатива",d:"Бой не начался",v:"initiative"},
   {ico:"🕸",n:LINKS.filter(l=>refAlive(l.a)&&refAlive(l.b)).length,t:"Связи",d:"Свяжите записи",v:"graph"},
    {ico:"🗑",n:TRASH.length,t:"Корзина",d:"Пусто",v:"trash"}
  ];
  return '<div class="view-head"><h2>🏠 Главная</h2></div><div class="dash-grid">'
    +cards.map(c=>'<div class="dash-card" onclick="navTo(\''+c.v+'\')"><span class="dash-ico">'+c.ico+'</span><span class="dash-num">'+c.n+'</span><span class="dash-txt"><b>'+c.t+'</b><span class="muted">'+c.d+'</span></span></div>').join("")
    +'</div>';
}

/* ===== Справочники ===== */
function viewRefs(){
  if(!REF_KIND||!KINDS[REF_KIND])REF_KIND="races";
  const kind=REF_KIND;
  const tabs=Object.keys(KINDS).map(k=>'<button class="tab-btn'+(k===kind?" active":"")+'" onclick="setRefKind(\''+k+'\')">'+KINDS[k].i+' '+KINDS[k].n+'</button>').join("");
  return '<div class="view-head"><h2>📚 Справочники</h2></div><div class="tabs">'+tabs+'</div>'+
    '<div class="toolbar"><input class="search-input" id="ref-search" placeholder="Поиск в разделе..." oninput="renderRefCards()">'+
    '<button class="btn btn-primary" onclick="openRecordForm(\''+kind+'\',null)">+ Добавить</button></div>'+
    '<div id="ref-cards"></div>';
}
function setRefKind(k){REF_KIND=k;render();}
function renderRefCards(){
  const box=$("#ref-cards");if(!box)return;
  const q=($("#ref-search")?$("#ref-search").value:"").trim().toLowerCase();
  let list=RECS.filter(r=>r.kind===REF_KIND);
  if(q)list=list.filter(r=>(r.name||"").toLowerCase().includes(q)||(r.desc||"").toLowerCase().includes(q)||(r.tags||[]).some(t=>t.toLowerCase().includes(q)));
  list.sort((a,b)=>(a.name||"").localeCompare(b.name||"","ru"));
  box.innerHTML=list.map(refCard).join("")||'<p class="muted">Ничего не найдено. Создайте первую запись кнопкой «+ Добавить».</p>';
}
function refCard(r){
  const img=r.images&&r.images[0]?r.images[0].data:"";
    return '<div class="card ref-card" onclick="openRecordPopup(\''+r.kind+'\',\''+r.id+'\')">'+
    (img?'<img class="card-img" src="'+img+'" alt="">':'')+
    '<div class="card-body"><b>'+esc(r.name||"(без названия)")+'</b>'+
    ((r.tags||[]).length?'<div class="tag-row">'+r.tags.map(t=>'<span class="tag">'+esc(t)+'</span>').join("")+'</div>':'')+
    (r.desc?'<div class="muted small">'+esc(r.desc.slice(0,90))+(r.desc.length>90?"…":"")+'</div>':'')+
        cardLinksHtml(r.kind,r.id)+
    '</div></div>';

}
function openLinked(t,k,id){closeModal();if(t==="char")openCharPopup(id);else openRecordPopup(k,id);}
function buildLinkSelect(kind,id){
  const opts=[];
  Object.keys(KINDS).forEach(k=>{
    RECS.filter(r=>r.kind===k).forEach(r=>{
      if(!(r.kind===kind&&r.id===id))opts.push('<option value="rec|'+r.kind+'|'+r.id+'">'+esc(KIND_ICON(k)+" "+r.name)+'</option>');
    });
  });
  CHARS.forEach(c=>{if(!(kind==="char"&&c.id===id))opts.push('<option value="char|char|'+c.id+'">🎭 '+esc(c.name)+'</option>');});
  return opts.join("")||'<option value="">Нет доступных записей</option>';
}
function addLinkFromSelect(kind,id){
  const sel=$("#link-target");if(!sel)return;
  const v=sel.value;if(!v){toast("Выберите запись");return;}
  const p=v.split("|");
  const target=p[0]==="char"?{t:"char",id:p[2]}:{t:"rec",k:p[1],id:p[2]};
  const note=$("#link-note")?$("#link-note").value:"";
  addLink(kind==="char"?{t:"char",id:id}:{t:"rec",k:kind,id:id},target,note);
}
function addLink(a,b,note){
  const k1=refKey(a),k2=refKey(b);
  if(k1===k2)return;
  if(LINKS.some(l=>(refKey(l.a)===k1&&refKey(l.b)===k2)||(refKey(l.a)===k2&&refKey(l.b)===k1))){toast("Связь уже есть");return;}
const l={id:uid(),a:a,b:b,note:(note||"").trim()};
  LINKS.push(l);
  dbPut("links",l).then(()=>{fsDebounce();toast("Связь добавлена");renderLinksBlock(a.t==="char"?"char":a.k,a.id);});
}
function delLink(lid){
  const l=LINKS.find(x=>x.id===lid);
  LINKS=LINKS.filter(x=>x.id!==lid);
  dbDel("links",lid).then(()=>{
    fsDebounce();render();
    if(l&&window._popup&&$("#links-list"))renderLinksBlock(window._popup.t==="char"?"char":window._popup.k,window._popup.id);
    toast("Связь удалена");
  });
}
function editLinkNote(lid,type,id){
  const l=LINKS.find(x=>x.id===lid);if(!l)return;
  const v=prompt("Комментарий к связи:",l.note||"");
  if(v===null)return;
  l.note=v.trim();
  dbPut("links",l).then(()=>{fsDebounce();renderLinksBlock(type,id);toast("Комментарий сохранен");});
}
function cardLinksHtml(type,id){
  const all=linksOf(type,id);
  if(!all.length)return '<div class="muted small">🔗 связей нет</div>';
  const names=all.slice(0,3).map(l=>linkName(otherEnd(l,type,id)));
  const more=all.length-names.length;
  return '<div class="muted small">🔗 '+esc(names.join(", "))+(more>0?" и ещё "+more:"")+'</div>';
}
function linkRowsHtml(type,id){
  return linksOf(type,id).map(l=>{
    const o=otherEnd(l,type,id);
        return '<div class="link-row"><span class="link-type">'+esc(kindLabel(o))+'</span>'+
      '<a href="#" onclick="openLinked(\''+o.t+'\',\''+(o.t==="char"?"":o.k)+'\',\''+o.id+'\');return false;">'+esc(linkName(o))+'</a>'+
      (l.note?'<span class="muted small">✨ '+esc(l.note)+'</span>':'')+
      '<button class="btn btn-sm" title="Изменить комментарий" onclick="editLinkNote(\''+l.id+'\',\''+type+'\',\''+id+'\')">✎</button>'+
      '<button class="btn btn-sm" onclick="delLink(\''+l.id+'\')">✕</button></div>';

  }).join("");
}
function renderLinksBlock(type,id){
  const box=$("#links-list");if(!box)return;
  box.innerHTML=linkRowsHtml(type,id)||'<div class="muted small">Связей пока нет.</div>';
}
function openRecordPopup(kind,id){
  const r=recById(id);if(!r)return;
  const gal=(r.images||[]).map((im,i)=>'<div class="thumb" onclick="openLightboxById(\'rec\',\''+id+'\',\''+i+'\')"><img src="'+im.data+'" alt=""></div>').join("");
  const spell=(kind==="spells")?[
    r.school?'<div class="spell-row"><span class="muted small">Школа:</span> '+esc(r.school)+'</div>':'',
    r.level?'<div class="spell-row"><span class="muted small">Уровень:</span> '+esc(r.level)+'</div>':'',
    r.damage?'<div class="spell-row"><span class="muted small">Урон:</span> '+esc(r.damage)+'</div>':''
  ].filter(Boolean).join(""):"";
  openModal('<div class="popup-head"><div><b>'+KIND_ICON(kind)+' '+esc(r.name||"")+'</b><div class="muted small">'+esc(KIND_NAME(kind))+'</div></div><button class="icon-btn" onclick="closeModal()">✕</button></div>'+
    (gal?'<div class="popup-row">'+gal+'</div>':'')+
    (r.desc?'<p>'+esc(r.desc)+'</p>':'')+
    (spell?'<div class="spell-box">'+spell+'</div>':'')+
    ((r.tags||[]).length?'<div class="tag-row">'+r.tags.map(t=>'<span class="tag">'+esc(t)+'</span>').join("")+'</div>':'')+
    '<h4>Связи</h4><div id="links-list">'+(linkRowsHtml(kind,id)||'<div class="muted small">Связей пока нет.</div>')+'</div>'+
    '<input id="link-note" class="search-input" placeholder="Комментарий к связи (необязательно)">'+
    '<div class="popup-row"><select id="link-target">'+buildLinkSelect(kind,id)+'</select><button class="btn btn-sm" onclick="addLinkFromSelect(\''+kind+'\',\''+id+'\')">Связать</button></div>'+
    '<div class="popup-actions"><button class="btn" onclick="openRecordForm(\''+kind+'\',\''+id+'\')">✎ Редактировать</button><button class="btn btn-danger" onclick="moveToTrash(\''+kind+'\',\''+id+'\')">🗑 В корзину</button></div>');
    window._popup={t:"rec",k:kind,id:id};
}

const PARENT_KINDS={subraces:"races",subclasses:"classes"};
function openRecordForm(kind,id){
  const r=id?recById(id):{};
  const pk=PARENT_KINDS[kind];
  let parentHtml="";
  if(pk){
    const opts='<option value="">— не выбрано —</option>'+RECS.filter(x=>x.kind===pk).map(x=>'<option value="'+x.id+'"'+(r&&r.parent===x.id?" selected":"")+'>'+esc(x.name)+'</option>').join("");
    parentHtml='<label>Принадлежит ('+esc(KIND_NAME(pk))+')<select id="rf-parent">'+opts+'</select></label>';
  }
  const spellHtml=(kind==="spells")?'<div class="popup-row spell-fields">'
    +'<label>Школа<input id="rf-school" value="'+esc((r&&r.school)||"")+'"></label>'
    +'<label>Уровень<input id="rf-level" value="'+esc((r&&r.level)||"")+'"></label>'
    +'<label>Урон<input id="rf-damage" value="'+esc((r&&r.damage)||"")+'"></label>'
    +'</div>':"";
  openModal('<div class="popup-head"><b>'+(id?"Редактировать:":"Новая запись:")+" "+esc(KIND_NAME(kind))+'</b><button class="icon-btn" onclick="closeModal()">✕</button></div>'+
    '<form id="rec-form" onsubmit="saveRecordForm(event,\''+kind+'\','+(id?'\''+id+'\'':'null')+')">'+
    '<label>Название<input id="rf-name" required maxLength="120" value="'+esc((r&&r.name)||"")+'"></label>'+
    '<label>Описание<textarea id="rf-desc" rows="5">'+esc((r&&r.desc)||"")+'</textarea></label>'+
    '<label>Теги (через запятую)<input id="rf-tags" value="'+esc(((r&&r.tags)||[]).join(", "))+'"></label>'+
    spellHtml+
    parentHtml+
    '<label>Файл<input type="file" id="rf-images" multiple accept="image/*" onchange="previewFormImages(this)"></label>'+
    '<div class="thumb-row" id="rf-previews"></div>'+
    '<div class="popup-actions"><button type="submit" class="btn btn-primary">💾 Сохранить</button><button type="button" class="btn" onclick="closeModal()">Отмена</button></div></form>');
  window._rfImages=[];
}

function previewFormImages(input){
  const box=$("#rf-previews");if(!box)return;
  [...input.files].forEach(f=>{
    const rd=new FileReader();
    rd.onload=()=>{
      window._rfImages.push({name:f.name,data:rd.result});
      const d=document.createElement("div");d.className="thumb";d.innerHTML='<img src="'+rd.result+'" alt="">';
      box.appendChild(d);
    };
    rd.readAsDataURL(f);
  });
  input.value="";
}
function saveRecordForm(ev,kind,id){
  ev.preventDefault();
  let r=id?recById(id):null;
  const isNew=!r;
  if(isNew){r={id:uid(),kind,images:[]};}
  r.name=$("#rf-name").value.trim();
  if(!r.name){toast("Введите название");return;}
  r.desc=$("#rf-desc").value.trim();
  r.tags=$("#rf-tags").value.split(",").map(s=>s.trim()).filter(Boolean);
  if($("#rf-parent")) r.parent=$("#rf-parent").value;
  if(kind==="spells"){
    r.school=$("#rf-school")?$("#rf-school").value.trim():"";
    r.level=$("#rf-level")?$("#rf-level").value.trim():"";
    r.damage=$("#rf-damage")?$("#rf-damage").value.trim():"";
  }
  r.images=(r.images||[]).concat(window._rfImages||[]);
  if(isNew)RECS.push(r);
  dbPut("records",r).then(()=>{fsDebounce();closeModal();render();toast("Сохранено");});
}

/* ===== Персонажи ===== */
function viewChars(){
  return '<div class="view-head"><h2>🎭 Персонажи</h2><div><button class="btn btn-sm '+(CHAR_CAT==="pc"?"btn-primary":"")+'" onclick="setCharCat(\'pc\')">Игровые</button> <button class="btn btn-sm '+(CHAR_CAT==="npc"?"btn-primary":"")+'" onclick="setCharCat(\'npc\')">Неигровые</button> <button class="btn btn-primary" onclick="openCharForm(null)">+ Новый персонаж</button></div></div>'+
    '<input id="char-search" class="input" placeholder="Поиск персонажа…" oninput="renderCharCards()">'+
    '<div id="char-cards" class="cards"></div>';
}
function setCharCat(cat){CHAR_CAT=cat;render();}
function renderCharCards(){
  const box=$("#char-cards");if(!box)return;
  const q=($("#char-search")?$("#char-search").value:"").trim().toLowerCase();
  let list=CHARS.slice().filter(c=>(c.cat||"pc")===CHAR_CAT);

  if(q)list=list.filter(c=>(c.name||"").toLowerCase().includes(q));
  list.sort((a,b)=>(a.name||"").localeCompare(b.name||"","ru"));
  box.innerHTML=list.map(charCard).join("")||'<p class="muted">Персонажей нет. Создайте первого!</p>';
}
function charCard(c){
  const img=c.images&&c.images[0]?c.images[0].data:"";
  const trait=c.traitId?recById(c.traitId):null;
  const g=c.gender==="m"?"♂":(c.gender==="f"?"♀":"");
  return '<div class="card ref-card" onclick="openCharPopup(\''+c.id+'\')">'+
    (img?'<img class="card-img" src="'+img+'" alt="">':'')+
    '<div class="card-body"><b>'+esc(c.name||"(без имени)")+(g?' <span class="gender-badge">'+g+'</span>':'')+'</b>'+
    (trait?'<div class="trait-badge">✨ '+esc(trait.name)+'</div>':'')+
       '<div class="muted small">HP '+(c.hp===""||c.hp==null?"—":c.hp)+' · КД '+(c.ac===""||c.ac==null?"—":c.ac)+'</div>'+
    cardLinksHtml("char",c.id)+
    '</div></div>';

}
function openCharPopup(id){
  const c=charById(id);if(!c)return;
  const gal=(c.images||[]).map((im,i)=>'<div class="thumb" onclick="openLightboxById(\'char\',\''+id+'\','+i+')"><img src="'+im.data+'" alt=""></div>').join("");
  const ab=ABILS.map(a=>'<div class="abil-box"><span>'+a[1]+'</span><b>'+(c.abil&&c.abil[a[0]]!=null?c.abil[a[0]]:"—")+'</b><span class="muted small">'+(c.abil&&c.abil[a[0]]!=null?fmtMod(abilMod(c.abil[a[0]])):"")+'</span></div>').join("");
  const rows=[];
  if(c.gender)rows.push(["Пол",c.gender==="m"?"♂ Мужской":"♀ Женский",null]);
  const race=c.raceId?recById(c.raceId):null;
  if(race)rows.push(["Раса",race.name,"rec",race.kind,race.id]);
  const cls=c.classId?recById(c.classId):null;
  if(cls)rows.push(["Класс",cls.name,"rec",cls.kind,cls.id]);
  const trait=c.traitId?recById(c.traitId):null;
  if(trait)rows.push(["Черта",trait.name,"rec",trait.kind,trait.id]);
  const rowsHtml=rows.map(r=>{
    const link=r[2]?'<a href="#" onclick="openLinked(\''+r[2]+'\',\''+r[3]+'\',\''+r[4]+'\');return false;">'+esc(r[1])+'</a>':esc(r[1]);
    return '<div class="popup-row"><span class="muted small">'+r[0]+'</span><span>'+link+'</span></div>';
  }).join("");
  openModal('<div class="popup-head"><div><b>🎭 '+esc(c.name||"")+'</b><div class="muted small">Персонаж</div></div><button class="icon-btn" onclick="closeModal()">✕</button></div>'+
    (gal?'<div class="thumb-row">'+gal+'</div>':'')+
    rowsHtml+
    '<h4>Характеристики</h4><div class="abil-grid">'+ab+'</div>'+
    '<div class="popup-row"><span class="muted small">HP</span><b>'+(c.hp===""||c.hp==null?"—":c.hp)+'</b> &nbsp; <span class="muted small">КД</span><b>'+(c.ac===""||c.ac==null?"—":c.ac)+'</b> &nbsp; <span class="muted small">Инициатива</span><b>'+(c.initBonus!=null?fmtMod(c.initBonus):"—")+'</b></div>'+
    (c.desc?'<p>'+esc(c.desc)+'</p>':'')+
       '<h4>Связи</h4><div id="links-list">'+(linkRowsHtml("char",id)||'<div class="muted small">Связей пока нет.</div>')+'</div>'+
    '<input id="link-note" class="search-input" placeholder="Комментарий к связи (необязательно)">'+
    '<div class="popup-row"><select id="link-target">'+buildLinkSelect("char",id)+'</select><button class="btn btn-sm" onclick="addLinkFromSelect(\'char\',\''+id+'\')">+ Связать</button></div>'+
    '<div class="popup-actions"><button class="btn" onclick="openCharForm(\''+id+'\')">✎ Редактировать</button><button class="btn btn-danger" onclick="moveCharToTrash(\''+id+'\')">🗑 В корзину</button></div>');
    window._popup={t:"char",id:id};
}
function filterSub(subSel,parentSel){
  const ps=$(parentSel),ss=$(subSel);
  if(!ps||!ss)return;
  const pv=ps.value;
  [...ss.options].forEach(o=>{
    if(!o.value)return;
    const rec=recById(o.value);
    o.hidden=!!(rec&&rec.parent&&rec.parent!==pv);
  });
  const curRec=ss.value?recById(ss.value):null;
  if(curRec&&curRec.parent&&curRec.parent!==pv)ss.value="";
}
function openCharForm(id){
  const c=id?charById(id):null;
  const opts=(kind,sel)=>'<option value="">— не выбрано —</option>'+RECS.filter(r=>r.kind===kind).map(r=>'<option value="'+r.id+'"'+(c&&c[sel]===r.id?" selected":"")+'>'+esc(r.name)+'</option>').join("");
  const ab=ABILS.map(a=>'<label class="abil-input">'+a[1]+'<input type="number" id="cf-'+a[0]+'" min="1" max="30" value="'+(c&&c.abil&&c.abil[a[0]]!=null?c.abil[a[0]]:10)+'"></label>').join("");
  const g=c?c.gender||"":"";
  openModal('<div class="popup-head"><b>'+(c?"Редактировать персонажа":"Новый персонаж")+'</b><button class="icon-btn" onclick="closeModal()">✕</button></div>'+
    '<form id="char-form" onsubmit="saveCharForm(event,'+(id?'\''+id+'\'':'null')+')">'+
    '<label>Имя<input id="cf-name" required maxlength="120" value="'+esc(c?c.name:"")+'"></label>'+
    '<div class="seg-row"><span class="muted small">Пол</span><div class="seg">'+
    '<button type="button" class="seg-btn'+(g===""?" active":"")+'" data-g="" onclick="pickGender(this)">—</button>'+
    '<button type="button" class="seg-btn'+(g==="m"?" active":"")+'" data-g="m" onclick="pickGender(this)">♂ Мужской</button>'+
    '<button type="button" class="seg-btn'+(g==="f"?" active":"")+'" data-g="f" onclick="pickGender(this)">♀ Женский</button></div></div>'+
    '<div class="form-grid">'+
    '<label>Раса<select id="cf-race" onchange="filterSub(\'#cf-subrace\',\'#cf-race\')">'+opts("races","raceId")+'</select></label>'+
    '<label>Подраса<select id="cf-subrace">'+opts("subraces","subraceId")+'</select></label>'+
    '<label>Класс<select id="cf-class" onchange="filterSub(\'#cf-subclass\',\'#cf-class\')">'+opts("classes","classId")+'</select></label>'+
    '<label>Подкласс<select id="cf-subclass">'+opts("subclasses","subclassId")+'</select></label>'+
    '<label>Черта<select id="cf-trait">'+opts("traits","traitId")+'</select></label>'+
    '<label>Инициатива (бонус)<input type="number" id="cf-init" value="'+(c&&c.initBonus!=null?c.initBonus:0)+'"></label>'+
    '<label>HP<input type="number" id="cf-hp" min="0" value="'+(c&&c.hp!=null?c.hp:"")+'"></label>'+
    '<label>КД<input type="number" id="cf-ac" min="0" max="30" value="'+(c&&c.ac!=null?c.ac:"")+'"></label>'+
    '</div>'+
    '<span class="muted small">Характеристики</span><div class="form-grid">'+ab+'</div>'+
    '<label>Описание<textarea id="cf-desc" rows="4">'+esc(c?c.desc:"")+'</textarea></label>'+
    '<label>Изображения<input type="file" id="cf-images" multiple accept="image/*" onchange="previewFormImages(this)"></label>'+
    '<div class="thumb-row" id="rf-previews"></div>'+
    '<div class="popup-row"><label>Категория</label><select id="char-cat"><option value="pc"'+(((c&&c.cat)||"pc")==="pc"?" selected":"")+'>Игровой</option><option value="npc"'+((c&&c.cat)==="npc"?" selected":"")+'>Неигровой</option></select></div>'+ 
    '<div class="popup-actions"><button type="submit" class="btn btn-primary">💾 Сохранить</button><button type="button" class="btn" onclick="closeModal()">Отмена</button></div></form>');
  window._rfImages=[];
  if(c){filterSub("#cf-subrace","#cf-race");filterSub("#cf-subclass","#cf-class");}
}
function pickGender(btn){
  btn.parentElement.querySelectorAll(".seg-btn").forEach(b=>b.classList.remove("active"));
  btn.classList.add("active");
}
function saveCharForm(ev,id){
  ev.preventDefault();
  let c=id?charById(id):null;
  const isNew=!c;
  if(isNew)c={id:uid(),images:[],abil:{}};
  c.name=$("#cf-name").value.trim();
  if(!c.name){toast("Введите имя");return;}
  const gbtn=document.querySelector(".seg-btn.active");
  c.gender=gbtn?gbtn.dataset.g:"";
  c.raceId=$("#cf-race").value||"";
  c.subraceId=$("#cf-subrace").value||"";
  c.classId=$("#cf-class").value||"";
  c.subclassId=$("#cf-subclass").value||"";
  c.traitId=$("#cf-trait").value||"";
  c.initBonus=Number($("#cf-init").value||0);
  c.hp=$("#cf-hp").value===""?"":Number($("#cf-hp").value);
  c.ac=$("#cf-ac").value===""?"":Number($("#cf-ac").value);
  c.abil={};
  ABILS.forEach(a=>{c.abil[a[0]]=Number($("#cf-"+a[0]).value||10);});
  c.desc=$("#cf-desc").value.trim();
  c.images=(c.images||[]).concat(window._rfImages||[]);
  c.cat=document.getElementById("char-cat")?document.getElementById("char-cat").value:"pc";
  if(isNew)CHARS.push(c);
  dbPut("characters",c).then(()=>{fsDebounce();closeModal();render();toast("Сохранено");});
}

/* ===== Инициатива ===== */
function viewInit(){
  const parts=INIT.participants||[];
  const rows=parts.map((p,i)=>{
    const sel=INIT.current===i?' row-current':"";
    return '<div class="card init-row'+sel+'"><div class="init-num">'+(i+1)+'</div>'+
      '<div class="init-main"><b>'+esc(p.name||"")+'</b><div class="muted small">'+(p.isChar?"🎭 персонаж":"участник")+(p.initBonus!=null?" · бонус "+fmtMod(p.initBonus):"")+'</div></div>'+
      '<div class="init-stat"><span class="muted small">Иниц</span><input type="number" value="'+(p.init!=null?p.init:0)+'" onchange="setInitVal('+i+',\'init\',this.value)"></div>'+
      '<div class="init-stat"><span class="muted small">HP</span><input type="number" value="'+(p.hp!=null?p.hp:0)+'" onchange="setInitVal('+i+',\'hp\',this.value)"></div>'+
      '<div class="init-stat"><span class="muted small">КД</span><input type="number" value="'+(p.ac!=null?p.ac:0)+'" onchange="setInitVal('+i+',\'ac\',this.value)"></div>'+
      '<button class="btn btn-sm btn-danger" onclick="removeInitRow('+i+')">✕</button></div>';
  }).join("");
  const opts=CHARS.map(c=>'<option value="char|'+c.id+'">🎭 '+esc(c.name)+'</option>').join("");
  return '<div class="view-head"><h2>⚔️ Инициатива</h2><span class="badge" id="round-badge">Раунд '+(INIT.round||1)+'</span></div>'+
    '<div class="toolbar">'+
    '<select id="init-rec"><option value="">— выбрать персонажа —</option>'+opts+'</select>'+
    '<input id="init-name" placeholder="Имя участника">'+
    '<button class="btn" onclick="addInitCustom()">+ Участник</button>'+
    '<button class="btn btn-primary" onclick="addInitChar()"'+(CHARS.length?"":" disabled")+'>+ Из персонажей</button>'+
    '<button class="btn" onclick="sortInit()">⇅ Сортировать</button>'+
    '<button class="btn btn-primary" onclick="nextTurn()">▶ Следующий ход</button>'+
    '<button class="btn btn-danger" onclick="resetInit()">⟲ Сброс</button></div>'+
    (rows||'<p class="muted">Добавьте участников: выберите персонажа из списка или впишите имя вручную.</p>');
}
function addInitChar(){
  const sel=$("#init-rec");if(!sel)return;
  const v=sel.value;if(!v){toast("Выберите персонажа");return;}
  const id=v.split("|")[1];const c=charById(id);if(!c)return;
  if(INIT.participants.some(p=>p.charId===id)){toast("Уже в бою");return;}
  const ab=c.abil||{};
  const ib=c.initBonus!=null?c.initBonus:abilMod(ab.dex);
  INIT.participants.push({charId:id,name:c.name,isChar:true,init:0,hp:c.hp==null?0:c.hp,ac:c.ac==null?0:c.ac,initBonus:ib});
  saveInit().then(render);
}
function addInitCustom(){
  const inp=$("#init-name");if(!inp)return;
  const name=inp.value.trim();
  if(!name){toast("Введите имя");return;}
  INIT.participants.push({name:name,isChar:false,init:0,hp:0,ac:0,initBonus:0});
  saveInit().then(render);
}
function setInitVal(i,field,val){
  const p=INIT.participants[i];if(!p)return;
  p[field]=Number(val)||0;
  saveInit();fsDebounce();
}
function removeInitRow(i){
  INIT.participants.splice(i,1);
  if(INIT.current!=null&&INIT.current>=INIT.participants.length)INIT.current=INIT.participants.length?0:null;
  saveInit().then(render);
}
function nextTurn(){
  const n=INIT.participants.length;
  if(!n)return;
  if(INIT.current===null)INIT.current=0;
  else{INIT.current=(INIT.current+1)%n;if(INIT.current===0)INIT.round=(INIT.round||1)+1;}
  saveInit().then(()=>{
    const b=$("#round-badge");if(b)b.textContent="Раунд "+(INIT.round||1);
    render();
  });
}
function sortInit(){
  if(!INIT.participants.length)return;
  const cur=INIT.current!==null?INIT.participants[INIT.current]:null;
  INIT.participants.sort((a,b)=>(Number(b.init)||-Infinity)-(Number(a.init)||-Infinity));
  INIT.current=cur?INIT.participants.indexOf(cur):null;
  saveInit().then(render);
}
function resetInit(){
  if(!INIT.participants.length){INIT.round=1;INIT.current=null;saveInit().then(render);return;}
  if(!confirm("Сбросить бой (участники, раунды)?"))return;
  INIT.participants=[];INIT.current=null;INIT.round=1;
  saveInit().then(render);
}
/* ===== Карта связей ===== */
const G_COLORS={races:"#89b4fa",subraces:"#74c7ec",classes:"#f38ba8",subclasses:"#eba0ac",traits:"#a6e3a1",locations:"#f9e2af",orgs:"#fab387",gods:"#cba6f7",items:"#f5c2e7",creatures:"#94e2d5",char:"#ff9e64",magic:"#b4befe",spells:"#f5e0dc"};
function graphLegend(){
  const box=$("#graph-legend");if(!box)return;
  const used={};
  RECS.forEach(r=>{used[r.kind]=1;});
  if(CHARS.length)used.char=1;
  box.innerHTML=Object.keys(used).map(k=>'<span class="legend-item"><span class="legend-dot" style="background:'+(G_COLORS[k]||"#89b4fa")+'"></span>'+esc(KIND_NAME(k))+'</span>').join("")||'<span class="muted small">Данных пока нет.</span>';
}
function viewGraph(){
  return '<div class="view-head"><h2>🕸 Карта связей</h2></div>'+
    '<div class="card"><div class="graph-legend" id="graph-legend"></div>'+
    '<div class="graph-wrap" id="graph-wrap"><canvas id="graph-canvas"></canvas><div class="graph-tip hidden" id="graph-tip"></div></div>'+
    '<p class="muted small">Наведите курсор на сферу — предпросмотр. Клик — открыть запись. Сферы можно перетаскивать.</p></div>';
}
function graphToWorld(x,y){
  const g=window._G;
  return {x:(x-g.panX)/g.zoom, y:(y-g.panY)/g.zoom};
}
function graphZoomAt(f,mx,my){
  const g=window._G;if(!g)return;
  const z=Math.min(4,Math.max(0.5,g.zoom*f));
  g.panX=mx-(mx-g.panX)*(z/g.zoom);
  g.panY=my-(my-g.panY)*(z/g.zoom);
  g.zoom=z;
}
function graphZoom(f){
  const g=window._G;if(!g)return;
  graphZoomAt(f,g.cv.clientWidth/2,g.cv.clientHeight/2);
}

function startGraph(){
  stopGraph();
  const wrap=$("#graph-wrap"),cv=$("#graph-canvas");
  if(!wrap||!cv)return;
  graphLegend();
  const nodes=[];
  RECS.forEach(r=>nodes.push({t:"rec",k:r.kind,id:r.id,name:r.name||"",x:0,y:0}));
  CHARS.forEach(c=>nodes.push({t:"char",k:"char",id:c.id,name:c.name||"",x:0,y:0}));
  if(!nodes.length){wrap.innerHTML='<p class="muted" style="padding:2rem;text-align:center">Пока нет записей и персонажей — карта пуста.</p>';return;}
  const W=cv.width=Math.max(wrap.clientWidth||800,320);
  const H=cv.height=520;
  const R=Math.min(W,H)*0.36;
  nodes.forEach((nd,i)=>{
    const a=(i/Math.max(nodes.length,1))*Math.PI*2;
    nd.x=W/2+Math.cos(a)*R+(Math.random()-0.5)*40;
    nd.y=H/2+Math.sin(a)*R+(Math.random()-0.5)*40;
  });
  const map={};
  nodes.forEach((nd,i)=>{map[nd.t+"|"+nd.id]=i;});
  const edges=[];
  LINKS.forEach(l=>{
    if(refAlive(l.a)&&refAlive(l.b)){
      const ai=map[l.a.t+"|"+l.a.id],bi=map[l.b.t+"|"+l.b.id];
      if(ai!==undefined&&bi!==undefined&&ai!==bi)edges.push({ai:ai,bi:bi,note:l.note||""});
    }
  });
  const deg={};
  edges.forEach(e=>{deg[e.ai]=(deg[e.ai]||0)+1;deg[e.bi]=(deg[e.bi]||0)+1;});
  nodes.forEach((nd,i)=>{nd.r=8+Math.min((deg[i]||0)*2.5,22);});
window._G={nodes:nodes,edges:edges,W:W,H:H,cv:cv,ctx:cv.getContext("2d"),hover:-1,hoverEdge:-1,drag:-1,moved:false,anim:null,zoom:1,panX:0,panY:0,panning:null};
  cv.onmousemove=graphMouseMove;
    cv.onmousedown=e=>{
    const g=window._G;if(!g)return;
    const hit=hitNode(e.offsetX,e.offsetY);
    if(hit<0 && g.zoom>1){
      g.panning={x:e.offsetX,y:e.offsetY};
    }else{
      g.drag=hit; g.moved=false;
    }
  };

  cv.onmouseleave=()=>{const g=window._G;if(!g)return;g.hover=-1;g.hoverEdge=-1;hideTip();};
     document.documentElement.addEventListener("mouseleave",()=>{
    const g=window._G;if(!g)return;
    g.hover=-1;g.hoverEdge=-1;hideTip();
  });
  cv.addEventListener("wheel",e=>{
    const g=window._G;if(!g)return;
    e.preventDefault();
    const r=cv.getBoundingClientRect();
    graphZoomAt(e.deltaY<0?1.15:1/1.15,e.clientX-r.left,e.clientY-r.top);
  },{passive:false});

   const tick=()=>{
    if(!window._G)return;
    const gg=window._G;
    if(gg.hover<0&&gg.hoverEdge<0)hideTip();
    physics();drawGraph();
    window._G.anim=requestAnimationFrame(tick);
  };
  tick();
}
function stopGraph(){
  if(window._G&&window._G.anim)cancelAnimationFrame(window._G.anim);
  if(window._G)window._G.anim=null;
}
function hitNode(x,y){
  const g=window._G;if(!g)return -1;
  for(let i=g.nodes.length-1;i>=0;i--){
    const nd=g.nodes[i];
    const dx=x-nd.x,dy=y-nd.y;
    if(dx*dx+dy*dy<=(nd.r+4)*(nd.r+4))return i;
  }
  return -1;
}
function graphMouseMove(e){
  const g=window._G;if(!g)return;
  if(g.panning){
    g.panX+=e.offsetX-g.panning.x;
    g.panY+=e.offsetY-g.panning.y;
    g.panning={x:e.offsetX,y:e.offsetY};
    return;
  }
  const w=graphToWorld(e.offsetX,e.offsetY);
  if(g.drag>=0){
    const nd=g.nodes[g.drag];
    nd.x=w.x;nd.y=w.y;
    g.moved=true;
    hideTip();drawGraph();
    return;
  }
  g.hover=hitNode(w.x,w.y);
  g.hoverEdge=(g.hover<0)?hitLine(w.x,w.y):-1;
  g.cv.style.cursor=(g.hover>=0||g.hoverEdge>=0)?"pointer":"default";
  if(g.hover>=0)showTip(g.hover,e.offsetX,e.offsetY);
  else if(g.hoverEdge>=0)showEdgeTip(g.hoverEdge,e.offsetX,e.offsetY);
  else hideTip();
}

function distToSeg(px,py,ax,ay,bx,by){
  const dx=bx-ax,dy=by-ay,L2=dx*dx+dy*dy;
  let t=L2?((px-ax)*dx+(py-ay)*dy)/L2:0;
  t=Math.max(0,Math.min(1,t));
  return Math.hypot(px-(ax+t*dx),py-(ay+t*dy));
}
function hitLink(x,y){
  const g=window._G;if(!g)return -1;
  for(let i=0;i<g.edges.length;i++){
    const a=g.nodes[g.edges[i].ai],b=g.nodes[g.edges[i].bi];
    if(distToSeg(x,y,a.x,a.y,b.x,b.y)<7)return i;
  }
  return -1;
}
function showEdgeTip(i,x,y){
  const g=window._G;if(!g)return;
  const tip=$("#graph-tip");if(!tip)return;
  const note=g.edges[i].note;
  if(!note){hideTip();return;}
  tip.innerHTML='<b>'+esc(note)+'</b>';
  tip.classList.remove("hidden");
  const wrap=$("#graph-wrap");
  let tx=x+16,ty=y+16;
  if(wrap&&tx+240>wrap.clientWidth)tx=x-250;
  if(wrap&&ty+180>wrap.clientHeight)ty=y-170;
  tip.style.left=Math.max(4,tx)+"px";
  tip.style.top=Math.max(4,ty)+"px";
}

window.addEventListener("mouseup",()=>{
  const g=window._G;if(!g)return;
  if(g.panning){g.panning=null;return;}
  if(g.drag<0)return;
  const d=g.drag;g.drag=-1;
  if(!g.moved){
    const nd=g.nodes[d];
    if(nd){if(nd.t==="char")openCharPopup(nd.id);else openRecordPopup(nd.k,nd.id);}
  }
});

function physics(){
  const g=window._G;if(!g)return;
  const ns=g.nodes;
  for(let i=0;i<ns.length;i++){
    for(let j=i+1;j<ns.length;j++){
      const a=ns[i],b=ns[j];
      const dx=b.x-a.x,dy=b.y-a.y;
      const d2=dx*dx+dy*dy||1;
      if(d2<40000){
        const d=Math.sqrt(d2);
        const f=(200-d)*0.02/d;
        a.x-=dx*f;a.y-=dy*f;
        b.x+=dx*f;b.y+=dy*f;
      }
    }
  }
   g.edges.forEach(e=>{
    const a=g.nodes[e.ai],b=g.nodes[e.bi];
    const dx=b.x-a.x,dy=b.y-a.y;
    const d=Math.sqrt(dx*dx+dy*dy)||1;
    const f=(d-140)*0.02/d;
    a.x+=dx*f;a.y+=dy*f;
    b.x-=dx*f;b.y-=dy*f;
  });

  ns.forEach((nd,i)=>{
    if(g.drag===i)return;
    nd.vx=(nd.vx||0)+(g.W/2-nd.x)*0.0008;
    nd.vy=(nd.vy||0)+(g.H/2-nd.y)*0.0008;
    nd.vx*=0.9;nd.vy*=0.9;
    nd.x+=nd.vx;nd.y+=nd.vy;
  });
}
function drawGraph(){
  const g=window._G;if(!g)return;
  const ctx=g.ctx;
  ctx.clearRect(0,0,g.W,g.H);
  g.ctx.setTransform(1,0,0,1,0,0);
    g.ctx.clearRect(0,0,cv.width,cv.height);
    g.ctx.setTransform(g.zoom,0,0,g.zoom,g.panX,g.panY);
=>{
    const a=g.nodes[e.ai],b=g.nodes[e.bi];
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
    if(i===g.hoverEdge){ctx.strokeStyle="#ffffff";ctx.lineWidth=2;}
    else{ctx.strokeStyle="rgba(137,180,250,0.35)";ctx.lineWidth=1.2;}
    ctx.stroke();
  });

  ctx.textAlign="center";
  g.nodes.forEach((nd,i)=>{
    ctx.beginPath();ctx.arc(nd.x,nd.y,nd.r,0,Math.PI*2);
    ctx.fillStyle=G_COLORS[nd.k]||"#89b4fa";
    ctx.fill();
    if(i===g.hover){ctx.strokeStyle="#ffffff";ctx.lineWidth=2;ctx.stroke();}
    ctx.fillStyle="#cdd6f4";
    ctx.font="11px system-ui";
    ctx.fillText(nd.name.length>14?nd.name.slice(0,13)+"…":nd.name,nd.x,nd.y+nd.r+12);
  });
}
function showTip(i,x,y){
  const g=window._G;if(!g)return;
  const nd=g.nodes[i];
  const tip=$("#graph-tip");if(!tip)return;
  let img="",type=kindLabel(nd),desc="";
  if(nd.t==="char"){const c=charById(nd.id);if(c){desc=c.desc||"";img=c.images&&c.images[0]?c.images[0].data:"";}}
  else{const r=recById(nd.id);if(r){desc=r.desc||"";img=r.images&&r.images[0]?r.images[0].data:"";}}
  tip.innerHTML=(img?'<img src="'+img+'" alt="">':'')+'<b>'+esc(nd.name)+'</b><span class="link-type">'+esc(type)+'</span>'+
    (desc?'<div class="muted small">'+esc(desc.slice(0,140))+(desc.length>140?"…":"")+'</div>':'');
  tip.classList.remove("hidden");
  const wrap=$("#graph-wrap");
  let tx=x+16,ty=y+16;
  if(wrap&&tx+240>wrap.clientWidth)tx=x-250;
  if(wrap&&ty+180>wrap.clientHeight)ty=y-170;
  tip.style.left=Math.max(4,tx)+"px";
  tip.style.top=Math.max(4,ty)+"px";
}
function hideTip(){const t=$("#graph-tip");if(t)t.classList.add("hidden");}

/* ===== Корзина ===== */
function viewTrash(){
  const rows=TRASH.slice().sort((a,b)=>b.at-a.at).map(it=>{
    const d=new Date(it.at);
    return '<div class="card trash-row"><div><b>'+esc(it.data.name||"(без названия)")+'</b><div class="muted small">'+esc(KIND_NAME(it.type))+' · удалено '+d.toLocaleDateString("ru-RU")+'</div></div>'+
      '<div class="trash-actions"><button class="btn btn-sm" onclick="restoreItem(\''+it.id+'\')">↩ Восстановить</button>'+
      '<button class="btn btn-sm btn-danger" onclick="purgeItem(\''+it.id+'\')">✕ Навсегда</button></div></div>';
  }).join("");
  return '<div class="view-head"><h2>🗑 Корзина</h2></div>'+(rows||'<p class="muted">Корзина пуста.</p>');
}
function restoreItem(tid){
  const it=TRASH.find(x=>x.id===tid);if(!it)return;
  TRASH=TRASH.filter(x=>x.id!==tid);
  if(it.type==="char"){if(!charById(it.data.id))CHARS.push(it.data);}
  else if(!recById(it.data.id))RECS.push(it.data);
  Promise.all([dbDel("trash",tid),it.type==="char"?dbPut("characters",it.data):dbPut("records",it.data)])
    .then(()=>{fsDebounce();render();toast("Восстановлено");});
}
function purgeItem(tid){
  if(!confirm("Удалить навсегда?"))return;
  const it=TRASH.find(x=>x.id===tid);if(!it)return;
  TRASH=TRASH.filter(x=>x.id!==tid);
  const t=it.type==="char"?"char":it.type;
  const affected=linksOf(t,it.data.id).map(l=>l.id);
  LINKS=LINKS.filter(l=>!affected.includes(l.id));
  Promise.all([dbDel("trash",tid)].concat(affected.map(lid=>dbDel("links",lid))))
    .then(()=>{fsDebounce();render();toast("Удалено навсегда");});
}
function moveToTrash(kind,id){
  const r=recById(id);if(!r)return;
  if(!confirm("Убрать запись в корзину?"))return;
  const item={id:uid(),type:kind,data:r,at:Date.now()};
  TRASH.push(item);
  RECS=RECS.filter(x=>x.id!==id);
  dbPut("trash",item).then(()=>dbDel("records",id)).then(()=>{closeModal();fsDebounce();render();toast("В корзине");});
}
function moveCharToTrash(id){
  const c=charById(id);if(!c)return;
  if(!confirm("Убрать персонажа в корзину?"))return;
  const item={id:uid(),type:"char",data:c,at:Date.now()};
  TRASH.push(item);
  CHARS=CHARS.filter(x=>x.id!==id);
  dbPut("trash",item).then(()=>dbDel("characters",id)).then(()=>{closeModal();fsDebounce();render();toast("В корзине");});
}
/* ===== Глобальный поиск ===== */
function openGlobalSearch(){
  $("#global-search-panel").classList.remove("hidden");
  $("#global-search-input").focus();
}
function closeGlobalSearch(){
  $("#global-search-panel").classList.add("hidden");
  $("#global-search-results").innerHTML="";
  $("#global-search-input").value="";
}
function onGlobalSearchInput(q){
  const box=$("#global-search-results");
  q=(q||"").trim().toLowerCase();
  if(!q){box.innerHTML="";return;}
  const hits=[];
  RECS.forEach(r=>{
    if((r.name||"").toLowerCase().includes(q)||(r.desc||"").toLowerCase().includes(q)||(r.tags||[]).some(t=>t.toLowerCase().includes(q)))
      hits.push({t:"rec",o:r,label:(KINDS[r.kind]?KINDS[r.kind].i:"")+" "+(r.name||"")+" — "+KIND_NAME(r.kind)});
  });
  CHARS.forEach(c=>{
    if((c.name||"").toLowerCase().includes(q)||(c.desc||"").toLowerCase().includes(q))
      hits.push({t:"char",o:c,label:"🎭 "+(c.name||"")+" — Персонаж"});
  });
  window._gsHits=hits;
  box.innerHTML=hits.slice(0,20).map((h,i)=>'<div class="gs-item" onclick="gsPick('+i+')">'+esc(h.label)+'</div>').join("")||'<div class="gs-hint muted">Ничего не найдено.</div>';
}
function gsPick(i){
  const h=(window._gsHits||[])[i];if(!h)return;
  closeGlobalSearch();
  if(h.t==="rec")openRecordPopup(h.o.kind,h.o.id);else openCharPopup(h.o.id);
}
/* ===== Настройки ===== */
const FS_SUPPORT="showDirectoryPicker" in window;
function viewSettings(){
  return '<div class="view-head"><h2>⚙ Настройки</h2></div>'+
    '<div class="card"><h3>Данные</h3><div class="popup-actions">'+
    '<button class="btn" onclick="doExport()">⬇ Экспорт JSON</button>'+
    '<label class="file-label btn">⬆ Импорт JSON<input type="file" accept=".json,application/json" onchange="doImport(this)"></label></div>'+
    '<p class="muted small" style="margin-top:.5rem">Экспорт сохраняет записи, персонажей, связи, бой и корзину в один файл.</p></div>'+
    (FS_SUPPORT?'<div class="card"><h3>📁 Папка данных</h3>'+
      '<div class="muted small" style="margin-bottom:.5rem">'+(FOLDER_HANDLE?"Автосохранение data.json включено.":"Папка не выбрана.")+'</div>'+
      '<div class="popup-actions"><button class="btn" onclick="pickFolder()">Выбрать папку</button></div></div>':"")+
    '<div class="card"><h3>Опасная зона</h3><button class="btn btn-danger" onclick="wipeAll()">🔥 Стереть все данные</button>'+
    '<p class="muted small" style="margin-top:.5rem">Удалит все данные из этого браузера безвозвратно. Сначала сделайте экспорт!</p></div>';
}
function pickFolder(){
  window.showDirectoryPicker().then(h=>{
    FOLDER_HANDLE=h;
    dbPut("settings",{id:"app",folder:h}).then(()=>{render();toast("Папка выбрана");});
  }).catch(()=>{});
}
function doExport(){
  const blob=new Blob([exportData()],{type:"application/json"});
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download="dnd-ref-"+new Date().toISOString().slice(0,10)+".json";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  toast("Экспортировано");
}
function doImport(input){
  const f=input.files[0];if(!f)return;
  const rd=new FileReader();
  rd.onload=()=>{
    let d;
    try{d=JSON.parse(rd.result);}catch(e){toast("Файл не читается");return;}
    if(!d||d.app!=="dnd-ref"){toast("Это не файл справочника");return;}
    if(!confirm("Заменить все текущие данные импортируемыми?"))return;
    const stNames=["records","characters","links","initiative","trash"];
    new Promise((res,rej)=>{
      const tx=DB.transaction(stNames,"readwrite");
      stNames.forEach(n=>tx.objectStore(n).clear());
      tx.oncomplete=res;tx.onerror=()=>rej(tx.error);
    }).then(()=>{
      RECS=d.records||[];CHARS=d.characters||[];LINKS=d.links||[];TRASH=d.trash||[];
      INIT=d.initiative||{id:"main",participants:[],current:null,round:1};
      INIT.id=INIT.id||"main";INIT.participants=INIT.participants||[];
      INIT.current=INIT.current===undefined?null:INIT.current;INIT.round=INIT.round||1;
      const puts=RECS.map(r=>dbPut("records",r))
        .concat(CHARS.map(c=>dbPut("characters",c)))
        .concat(LINKS.map(l=>dbPut("links",l)))
        .concat(TRASH.map(t=>dbPut("trash",t)))
        .concat([dbPut("initiative",INIT)]);
      return Promise.all(puts);
    }).then(()=>{fsDebounce();render();toast("Импорт завершён");});
  };
  rd.readAsText(f);
}
async function wipeAll(){
  if(!confirm("Точно стереть ВСЕ данные безвозвратно?"))return;
  if(!confirm("Последнее предупреждение: экспорт сделан?"))return;
  const names=[...DB.objectStoreNames];
  await new Promise((res,rej)=>{
    const tx=DB.transaction(names,"readwrite");
    names.forEach(n=>tx.objectStore(n).clear());
    tx.oncomplete=res;tx.onerror=()=>rej(tx.error);
  });
  FOLDER_HANDLE=null;
  await loadAll();render();toast("Данные стёрты");
}
/* ===== Модальные окна и лайтбокс ===== */
function openModal(html){$("#modal").innerHTML=html;$("#modal-overlay").classList.add("active");}
function closeModal(){$("#modal-overlay").classList.remove("active");$("#modal").innerHTML="";}
let LB_IMAGES=[],LB_IX=0;
function openLightboxById(kind,id,ix){
  const src=kind==="char"?(charById(id)||{}).images:(recById(id)||{}).images;
  if(!src||!src.length)return;
  LB_IMAGES=src.slice();LB_IX=ix||0;
  $("#lightbox").classList.remove("hidden");
  lbShow();
}
function lbShow(){
  const im=LB_IMAGES[LB_IX];if(!im)return;
  $("#lb-image").src=im.data;
  $("#lb-counter").textContent=(LB_IX+1)+" / "+LB_IMAGES.length;
}
function lbNav(d){
  if(!LB_IMAGES.length)return;
  LB_IX=(LB_IX+d+LB_IMAGES.length)%LB_IMAGES.length;
  lbShow();
}
function lbClose(){$("#lightbox").classList.add("hidden");$("#lb-image").src="";}
function lbDownload(){
  const im=LB_IMAGES[LB_IX];if(!im)return;
  const a=document.createElement("a");
  a.href=im.data;a.download=im.name||("image"+LB_IX+".png");
  a.click();
}
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){
    if(!$("#lightbox").classList.contains("hidden"))lbClose();else closeModal();
    return;
  }
  if($("#lightbox").classList.contains("hidden"))return;
  if(e.key==="ArrowLeft")lbNav(-1);
  if(e.key==="ArrowRight")lbNav(1);
});
/* ===== Запуск ===== */
function showFatal(e){
  const m=$("#main-content");
  if(m)m.innerHTML='<div class="card"><h2>Ошибка запуска</h2><p class="muted">'+esc(e&&e.message||String(e))+'</p><p class="muted small">Если база занята — закройте другие вкладки приложения и обновите страницу.</p></div>';
}
async function boot(){
  console.log("[app] запуск: открытие базы");
  try{await openDB();}catch(e){showFatal(e);return;}
  try{await migrateLegacy();}catch(e){console.warn("[app] migrate:",e);}
  console.log("[app] загрузка данных");
  try{await loadAll();}catch(e){console.error("[app] load:",e);}
  console.log("[app] рендер");
  render();
  setTimeout(()=>{
    const m=$("#main-content");
    if(m&&!m.innerHTML.trim())
      m.innerHTML='<div class="card"><h2>Что-то пошло не так</h2><p class="muted">Контент не отрисовался. Откройте консоль (F12) и пришлите строки с пометкой [app].</p></div>';
  },1500);
  if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
/* ===== Синхронизация справочников через GitHub ===== */
const GH={token:localStorage.getItem("gh_token")||"",repo:localStorage.getItem("gh_repo")||"",path:localStorage.getItem("gh_path")||"data-records.json",busy:false,timer:null,sha:null};
function ghHeaders(){return{Authorization:"Bearer "+GH.token,Accept:"application/vnd.github+json"};}
function ghB64(str){
  const bytes=new TextEncoder().encode(str);
  let bin="";bytes.forEach(b=>bin+=String.fromCharCode(b));
  return btoa(bin);
}
function ghUnb64(b){
  const bin=atob(b.replace(/\s/g,""));
  const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function ghUrl(){
  return "https://api.github.com/repos/"+GH.repo+"/contents/"+GH.path.split("/").map(encodeURIComponent).join("/");
}
async function ghDownload(){
  const r=await fetch(ghUrl(),{headers:ghHeaders()});
  if(r.status===404){GH.sha=null;return null;}
  if(!r.ok){
    let msg="GitHub ответил "+r.status;
    try{const j=await r.json();if(j.message)msg+=": "+j.message;}catch(e){}
    throw new Error(msg);
  }
  const j=await r.json();
  GH.sha=j.sha;
  return JSON.parse(ghUnb64(j.content));
}
async function ghUpload(obj){
  const body={message:"Обновление справочника",content:ghB64(JSON.stringify(obj,null,2))};
  if(GH.sha)body.sha=GH.sha;
  const r=await fetch(ghUrl(),{method:"PUT",headers:ghHeaders(),body:JSON.stringify(body)});
  if(!r.ok){
    let msg="Не удалось записать файл ("+r.status+")";
    try{const j=await r.json();if(j.message)msg+=": "+j.message;}catch(e){}
    throw new Error(msg);
  }
  const j=await r.json();
  if(j.content&&j.content.sha)GH.sha=j.content.sha;
}
async function ghPull(){
  if(!GH.token||!GH.repo||GH.busy)return;
  GH.busy=true;ghInject("Синхронизация…");
  try{
    const cloud=await ghDownload();
    if(cloud&&Array.isArray(cloud.records)){
          let added=0,upd=0;
      cloud.records.forEach(c=>{
             if(TRASH.some(t=>t.data&&t.data.id===c.id))return;
        const i=RECS.findIndex(x=>x.id===c.id);
        if(i<0){RECS.push(c);dbPut("records",c);added++;}
      });

      if(added||upd)render();
      await ghUpload({records:RECS,updated:new Date().toISOString()});
      ghInject("Синхронизировано в "+new Date().toLocaleTimeString()+" — добавлено "+added+", обновлено "+upd);
    }else{
      await ghUpload({records:RECS,updated:new Date().toISOString()});
      ghInject("Синхронизировано: справочник выгружен в репозиторий");
    }
  }catch(e){ghInject("Ошибка синхронизации: "+e.message);}
  GH.busy=false;
}
function ghSoon(){
  if(!GH.token)return;
  clearTimeout(GH.timer);
  GH.timer=setTimeout(ghPull,3000);
}
function ghInject(status){
  const m=$("#main-content");
  if(!m||VIEW!=="settings")return;
  let el=$("#gh-card");
  if(!el){el=document.createElement("div");el.className="card";el.id="gh-card";m.appendChild(el);}
  el.innerHTML='<h3>🐙 Синхронизация справочников</h3>'
    +(GH.token
      ?'<p class="muted small">Подключено. В репозиторий уходят только справочники. Персонажи, связи, инициатива и корзина остаются локальными.</p>'
      :'<p class="muted small">Справочники будут храниться в файле репозитория. Персонажи, связи, инициатива и корзина останутся локальными.</p>')
    +'<div class="popup-row"><input id="gh-token" placeholder="Токен GitHub (ghp_…)" type="password" value="'+esc(GH.token)+'"><button class="btn btn-sm" onclick="localStorage.setItem(\'gh_token\',document.getElementById(\'gh-token\').value.trim());toast(\'Токен сохранен\')">Сохранить токен</button></div>'
    +'<div class="popup-row"><input id="gh-repo" placeholder="имя-аккаунта/имя-репозитория" value="'+esc(GH.repo)+'"><button class="btn btn-sm" onclick="localStorage.setItem(\'gh_repo\',document.getElementById(\'gh-repo\').value.trim());toast(\'Репозиторий сохранен\')">Сохранить репозиторий</button></div>'
    +'<div class="popup-row"><input id="gh-path" placeholder="имя файла (по умолчанию data-records.json)" value="'+esc(GH.path)+'"><button class="btn btn-sm" onclick="localStorage.setItem(\'gh_path\',document.getElementById(\'gh-path\').value.trim()||\'data-records.json\');toast(\'Путь сохранен\')">Сохранить путь</button></div>'
    +'<div class="popup-row">'
    +(GH.token
      ?'<button class="btn" onclick="ghPull()">↻ Синхронизировать</button><button class="btn btn-danger" onclick="localStorage.removeItem(\'gh_token\');GH.token=\'\';ghInject();toast(\'Отключено\')">Отключить</button>'
      :'<p class="muted small">Вставь токен и имя репозитория, затем нажми «Сохранить токен» и «Сохранить репозиторий».</p>')
    +'</div>'
    +(status?'<p class="muted small">'+esc(status)+'</p>':'');
}
(function(){
  const _render=render;
  window.render=function(){_render();ghInject();};
  ["saveRecordForm","moveToTrash","restoreFromTrash","deleteFromTrash"].forEach(fn=>{
    if(typeof window[fn]==="function"){
      const orig=window[fn];
      window[fn]=function(){const r=orig.apply(this,arguments);ghSoon();return r;};
    }
  });
})();
setTimeout(()=>{if(GH.token)ghPull();},1500);
