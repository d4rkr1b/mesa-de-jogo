import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800-italic.css';
import '@fontsource/barlow-condensed/900-italic.css';
import './styles.css';
import './admin.css';

import { db, UI, app, save, load, game, mode } from './state.js';
import { $, esc, toast, fmtClock, confirmTap, isConfirming } from './util.js';
import { stats, isBox } from './stats.js';
import * as live from './views/live.js';
import * as reports from './views/reports.js';
import * as games from './views/games.js';
import * as athletes from './views/athletes.js';
import * as analysis from './views/analysis.js';
import * as login from './views/login.js';
import * as who from './views/who.js';
import * as sync from './sync.js';

const SYNC_LABEL = { signedout: 'Sem sincronização', syncing: 'A sincronizar…', ok: 'Sincronizado', offline: 'Sem internet', error: 'Erro a sincronizar' };
function renderSyncChip(s) {
  [$('syncChip'), $('syncChip2')].forEach(chip => {
    chip.hidden = s.state === 'off' || !db.meta.started;
    chip.className = 'syncchip ' + s.state;
    chip.innerHTML = `<i></i><span>${mode.viewer ? 'Só consulta · ' : ''}${SYNC_LABEL[s.state] || ''}</span>`;
  });
}

const GAME_VIEWS = ['live', 'box', 'shots', 'lineups'];
// um jogo só com boletim não tem registo, lançamentos nem quintetos: fica só a Ficha de jogo
const NO_BOX_VIEWS = ['live', 'shots', 'lineups'];
const VIEWS = ['games', ...GAME_VIEWS, 'ana', 'atl'];

function pips(n) {
  let h = '';
  for (let i = 1; i <= 5; i++) h += `<span class="pip ${i <= n ? 'on' : ''} ${n >= 4 && i <= n ? 'warn' : ''}"></span>`;
  return h;
}

/* O design novo é só da conta admin: a classe `admin` no body liga o src/admin.css e a barra de cima.
   O tema, claro ou escuro, fica guardado neste dispositivo. */
