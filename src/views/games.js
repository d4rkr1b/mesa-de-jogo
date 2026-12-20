import { db, P, UI, app, save, activeR, surname, replaceAll, TEAMS, inTeam, mode } from '../state.js';
import { $, esc, uid, toast, fmtDate, today, pct, qLabel, confirmTap, isConfirming } from '../util.js';
import { stats, isBox, boxPts, efg, ts } from '../stats.js';
import { sampleRoster, sampleGames } from '../sample.js';
import { startEmpty } from './athletes.js';
import * as sync from '../sync.js';
import { seasonPage } from './season.js';

const COMPS = TEAMS;
const scoreOf = g => { const st = stats(g); return { us: st.team.pts, them: st.opp, st }; };

/* Boletim: o que vem na folha oficial quando não há vídeo. */
const BOX = [['p2', '2PT', 'lançamentos de 2 marcados'], ['p3', '3PT', 'triplos marcados'], ['ftm', 'LL marc.', 'lances livres marcados'], ['fta', 'LL tent.', 'lances livres tentados'], ['pf', 'FP', 'faltas pessoais'], ['pm', '+/−', '+/−']];
const num = v => (v === '' || v == null || isNaN(+v)) ? 0 : +v;
const emptyLine = () => Object.fromEntries(BOX.map(([k]) => [k, '']));
const blankParts = () => [0, 1, 2, 3].map(() => ({ us: '', them: '' }));

export function render() {
  if (!db.meta.started) { $('v-games').innerHTML = sync.configured ? loading() : welcome(); return; }
  const G = UI.games;
  $('v-games').innerHTML = (G.creating ? gameForm() : '') + (mode.viewer ? season() + list() : seasonPage());
  if (G.creating && G.draft.kind === 'boletim') refreshBox();
}

/* Logo a seguir a entrar: os dados ainda vêm da nuvem. */
function loading() {
  const s = sync.status, failed = s.state === 'error' || s.state === 'offline';
  return `<div class="card"><h2>${failed ? 'Ainda sem dados' : 'A carregar…'}</h2>
    <p class="hint">${s.state === 'offline' ? 'Sem internet. Da primeira vez, os dados só chegam com internet.'
      : s.state === 'error' ? `Não foi possível trazer os dados${s.message ? ` (${esc(s.message)})` : ''}. A app volta a tentar sozinha.`
      : 'A trazer os dados da nuvem.'}</p>
    ${failed ? `<button class="btn-ghost" data-g="logout">Terminar sessão</button>` : ''}</div>`;
}

function welcome() {
  return `<div class="welcome">
    <h1>Stats App</h1>
    <p>Estatísticas de jogo ao vivo e fichas das atletas. Tudo fica guardado neste dispositivo e funciona sem internet no pavilhão.</p>
    <div class="choices">
      <button class="choice primary" data-g="start-empty"><b>Começar a sério</b><span>Começa vazia. Adicionas as atletas de cada equipa e começas a registar jogos.</span></button>
      <button class="choice" data-g="start-sample"><b>Experimentar com exemplos</b><span>Plantel e 4 jogos inventados, um deles só com o boletim. Podes apagá-los depois em Atletas → Conta e dados.</span></button>
    </div>
  </div>`;
}

function gameForm() {
  const G = UI.games, d = G.draft;
  const players = activeR().filter(p => inTeam(p, d.comp)).sort((a, b) => a.num - b.num);
  return `<div class="card">
    <div class="rowline"><h2>${G.editing ? 'Editar boletim · vs ' + esc(d.opponent) : 'Novo jogo'}</h2><button class="btn-sm" data-g="cancel">Cancelar</button></div>
    <div class="fform">
      <label class="field span2"><span class="label">Adversário</span><input id="gopp" type="text" value="${esc(d.opponent)}" placeholder="Nome da equipa adversária" autocomplete="off"></label>
      <label class="field"><span class="label">Data</span><input id="gdate" type="date" value="${esc(d.date)}"></label>
      <div class="field"><span class="label">Competição</span><div class="seg big-seg">${COMPS.map(c => `<button data-g="comp" data-v="${c}" aria-pressed="${d.comp === c}">${c}</button>`).join('')}</div></div>
      <div class="field"><span class="label">Local</span><div class="seg big-seg">${[['1', 'Casa'], ['0', 'Fora']].map(([v, l]) => `<button data-g="home" data-v="${v}" aria-pressed="${String(+d.home) === v}">${l}</button>`).join('')}</div></div>
      ${G.editing ? '' : `<div class="field"><span class="label">Registo</span><div class="seg big-seg">${[['live', 'Ao vivo'], ['boletim', 'Só boletim']].map(([v, l]) => `<button data-g="kind" data-v="${v}" aria-pressed="${d.kind === v}">${l}</button>`).join('')}</div></div>`}
    </div>
    ${d.kind === 'boletim' ? boxForm(d, players) : startersForm(d, players)}
  </div>`;
}

