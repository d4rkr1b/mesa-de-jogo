import { db, P, UI, app, save, refreshP, activeR, replaceAll, flush, TEAMS, teamsOf, sharedTeam, mode } from '../state.js';
import { $, esc, uid, toast, fmtDate, ageOf, pc, sgn, pmCls, iso, today, confirmTap, isConfirming, shareFile } from '../util.js';
import { stats, isBox, efg, playedIn, blank } from '../stats.js';
import { C_US, lineChart, bindCharts, shotsCard } from './charts.js';
import * as sync from '../sync.js';
import * as who from './who.js';
import { preloadReport, reportModule } from '../pdf.js';

const POSITIONS = ['Base', 'Base/Extremo', 'Extremo', 'Extremo/Poste', 'Poste'];
const STATUS = { 'Disponível': 'good', 'Condicionada': 'warn', 'Lesionada': 'bad', 'Indisponível': 'warn' };
const pill = st => `<span class="pill ${STATUS[st] || ''}">${esc(st || 'Disponível')}</span>`;
const byNum = (a, b) => a.num - b.num;
// o que aparece de cada atleta: posição e idade (a conta de consulta recebe a idade, não a data de nascimento)
const ageTxt = p => { const a = p.birth ? ageOf(p.birth) : p.age; return a != null ? `${a} anos` : null; };
const factsOf = p => [p.pos, ageTxt(p)].filter(Boolean).join(' · ');

export function render() {
  const A = UI.atl;
  const subs = [['plantel', 'Plantel e fichas'], ['dados', 'Conta e dados']];
  // o registo de quem usa a conta das jogadoras é só para a conta admin
  if (seesAccesses()) subs.push(['acessos', 'Acessos']);
  else if (A.sub === 'acessos') A.sub = 'plantel';
  const seg = `<div class="rowline" style="margin:0"><div class="seg big-seg">${subs.map(([k, v]) => `<button data-a="sub" data-v="${k}" aria-pressed="${A.sub === k}">${v}</button>`).join('')}</div></div>`;
  $('v-atl').innerHTML = seg + (A.sub === 'plantel' ? plantelView() : A.sub === 'acessos' ? accessView() : dadosView());
  // da primeira vez a coluna ainda não existia: se o gráfico ficou com outra largura, desenha outra vez
  const svg = $('v-atl').querySelector('.chart svg');
  if (svg && !A.redrawn) {
    const want = chartW(), had = +svg.getAttribute('viewBox').split(' ')[2];
    if (Math.abs(want - had) > 30) { A.redrawn = true; render(); A.redrawn = false; }
  }
}

/* Plantel dividido por equipas. Uma atleta em duas equipas aparece nas duas. */
function plantelView() {
  const A = UI.atl, act = activeR().slice().sort(byNum), old = db.roster.filter(p => p.active === false).sort(byNum);
  if (!A.editing && !P[A.sel]) A.sel = act[0] && act[0].id;
  if (mode.viewer) A.editing = null;
  else if (!act.length && !A.editing) A.editing = 'new';
  const row = p => {
    const sub = esc(factsOf(p));
    return `<button class="arow ${A.sel === p.id && !A.editing ? 'on' : ''} ${p.active === false ? 'old' : ''}" data-a="sel" data-v="${p.id}">
      <span class="num">${p.num}</span><span style="min-width:0"><span class="nm" style="display:block">${esc(p.name)}</span><span class="sub">${sub}</span></span>${p.active === false ? '<span class="pill">Saiu</span>' : mode.viewer ? '' : pill(p.status)}</button>`;
  };
  const group = (title, list, team, addTeam) => `<div class="rowline teamhead"><span class="label">${esc(title)} · ${list.length}</span>${addTeam && !mode.viewer ? `<button class="btn-ghost" data-a="new" data-v="${esc(addTeam)}">+ Atleta</button>` : ''}</div>
    <div class="stack" style="gap:4px">${list.map(p => row(p)).join('') || '<p class="hint" style="margin:0">Ainda sem atletas nesta equipa.</p>'}</div>`;
  const none = act.filter(p => !teamsOf(p).length);
  const groups = act.length
    ? TEAMS.map(t => group(t, act.filter(p => teamsOf(p).includes(t)), t, t)).join('')
      + (none.length ? group('Sem equipa', none, null) + (mode.viewer ? '' : '<p class="legend" style="margin-top:6px">Abre a ficha e escolhe a equipa. Até lá, aparecem nos jogos de todas as equipas.</p>') : '')
    : `<p class="hint">${mode.viewer ? 'Ainda sem atletas.' : 'Ainda sem atletas. Preenche a ficha ao lado para adicionar a primeira.'}</p>`;
  const list = `<div class="card alist">
      <div class="rowline"><h2>Plantel · ${act.length}</h2>${mode.viewer ? '' : '<button class="btn-sm go" data-a="new">+ Adicionar atleta</button>'}</div>
      ${groups}
      ${old.length ? `<div class="rowline teamhead"><span class="label">Já não estão no plantel · ${old.length}</span></div><div class="stack" style="gap:4px">${old.map(p => row(p)).join('')}</div>` : ''}
    </div>`;
  return `<div class="atlayout">${list}<div class="stack">${A.editing ? formView() : fichaView(P[A.sel])}</div></div>`;
}