const themeColor = document.querySelector('meta[name="theme-color"]'), THEME = themeColor.content;
let dark = false;
try { dark = localStorage.getItem('tema') === 'escuro'; } catch { /* sem armazenamento: fica o claro */ }
function setAdminLook(on) {
  document.body.classList.toggle('admin', on);
  document.body.classList.toggle('escuro', on && dark);
  const label = `Mudar para o tema ${dark ? 'claro' : 'escuro'}`;
  $('themeBtn').title = label; $('themeBtn').setAttribute('aria-label', label);
  themeColor.content = on ? getComputedStyle(document.body).getPropertyValue('--ground').trim() : THEME;
  $('topbar').hidden = !on || !db.meta.started;
}
function renderTopbar(g, st) {
  const inGame = GAME_VIEWS.includes(UI.view);
  document.querySelectorAll('#mainNav button').forEach(b => {
    if (b.dataset.view === UI.view || (inGame && b.dataset.view === 'games')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // atalho para voltar ao jogo aberto, a partir de qualquer página
  const pill = $('openPill'), live = g && g.status !== 'final';
  pill.hidden = !g || inGame;
  if (g) { pill.dataset.view = live ? 'live' : 'box'; pill.className = 'openpill' + (live ? ' now' : ''); pill.innerHTML = `<i></i><span>${esc(g.opponent)}</span><b>${st.team.pts}–${st.opp}</b>`; }
  $('sampleChip2').hidden = !db.meta.sample;
  $('tabs').hidden = !db.meta.started || !inGame;
}

function renderHeader(g, st) {
  const box = isBox(g);
  document.body.classList.toggle('consulta', mode.viewer);
  const showBoard = !!g && !box && GAME_VIEWS.includes(UI.view);
  document.querySelector('.board').hidden = !showBoard;
  if (showBoard) {
    $('sUs').textContent = st.team.pts; $('sThem').textContent = st.opp;
    $('usName').textContent = g.comp; $('themName').textContent = g.opponent;
    const fu = g.events.filter(e => e.t === 'pf' && e.q === g.q).length, ft = st.oppPf[g.q] || 0;
    $('fUs').innerHTML = pips(Math.min(fu, 5)); $('fThem').innerHTML = pips(Math.min(ft, 5));
    $('bUs').innerHTML = fu >= 4 ? '<span class="bonus">Adv. em bónus</span>' : 'Faltas equipa';
    $('bThem').innerHTML = ft >= 4 ? '<span class="bonus">Em bónus</span>' : 'Faltas equipa';
    $('qsel').innerHTML = [1, 2, 3, 4, 5].map(q => `<button data-q="${q}" aria-pressed="${q === g.q}">${q > 4 ? 'P' : q + '.º'}</button>`).join('');
    $('clockTxt').textContent = fmtClock(g.clock);
    $('clock').classList.toggle('run', UI.running);
  }
  document.querySelectorAll('#tabs .tab').forEach(t => {
    t.setAttribute('aria-selected', t.dataset.view === UI.view);
    if (GAME_VIEWS.includes(t.dataset.view)) t.hidden = !g || (box && NO_BOX_VIEWS.includes(t.dataset.view)) || (mode.viewer && t.dataset.view === 'live');
  });
  $('sampleChip').hidden = !db.meta.sample;
  renderSyncChip(sync.status);
  $('tabs').hidden = !db.meta.started;
  setAdminLook(!mode.viewer);
  if (!mode.viewer) renderTopbar(g, st);
  const gc = $('gameChip');
  if (g && GAME_VIEWS.includes(UI.view)) {
    const fin = g.status === 'final';
    gc.innerHTML = `<b>vs ${esc(g.opponent)}</b>${mode.viewer
      ? `<span class="pill ${box || fin ? '' : 'warn'}">${box ? 'Boletim' : fin ? 'Terminado' : 'A decorrer'}</span>`
      : box
      ? '<span class="pill">Boletim</span><button class="btn-ghost" data-end="edit">Editar boletim</button>'
      : fin
      ? '<span class="pill">Terminado</span><button class="btn-ghost" data-end="reopen">Reabrir</button>'
      : `<button class="btn-ghost ${isConfirming('end') ? 'confirm' : ''}" data-end="end">${isConfirming('end') ? 'Confirmar fim do jogo?' : 'Terminar jogo'}</button>`}`;
  } else gc.innerHTML = '';
  VIEWS.forEach(v => { $('v-' + v).hidden = v !== UI.view; });
}

/* Sem sessão (com a sincronização configurada): só a página de entrada. */
const gated = () => !sync.status.ready || !sync.signedIn();
function renderGate() {
  setAdminLook(false);
  $('tabs').hidden = true;
  document.querySelector('.board').hidden = true;
  VIEWS.forEach(v => { $('v-' + v).hidden = true; });
  $('v-login').hidden = !sync.status.ready;
  if (sync.status.ready) login.render();
}

function render() {
  who.refresh();
  if (gated()) { renderGate(); return; }
  $('v-login').hidden = true;
  if (!db.meta.started) UI.view = 'games';
  let g = game();
  if (GAME_VIEWS.includes(UI.view) && !g) UI.view = 'games';
  if (isBox(g) && NO_BOX_VIEWS.includes(UI.view)) UI.view = 'box';
  // a conta de consulta não regista: um jogo a decorrer abre na Ficha de jogo
  if (mode.viewer && UI.view === 'live') UI.view = 'box';
  const st = g ? stats(g) : null;
  renderHeader(g, st);
  if (UI.view === 'games') games.render();
  else if (UI.view === 'live') live.render(st);
  else if (UI.view === 'box') reports.renderBox(st);
  else if (UI.view === 'shots') reports.renderShots();
  else if (UI.view === 'lineups') reports.renderLineups(st);
  else if (UI.view === 'ana') analysis.render();
  else if (UI.view === 'atl') athletes.render();
}
app.render = render;

function initShell() {
  $('tabs').addEventListener('click', e => {
    const t = e.target.closest('[data-view]');
    if (t) { UI.view = t.dataset.view; UI.pending = null; render(); window.scrollTo(0, 0); return; }
    const end = e.target.closest('[data-end]'); if (!end || mode.viewer) return;
    const g = game(); if (!g) return;
    if (end.dataset.end === 'edit') { games.editBox(g.id); render(); window.scrollTo(0, 0); return; }
    if (end.dataset.end === 'end') {
      if (!confirmTap('end', render)) return;
      g.status = 'final'; UI.running = false; UI.pending = null; save('games');
      UI.view = 'box'; toast('Jogo terminado. Ficha de jogo pronta.');
    } else { g.status = 'live'; save('games'); UI.view = 'live'; toast('Jogo reaberto'); }
    render();
  });
  $('qsel').addEventListener('click', e => {
    const b = e.target.closest('[data-q]'); const g = game(); if (!b || !g || mode.viewer) return;
    g.q = +b.dataset.q; g.clock = g.q > 4 ? 300 : 600; UI.running = false; save('games'); render();
  });
  $('clock').addEventListener('click', () => { if (game() && !mode.viewer) { UI.running = !UI.running; render(); } });
  [$('syncChip'), $('syncChip2')].forEach(c => c.addEventListener('click', () => { UI.view = 'atl'; UI.atl.sub = 'dados'; render(); }));
  $('themeBtn').addEventListener('click', () => {
    dark = !dark;
    try { localStorage.setItem('tema', dark ? 'escuro' : 'claro'); } catch { /* vale só até fechar a app */ }
    setAdminLook(true);
  });
  $('topbar').addEventListener('click', e => {
    const t = e.target.closest('[data-view]'); if (!t) return;
    UI.view = t.dataset.view; UI.pending = null; render(); window.scrollTo(0, 0);
  });
  // à espera da sessão, página de entrada ou app: quando muda, desenha tudo outra vez
  // (o aviso de "sem sessão" do Supabase pode chegar antes de a app saber que já pode mostrar a página de entrada)
  const screen = () => !sync.status.ready ? 'wait' : gated() ? 'login' : 'app';
  let shown = null;
  sync.onStatus(s => {
    if (screen() !== shown) { shown = screen(); render(); return; }
    if (shown !== 'app') return;
    who.refresh();
    renderSyncChip(s);
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (UI.view === 'atl' && UI.atl.sub === 'dados' && !typing) athletes.render();
    if (UI.view === 'games' && !db.meta.started) games.render();
  });
  setInterval(() => {
    const g = game();
    if (!UI.running || !g) return;
    if (g.clock > 0) { g.clock--; save('games'); $('clockTxt').textContent = fmtClock(g.clock); }
    if (g.clock === 0) { UI.running = false; render(); toast('Fim do período'); }
  }, 1000);
}

async function start() {
  await load();
  if (db.meta.started) UI.view = game() && game().status === 'live' ? 'live' : 'games';
  initShell();
  live.init(); reports.init(); games.init(); athletes.init(); analysis.init(); login.init();
  render();
  sync.init();
}
start();