function startersForm(d, players) {
  const chips = players.map(p => `<button class="chip" data-g="starter" data-v="${p.id}" aria-pressed="${d.starters.includes(p.id)}"><b>${p.num}</b><small>${esc(surname(p))}${p.status && p.status !== 'Disponível' ? ' · ' + esc(p.status.toLowerCase()) : ''}</small></button>`).join('');
  return `<div class="label" style="margin:16px 0 6px">Cinco inicial · ${d.starters.length}/5</div>
    ${players.length ? `<div class="chips startgrid">${chips}</div>` : `<p class="hint">Ainda não há atletas na equipa ${esc(d.comp)}. Adiciona-as no separador Atletas.</p>`}
    <div class="btnrow" style="margin-top:14px"><button class="btn-sm go" data-g="create" ${d.starters.length === 5 ? '' : 'disabled'}>Começar jogo</button></div>`;
}

/* Tabela do boletim. Os totais e avisos são atualizados por refreshBox() enquanto se escreve, sem redesenhar (o teclado não fecha). */
function boxForm(d, players) {
  const extra = Object.keys(d.box).filter(id => P[id] && !players.some(p => p.id === id)).map(id => P[id]);
  const list = [...players, ...extra].sort((a, b) => a.num - b.num);
  const input = (attrs, value, label, signed) => `<input class="bx" type="number" ${signed ? '' : 'inputmode="numeric" min="0"'} ${attrs} value="${esc(value)}" aria-label="${esc(label)}">`;
  const rows = list.map(p => {
    const b = d.box[p.id];
    return `<tr class="${b ? '' : 'dim'}" data-row="${p.id}">
      <td><button class="chip bxchip" data-g="played" data-v="${p.id}" aria-pressed="${!!b}"><b>${p.num}</b><small>${esc(surname(p))}</small></button></td>
      ${BOX.map(([k, , l]) => `<td>${input(`data-k="${k}" data-v="${p.id}"`, b ? b[k] : '', `#${p.num} ${l}`, k === 'pm')}</td>`).join('')}
      <td class="bxpts" data-pts="${p.id}"></td></tr>`;
  }).join('');
  const parts = side => d.parts.map((x, i) => `<td>${input(`data-part="${i}" data-side="${side}"`, x[side], `${qLabel(i + 1)} ${side === 'us' ? d.comp : 'adversário'}`)}</td>`).join('');
  return `<p class="hint" style="margin:12px 0 0;max-width:80ch">Para jogos sem vídeo: escreves o que vem no boletim. Estes jogos contam para os pontos, lançamentos marcados, lances livres, faltas e +/−. As percentagens de lançamento, os ressaltos, as assistências e as perdas continuam a usar só os jogos com registo ao vivo.</p>
    <div class="label" style="margin:16px 0 6px">Atletas · toca no número de quem jogou</div>
    ${list.length ? `<div class="tablewrap"><table class="bxtable">
      <thead><tr><th>Atleta</th>${BOX.map(([, h]) => `<th>${h}</th>`).join('')}<th>PTS</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr class="tot"><td>Equipa</td>${BOX.map(([k]) => `<td id="bxsum-${k}"></td>`).join('')}<td id="bxsum-pts"></td></tr></tfoot>
    </table></div>` : `<p class="hint">Ainda não há atletas na equipa ${esc(d.comp)}. Adiciona-as no separador Atletas.</p>`}
    <div class="label" style="margin:18px 0 6px">Resultado · os parciais são opcionais</div>
    <div class="tablewrap"><table class="bxtable bxres">
      <thead><tr><th></th>${d.parts.map((_, i) => `<th>${qLabel(i + 1)}</th>`).join('')}<th>Total</th></tr></thead>
      <tbody>
        <tr><td>${esc(d.comp)}</td>${parts('us')}<td class="bxbig" id="bxus"></td></tr>
        <tr><td>Adversário</td>${parts('them')}<td>${input('id="bxopp"', d.opp, 'Pontos do adversário')}</td></tr>
      </tbody></table></div>
    <div class="btnrow" style="margin-top:8px"><button class="btn-ghost" data-g="addot">+ Prolongamento</button>${d.parts.length > 4 ? '<button class="btn-ghost" data-g="delot">Tirar prolongamento</button>' : ''}</div>
    <p class="bxwarn" id="bxwarn" hidden></p>
    <div class="btnrow" style="margin-top:14px"><button class="btn-sm go" data-g="savebox">${UI.games.editing ? 'Guardar alterações' : 'Guardar jogo'}</button></div>`;
}