function formView() {
  const A = UI.atl, isNew = A.editing === 'new';
  const p = isNew ? { num: '', name: '', pos: 'Extremo', status: 'Disponível', hand: 'Direita', teams: A.newTeam ? [A.newTeam] : [] } : P[A.editing];
  const opt = (arr, v) => arr.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
  const del = 'remove:' + A.editing;
  return `<div class="card">
    <h2>${isNew ? 'Nova atleta' : 'Editar · #' + p.num + ' ' + esc(p.name)}</h2>
    <div class="fform">
      <label class="field"><span class="label">Número</span><input id="fnum" type="number" min="0" max="99" inputmode="numeric" value="${esc(p.num)}"></label>
      <label class="field span2"><span class="label">Nome</span><input id="fname" type="text" value="${esc(p.name)}" placeholder="Nome e apelido" autocomplete="off"></label>
      <div class="field span3"><span class="label">Equipas</span>
        <div class="seg big-seg" id="fteams">${TEAMS.map(t => `<button type="button" data-a="team" data-v="${t}" aria-pressed="${teamsOf(p).includes(t)}">${t}</button>`).join('')}</div>
        <span class="hint">Podes escolher mais do que uma, por exemplo uma atleta Sub18 que também joga nos Seniores.</span></div>
      <label class="field"><span class="label">Posição</span><select id="fpos">${opt(POSITIONS, p.pos)}</select></label>
      <label class="field"><span class="label">Estado</span><select id="fstatus">${opt(Object.keys(STATUS), p.status || 'Disponível')}</select></label>
      <label class="field"><span class="label">Mão dominante</span><select id="fhand">${opt(['Direita', 'Esquerda'], p.hand || 'Direita')}</select></label>
      <label class="field"><span class="label">Data de nascimento</span><input id="fbirth" type="date" value="${esc(p.birth)}"></label>
      <label class="field"><span class="label">Altura (cm)</span><input id="fheight" type="number" min="140" max="215" inputmode="numeric" value="${esc(p.height)}"></label>
      <label class="field span3"><span class="label">Notas (lesões, objetivos, pontos a trabalhar…)</span><textarea id="fnotes" rows="4">${esc(p.notes)}</textarea></label>
    </div>
    <div class="rowline" style="margin:14px 0 0">
      <span style="display:flex;gap:6px"><button class="btn-sm go" data-a="save">${isNew ? 'Adicionar ao plantel' : 'Guardar alterações'}</button>${activeR().length ? '<button class="btn-sm" data-a="cancel">Cancelar</button>' : ''}</span>
      ${isNew ? '' : `<button class="btn-ghost ${isConfirming(del) ? 'confirm' : ''}" data-a="remove">${isConfirming(del) ? 'Confirmar: tirar do plantel?' : 'Tirar do plantel'}</button>`}
    </div>
    ${isNew ? '' : '<p class="legend">Tirar do plantel não apaga nada: as estatísticas antigas ficam guardadas e podes voltar a pô-la no plantel.</p>'}
  </div>`;
}

function fichaView(p) {
  if (!p) return `<div class="card"><p class="hint">Escolhe uma atleta.</p></div>`;
  preloadReport();
  const facts = factsOf(p);
  const head = `<div class="card ficha-head">
      <span class="bignum">${p.num}</span>
      <div style="min-width:0;flex:1"><div class="rowline" style="margin:0 0 4px;justify-content:flex-start"><h2 style="margin:0">${esc(p.name)}</h2>${p.active === false ? '<span class="pill">Saiu do plantel</span>' : mode.viewer ? '' : pill(p.status)}</div>
        ${facts ? `<div class="hint" style="font-size:15px">${esc(facts)}</div>` : ''}
        ${!teamsOf(p).length && !mode.viewer ? '<div class="hint" style="margin-top:6px">Sem equipa: edita a ficha para a escolher.</div>' : ''}</div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
        <span class="btnrow">${mode.viewer ? '' : `<button class="btn-sm" data-a="edit" data-v="${p.id}">Editar ficha</button>`}${db.games.some(g => g.status === 'final' && playedIn(g, p.id)) ? `<button class="btn-sm go" data-a="pdf" data-v="${p.id}">Relatório PDF</button>` : ''}</span>
        ${p.active === false && !mode.viewer ? `<button class="btn-sm go" data-a="reactivate" data-v="${p.id}">Voltar ao plantel</button>` : ''}
      </div>
    </div>
    ${p.notes && !mode.viewer ? `<div class="card"><div class="label" style="margin-bottom:6px">Notas</div><p style="margin:0;white-space:pre-wrap;line-height:1.5;max-width:75ch">${esc(p.notes)}</p></div>` : ''}`;
  return head + gamesView(p);
}

/* ---------- Jogos da atleta: filtros, números, gráfico jogo a jogo, lançamentos e tabela ---------- */

