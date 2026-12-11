import { get, set } from 'idb-keyval';

/* Todos os dados vivem aqui e são guardados no dispositivo (IndexedDB).
   Os registos de treino das versões antigas ficam guardados à parte ('training') e já não são usados. */
export const db = {
  roster: [],
  games: [],
  meta: { started: false, sample: false, currentGameId: null }
};
const KEYS = ['roster', 'games', 'meta'];

/* Equipas (escalões). Cada jogo é de uma equipa; cada atleta pode estar em várias. */
export const TEAMS = ['Sub18', 'Sub22', 'Seniores'];
const RENAMED = { 'Seniores Femininas': 'Seniores' };

export const P = {};
export function refreshP() { Object.keys(P).forEach(k => delete P[k]); db.roster.forEach(p => { P[p.id] = p; }); }
export const activeR = () => db.roster.filter(p => p.active !== false);
export const short = p => { const s = p.name.split(' '); return s.length > 1 ? s[0][0] + '. ' + s[s.length - 1] : s[0]; };
export const surname = p => short(p).split(' ').pop();
export const teamsOf = p => (p && Array.isArray(p.teams) ? p.teams : []);
// uma atleta ainda sem equipa conta para todas, para nada desaparecer antes de se escolher a equipa
export const inTeam = (p, team) => !teamsOf(p).length || teamsOf(p).includes(team);
export const sharedTeam = (a, b) => TEAMS.find(t => inTeam(a, t) && inTeam(b, t));

export const game = () => db.games.find(g => g.id === db.meta.currentGameId) || null;

/* Acertos a dados antigos. Devolve true se mudou alguma coisa. */
export function migrate() {
  let changed = false;
  db.games.forEach(g => { if (RENAMED[g.comp]) { g.comp = RENAMED[g.comp]; changed = true; } });
  return changed;
}

export const UI = {
  view: 'games', reportPick: null,
  selected: null, pending: null, subMode: false, draft: null, running: false, shotFilter: 'team',
  games: { creating: false, editing: null, filter: 'Todos', draft: null },
  atl: { sub: 'plantel', sel: null, editing: null, newTeam: null },
  ana: { team: null, sub: 'equipa', sel: null, sort: 'pts' }
};

/* o render é definido no main.js; as vistas chamam app.render() depois de mudar algo */
export const app = { render: () => {} };

/* a sincronização regista-se aqui para saber quando e o quê mudou */
export const changes = { at: {}, listeners: [] };

const timers = {};
export function save(key) {
  changes.at[key] = Date.now();
  changes.listeners.forEach(fn => fn(key));
  clearTimeout(timers[key]);
  timers[key] = setTimeout(() => write(key), 250);
}
function write(key) {
  delete timers[key];
  return set(key, db[key]).catch(err => console.error('Erro a guardar', key, err));
}
export function flush() { return Promise.all(Object.keys(timers).map(k => { clearTimeout(timers[k]); return write(k); })); }
export function saveAll() { KEYS.forEach(save); }

export async function load() {
  const vals = await Promise.all(KEYS.map(k => get(k)));
  KEYS.forEach((k, i) => { if (vals[i] !== undefined) db[k] = vals[i]; });
  if (migrate()) save('games');
  refreshP();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

export function replaceAll(data) {
  KEYS.forEach(k => { if (data[k] !== undefined) db[k] = data[k]; });
  migrate();
  refreshP();
  saveAll();
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
window.addEventListener('pagehide', flush);
