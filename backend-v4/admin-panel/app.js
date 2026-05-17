// backend-v4 admin panel — vanilla JS, no animations, real data.
const LS = {
  base: 'bv4.base', at: 'bv4.at', rt: 'bv4.rt', who: 'bv4.who', botKey: 'bv4.botKey',
};
const $ = (id) => document.getElementById(id);
const baseInput = $('apiBase');
baseInput.value = localStorage.getItem(LS.base) || baseInput.value;
$('adminBotKey').value = localStorage.getItem(LS.botKey) || '';

function setBase(v){ localStorage.setItem(LS.base, v); }
function getBase(){ return baseInput.value.replace(/\/$/,''); }
function getToken(){ return localStorage.getItem(LS.at) || ''; }
function getRefresh(){ return localStorage.getItem(LS.rt) || ''; }
function setTokens(at, rt, who){
  if (at) localStorage.setItem(LS.at, at);
  if (rt) localStorage.setItem(LS.rt, rt);
  if (who) localStorage.setItem(LS.who, JSON.stringify(who));
  renderWho();
}
function clearTokens(){ localStorage.removeItem(LS.at); localStorage.removeItem(LS.rt); localStorage.removeItem(LS.who); renderWho(); }
function renderWho(){
  const u = JSON.parse(localStorage.getItem(LS.who) || 'null');
  $('who').textContent = u ? `${u.username} (${u.role||'user'})` : 'guest';
}
renderWho();

async function api(method, path, body, opts={}){
  const headers = { 'Accept': 'application/json' };
  const at = getToken();
  if (at) headers['Authorization'] = 'Bearer ' + at;
  const botKey = $('adminBotKey').value || localStorage.getItem(LS.botKey);
  if (botKey && (path.startsWith('/api/admin/bots/') || path.startsWith('/api/bot/') || path.startsWith('/api/admin/notify-mods'))) {
    headers['X-Admin-Bot-Key'] = botKey;
  }
  let payload;
  if (body !== undefined && body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(getBase() + path, { method, headers, body: payload });
  } catch (e) {
    return { ok:false, status:0, error:String(e) };
  }
  const ct = res.headers.get('content-type') || '';
  let data = ct.includes('application/json') ? await res.json().catch(()=>null) : await res.text();
  // auto-refresh on 401
  if (res.status === 401 && !opts._retry && getRefresh()) {
    const r = await fetch(getBase()+'/api/auth/refresh', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({refreshToken:getRefresh()})});
    if (r.ok) {
      const j = await r.json();
      setTokens(j.accessToken, j.refreshToken, j.user);
      return api(method, path, body, {_retry:true});
    }
  }
  return { ok: res.ok, status: res.status, data };
}

function pretty(v){ try{ return typeof v==='string'? v : JSON.stringify(v,null,2);}catch{return String(v);} }

// ---------- header ----------
$('saveBase').onclick = () => { setBase(baseInput.value); ping(); };
$('saveBotKey').onclick = () => { localStorage.setItem(LS.botKey, $('adminBotKey').value); alert('saved'); };
$('logoutBtn').onclick = async () => { try{ await api('POST','/api/auth/logout',{refreshToken:getRefresh()});}catch{} clearTokens(); };
$('pingBtn').onclick = ping;
async function ping(){
  const h = await api('GET','/api/health');
  const c = await api('GET','/api/crisis/status');
  const ok = h.ok;
  $('health').textContent = ok ? 'API ok' : 'API offline';
  $('health').className = 'pill ' + (ok?'ok':'bad');
  $('crisis').textContent = 'crisis: ' + (c.data && c.data.enabled ? 'ON' : 'off');
  $('crisis').className = 'pill ' + (c.data && c.data.enabled ? 'bad' : 'ok');
}
ping();
setInterval(ping, 15000);

// ---------- tabs ----------
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs button').forEach(x=>x.classList.remove('active'));
  document.querySelectorAll('section.tab').forEach(x=>x.classList.remove('active'));
  b.classList.add('active');
  $('tab-'+b.dataset.tab).classList.add('active');
});

