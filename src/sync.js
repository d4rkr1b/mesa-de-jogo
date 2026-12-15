import { createClient } from '@supabase/supabase-js';
import { get, set, del } from 'idb-keyval';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { db, UI, app, changes, refreshP, saveAll, migrate, mode, switchMode } from './state.js';
import { toast } from './util.js';

/*
 * Sincronização por documentos: 'roster' e um 'game:<id>' por jogo.
 * (O documento 'training' das versões antigas fica na nuvem tal como está: já não é lido nem enviado.)
 * Guarda a impressão digital (hash) do último estado sincronizado de cada documento.
 * Diferente localmente = alteração local por enviar; diferente no servidor = alteração remota por aplicar.
 * Se os dois mudaram, ganha a alteração mais recente (hora local da gravação vs hora do servidor).
 * No primeiro acerto de um dispositivo, fica a versão com mais conteúdo.
 *
 * Conta de consulta (ligada a uma conta admin na tabela 'viewers'): só recebe os jogos e o plantel público
 * ('roster:public', sem notas, estado físico nem data de nascimento) e nunca envia nada.
 * As regras do Supabase (supabase/consulta.sql) garantem o mesmo do lado do servidor.
 */

export const configured = !!(SUPABASE_URL && SUPABASE_KEY);
const client = configured ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

const SKEY = 'sync';
// estado da sincronização, de uma conta só (uid): outra conta neste dispositivo começa do zero
const freshS = uid => ({ hashes: {}, lastPull: null, lastOk: null, uid: uid || null });
let S = freshS();
let session = null, running = false, again = false, timer = null;
// papel da sessão atual: { uid, viewer, owner }, perguntado ao servidor
let role = null;
export const status = { state: configured ? 'signedout' : 'off', message: '', email: null, lastOk: null, viewer: false };
const statusListeners = [];
export const onStatus = fn => statusListeners.push(fn);
function setStatus(state, message = '') {
  Object.assign(status, { state, message, email: session ? session.user.email : null, lastOk: S.lastOk, viewer: mode.viewer });
  statusListeners.forEach(fn => fn(status));
}

/* JSON com chaves ordenadas: o Postgres reordena as chaves do jsonb */
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
function hash(v) {
  const s = stable(v); let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36) + ':' + s.length;
}

// o que a conta de consulta pode ver de cada atleta (ficam de fora as notas, o estado físico e a data de nascimento)
const PUBLIC_FIELDS = ['id', 'num', 'name', 'pos', 'teams', 'active', 'hand', 'height', 'selecao'];
export const publicRoster = roster => roster.map(p => Object.fromEntries(PUBLIC_FIELDS.filter(k => p[k] !== undefined && p[k] !== null && p[k] !== '').map(k => [k, p[k]])));

function localDocs() {
  const docs = { roster: db.roster, 'roster:public': publicRoster(db.roster) };
  db.games.forEach(g => { docs['game:' + g.id] = g; });
  return docs;
}
const coarse = key => key.startsWith('game:') ? 'games' : key;

function apply(row) {
  if (row.key === 'roster') db.roster = row.data;
  else if (row.key === 'roster:public') { if (mode.viewer && !row.deleted) db.roster = row.data; }
  else if (row.key.startsWith('game:')) {
    const id = row.key.slice(5), i = db.games.findIndex(g => g.id === id);
    if (row.deleted) { if (i >= 0) db.games.splice(i, 1); }
    else if (i >= 0) db.games[i] = row.data; else db.games.push(row.data);
  }
}