function boxProblems(d, us) {
  const out = [], name = id => P[id] ? `#${P[id].num} ${surname(P[id])}` : 'Uma atleta';
  Object.entries(d.box).forEach(([id, b]) => {
    if (num(b.ftm) > num(b.fta)) out.push(`${name(id)}: mais lances livres marcados (${num(b.ftm)}) do que tentados (${num(b.fta)}).`);
    if (num(b.pf) > 5) out.push(`${name(id)}: mais de 5 faltas.`);
  });
  const filled = side => d.parts.some(p => p[side] !== ''), sum = side => d.parts.reduce((s, p) => s + num(p[side]), 0);
  if (filled('us') && sum('us') !== us) out.push(`Os parciais de ${d.comp} somam ${sum('us')}, mas os pontos das atletas somam ${us}.`);
  if (filled('them') && d.opp !== '' && sum('them') !== num(d.opp)) out.push(`Os parciais do adversário somam ${sum('them')}, mas o total escrito é ${num(d.opp)}.`);
  return out;
}

function refreshBox() {
  const d = UI.games.draft, v = $('v-games'), ids = Object.keys(d.box);
  if (!$('bxus')) return;
  v.querySelectorAll('[data-pts]').forEach(c => { const b = d.box[c.dataset.pts]; c.textContent = b ? boxPts(b) : ''; });
  const us = ids.reduce((s, id) => s + boxPts(d.box[id]), 0);
  BOX.forEach(([k]) => { const c = $('bxsum-' + k); if (c) c.textContent = ids.length && k !== 'pm' ? ids.reduce((s, id) => s + num(d.box[id][k]), 0) : ''; });
  if ($('bxsum-pts')) $('bxsum-pts').textContent = ids.length ? us : '';
  $('bxus').textContent = us;
  const w = boxProblems(d, us), el = $('bxwarn');
  el.innerHTML = w.map(esc).join('<br>'); el.hidden = !w.length;
}

function markRow(id, on) {
  const row = $('v-games').querySelector(`[data-row="${id}"]`); if (!row) return;
  row.classList.toggle('dim', !on);
  row.querySelector('[data-g="played"]').setAttribute('aria-pressed', on);
}

/* Abre o formulário com um jogo de boletim já guardado. */
export function editBox(id) {
  const g = db.games.find(x => x.id === id); if (!isBox(g)) return;
  const s = v => v == null ? '' : String(v);
  const box = {};
  Object.entries(g.box || {}).forEach(([pid, b]) => { box[pid] = Object.fromEntries(BOX.map(([k]) => [k, s(b[k])])); });
  const parts = blankParts();
  (g.parts || []).forEach((p, i) => { parts[i] = { us: s(p && p.us), them: s(p && p.them) }; });
  Object.assign(UI.games, { creating: true, editing: id, draft: { kind: 'boletim', date: g.date, opponent: g.opponent, comp: g.comp, home: g.home, starters: [], box, opp: s(g.opp), parts } });
  UI.view = 'games';
}