// ---------- generic data-call buttons ----------
document.querySelectorAll('button[data-call]').forEach(btn => {
  btn.onclick = async () => {
    const [m, p] = btn.dataset.call.split(' ');
    const target = btn.parentElement.querySelector('pre');
    target.textContent = 'loading...';
    const r = await api(m, p);
    target.textContent = `[${r.status}]\n` + pretty(r.data);
  };
});

// ---------- login ----------
$('loginBtn').onclick = async () => {
  const r = await api('POST','/api/auth/login',{ username:$('loginUser').value, password:$('loginPass').value });
  if (r.ok) { setTokens(r.data.accessToken, r.data.refreshToken, r.data.user); alert('logged in'); }
  else alert('login failed: '+pretty(r.data));
};
$('signupBtn').onclick = async () => {
  const r = await api('POST','/api/auth/signup',{ username:$('loginUser').value, password:$('loginPass').value });
  if (r.ok) { setTokens(r.data.accessToken, r.data.refreshToken, r.data.user); alert('signed up'); }
  else alert('signup failed: '+pretty(r.data));
};
$('setTokenBtn').onclick = () => { localStorage.setItem(LS.at, $('manualToken').value); renderWho(); alert('token set'); };

// ---------- moderation ----------
async function loadQueue(){
  const r = await api('GET','/api/moderation/queue');
  const tb = document.querySelector('#modQueue tbody'); tb.innerHTML='';
  if (!r.ok) { tb.innerHTML = `<tr><td colspan="8">[${r.status}] ${pretty(r.data)}</td></tr>`; return; }
  const list = Array.isArray(r.data) ? r.data : (r.data.queue || r.data.items || []);
  for (const it of list) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${it.id||''}</td><td>${it.kind||''}</td><td>${it.targetId||it.target||''}</td><td>${it.byName||it.by||''}</td><td>${it.category||''}</td><td>${it.state||''}</td><td>${it.createdAt||it.at||''}</td>
      <td><button data-id="${it.id}" class="resolveBtn">resolve</button> <button data-id="${it.id}" class="triageBtn secondary">triage</button></td>`;
    tb.appendChild(tr);
  }
  tb.querySelectorAll('.resolveBtn').forEach(b => b.onclick = async () => {
    const note = prompt('resolution note?', 'ok');
    const r2 = await api('POST',`/api/moderation/${b.dataset.id}/resolve`,{note});
    alert(r2.status+' '+pretty(r2.data)); loadQueue();
  });
  tb.querySelectorAll('.triageBtn').forEach(b => b.onclick = async () => {
    const r2 = await api('POST','/api/moderation/queue/triage',{id:b.dataset.id});
    alert(r2.status+' '+pretty(r2.data)); loadQueue();
  });
}
$('modQueueRefresh').onclick = loadQueue;
$('repSend').onclick = async () => {
  const r = await api('POST','/api/moderation/report', {
    kind:$('repKind').value, targetId:$('repTarget').value, category:$('repCat').value, reason:$('repReason').value
  });
  alert(r.status+' '+pretty(r.data));
};

// ---------- admin actions ----------
$('aaRun').onclick = async () => {
  const body = { action:$('aaAction').value, target:$('aaTarget').value, reason:$('aaReason').value };
  const min = parseInt($('aaMinutes').value,10); if (!isNaN(min)) body.minutes = min;
  const r = await api('POST','/api/admin/do', body);
  $('aaOut').textContent = `[${r.status}]\n` + pretty(r.data);
};
$('bcSend').onclick = async () => {
  const r = await api('POST','/api/admin/broadcast',{message:$('bcMsg').value});
  $('bcOut').textContent = `[${r.status}] `+pretty(r.data);
};
$('nmSend').onclick = async () => {
  const r = await api('POST','/api/admin/notify-mods',{message:$('nmMsg').value});
  $('nmOut').textContent = `[${r.status}] `+pretty(r.data);
};

// ---------- crisis ----------
async function refreshCrisis(){
  const r = await api('GET','/api/crisis/status');
  $('crisisState').textContent = pretty(r.data);
}
$('crisisOn').onclick = async () => {
  const ttl = parseInt($('crisisTtl').value,10);
  const body = { reason:$('crisisReason').value };
  if (!isNaN(ttl)) body.ttlMinutes = ttl;
  const uk = $('crisisUnlock').value; if (uk) body.unlockKey = uk;
  const r = await api('POST','/api/crisis/enable', body);
  alert(r.status+' '+pretty(r.data)); refreshCrisis(); ping();
};
$('crisisOff').onclick = async () => {
  const r = await api('POST','/api/crisis/disable',{ unlockKey:$('crisisUnlock').value });
  alert(r.status+' '+pretty(r.data)); refreshCrisis(); ping();
};
$('ebSend').onclick = async () => {
  const r = await api('POST','/api/crisis/broadcast',{message:$('ebMsg').value});
  alert(r.status+' '+pretty(r.data));
};

// ---------- users ----------
$('uSearch').onclick = async () => {
  const r = await api('GET','/api/users/search?q='+encodeURIComponent($('uQ').value));
  $('uResults').textContent = pretty(r.data);
};
$('uLoad').onclick = async () => {
  const r = await api('GET','/api/users/'+encodeURIComponent($('uName').value));
  $('uProfile').textContent = pretty(r.data);
};
$('gmGrant').onclick = async () => { const r = await api('POST',`/api/admin/users/${$('gmUser').value}/grant-mod`,{}); $('gmOut').textContent = pretty(r.data); };
$('gmRevoke').onclick = async () => { const r = await api('POST',`/api/admin/users/${$('gmUser').value}/revoke-mod`,{}); $('gmOut').textContent = pretty(r.data); };

// ---------- bots ----------
$('botsRefresh').onclick = async () => { const r = await api('GET','/api/bots'); $('botsList').textContent = pretty(r.data); };
$('botCreate').onclick = async () => {
  const scopes = $('botScopes').value.split(',').map(s=>s.trim()).filter(Boolean);
  const r = await api('POST','/api/bots',{name:$('botName').value, scopes});
  $('botCreateOut').textContent = pretty(r.data);
};
$('sysBotCreate').onclick = async () => {
  const scopes = $('sysBotScopes').value.split(',').map(s=>s.trim()).filter(Boolean);
  const r = await api('POST','/api/admin/bots/create',{name:$('sysBotName').value, scopes});
  $('sysBotOut').textContent = pretty(r.data);
};

// ---------- xp ----------
$('xpLoad').onclick = async () => { const r = await api('GET','/api/xp/'+encodeURIComponent($('xpId').value)); $('xpOther').textContent = pretty(r.data); };
$('awGo').onclick = async () => {
  const r = await api('POST','/api/xp/award',{userId:$('awUser').value, amount:parseInt($('awAmt').value,10)||0, reason:$('awReason').value});
  $('awOut').textContent = pretty(r.data);
};

// ---------- live events ----------
let sock = null;
const KNOWN_EVENTS = [
  'post.created','post.updated','post.deleted',
  'comment.created','comment.updated','comment.deleted','comment.liked',
  'message.created','message.updated','message.deleted','message.pinned',
  'dm.created',
  'follow.created','follow.requested','user.blocked','user.muted',
  'community.created','server.created','channel.created','invite.created','invite.accepted',
  'report.created','report.resolved','appeal.created','appeal.resolved',
  'admin.action','xp.gained','xp.levelup','achievement.unlocked',
  'crisis.enabled','crisis.disabled','emergency.broadcast','system.broadcast','system.notification'
];
function logEv(cls, msg){
  const el = $('evLog');
  const line = document.createElement('div');
  line.className = cls;
  line.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  el.appendChild(line); el.scrollTop = el.scrollHeight;
}
$('sockConnect').onclick = () => {
  if (sock) try{sock.disconnect();}catch{}
  sock = io(getBase(), { auth:{ token: getToken() }, transports:['websocket','polling'] });
  sock.on('connect', () => { logEv('ok', 'connected '+sock.id); $('socket').textContent='socket: on'; $('socket').className='pill ok'; });
  sock.on('disconnect', (r) => { logEv('err','disconnected '+r); $('socket').textContent='socket: off'; $('socket').className='pill bad'; });
  sock.on('connect_error', (e) => logEv('err','error '+e.message));
  for (const ev of KNOWN_EVENTS) sock.on(ev, (p) => logEv('ev', ev+' '+pretty(p)));
};
$('sockDisconnect').onclick = () => { if (sock){ sock.disconnect(); sock=null; } };
$('sockJoin').onclick = () => { if (sock) sock.emit('joinChannel', $('sockChannel').value); };
$('sockClear').onclick = () => $('evLog').innerHTML='';

// ---------- tester ----------
$('tRun').onclick = async () => {
  let body = $('tBody').value.trim();
  let parsed = undefined;
  if (body) { try { parsed = JSON.parse(body); } catch (e) { return alert('invalid JSON body: '+e.message); } }
  const r = await api($('tMethod').value, $('tPath').value, parsed);
  $('tOut').textContent = `[${r.status}]\n` + pretty(r.data);
};

// ---------- system tests ----------
const T = { tot:0, pass:0, fail:0 };
function tlog(cls, m){
  const el = $('testLog'); const d = document.createElement('div'); d.className=cls; d.textContent = m; el.appendChild(d); el.scrollTop=el.scrollHeight;
}
function tBump(ok){ T.tot++; if (ok) T.pass++; else T.fail++; $('tTot').textContent=T.tot; $('tPass').textContent=T.pass; $('tFail').textContent=T.fail; }
async function step(name, fn){
  try{ const ok = await fn(); tlog(ok?'ok':'err', (ok?'PASS ':'FAIL ')+name); tBump(ok); return ok; }
  catch(e){ tlog('err','FAIL '+name+' — '+e.message); tBump(false); return false; }
}
async function runHealth(){
  await step('GET /api/health 200', async () => { const r = await api('GET','/api/health'); return r.ok && r.data && r.data.ok!==false; });
  await step('GET /api/version returns version', async () => { const r = await api('GET','/api/version'); return r.ok && r.data && (r.data.version||r.data.name); });
  await step('GET /api/crisis/status reports enabled flag', async () => { const r = await api('GET','/api/crisis/status'); return r.ok && 'enabled' in (r.data||{}); });
}
async function runAuth(){
  const u = 'panel_' + Math.random().toString(36).slice(2,8);
  const p = 'Aa1!'+Math.random().toString(36).slice(2,10);
  let at, rt;
  await step('signup '+u, async () => { const r = await api('POST','/api/auth/signup',{username:u,password:p}); if(r.ok){at=r.data.accessToken; rt=r.data.refreshToken;} return r.ok; });
  await step('me with new token', async () => { localStorage.setItem(LS.at, at); const r = await api('GET','/api/auth/me'); return r.ok && r.data && (r.data.username===u||(r.data.user&&r.data.user.username===u)); });
  await step('refresh rotates token', async () => { const r = await api('POST','/api/auth/refresh',{refreshToken:rt}); if(r.ok){ localStorage.setItem(LS.at,r.data.accessToken); localStorage.setItem(LS.rt,r.data.refreshToken);} return r.ok; });
  await step('logout', async () => { const r = await api('POST','/api/auth/logout',{refreshToken:getRefresh()}); return r.ok; });
}
async function runCrisis(){
  await step('crisis enable requires admin (expect 401/403)', async () => { const r = await api('POST','/api/crisis/enable',{reason:'panel-test'}); return r.status===401||r.status===403; });
  await step('admin action requires auth (expect 401/403)', async () => { const r = await api('POST','/api/admin/do',{action:'warn',target:'nobody'}); return r.status===401||r.status===403; });
}
$('testHealth').onclick = runHealth;
$('testAuth').onclick = runAuth;
$('testCrisis').onclick = runCrisis;
$('testRunAll').onclick = async () => { T.tot=T.pass=T.fail=0; $('tTot').textContent=0; $('tPass').textContent=0; $('tFail').textContent=0; await runHealth(); await runAuth(); await runCrisis(); tlog('ev','— done —'); };
$('testClear').onclick = () => { $('testLog').innerHTML=''; T.tot=T.pass=T.fail=0; $('tTot').textContent=0; $('tPass').textContent=0; $('tFail').textContent=0; };

// ---------- endpoints ----------
$('loadEndpoints').onclick = async () => {
  try { const r = await fetch('ENDPOINTS.txt'); $('endpointsOut').textContent = await r.text(); }
  catch (e) { $('endpointsOut').textContent = 'put ENDPOINTS.txt next to index.html, or paste below'; }
};