export async function syncNow() {
  if (!client || !session) return;
  if (running) { again = true; return; }
  if (!navigator.onLine) { setStatus('offline'); return; }
  running = true; setStatus('syncing');
  try {
    const uidv = session.user.id;
    if (S.uid && S.uid !== uidv) S = freshS(uidv); else S.uid = uidv;
    // a conta de consulta volta a perguntar em cada sincronização: a conta admin pode tê-la desligado
    if (!role || role.uid !== uidv || mode.viewer) { if (!await adoptRole(await askRole())) return; }
    if (mode.viewer) { await pullViewer(); return; }
    // 1. receber
    let q = client.from('docs').select('key,data,deleted,updated_at');
    if (S.lastPull) q = q.gt('updated_at', S.lastPull);
    const { data: rows, error } = await q;
    if (error) throw error;
    const firstSync = !S.lastPull;
    let changed = false, maxAt = S.lastPull;

    if (db.meta.sample && rows.some(r => !r.deleted)) {
      // dados de exemplo neste dispositivo e dados reais na nuvem: ficam os da nuvem
      db.roster = []; db.games = [];
      Object.assign(db.meta, { sample: false, started: true, currentGameId: null });
      S.hashes = {}; changed = true;
    }
    const local = localDocs();
    for (const r of rows) {
      if (!maxAt || r.updated_at > maxAt) maxAt = r.updated_at;
      const remoteH = r.deleted ? 'deleted' : hash(r.data);
      const cur = local[r.key], curH = cur === undefined ? undefined : hash(cur), synced = S.hashes[r.key];
      if (curH === remoteH || (cur === undefined && remoteH === 'deleted')) { S.hashes[r.key] = remoteH; continue; }
      if (firstSync) {
        // primeiro acerto deste dispositivo: fica a versão com mais conteúdo (um plantel vazio nunca apaga um cheio)
        if (cur !== undefined && !r.deleted && stable(cur).length > stable(r.data).length) continue;
      } else {
        const localChanged = cur === undefined ? (synced && synced !== 'deleted') : curH !== synced;
        const remoteChanged = remoteH !== synced;
        if (localChanged && !remoteChanged) continue;
        if (localChanged && (changes.at[coarse(r.key)] || 0) > Date.parse(r.updated_at)) continue;
      }
      apply(r); S.hashes[r.key] = remoteH; changed = true;
    }
    S.lastPull = maxAt;
    if (changed) {
      migrate();   // um dispositivo com a versão antiga pode ainda enviar jogos com o escalão antigo
      refreshP();
      if (!db.meta.started && (db.roster.length || db.games.length)) db.meta.started = true;
      if (db.meta.currentGameId && !db.games.some(g => g.id === db.meta.currentGameId)) db.meta.currentGameId = null;
      saveAll();
    }

    // 2. enviar (nunca os dados de exemplo)
    if (!db.meta.sample && db.meta.started) {
      const now = localDocs(), ups = [];
      for (const [key, data] of Object.entries(now)) { const h = hash(data); if (S.hashes[key] !== h) ups.push({ key, data, deleted: false, h }); }
      for (const key of Object.keys(S.hashes)) if (key.startsWith('game:') && !now[key] && S.hashes[key] !== 'deleted') ups.push({ key, data: {}, deleted: true, h: 'deleted' });
      if (ups.length) {
        const uidv = session.user.id;
        const { error: upErr } = await client.from('docs').upsert(ups.map(u => ({ user_id: uidv, key: u.key, data: u.data, deleted: u.deleted })), { onConflict: 'user_id,key' });
        if (upErr) throw upErr;
        ups.forEach(u => { S.hashes[u.key] = u.h; });
      }
    }

    S.lastOk = new Date().toISOString();
    await set(SKEY, S);
    setStatus('ok');
    if (changed) {
      const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
      if (!typing) app.render();
    }
  } catch (err) {
    console.error('Sincronização', err);
    setStatus(navigator.onLine ? 'error' : 'offline', err && err.message ? err.message : String(err));
  } finally {
    running = false;
    if (again) { again = false; schedule(1000); }
  }
}

// códigos do Supabase para tabela / função que não existe (ainda não se correu o supabase/consulta.sql)
const MISSING_TABLE = ['PGRST205', '42P01'], MISSING_FN = ['PGRST202', '42883'];

/* A sessão é de uma conta de consulta? (Sem a tabela 'viewers', ainda não há contas de consulta.) */
async function askRole() {
  const uidv = session.user.id;
  const { data, error } = await client.from('viewers').select('owner_id').eq('viewer_id', uidv).maybeSingle();
  if (error && !MISSING_TABLE.includes(error.code)) throw error;
  return { uid: uidv, viewer: !!(data && data.owner_id), owner: data ? data.owner_id : null };
}

/* Devolve false se a sessão terminou e não há nada a sincronizar. */
async function adoptRole(r) {
  if (mode.viewer && !r.viewer) {
    // era a conta de consulta e a conta admin desligou-a: termina a sessão em vez de passar a enviar dados com ela
    role = null;
    await client.auth.signOut();
    S = freshS(); await del(SKEY);
    await leaveViewer();
    toast('Esta conta deixou de ter acesso aos dados.');
    return false;
  }
  role = r;
  if (r.viewer === mode.viewer) return true;
  // mudou de papel neste dispositivo: os dados de cada um ficam à parte
  await switchMode(r.viewer);
  S = freshS(r.uid);
  Object.assign(UI, { view: 'games', reportPick: null });
  app.render();
  return true;
}