function saveBox() {
  const G = UI.games, d = G.draft, ids = Object.keys(d.box);
  if (!d.opponent.trim()) { toast('Escreve o nome do adversário'); $('gopp').focus(); return false; }
  if (!ids.length) { toast('Toca no número das atletas que jogaram'); return false; }
  const name = id => P[id] ? `#${P[id].num}` : 'Uma atleta';
  for (const id of ids) {
    const b = d.box[id];
    const bad = BOX.find(([k]) => b[k] !== '' && (!Number.isInteger(+b[k]) || (k !== 'pm' && +b[k] < 0)));
    if (bad) { toast(`${name(id)}: confere ${bad[2]} (só números inteiros).`); return false; }
    if (num(b.ftm) > num(b.fta)) { toast(`${name(id)}: há mais lances livres marcados do que tentados.`); return false; }
  }
  if (d.opp === '' || !Number.isInteger(+d.opp) || +d.opp < 0) { toast('Escreve os pontos do adversário'); $('bxopp').focus(); return false; }
  const box = {};
  ids.forEach(id => { box[id] = Object.fromEntries(BOX.map(([k]) => [k, num(d.box[id][k])])); });
  const val = v => v === '' ? null : num(v);
  const parts = d.parts.map(p => ({ us: val(p.us), them: val(p.them) })).filter((p, i) => i < 4 || p.us != null || p.them != null);
  const fields = { date: d.date || today(), opponent: d.opponent.trim(), comp: d.comp, home: d.home, kind: 'boletim', status: 'final', box, opp: +d.opp, parts: parts.some(p => p.us != null || p.them != null) ? parts : [] };
  let g = G.editing && db.games.find(x => x.id === G.editing);
  if (g) Object.assign(g, fields);
  else { g = { id: uid('g'), ...fields, events: [], q: 4, clock: 0, onCourt: [] }; db.games.push(g); }
  save('games');
  toast(G.editing ? 'Boletim atualizado' : `Jogo contra ${g.opponent} guardado`);
  G.creating = false; G.editing = null;
  openGame(g.id);
  return true;
}

function season() {
  const G = UI.games;
  const gs = db.games.filter(g => G.filter === 'Todos' || g.comp === G.filter);
  const fin = gs.filter(g => g.status === 'final').map(g => ({ g, ...scoreOf(g) }));
  // jogos de boletim contam para o resultado e os pontos; lançamentos e perdas só com registo ao vivo
  const full = fin.filter(x => !isBox(x.g)), n = fin.length || 1, nf = full.length;
  const w = fin.filter(x => x.us > x.them).length, l = fin.filter(x => x.us < x.them).length;
  const sum = (arr, k) => arr.reduce((s, x) => s + x.st.team[k], 0);
  const shoot = { pts: sum(full, 'pts'), fgm: sum(full, 'fgm'), fga: sum(full, 'fga'), tpm: sum(full, 'tpm'), tpa: sum(full, 'tpa'), fta: sum(full, 'fta') };
  const against = fin.reduce((s, x) => s + x.them, 0);
  const base = nf < fin.length ? ` · ${nf} ${nf === 1 ? 'jogo' : 'jogos'} com registo` : '';
  // 2.ª oportunidade sofrida: só os jogos em que se registaram os ressaltos ofensivos do adversário
  const tracked = full.filter(x => x.st.oppReb), nt = tracked.length;
  const scUs = full.reduce((s, x) => s + x.st.sc.us, 0), scThem = tracked.reduce((s, x) => s + x.st.sc.them, 0);
  const baseT = nt < fin.length ? ` · ${nt} ${nt === 1 ? 'jogo' : 'jogos'} com RO do adversário` : '';
  const scorers = {};
  fin.forEach(x => Object.entries(x.st.pl).forEach(([id, s]) => { if (s.pts) scorers[id] = (scorers[id] || 0) + s.pts; }));
  const top = Object.entries(scorers).filter(([id]) => P[id]).sort((a, b) => b[1] - a[1])[0];
  return `<div class="card">
    <div class="rowline"><h2>Época</h2>
      <span class="btnrow"><span class="seg">${['Todos', ...COMPS].map(c => `<button data-g="filter" data-v="${c}" aria-pressed="${G.filter === c}">${c}</button>`).join('')}</span>
      ${G.creating || mode.viewer ? '' : '<button class="btn-sm go" data-g="new">+ Novo jogo</button>'}</span></div>
    ${fin.length ? `<div class="tiles">
      <div class="tile"><div class="v">${w}–${l}</div><div class="k">Vitórias–derrotas (${fin.length} jogos)</div></div>
      <div class="tile"><div class="v">${(sum(fin, 'pts') / n).toFixed(1)}</div><div class="k">Pontos marcados por jogo</div></div>
      <div class="tile"><div class="v">${(against / n).toFixed(1)}</div><div class="k">Pontos sofridos por jogo</div></div>
      <div class="tile"><div class="v">${efg(shoot)}</div><div class="k">eFG% · TS% ${ts(shoot)}${base}</div></div>
      <div class="tile"><div class="v">${pct(shoot.tpm, shoot.tpa)}</div><div class="k">Triplos (${shoot.tpm}/${shoot.tpa})${base}</div></div>
      <div class="tile"><div class="v">${nf ? (sum(full, 'tov') / nf).toFixed(1) : '–'}</div><div class="k">Perdas de bola por jogo${base}</div></div>
      <div class="tile"><div class="v">${nf ? (scUs / nf).toFixed(1) : '–'}</div><div class="k">Pontos de 2.ª oportunidade por jogo${base}</div></div>
      ${nt ? `<div class="tile"><div class="v">${(scThem / nt).toFixed(1)}</div><div class="k">Pontos de 2.ª oportunidade sofridos por jogo${baseT}</div></div>` : ''}
      ${top ? `<div class="tile"><div class="v">${(top[1] / n).toFixed(1)}</div><div class="k">Melhor marcadora: #${P[top[0]].num} ${esc(surname(P[top[0]]))}</div></div>` : ''}
    </div>` : '<p class="hint">As médias da época aparecem quando terminares o primeiro jogo.</p>'}
  </div>`;
}