// números do gráfico jogo a jogo; live = só existe nos jogos com registo ao vivo
const METRICS = [
  { k: 'pts', name: 'Pontos', f: s => s.pts },
  { k: 'pm', name: '+/−', f: s => s.pm, signed: true },
  { k: 'ftm', name: 'Lances livres', f: s => s.ftm },
  { k: 'tpm', name: 'Triplos', f: s => s.tpm },
  { k: 'pf', name: 'Faltas', f: s => s.pf },
  { k: 'reb', name: 'Ressaltos', f: s => s.orb + s.drb, live: true },
  { k: 'ast', name: 'Assistências', f: s => s.ast, live: true },
  { k: 'efg', name: 'eFG%', f: s => s.fga ? Math.round(100 * (s.fgm + .5 * s.tpm) / s.fga) : null, live: true, unit: '%' }
];
// colunas da tabela; os números que os jogos só com boletim não têm ficam no fim ao ordenar
const COLS = [
  { k: 'date', h: 'Data', v: l => l.g.date },
  { k: 'opp', h: 'Adversário', v: l => l.g.opponent.toLowerCase(), asc: true },
  { k: 'res', h: 'Resultado', v: l => l.st.team.pts - l.st.opp },
  { k: 'pts', h: 'PTS', v: l => l.s.pts },
  { k: 'fg', h: 'LC', v: l => l.s.fgm },
  { k: 'tp', h: '3P', v: l => l.s.tpm },
  { k: 'ft', h: 'LL', v: l => l.s.ftm },
  { k: 'reb', h: 'RT', v: l => l.box ? null : l.s.orb + l.s.drb },
  { k: 'ast', h: 'AST', v: l => l.box ? null : l.s.ast },
  { k: 'tov', h: 'PB', v: l => l.box ? null : l.s.tov },
  { k: 'pf', h: 'FP', v: l => l.s.pf },
  { k: 'pm', h: '+/−', v: l => l.s.pm }
];
const segOf = (key, opts, cur) => `<span class="seg">${opts.map(([v, t]) => `<button data-a="f" data-k="${key}" data-v="${esc(v)}" aria-pressed="${cur === v}">${esc(t)}</button>`).join('')}</span>`;
const f1 = v => (Math.abs(v) < .05 ? 0 : v).toFixed(1);

