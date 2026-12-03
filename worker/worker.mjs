const encoder=new TextEncoder();
const err=(status,message)=>Object.assign(new Error(message),{status});
const digits=x=>typeof x==='string'&&/^\d{1,20}$/.test(x);
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
async function sign(text,secret){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));}
async function same(a,b){const x=await crypto.subtle.digest('SHA-256',encoder.encode(a)),y=await crypto.subtle.digest('SHA-256',encoder.encode(b));const p=new Uint8Array(x),q=new Uint8Array(y);let n=0;for(let i=0;i<p.length;i++)n|=p[i]^q[i];return n===0;}
async function authorized(req,env){const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');const [exp,nonce,sig,extra]=token.split('.');return !extra&&/^\d{10,13}$/.test(exp||'')&&Number(exp)>Date.now()&&/^[a-f0-9]{32}$/.test(nonce||'')&&/^[a-f0-9]{64}$/.test(sig||'')&&await same(sig,await sign(exp+'.'+nonce,env.SESSION_SECRET));}
async function ym(env,path,body){const r=await fetch('https://api.music.yandex.net'+path,{method:body?'POST':'GET',headers:{Authorization:'OAuth '+env.YM_TOKEN,'X-Yandex-Music-Client':'YandexMusicAndroid/24023621',...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(body?{body:new URLSearchParams(body)}:{})});let d;try{d=await r.json()}catch{throw err(502,'Яндекс Музыка временно недоступна.');}if(!r.ok||d.error||d.result==null)throw err(r.status===409?409:502,'Яндекс Музыка не приняла запрос. Попробуй обновить список.');return d.result;}
function track(t){const uri=String(t.coverUri||t.albums?.[0]?.coverUri||'').replace(/^https?:\/\//,'').replace('%%','200x200');const cover=/^(?:[\w-]+\.)*(?:yandex\.net|yandex\.ru|yandex\.st)\//i.test(uri)?'https://'+uri:'';return {id:String(t.id??''),albumId:String(t.albums?.[0]?.id??t.albumId??''),title:String(t.title||'Без названия'),artist:(t.artists||[]).map(a=>a.name).join(', ')||'Неизвестный исполнитель',cover};}
const listPath=env=>'/users/'+env.YM_UID+'/playlists/'+env.YM_PLAYLIST_KIND;
const entries=p=>Array.isArray(p.tracks)?p.tracks:[];
const entryId=t=>String(t.id??t.track?.id??'');
async function body(req){if(!(req.headers.get('Content-Type')||'').startsWith('application/json'))throw err(415,'Неверный формат.');const raw=await req.text();if(raw.length>4096)throw err(413,'Запрос слишком большой.');try{return JSON.parse(raw)}catch{throw err(400,'Некорректный запрос.')}}

function publicPath(raw){
  let u;try{u=new URL(raw)}catch{throw err(400,'Вставь полную ссылку из Яндекс Музыки.');}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!['music.yandex.ru','music.yandex.com','music.yandex.kz','music.yandex.by'].includes(u.hostname))throw err(400,'Нужна ссылка на плейлист Яндекс Музыки.');
  const uuid=u.pathname.match(/^\/playlists\/((?:(?:lk|ch)\.)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i);
  if(uuid)return '/playlist/'+uuid[1];
  const old=u.pathname.match(/^\/users\/([a-z0-9_.-]{1,100})\/playlists\/(\d{1,20})\/?$/i);
  if(old)return '/users/'+encodeURIComponent(old[1])+'/playlists/'+old[2];
  throw err(400,'Скопируй ссылку через «Поделиться» в самом плейлисте.');
}
async function publicPlaylist(env,path){
  let p;
  try{
    const r=await fetch('https://api.music.yandex.net'+path,{redirect:'error',headers:{'X-Yandex-Music-Client':'YandexMusicAndroid/24023621'}});
    if(r.ok)p=(await r.json()).result;
  }catch{}
  if(!p){
    try{p=await ym(env,path)}catch{throw err(422,'Не удалось открыть плейлист. Проверь ссылку и публичный доступ.');}
    if(p?.visibility!=='public')throw err(403,'Плейлист закрыт. Открой доступ по ссылке в Яндекс Музыке.');
  }
  if(p.visibility==='private'||p.visibility==='hidden')throw err(403,'Плейлист закрыт. Открой доступ по ссылке в Яндекс Музыке.');
  if(!Array.isArray(p.tracks))throw err(422,'Не удалось получить треки. Проверь доступ к плейлисту.');
  const seen=new Set(),tracks=[];
  for(const entry of p.tracks.slice(0,2000)){
    const t=entry.track||entry;
    const item={...track(t),id:String(t.id??entry.id??''),albumId:String(entry.albumId??t.albums?.[0]?.id??t.albumId??'')};
    if(t.available===false||!t.title||!digits(item.id)||!digits(item.albumId)||seen.has(item.id))continue;
    seen.add(item.id);tracks.push(item);
  }
  return {title:String(p.title||'Мой плейлист'),tracks,total:Number(p.trackCount)||p.tracks.length,scanned:Math.min(2000,p.tracks.length)};
}
async function addBatch(env,input){
  if(!Array.isArray(input)||!input.length||input.length>30||input.some(t=>!digits(t?.id)||!digits(t?.albumId)))throw err(400,'Выбери от 1 до 30 корректных треков.');
  const unique=[...new Map(input.map(t=>[t.id,{id:t.id,albumId:t.albumId}])).values()];
  for(let i=0;i<3;i++){
    const p=await ym(env,listPath(env));
    if(!Array.isArray(p.tracks)||!Number.isInteger(p.revision))throw err(502,'Не удалось прочитать общий плейлист.');
    const present=new Set(entries(p).map(entryId));
    const duplicates=unique.filter(t=>present.has(t.id)).map(t=>t.id);
    const fresh=unique.filter(t=>!present.has(t.id));
    if(entries(p).length+fresh.length>500)throw err(409,'В общем плейлисте не хватает места (лимит сайта: 500 треков).');
    if(!fresh.length)return {added:[],duplicates};
    try{
      await ym(env,listPath(env)+'/change',{kind:env.YM_PLAYLIST_KIND,revision:String(p.revision),diff:JSON.stringify([{op:'insert',at:0,tracks:fresh}])});
      return {added:fresh.map(t=>t.id),duplicates};
    }catch(e){if(e.status!==409||i===2)throw e;}
  }
}

export default {async fetch(req,env){const origin=req.headers.get('Origin');const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':env.ALLOWED_ORIGIN||'','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS'};const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});try{
if(origin&&origin!==env.ALLOWED_ORIGIN)return reply({error:'Доступ запрещён.'},403);
if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
if(!env.PARTY_PASSWORD||!env.SESSION_SECRET||env.SESSION_SECRET.length<32||!env.YM_TOKEN||!digits(env.YM_UID)||!digits(env.YM_PLAYLIST_KIND)||!env.ALLOWED_ORIGIN||!env.LOGIN_LIMIT||!env.API_LIMIT)throw err(503,'Сервер ещё не настроен.');
const u=new URL(req.url),ip=req.headers.get('CF-Connecting-IP')||'unknown';
if(u.pathname==='/login'&&req.method==='POST'){const limited=await env.LOGIN_LIMIT.limit({key:ip});if(!limited.success)throw err(429,'Слишком много попыток. Попробуй через минуту.');const b=await body(req);if(typeof b?.password!=='string'||!await same(b.password,env.PARTY_PASSWORD))throw err(401,'Неверный код доступа.');const data=(Date.now()+12*3600*1000)+'.'+hex(crypto.getRandomValues(new Uint8Array(16)));return reply({token:data+'.'+await sign(data,env.SESSION_SECRET)});}
if(!await authorized(req,env))throw err(401,'Войди заново.');if(!(await env.API_LIMIT.limit({key:ip})).success)throw err(429,'Слишком много запросов. Попробуй через минуту.');
if(u.pathname==='/search'&&req.method==='GET'){const q=(u.searchParams.get('q')||'').trim();if(!q||q.length>120)throw err(400,'Введи название песни.');const d=await ym(env,'/search?'+new URLSearchParams({text:q,type:'track',page:'0',nocorrect:'false'}));return reply({tracks:(d.tracks?.results||[]).filter(t=>t.available!==false).map(track).filter(t=>digits(t.id)&&digits(t.albumId)).slice(0,30)});}
if(u.pathname==='/playlist'&&req.method==='GET'){const p=await ym(env,listPath(env));return reply({title:p.title||'Party playlist',tracks:entries(p).map(t=>({...track(t.track||t),id:entryId(t)}))});}
if(u.pathname==='/import'&&req.method==='POST'){const b=await body(req);if(typeof b?.url!=='string'||b.url.length>1500)throw err(400,'Некорректная ссылка.');return reply(await publicPlaylist(env,publicPath(b.url)));}
if(u.pathname==='/add-many'&&req.method==='POST'){const b=await body(req);return reply(await addBatch(env,b?.tracks));}
if(u.pathname==='/add'&&req.method==='POST'){const b=await body(req);if(!digits(b?.id)||!digits(b?.albumId))throw err(400,'Некорректный трек.');for(let i=0;i<3;i++){const p=await ym(env,listPath(env));if(!Array.isArray(p.tracks)||!Number.isInteger(p.revision))throw err(502,'Не удалось прочитать плейлист.');if(entries(p).some(t=>entryId(t)===b.id))return reply({ok:true,duplicate:true});if(entries(p).length>=500)throw err(409,'Плейлист заполнен.');try{await ym(env,listPath(env)+'/change',{kind:env.YM_PLAYLIST_KIND,revision:String(p.revision),diff:JSON.stringify([{op:'insert',at:0,tracks:[{id:b.id,albumId:b.albumId}]}])});return reply({ok:true,duplicate:false});}catch(e){if(e.status!==409||i===2)throw e;}}}
return reply({error:'Неизвестная операция.'},404);
}catch(e){return reply({error:e.status?e.message:'Сервер временно недоступен.'},e.status||500);}}};
