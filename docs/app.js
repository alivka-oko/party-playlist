'use strict';
const $=id=>document.getElementById(id);
let token='',added=new Set(),results=[],imported=[],selected=new Set(),visible=60,searchVersion=0,importVersion=0,session=0,busy=false,currentTab='search';
const api=String(window.PARTY_API||'').replace(/\/+$/,'');
async function call(path,body){
  if(!api)throw Error('Музыкальный сервер ещё не подключён.');
  const r=await fetch(api+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  let d;try{d=await r.json()}catch{throw Error('Сервер временно недоступен.')}
  if(!r.ok){if(r.status===401&&token)logout();throw Error(r.status===404&&['/import','/add-many'].includes(path)?'Импорт пока не подключён. Попробуй позже.':d.error||'Не удалось выполнить запрос.');}
  return d;
}

const TRACK_GOAL=300;
function renderGoal(count){
  const known=Number.isInteger(count)&&count>=0;
  $('goalCount').textContent=known?String(count):'—';
  $('goalPercent').textContent=known?Math.min(100,Math.floor(count/TRACK_GOAL*100))+'%':'—';
  $('goalCard').dataset.complete=String(known&&count>=TRACK_GOAL);
  if(!known){$('goalProgress').removeAttribute('value');$('goalMessage').textContent='Загружаем общий плейлист…';return;}
  $('goalProgress').value=Math.min(count,TRACK_GOAL);
  const remaining=Math.max(0,TRACK_GOAL-count);
  $('goalMessage').textContent=remaining?'До цели: '+remaining+(remaining%100>=11&&remaining%100<=14?' треков':remaining%10===1?' трек':remaining%10>=2&&remaining%10<=4?' трека':' треков'):'Цель достигнута! Можно добавлять ещё.';
}

function status(id,msg,kind='info'){$(id).textContent=msg;$(id).dataset.kind=kind;}
function switchTab(tab){currentTab=tab;for(const t of ['search','import','party']){$('panel-'+t).hidden=t!==tab;document.querySelector('[data-tab='+t+']').setAttribute('aria-pressed',String(t===tab));}status('status','');if(tab==='party')load().catch(e=>status('status',e.message,'error'));}
function logout(){renderGoal(null);token='';session++;searchVersion++;importVersion++;added.clear();results=[];imported=[];selected.clear();busy=false;visible=60;$('results').replaceChildren();$('tracks').replaceChildren();$('importTracks').replaceChildren();$('importContent').hidden=true;$('link').value='';$('query').value='';$('filter').value='';$('playlist').hidden=true;$('login').hidden=false;$('pin').value='';status('loginStatus','');status('status','');}
function row(t,mode){
  const item=document.createElement('div');item.className='track';
  const cover=document.createElement('div');cover.className='cover';
  if(t.cover){const img=document.createElement('img');img.src=t.cover;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>{img.remove();cover.textContent='♪';};cover.append(img);}else cover.textContent='♪';
  const info=document.createElement('div');info.className='trackinfo';
  const name=document.createElement('strong');name.textContent=t.title;const artist=document.createElement('small');artist.textContent=t.artist;info.append(name,artist);item.append(cover,info);
  if(mode==='search'||(mode==='import'&&added.has(t.id))){const b=document.createElement('button');const exists=added.has(t.id);b.disabled=exists||busy;b.className=exists?'done':'';b.textContent=exists?'✓ В списке':'+ Добавить';if(!exists&&mode==='search')b.onclick=()=>addOne(t);item.append(b);}
  else if(mode==='import'){const label=document.createElement('label');label.className='checkwrap';const c=document.createElement('input');c.type='checkbox';c.checked=selected.has(t.id);c.disabled=busy;c.setAttribute('aria-label','Выбрать '+t.title+' — '+t.artist);c.onchange=()=>{if(c.checked)selected.add(t.id);else selected.delete(t.id);updateSelection();};label.append(c);item.append(label);}
  return item;
}
function filtered(){const q=$('filter').value.trim().toLocaleLowerCase('ru');return imported.filter(t=>(t.title+' '+t.artist).toLocaleLowerCase('ru').includes(q));}
function updateSelection(){for(const id of added)selected.delete(id);$('selectedCount').textContent='Выбрано: '+selected.size;$('addSelected').textContent=selected.size?'Добавить '+selected.size:'Добавить';$('addSelected').disabled=busy||!selected.size;$('selectVisible').disabled=busy;$('clearSelected').disabled=busy;}
function renderImport(){const f=filtered();$('importTracks').replaceChildren(...f.slice(0,visible).map(t=>row(t,'import')));if(!f.length){const p=document.createElement('p');p.textContent='Ничего не найдено.';$('importTracks').append(p);}$('more').hidden=f.length<=visible;updateSelection();}
function renderResults(){$('results').replaceChildren(...results.map(t=>row(t,'search')));}
function redraw(){renderResults();if(!$('importContent').hidden)renderImport();}
async function load(){const s=session,d=await call('/playlist');if(s!==session)return;added=new Set(d.tracks.map(t=>t.id));$('tracks').replaceChildren(...d.tracks.map(t=>row(t,'party')));$('summary').textContent=d.title+' · треков: '+d.tracks.length;$('count').textContent=d.tracks.length;renderGoal(d.tracks.length);if(!d.tracks.length){const p=document.createElement('p');p.textContent='Пока ни одного трека.';$('tracks').append(p);}redraw();}
async function addOne(t){if(busy)return;const s=session;busy=true;redraw();status('status','Добавляем…','loading');try{const d=await call('/add',{id:t.id,albumId:t.albumId});if(s!==session)return;added.add(t.id);status('status',d.duplicate?'Уже в плейлисте.':'В плейлисте!');try{await load()}catch{if(s===session)status('status','Трек добавлен. Обнови общий список вручную.');}}catch(e){if(s===session)status('status',e.message,'error');}finally{if(s===session){busy=false;redraw();}}}
$('loginForm').onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;status('loginStatus','Проверяем код…','loading');try{const d=await call('/login',{password:$('pin').value});token=d.token;session++;$('pin').value='';$('login').hidden=true;$('playlist').hidden=false;switchTab('search');try{await load()}catch(err){status('status',err.message,'error');}}catch(err){status('loginStatus',err.message,'error');}finally{b.disabled=false;}};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
$('searchForm').onsubmit=async e=>{e.preventDefault();const v=++searchVersion,s=session;status('status','Ищем музыку…','loading');try{const d=await call('/search?q='+encodeURIComponent($('query').value.trim()));if(v!==searchVersion||s!==session)return;results=d.tracks;renderResults();status('status',results.length?'':'Не нашли трек. Попробуй ещё раз.');}catch(err){if(v===searchVersion&&s===session)status('status',err.message,'error');}};
$('importForm').onsubmit=async e=>{e.preventDefault();if(busy)return;const v=++importVersion,s=session;const b=e.currentTarget.querySelector('button');b.disabled=true;status('status','Загружаем плейлист…','loading');$('importContent').hidden=true;imported=[];selected.clear();try{const d=await call('/import',{url:$('link').value.trim()});if(v!==importVersion||s!==session)return;imported=d.tracks;visible=60;$('filter').value='';$('importTitle').textContent=d.title;$('importCount').textContent=imported.length+' треков';$('importNote').textContent=d.total>imported.length?'Доступно для выбора: '+imported.length+' из '+d.total+'. Недоступные треки, дубли или треки за пределами лимита загрузки пропущены.':'';$('importContent').hidden=false;renderImport();status('status',imported.length?'':'Нет доступных треков.');}catch(err){if(v===importVersion&&s===session)status('status',err.message,'error');}finally{b.disabled=false;}};
$('filter').oninput=()=>{visible=60;renderImport();};$('more').onclick=()=>{visible+=60;renderImport();};
$('selectVisible').onclick=()=>{if(busy)return;for(const t of filtered().slice(0,visible))if(!added.has(t.id))selected.add(t.id);renderImport();};
$('clearSelected').onclick=()=>{if(busy)return;selected.clear();renderImport();};
$('addSelected').onclick=async()=>{if(busy||!selected.size)return;const s=session;const chosen=imported.filter(t=>selected.has(t.id)&&!added.has(t.id));let n=0,dup=0;busy=true;redraw();$('importForm').querySelector('button').disabled=true;try{for(let i=0;i<chosen.length;i+=30){status('status','Добавляем: '+(n+dup)+' из '+chosen.length+'…','loading');const d=await call('/add-many',{tracks:chosen.slice(i,i+30).map(t=>({id:t.id,albumId:t.albumId}))});if(s!==session)return;for(const id of [...d.added,...d.duplicates]){added.add(id);selected.delete(id);}n+=d.added.length;dup+=d.duplicates.length;redraw();}status('status','В плейлисте! Добавлено: '+n+(dup?' · уже были: '+dup:''));}catch(e){if(s===session)status('status','Добавлено: '+n+'. '+e.message,'error');}finally{if(s===session){busy=false;$('importForm').querySelector('button').disabled=false;redraw();try{await load()}catch{}}}};
$('goalRefresh').onclick=async()=>{const b=$('goalRefresh');b.disabled=true;try{await load();status('status','Прогресс обновлён.');}catch(e){if(token)status('status',e.message,'error');}finally{b.disabled=false;}};
$('refresh').onclick=async()=>{try{await load();status('status','Список обновлён.')}catch(e){status('status',e.message,'error');}};$('logout').onclick=logout;