/* Conta de consulta: recebe os jogos e o plantel público da conta admin; o que vem do servidor manda sempre. */
async function pullViewer() {
  let q = client.from('docs').select('key,data,deleted,updated_at').eq('user_id', role.owner);
  if (S.lastPull) q = q.gt('updated_at', S.lastPull);
  const { data: rows, error } = await q;
  if (error) throw error;
  let changed = !db.meta.started, maxAt = S.lastPull;
  for (const r of rows) {
    if (!maxAt || r.updated_at > maxAt) maxAt = r.updated_at;
    if (r.key === 'roster:public' || r.key.startsWith('game:')) { apply(r); changed = true; }
  }
  S.lastPull = maxAt;
  if (changed) {
    migrate(); refreshP();
    Object.assign(db.meta, { started: true, sample: false });
    if (db.meta.currentGameId && !db.games.some(g => g.id === db.meta.currentGameId)) db.meta.currentGameId = null;
    saveAll();
  }
  S.lastOk = new Date().toISOString();
  await set(SKEY, S);
  setStatus('ok');
  if (changed) {
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (!typing) app.render();
  }
}

/* Sair da conta de consulta: apaga a cópia dos dados dela e volta aos dados deste dispositivo.
   (Pode ser chamado duas vezes seguidas, pelo botão e pelo aviso de sessão terminada: faz-se uma vez só.) */
let leaving = null;
function leaveViewer() {
  role = null;
  if (!mode.viewer) return Promise.resolve();
  return leaving || (leaving = (async () => {
    await switchMode(false);
    Object.assign(UI, { view: 'games', reportPick: null });
    app.render();
  })().finally(() => { leaving = null; }));
}

function schedule(ms = 8000) {
  if (!session || timer) return;
  timer = setTimeout(() => { timer = null; syncNow(); }, ms);
}

export async function login(email, password) {
  if (!client) return 'A sincronização não está configurada.';
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) return /invalid/i.test(error.message) ? 'Email ou palavra-passe errados.' : 'Não foi possível entrar: ' + error.message;
  return null;
}

export async function logout() {
  if (!client) return;
  await client.auth.signOut();
  S = freshS();
  await del(SKEY);
  await leaveViewer();
}

/* ----- Conta das jogadoras (só para a conta admin) ----- */
const MISSING = 'Falta preparar o Supabase: corre o ficheiro supabase/consulta.sql no SQL Editor.';
const rpcError = e => MISSING_FN.includes(e.code) || MISSING_TABLE.includes(e.code) ? MISSING : e.message;
async function rpc(name, args) {
  if (!client || !session) return { error: 'Entra primeiro com a tua conta.' };
  const { data, error } = await client.rpc(name, args);
  return error ? { error: rpcError(error) } : { data };
}
export const listViewers = () => rpc('my_viewers');
export const linkViewer = email => rpc('link_viewer', { p_email: email.trim() });
export const unlinkViewer = id => rpc('unlink_viewer', { p_viewer: id });
export const setViewerPassword = (id, password) => rpc('set_viewer_password', { p_viewer: id, p_password: password });

export async function init() {
  if (!client) { setStatus('off'); return; }
  S = Object.assign(S, await get(SKEY));
  changes.listeners.push(key => { if (key !== 'meta') schedule(); });
  client.auth.onAuthStateChange((event, s) => {
    const was = !!session; session = s;
    // sessão terminada (aqui ou porque a conta admin mudou a palavra-passe da conta de consulta)
    if (!s) { setStatus('signedout'); if (mode.viewer) setTimeout(leaveViewer, 0); return; }
    setStatus(status.state === 'signedout' || status.state === 'off' ? 'ok' : status.state);
    if (!was) setTimeout(syncNow, 0);
  });
  const { data } = await client.auth.getSession();
  session = data.session;
  if (!session) setStatus('signedout');
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => setStatus('offline'));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 30000);
  // a conta de consulta acompanha um jogo a decorrer mais de perto
  setInterval(() => { if (mode.viewer && document.visibilityState === 'visible' && db.games.some(g => g.status === 'live')) syncNow(); }, 10000);
}