function gamesView(p) {
  const F = UI.atl.f;
  const all = db.games.filter(g => playedIn(g, p.id)).sort((a, b) => a.date.localeCompare(b.date))
    .map(g => { const st = stats(g); return { g, st, box: isBox(g), s: st.pl[p.id] || blank() }; });
  if (!all.length) return `<div class="card"><h2>Jogos</h2><p class="hint">Ainda não jogou nenhum jogo registado.</p></div>`;

  // filtros: equipa (se jogou em mais de uma) e últimos 5 jogos
  const comps = [...TEAMS, ...new Set(all.map(l => l.g.comp))].filter((t, i, arr) => arr.indexOf(t) === i && all.some(l => l.g.comp === t));
  if (F.team !== 'all' && !comps.includes(F.team)) F.team = 'all';
  const inTeam = F.team === 'all' ? all : all.filter(l => l.g.comp === F.team);
  const lines = F.range === 'last5' && inTeam.length > 5 ? inTeam.slice(-5) : inTeam;
  const filters = [
    comps.length > 1 ? segOf('team', [['all', 'Todas as equipas'], ...comps.map(t => [t, t])], F.team) : '',
    inTeam.length > 5 ? segOf('range', [['all', 'Todos os jogos'], ['last5', 'Últimos 5']], lines.length < inTeam.length ? 'last5' : 'all') : '',
    segOf('mode', [['avg', 'Médias'], ['tot', 'Totais']], F.mode)
  ].join('');

  // números: cada média usa só os jogos que têm esse número (os de boletim não têm tentativas de campo, ressaltos, assistências nem perdas)
  const add = arr => { const t = blank(); arr.forEach(({ s }) => Object.keys(t).forEach(k => { t[k] += s[k]; })); return t; };
  const full = lines.filter(l => !l.box), tot = add(lines), tf = add(full);
  const n = lines.length, nf = full.length, nb = n - nf, avgMode = F.mode !== 'tot';
  const num = (v, k) => avgMode ? (k ? (v / k).toFixed(1) : '–') : String(v);
  const tile = (v, k, cls = '') => `<div class="tile"><div class="v ${cls}">${v}</div><div class="k">${k}</div></div>`;
  const allT = [
    tile(num(tot.pts, n), 'Pontos'),
    tile(num(tot.tpm, n), 'Triplos marcados'),
    tile(pc(tot.fta ? tot.ftm / tot.fta : null), `Lances livres (${tot.ftm}/${tot.fta})`),
    tile(num(tot.pf, n), 'Faltas pessoais'),
    tile(sgn(tot.pm), '+/− total', pmCls(tot.pm))
  ].join('');
  const liveT = [
    tile(num(tf.orb + tf.drb, nf), 'Ressaltos'),
    tile(num(tf.ast, nf), 'Assistências'),
    tile(pc(tf.fga ? tf.fgm / tf.fga : null), `Lanç. campo (${tf.fgm}/${tf.fga})`),
    tile(pc(tf.tpa ? tf.tpm / tf.tpa : null), `Triplos (${tf.tpm}/${tf.tpa})`),
    tile(efg(tf), 'eFG%')
  ].join('');
  const tiles = nb
    ? `<div class="label tilegroup">${n === all.length ? 'Todos os jogos' : 'Jogos escolhidos'} · ${n}</div><div class="tiles five">${allT}</div>
       <div class="label tilegroup">Só jogos com registo ao vivo · ${nf || 'nenhum'}</div><div class="tiles five">${liveT}</div>`
    : `<div class="tiles five">${allT}</div><div class="tiles five" style="margin-top:8px">${liveT}</div>`;
  const numbers = `<div class="card"><div class="rowline"><h2>Jogos · ${n}${nb ? ` <span class="hint">(${nb} só com boletim)</span>` : ''}</h2><span class="hint">${avgMode ? 'médias por jogo' : 'totais'}</span></div>
    <div class="fbar">${filters}</div>
    ${tiles}</div>`;

  // gráfico jogo a jogo, com a média dos jogos escolhidos
  const metrics = METRICS.filter(m => !m.live || nf);
  const m = metrics.find(x => x.k === F.stat) || metrics[0];
  const vals = lines.map(l => m.live && l.box ? null : m.f(l.s));
  const have = vals.filter(v => v != null), mean = have.length ? have.reduce((a, b) => a + b, 0) / have.length : null;
  const labels = lines.map(l => ({ s: fmtDate(l.g.date), t: `${fmtDate(l.g.date)} · vs ${l.g.opponent}${comps.length > 1 ? ` · ${l.g.comp}` : ''}` }));
  const chart = lineChart('atl-chart', labels, [{ name: m.name, color: C_US, vals }],
    { unit: m.unit || '', signed: !!m.signed, host: 'v-atl', width: chartW(), ref: mean == null ? null : { value: Math.round(mean * 10) / 10, label: `média ${m.signed ? (mean >= .05 ? '+' : '') : ''}${f1(mean)}${m.unit || ''}` } });
  const evo = `<div class="card"><div class="rowline"><h2>Jogo a jogo</h2></div>
    <div class="fbar">${segOf('stat', metrics.map(x => [x.k, x.name]), m.k)}</div>
    ${chart}
    <p class="legend">Toca ou passa por cima de um ponto para ver o jogo. A linha tracejada é a média destes jogos${m.live && nb ? ', sem os jogos só com boletim' : ''}.</p></div>`;

  // lançamentos dos jogos com registo ao vivo
  const shots = full.flatMap(l => l.g.events.filter(e => e.t === 'shot' && e.p === p.id));
  const shotMarks = F.shots === 'made' ? shots.filter(e => e.made) : F.shots === 'miss' ? shots.filter(e => !e.made) : shots;
  const shotsHtml = shotsCard(shots, nf, 'Lançamentos', { marks: shotMarks, controls: segOf('shots', [['all', 'Todos'], ['made', 'Cestos'], ['miss', 'Falhados']], F.shots) });

  // tabela: toca no título de uma coluna para ordenar
  const col = COLS.find(c => c.k === F.sort) || COLS[0], dir = F.dir || -1;
  const sorted = lines.slice().sort((a, b) => {
    const x = col.v(a), y = col.v(b);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * dir || b.g.date.localeCompare(a.g.date);
  });
  const dash = '<span class="hint">–</span>';
  const rows = sorted.map(({ g, s, st, box }) => {
    const res = st.team.pts > st.opp ? 'w' : st.team.pts < st.opp ? 'l' : '';
    return `<tr class="click" data-a="open-game" data-v="${g.id}"><td>${fmtDate(g.date)}</td><td style="text-align:left">${esc(g.opponent)} <span class="hint">${esc(g.comp)}${box ? ' · boletim' : ''}</span></td>
      <td><span class="wl ${res}">${res === 'w' ? 'V' : res === 'l' ? 'D' : 'E'}</span>${st.team.pts}–${st.opp}</td>
      <td>${s.pts}</td><td>${box ? s.fgm + '/' + dash : s.fgm + '/' + s.fga}</td><td>${box ? s.tpm + '/' + dash : s.tpm + '/' + s.tpa}</td><td>${s.ftm}/${s.fta}</td>
      <td>${box ? dash : s.orb + s.drb}</td><td>${box ? dash : s.ast}</td><td>${box ? dash : s.tov}</td><td>${s.pf}</td><td class="${pmCls(s.pm)}">${sgn(s.pm)}</td></tr>`;
  }).join('');
  const arrow = c => c.k === col.k ? (dir < 0 ? ' ↓' : ' ↑') : '';
  const table = `<div class="card"><div class="rowline"><h2>Jogo a jogo · tabela</h2></div><div class="tablewrap"><table class="anatable sortable">
      <thead><tr>${COLS.map(c => `<th data-a="sort" data-v="${c.k}" class="sort ${c.k === col.k ? 'on' : ''}"${c.k === 'opp' ? ' style="text-align:left"' : ''}>${c.h}${arrow(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="legend">Toca no título de uma coluna para ordenar e num jogo para abrir a ficha desse jogo.${nb ? ' Nos jogos só com boletim há apenas lançamentos marcados, lances livres, faltas e +/−.' : ''}</p></div>`;

  return numbers + evo + shotsHtml + table;
}

// largura do gráfico: a coluna da ficha (ao lado da lista, ou a toda a largura no telemóvel)
function chartW() {
  const col = document.querySelector('#v-atl .atlayout > .stack');
  if (col && col.clientWidth) return Math.max(300, Math.min(1100, col.clientWidth - 34));
  const w = $('v-atl').clientWidth || window.innerWidth;
  return Math.max(300, Math.min(1100, (w > 960 ? w - 310 : w) - 34));
}

function syncCard() {
  if (!sync.configured) return '';
  const s = sync.status;
  if (s.state === 'signedout') {
    return `<div class="card datacard"><h2>Sincronização</h2>
      <p>Entra com a tua conta para guardar tudo na nuvem e teres os mesmos dados no iPad e no PC. A app continua a funcionar sem internet e envia as alterações quando houver ligação.</p>
      <div class="loginform">
        <label class="field"><span class="label">Email</span><input id="semail" type="email" autocomplete="username" autocapitalize="off" inputmode="email"></label>
        <label class="field"><span class="label">Palavra-passe</span><input id="spass" type="password" autocomplete="current-password"></label>
        <button class="btn-sm go" data-a="login" style="height:46px">Entrar</button>
      </div></div>`;
  }
  const when = s.lastOk ? new Date(s.lastOk).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'ainda não';
  const buttons = `<div class="btnrow"><button class="btn-sm go" data-a="syncnow">Sincronizar agora</button>
    <button class="btn-ghost ${isConfirming('logout') ? 'confirm' : ''}" data-a="logout">${isConfirming('logout') ? 'Confirmar: terminar sessão?' : 'Terminar sessão'}</button></div>`;
  if (mode.viewer) {
    const vline = { ok: 'Tudo atualizado.', syncing: 'A atualizar…', offline: 'Sem internet: estás a ver a última cópia que veio da nuvem.', error: 'Houve um erro na última tentativa. A app volta a tentar sozinha.' }[s.state] || '';
    return `<div class="card datacard"><h2>Conta de consulta</h2>
      <p>Sessão iniciada como <b>${esc(s.email)}</b>. Esta conta é só de consulta: vês os jogos, a Análise, as fichas e os relatórios, mas não alteras nada. ${vline}</p>
      ${sync.whoName() ? `<p>Estás a usar a app como <b style="color:var(--ink)">${esc(sync.whoName())}</b>. <button class="btn-ghost" data-a="who">Não és tu? Trocar</button></p>` : ''}
      <p class="hint">Última atualização: ${when}${s.state === 'error' && s.message ? ` · ${esc(s.message)}` : ''}. Ao terminar a sessão, a cópia dos dados sai deste dispositivo.</p>
      ${buttons}</div>`;
  }
  const line = { ok: 'Tudo sincronizado.', syncing: 'A sincronizar…', offline: 'Sem internet. As alterações ficam guardadas aqui e são enviadas quando voltar a ligação.', error: 'Houve um erro na última tentativa. A app volta a tentar sozinha.' }[s.state] || '';
  return `<div class="card datacard"><h2>Sincronização</h2>
    <p>Sessão iniciada como <b>${esc(s.email)}</b>. ${line}</p>
    <p class="hint">Última sincronização: ${when}${s.state === 'error' && s.message ? ` · ${esc(s.message)}` : ''}. Ao terminar a sessão, os dados saem deste dispositivo e ficam na nuvem.</p>
    ${buttons}</div>`;
}

/* Conta das jogadoras: contas só de consulta ligadas a esta conta (só a conta admin vê este cartão). */
const VW = { list: null, loading: false, error: null, pwFor: null, email: null };
function loadViewers() {
  VW.loading = true;
  sync.listViewers().then(({ data, error }) => { Object.assign(VW, { loading: false, list: data || [], error: error || null }); app.render(); });
}
function viewersCard() {
  if (!sync.configured || mode.viewer || sync.status.state === 'signedout') return '';
  if (VW.email !== sync.status.email) Object.assign(VW, { list: null, error: null, pwFor: null, email: sync.status.email });
  if (VW.list === null && !VW.loading) loadViewers();
  const intro = `<p>Uma conta geral, só de consulta: quem entra com ela vê os jogos (também os que estão a decorrer), a Análise, as fichas de jogo e os relatórios, mas não altera nada. As notas, o estado físico e a data de nascimento das fichas ficam só contigo.</p>`;
  const wrap = body => `<div class="card datacard"><h2>Conta das jogadoras</h2>${intro}${body}</div>`;
  if (VW.error) return wrap(`<p class="hint">${esc(VW.error)}</p><button class="btn-sm" data-a="vwreload">Tentar outra vez</button>`);
  if (VW.list === null) return wrap('<p class="hint">A carregar…</p>');
  const rows = VW.list.map(v => {
    const k = 'vwunlink:' + v.viewer_id;
    const actions = VW.pwFor === v.viewer_id
      ? `<div class="loginform"><label class="field"><span class="label">Nova palavra-passe (mínimo 8)</span><input id="vwpass" type="text" autocomplete="new-password" autocapitalize="off" spellcheck="false"></label>
          <button class="btn-sm go" data-a="vwsetpass" data-v="${v.viewer_id}" style="height:46px">Guardar</button><button class="btn-ghost" data-a="vwcancel" style="height:46px">Cancelar</button></div>`
      : `<span class="btnrow"><button class="btn-sm" data-a="vwpass" data-v="${v.viewer_id}">Mudar palavra-passe</button>
          <button class="btn-ghost ${isConfirming(k) ? 'confirm' : ''}" data-a="vwunlink" data-v="${v.viewer_id}">${isConfirming(k) ? 'Confirmar: desligar?' : 'Desligar'}</button></span>`;
    return `<div class="vwrow"><div class="rowline" style="margin:0"><b>${esc(v.email)}</b><span class="pill good">Ligada</span></div>${actions}</div>`;
  }).join('');
  const form = `<div class="label" style="margin:14px 0 6px">${VW.list.length ? 'Ligar outra conta' : 'Ligar a conta'}</div>
    <div class="loginform vwform"><label class="field"><span class="label">Email da conta</span><input id="vwemail" type="email" autocomplete="off" autocapitalize="off" inputmode="email"></label>
      <button class="btn-sm go" data-a="vwlink" style="height:46px">Ligar conta</button></div>
    <p class="hint">Cria primeiro a conta no Supabase: Authentication → Users → Add user → Create new user, com "Auto Confirm User" ligado. Depois escreve aqui o email dela. O email não precisa de existir.</p>`;
  return wrap(rows + (VW.list.length ? '<p class="hint">Ao mudar a palavra-passe, quem tinha a antiga sai em menos de uma hora e tem de entrar com a nova. Ao desligar, deixa logo de ver os dados.</p>' : '') + form);
}

/* Acessos: quem tem usado a conta das jogadoras. Cada pessoa diz o nome ao entrar (pop-up em who.js). */
const AC = { list: null, loading: false, error: null, email: null, by: 'log', max: 60 };
const seesAccesses = () => sync.configured && !mode.viewer && sync.status.state !== 'signedout';
function loadAccesses() {
  AC.loading = true;
  return sync.listAccesses().then(({ data, error }) => { Object.assign(AC, { loading: false, list: data || [], error: error || null }); app.render(); });
}
const hm = at => new Date(at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
function dayName(d) {
  const y = new Date(); y.setDate(y.getDate() - 1);
  return d === today() ? 'Hoje' : d === iso(y) ? 'Ontem' : fmtDate(d) + (d.slice(0, 4) === today().slice(0, 4) ? '' : ' ' + d.slice(0, 4));
}
function accessView() {
  if (AC.email !== sync.status.email) Object.assign(AC, { list: null, error: null, max: 60, email: sync.status.email });
  if (AC.list === null && !AC.loading) loadAccesses();
  const reload = `<button class="btn-sm" data-a="acreload" ${AC.loading ? 'disabled' : ''}>Atualizar</button>`;
  const head = `<div class="rowline"><h2>Quem tem usado a app</h2>${reload}</div>
    <p>Quem entra com a conta das jogadoras diz o nome, e cada visita fica aqui. O nome é o que a pessoa escolheu: não há como confirmar que é mesmo ela. As visitas da tua conta não contam.</p>`;
  const wrap = body => `<div class="card datacard accesses">${head}${body}</div>`;
  if (AC.error) return wrap(`<p class="hint">${esc(AC.error)}</p>`);
  if (AC.list === null) return wrap('<p class="hint">A carregar…</p>');
  if (!AC.list.length) return wrap('<p class="hint">Ainda não há visitas. Aparecem aqui quando alguém entrar com a conta das jogadoras e disser o nome.</p>');

  const L = AC.list.map(x => Object.assign({ day: iso(new Date(x.at)) }, x));
  const weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 6);
  const people = rows => new Set(rows.map(x => x.name)).size, pl = (n, w) => n === 1 ? w : w + 's';
  const week = L.filter(x => x.day >= iso(weekAgo)), now = L.filter(x => x.day === today());
  const tile = (v, k) => `<div class="tile"><div class="v">${v}</div><div class="k">${k}</div></div>`;
  const tiles = `<div class="tiles">${tile(people(now), pl(people(now), 'pessoa') + ' hoje')}${tile(people(week), pl(people(week), 'pessoa') + ' nos últimos 7 dias')}${tile(week.length, pl(week.length, 'visita') + ' nos últimos 7 dias')}</div>`;
  const roster = new Set(db.roster.map(p => p.name));
  const name = n => `<b>${esc(n)}</b>${roster.has(n) ? '' : ' <span class="pill">Fora do plantel</span>'}`;
  const device = x => [x.device, x.installed ? 'app instalada' : 'no browser'].filter(Boolean).join(' · ');
  const seg = `<div class="fbar" style="margin:14px 0 0"><div class="seg">${[['log', 'Registo'], ['people', 'Por pessoa']].map(([k, v]) => `<button data-a="acby" data-v="${k}" aria-pressed="${AC.by === k}">${v}</button>`).join('')}</div></div>`;

  let body;
  if (AC.by === 'people') {
    // a lista vem das mais recentes para as mais antigas: a primeira de cada pessoa é a última visita
    const by = new Map();
    L.forEach(x => { const r = by.get(x.name); if (r) { r.n++; r.installed = r.installed || x.installed; } else by.set(x.name, { last: x, n: 1, installed: x.installed }); });
    body = `<div class="aclog" style="margin-top:8px">${[...by].map(([n, r]) =>
      `<div class="acrow per"><span>${name(n)}</span><span class="dev">${r.n} ${pl(r.n, 'visita')} · última: ${dayName(r.last.day).toLowerCase()}, ${hm(r.last.at)} · ${r.installed ? 'app instalada' : 'no browser'}</span></div>`).join('')}</div>`;
  } else {
    let day = null;
    body = `<div class="aclog">${L.slice(0, AC.max).map(x => {
      const h = x.day !== day ? `<div class="label acday">${dayName(x.day)} · ${L.filter(y => y.day === x.day).length}</div>` : '';
      day = x.day;
      return `${h}<div class="acrow"><time datetime="${esc(x.at)}">${hm(x.at)}</time><span>${name(x.name)}</span><span class="dev">${device(x)}</span></div>`;
    }).join('')}</div>${L.length > AC.max ? '<button class="btn-sm" data-a="acmore" style="margin-top:10px">Mostrar mais</button>' : ''}`;
  }
  return wrap(`${tiles}${seg}${body}
    <p class="hint" style="margin-top:14px">Uma visita nova conta quando a app esteve parada mais de 30 minutos.${L.length >= 1000 ? ' Aqui estão as 1000 visitas mais recentes.' : ''}</p>
    <button class="btn-ghost ${isConfirming('acclear') ? 'confirm' : ''}" data-a="acclear">${isConfirming('acclear') ? 'Confirmar: apagar todo o registo?' : 'Apagar registo'}</button>`);
}

function dadosView() {
  if (mode.viewer) return syncCard();
  const counts = `${db.roster.length} atletas · ${db.games.length} jogos`;
  const signedIn = sync.configured && sync.status.state !== 'signedout';
  return syncCard() + viewersCard() + `<div class="card datacard"><h2>Cópia de segurança</h2>
      <p>${signedIn ? 'Os dados estão neste dispositivo e na nuvem.' : 'Tudo o que registas fica guardado <b>neste dispositivo</b> e funciona sem internet.'} Podes também exportar uma cópia para um ficheiro (por exemplo, no fim da época) e guardá-la no iCloud Drive ou no email.</p>
      <p class="hint">${counts}</p>
      <div class="btnrow"><button class="btn-sm go" data-a="export">Exportar cópia (.json)</button>
      <label class="btn-sm" style="cursor:pointer">Importar cópia…<input id="importFile" type="file" accept="application/json,.json" hidden></label></div>
    </div>
    ${db.meta.sample ? `<div class="card datacard"><h2>Dados de exemplo</h2><p>A app tem dados inventados para experimentares. Quando quiseres usar a sério, apaga-os e começa com o teu plantel.</p>
      <button class="btn-ghost ${isConfirming('clearSample') ? 'confirm' : ''}" data-a="clearSample">${isConfirming('clearSample') ? 'Confirmar: apagar exemplos?' : 'Apagar exemplos e começar do zero'}</button></div>` : ''}
    <div class="card datacard"><h2>Apagar tudo</h2><p>Apaga atletas e jogos deste dispositivo${signedIn ? ' <b>e da nuvem</b>, porque a sincronização está ligada' : ''}. Exporta uma cópia antes, se precisares.</p>
      <button class="btn-ghost ${isConfirming('wipe') ? 'confirm' : ''}" data-a="wipe">${isConfirming('wipe') ? 'Confirmar: apagar tudo?' : 'Apagar tudo'}</button></div>`;
}

export function startEmpty() {
  replaceAll({ roster: [], games: [], meta: { started: true, sample: false, currentGameId: null } });
  Object.assign(UI.atl, { sub: 'plantel', sel: null, editing: 'new', newTeam: null });
}

export function init() {
  const va = $('v-atl');
  bindCharts(va);
  // ao rodar o iPad, volta a desenhar o gráfico à nova largura
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (UI.view === 'atl' && UI.atl.sub === 'plantel' && !UI.atl.editing) app.render(); }, 200); });
  va.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const A = UI.atl, a = b.dataset.a, v = b.dataset.v;
    // a conta de consulta só navega, tira relatórios e gere a sessão
    if (mode.viewer && !['sub', 'sel', 'f', 'sort', 'open-game', 'pdf', 'login', 'syncnow', 'logout', 'who'].includes(a)) return;
    // escolher equipas na ficha sem redesenhar (para não perder o que já foi escrito)
    if (a === 'team') { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); return; }
    if (a === 'sub') { A.sub = v; if (v === 'acessos' && !AC.loading) loadAccesses(); }
    else if (a === 'sel') { if (A.sel !== v) Object.assign(A.f, { team: 'all', range: 'all', shots: 'all' }); A.sel = v; A.editing = null; }
    else if (a === 'f') A.f[b.dataset.k] = v;
    else if (a === 'sort') { if (A.f.sort === v) A.f.dir = -(A.f.dir || -1); else { A.f.sort = v; A.f.dir = COLS.find(c => c.k === v).asc ? 1 : -1; } }
    else if (a === 'new') { A.editing = 'new'; A.newTeam = v || null; }
    else if (a === 'edit') A.editing = v;
    else if (a === 'cancel') A.editing = null;
    else if (a === 'save') {
      const num = parseInt($('fnum').value, 10), name = $('fname').value.trim().replace(/\s+/g, ' ');
      const teams = TEAMS.filter(t => va.querySelector(`#fteams [data-v="${t}"]`).getAttribute('aria-pressed') === 'true');
      if (!name) { toast('Escreve o nome da atleta'); return; }
      if (isNaN(num) || num < 0 || num > 99) { toast('O número tem de estar entre 0 e 99'); return; }
      // o número só tem de ser único dentro de cada equipa
      const clash = activeR().find(p => p.num === num && p.id !== A.editing && sharedTeam(p, { teams }));
      if (clash) { const t = teams.length && teamsOf(clash).length ? ` no ${sharedTeam(clash, { teams })}` : ''; toast(`O número ${num} já é da ${clash.name}${t}`); return; }
      const data = { num, name, teams, pos: $('fpos').value, status: $('fstatus').value, hand: $('fhand').value, birth: $('fbirth').value, height: parseInt($('fheight').value, 10) || null, notes: $('fnotes').value.trim() };
      if (A.editing === 'new') {
        const p = Object.assign({ id: uid('p'), active: true }, data);
        db.roster.push(p); A.sel = p.id; toast(`#${num} ${name} adicionada ao plantel`);
      } else { Object.assign(P[A.editing], data); A.sel = A.editing; toast('Ficha guardada'); }
      refreshP(); save('roster'); A.editing = null;
    }
    else if (a === 'remove') {
      const id = A.editing;
      if (db.games.some(g => g.status === 'live' && g.onCourt.includes(id))) { toast('Está em campo num jogo a decorrer. Faz a substituição primeiro.'); return; }
      if (!confirmTap('remove:' + id, app.render)) return;
      P[id].active = false; save('roster'); A.editing = null; A.sel = id; toast(`${P[id].name} saiu do plantel`);
    }
    else if (a === 'reactivate') {
      const p = P[v], clash = activeR().find(x => x.num === p.num && sharedTeam(x, p));
      if (clash) { toast(`O número ${p.num} já é da ${clash.name}. Muda o número primeiro.`); A.editing = v; }
      else { p.active = true; save('roster'); toast(`${p.name} voltou ao plantel`); }
    }
    else if (a === 'open-game') { db.meta.currentGameId = v; save('meta'); UI.view = 'box'; }
    else if (a === 'pdf') {
      // relatório da época com os jogos terminados de todas as equipas
      const mod = reportModule();
      if (!mod) { preloadReport(); toast('A preparar o relatório… toca outra vez daqui a um segundo.'); return; }
      const { blob, name } = mod.buildPlayerSeasonReport(v);
      shareFile(blob, name, 'Relatório descarregado');
      return;
    }
    else if (a === 'export') { exportBackup(); return; }
    else if (a === 'login') {
      const email = $('semail').value, pass = $('spass').value;
      if (!email || !pass) { toast('Escreve o email e a palavra-passe'); return; }
      b.disabled = true; b.textContent = 'A entrar…';
      sync.login(email, pass).then(err => {
        if (err) { toast(err); b.disabled = false; b.textContent = 'Entrar'; return; }
        toast('Sessão iniciada. A sincronizar…'); app.render();
      });
      return;
    }
    else if (a === 'syncnow') { sync.syncNow(); return; }
    else if (a === 'logout') {
      if (!confirmTap('logout', app.render)) return;
      const viewer = mode.viewer;
      sync.logout().then(err => {
        if (err) { toast(err); app.render(); return; }
        toast(viewer ? 'Sessão terminada. Os dados da conta de consulta saíram deste dispositivo.' : 'Sessão terminada. Os dados ficam na nuvem e saíram deste dispositivo.');
        app.render();
      });
      return;
    }
    else if (a === 'who') { who.change(); return; }
    else if (a === 'acreload') loadAccesses();
    else if (a === 'acby') AC.by = v;
    else if (a === 'acmore') AC.max += 100;
    else if (a === 'acclear') {
      if (!confirmTap('acclear', app.render)) return;
      sync.clearAccesses().then(({ error }) => { if (error) { toast(error); return; } toast('Registo apagado'); loadAccesses(); });
      return;
    }
    else if (a === 'vwreload') { loadViewers(); }
    else if (a === 'vwpass') VW.pwFor = v;
    else if (a === 'vwcancel') VW.pwFor = null;
    else if (a === 'vwlink') {
      const email = $('vwemail').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Escreve o email da conta das jogadoras'); return; }
      b.disabled = true;
      sync.linkViewer(email).then(({ error }) => {
        if (error) { toast(error); b.disabled = false; return; }
        toast('Conta ligada. Já se pode entrar com ela.'); loadViewers();
      });
      return;
    }
    else if (a === 'vwsetpass') {
      const pass = $('vwpass').value;
      if (pass.length < 8) { toast('A palavra-passe tem de ter pelo menos 8 caracteres'); return; }
      b.disabled = true;
      sync.setViewerPassword(v, pass).then(({ data, error }) => {
        if (error) { toast(error); b.disabled = false; return; }
        VW.pwFor = null;
        toast(data ? 'Palavra-passe mudada. Quem tinha a antiga sai em menos de uma hora.' : 'Palavra-passe mudada. Quem já tinha entrado continua com sessão até a terminar.');
        app.render();
      });
      return;
    }
    else if (a === 'vwunlink') {
      if (!confirmTap('vwunlink:' + v, app.render)) return;
      sync.unlinkViewer(v).then(({ error }) => { if (error) { toast(error); return; } toast('Conta desligada: deixa de ver os dados.'); loadViewers(); });
      return;
    }
    else if (a === 'clearSample') { if (!confirmTap('clearSample', app.render)) return; startEmpty(); toast('Exemplos apagados. Começa por adicionar o plantel.'); }
    else if (a === 'wipe') { if (!confirmTap('wipe', app.render)) return; startEmpty(); toast('Dados apagados'); }
    else return;
    app.render();
  });
  va.addEventListener('change', async e => {
    if (e.target.id !== 'importFile' || !e.target.files[0] || mode.viewer) return;
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(data.roster) || !Array.isArray(data.games)) throw new Error('formato');
      // a cópia passa a ser da conta que está a usar a app
      replaceAll({ roster: data.roster, games: data.games, meta: Object.assign({ started: true, sample: false, currentGameId: null }, data.meta, { owner: db.meta.owner }) });
      await flush();
      toast(`Cópia importada: ${data.roster.length} atletas, ${data.games.length} jogos`);
      app.render();
    } catch (err) {
      toast('Não consegui ler esse ficheiro. Escolhe uma cópia exportada pela Stats App.');
    }
    e.target.value = '';
  });
}

function exportBackup() {
  const data = { app: 'stats-app', version: 2, exportedAt: new Date().toISOString(), roster: db.roster, games: db.games, meta: db.meta };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  shareFile(blob, `stats-app-${today()}.json`, 'Cópia exportada');
}