function list() {
  const G = UI.games;
  const gs = db.games.filter(g => G.filter === 'Todos' || g.comp === G.filter).slice().sort((a, b) => b.date.localeCompare(a.date));
  const rows = gs.map(g => {
    const { us, them } = scoreOf(g), fin = g.status === 'final', key = 'delgame:' + g.id;
    const res = fin ? `<span class="wl ${us > them ? 'w' : us < them ? 'l' : ''}">${us > them ? 'V' : us < them ? 'D' : 'E'}</span>` : '';
    return `<tr class="click ${g.id === db.meta.currentGameId ? 'on' : ''}" data-g="open" data-v="${g.id}">
      <td>${fmtDate(g.date)}</td>
      <td style="text-align:left"><b>${esc(g.opponent)}</b> <span class="hint">${g.home ? 'casa' : 'fora'}</span></td>
      <td>${esc(g.comp)}</td>
      <td>${res}<span class="result">${us}–${them}</span></td>
      <td>${isBox(g) ? '<span class="pill">Boletim</span>' : fin ? '<span class="pill">Terminado</span>' : '<span class="pill warn">A decorrer</span>'}</td>
      ${mode.viewer ? '' : `<td><button class="btn-ghost ${isConfirming(key) ? 'confirm' : ''}" data-g="delete" data-v="${g.id}">${isConfirming(key) ? 'Apagar?' : '×'}</button></td>`}
    </tr>`;
  }).join('');
  return `<div class="card"><h2>Jogos</h2><div class="tablewrap"><table>
    <thead><tr><th>Data</th><th style="text-align:left">Adversário</th><th>Comp.</th><th>Resultado</th><th>Estado</th>${mode.viewer ? '' : '<th></th>'}</tr></thead>
    <tbody>${rows || `<tr><td colspan="6">${mode.viewer ? 'Ainda sem jogos.' : 'Ainda sem jogos. Toca em "+ Novo jogo" para começar.'}</td></tr>`}</tbody></table></div>
    <p class="legend">${mode.viewer
      ? 'Toca num jogo para ver a Ficha de jogo. Os jogos a decorrer vão-se atualizando sozinhos enquanto a app está aberta.'
      : 'Toca num jogo para o abrir. Os jogos a decorrer abrem no Registo; os terminados e os de boletim, na Ficha de jogo.'}</p></div>`;
}

function openGame(id) {
  const g = db.games.find(x => x.id === id); if (!g) return;
  db.meta.currentGameId = id; save('meta');
  Object.assign(UI, { selected: null, pending: null, subMode: false, running: false, shotFilter: 'team' });
  UI.view = g.status === 'final' || mode.viewer ? 'box' : 'live';
}

export function init() {
  const vg = $('v-games');
  vg.addEventListener('click', e => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const G = UI.games, a = b.dataset.g, v = b.dataset.v;
    // a conta de consulta só abre e filtra jogos
    if (mode.viewer && a !== 'open' && a !== 'filter' && a !== 'logout') return;
    if (a === 'logout') { sync.logout().then(err => { if (err) toast(err); app.render(); }); return; }
    if (a === 'start-empty') { startEmpty(); UI.view = 'atl'; toast('Começa por adicionar as atletas do plantel'); }
    else if (a === 'start-sample') {
      replaceAll({ roster: sampleRoster(), games: sampleGames(), meta: { started: true, sample: true, currentGameId: 'g3' } });
    }
    else if (a === 'new') {
      if (!activeR().length) { UI.view = 'atl'; toast('Adiciona primeiro as atletas do plantel'); }
      else {
        G.creating = true; G.editing = null;
        G.draft = { kind: 'live', date: today(), opponent: '', comp: (db.games[db.games.length - 1] || {}).comp || 'Sub22', home: true, starters: [], box: {}, opp: '', parts: blankParts() };
      }
    }
    else if (a === 'cancel') { if (G.editing) UI.view = 'box'; G.creating = false; G.editing = null; }
    else if (a === 'comp') {
      const d = G.draft; d.comp = v;
      d.starters = d.starters.filter(id => inTeam(P[id], v));
      Object.keys(d.box).forEach(id => { if (P[id] && !inTeam(P[id], v)) delete d.box[id]; });
    }
    else if (a === 'home') G.draft.home = v === '1';
    else if (a === 'kind') G.draft.kind = v;
    else if (a === 'starter') {
      const s = G.draft.starters, i = s.indexOf(v);
      if (i >= 0) s.splice(i, 1); else if (s.length < 5) s.push(v); else { toast('Já escolheste 5. Tira uma primeiro.'); return; }
    }
    else if (a === 'played') { const bx = G.draft.box; if (bx[v]) delete bx[v]; else bx[v] = emptyLine(); }
    else if (a === 'addot') G.draft.parts.push({ us: '', them: '' });
    else if (a === 'delot') { if (G.draft.parts.length > 4) G.draft.parts.pop(); }
    else if (a === 'savebox') { if (!saveBox()) return; }
    else if (a === 'create') {
      const d = G.draft;
      if (!d.opponent.trim()) { toast('Escreve o nome do adversário'); $('gopp').focus(); return; }
      const g = { id: uid('g'), date: d.date || today(), opponent: d.opponent.trim(), comp: d.comp, home: d.home, status: 'live', events: [], q: 1, clock: 600, onCourt: d.starters.slice(), oppReb: true };
      db.games.push(g); save('games'); G.creating = false;
      openGame(g.id); toast(`Jogo contra ${g.opponent} pronto. Bom jogo!`);
    }
    else if (a === 'filter') G.filter = v;
    else if (a === 'open') openGame(v);
    else if (a === 'atleta') { Object.assign(UI.atl, { sub: 'plantel', sel: v, editing: null }); UI.view = 'atl'; }
    else if (a === 'delete') {
      e.stopPropagation();
      if (!confirmTap('delgame:' + v, app.render)) return;
      db.games = db.games.filter(g => g.id !== v);
      if (db.meta.currentGameId === v) { db.meta.currentGameId = null; save('meta'); }
      if (G.editing === v) { G.creating = false; G.editing = null; }
      save('games'); toast('Jogo apagado');
    }
    else return;
    app.render();
  });
  vg.addEventListener('input', e => {
    const d = UI.games.draft, t = e.target; if (!d) return;
    if (t.id === 'gopp') d.opponent = t.value;
    else if (t.id === 'gdate') d.date = t.value;
    else if (t.id === 'bxopp') { d.opp = t.value; refreshBox(); }
    else if (t.dataset.part != null) { d.parts[+t.dataset.part][t.dataset.side] = t.value; refreshBox(); }
    else if (t.dataset.k) {
      const id = t.dataset.v;
      // escrever um número numa linha marca logo a atleta como "jogou"
      if (!d.box[id]) { if (t.value === '') return; d.box[id] = emptyLine(); markRow(id, true); }
      d.box[id][t.dataset.k] = t.value; refreshBox();
    }
  });
  // Enter passa para a casa seguinte do boletim
  vg.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.classList.contains('bx')) return;
    e.preventDefault();
    const all = [...vg.querySelectorAll('input.bx')], next = all[all.indexOf(e.target) + 1];
    if (next) next.focus(); else e.target.blur();
  });
}
