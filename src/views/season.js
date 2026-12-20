import { db, P, UI, TEAMS, surname, mode } from '../state.js';
import { esc, fmtDate, pct, qLabel, isConfirming } from '../util.js';
import { stats, isBox, efg, ts } from '../stats.js';

/* Página Jogos: o último jogo em grande, a forma da época e a lista de jogos,
   cada um com o desenho do seu marcador (na cor da equipa quando vamos à frente, na do adversário quando vamos atrás).
   Na conta de consulta não há botões para criar, continuar ou apagar jogos. */

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const gamesTxt = n => `${n} ${n === 1 ? 'jogo' : 'jogos'}`;

/* Diferença no marcador ao longo do jogo. x em períodos (um prolongamento vale meio).
   Nos jogos de boletim só se sabe a diferença no fim de cada período; sem parciais não há desenho. */
function flowOf(g) {
  if (isBox(g)) {
    const ps = g.parts || [];
    if (!ps.length || ps.some(p => !p || p.us == null || p.them == null)) return null;
    let d = 0, x = 0;
    const pts = ps.map((p, i) => { d += p.us - p.them; x += i < 4 ? 1 : .5; return { x, d }; });
    return { pts, end: x, step: false, qs: ps.length };
  }
  const evs = g.events.filter(e => e.q), last = Math.max(4, ...evs.map(e => e.q)), cnt = {}, seen = {};
  const at = q => q <= 5 ? q - 1 : 4 + (q - 5) * .5, len = q => q > 4 ? .5 : 1;
  evs.forEach(e => { cnt[e.q] = (cnt[e.q] || 0) + 1; });
  const pts = []; let us = 0, them = 0, lead = 0, down = 0, run = { n: 0 }, best = { us: 0, them: 0 };
  evs.forEach(e => {
    seen[e.q] = (seen[e.q] || 0) + 1;
    const n = e.t === 'shot' && e.made ? (e.three ? 3 : 2) : e.t === 'ft' && e.made ? 1 : e.t === 'opp' ? e.pts || 0 : 0;
    if (!n) return;
    const side = e.t === 'opp' ? 'them' : 'us';
    if (side === 'us') us += n; else them += n;
    run = run.side === side ? { side, n: run.n + n } : { side, n };
    best[side] = Math.max(best[side], run.n);
    lead = Math.max(lead, us - them); down = Math.max(down, them - us);
    pts.push({ x: at(e.q) + len(e.q) * seen[e.q] / (cnt[e.q] + 1), d: us - them });
  });
  if (!pts.length) return null;
  return { pts, end: g.status === 'final' ? at(last) + len(last) : pts[pts.length - 1].x, total: at(last) + len(last), step: true, qs: last, lead, down, run: best };
}

/* Desenho do marcador, esticado à largura do sítio onde está. max: a mesma escala para todos os jogos da lista. */
function flowSvg(f, max, cls) {
  const W = 100, H = 40, T = f.total || f.end, X = x => (W * x / T).toFixed(2), Y = d => (H / 2 - (H / 2 - 1.5) * Math.max(-1, Math.min(1, d / max))).toFixed(2);
  const path = fn => {
    let s = `M0 ${Y(0)}`, prev = 0;
    f.pts.forEach(p => { s += f.step ? ` L${X(p.x)} ${Y(fn(prev))} L${X(p.x)} ${Y(fn(p.d))}` : ` L${X(p.x)} ${Y(fn(p.d))}`; prev = p.d; });
    return s + ` L${X(f.end)} ${Y(fn(prev))}`;
  };
  const close = ` L${X(f.end)} ${Y(0)} Z`, seps = [];
  for (let q = 1; q < f.qs; q++) seps.push(q <= 4 ? q : 4 + (q - 4) * .5);
  return `<svg class="flow ${cls || ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    ${seps.map(x => `<line class="fq" x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}"/>`).join('')}
    <path class="fu" d="${path(d => Math.max(0, d))}${close}"/><path class="ft" d="${path(d => Math.min(0, d))}${close}"/>
    <line class="f0" x1="0" y1="${Y(0)}" x2="${W}" y2="${Y(0)}"/><path class="fl" d="${path(d => d)}"/></svg>`;
}

/* As linhas do meio-campo e as dos outros desportos, como no chão de um pavilhão. */
const COURT = `<svg class="floorlines" viewBox="0 0 600 170" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <g fill="none" stroke-width="3"><path d="M0 20H600M0 150H600M300 20V150"/><circle cx="300" cy="85" r="36"/>
  <path d="M0 47H88V123H0M88 59a26 26 0 0 1 0 52M0 28H24a57 57 0 0 1 0 114H0M600 47H512V123H600M512 59a26 26 0 0 0 0 52M600 28H576a57 57 0 0 0 0 114H600"/>
  <path d="M0 -22C120 -4 178 40 178 85S120 174 0 192M600 -22C480 -4 422 40 422 85S480 174 600 192"/></g></svg>`;

let drawn = null;

function hero(x) {
  const { g, us, them, st } = x, live = g.status !== 'final', f = flowOf(g), box = isBox(g);
  const top = Object.entries(st.pl).filter(([id, s]) => P[id] && s.pts).sort((a, b) => b[1].pts - a[1].pts)[0];
  const res = live ? 'A decorrer' : us > them ? 'Vitória' : us < them ? 'Derrota' : 'Empate';
  // a largura de cada lado segue os pontos: quem marcou mais ocupa mais
  const share = us + them ? Math.max(.4, Math.min(.6, us / (us + them))) : .5;
  const facts = [];
  if (top) facts.push(['Melhor marcadora', `#${P[top[0]].num} ${esc(surname(P[top[0]]))}`, `${top[1].pts} pts`]);
  if (f && f.step) {
    if (f.lead) facts.push(['Maior vantagem', `+${f.lead}`, '']);
    if (f.down && us <= them) facts.push(['Maior desvantagem', `−${f.down}`, '']);
    const r = us < them ? f.run.them : f.run.us;
    if (r > 3) facts.push([us < them ? 'Maior parcial sofrido' : 'Maior parcial', us < them ? `0–${r}` : `${r}–0`, '']);
  } else if (box) facts.push(['Triplos', String(st.team.tpm), ''], ['Lances livres', `${st.team.ftm}/${st.team.fta}`, '']);
  const max = f ? Math.max(6, ...f.pts.map(p => Math.abs(p.d))) : 0, first = drawn !== g.id;
  drawn = g.id;
  return `<section class="hero ${first ? 'draw' : ''}" aria-label="Jogo mais recente">
    <div class="bug" style="--share:${(share * 100).toFixed(1)}%">
      <div class="paint">${COURT}</div><div class="paint ours">${COURT}</div>
      <div class="side us"><span class="nm">${esc(g.comp)}</span><b>${us}</b></div>
      <div class="side them"><b>${them}</b><span class="nm">${esc(g.opponent)}</span></div>
    </div>
    <div class="under">
      <div class="meta"><span class="res ${live ? 'now' : us > them ? 'w' : us < them ? 'l' : ''}">${res}</span><span>${fmtDate(g.date)} · ${g.home ? 'em casa' : 'fora'}</span>
        <button class="btn-sm ${live ? 'go' : ''}" data-g="open" data-v="${g.id}">${live && !mode.viewer ? 'Continuar' : 'Abrir ficha'}</button></div>
      ${f ? `<div class="hflow">${flowSvg(f, max, 'big')}<div class="qx">${Array.from({ length: f.qs }, (_, i) => `<span style="flex:${i < 4 ? 1 : .5}">${qLabel(i + 1)}</span>`).join('')}</div></div>` : ''}
      ${facts.length ? `<dl class="facts">${facts.map(([k, v, s]) => `<div><dt>${k}</dt><dd>${v}${s ? ` <small>${s}</small>` : ''}</dd></div>`).join('')}</dl>` : ''}
    </div></section>`;
}

function formCard(fin) {
  const w = fin.filter(x => x.us > x.them).length, l = fin.filter(x => x.us < x.them).length;
  const last = fin.slice(-10), ds = last.map(x => x.us - x.them);
  // a linha do zero fica onde os jogos a puserem: sem derrotas grandes, as vitórias ocupam a altura toda
  const up = Math.max(6, ...ds), dn = Math.max(up * .12, ...ds.map(d => -d)), all = up + dn, zero = (100 * up / all).toFixed(1);
  return `<div class="card form"><div class="rec2"><b>${w}–${l}</b><span>vitórias e derrotas em ${gamesTxt(fin.length)}</span></div>
    <div class="bars" style="--zero:${zero}%" role="group" aria-label="Diferença nos últimos ${last.length} jogos">${last.map(x => {
      const d = x.us - x.them, h = (100 * Math.abs(d) / all).toFixed(1);
      return `<button data-g="open" data-v="${x.g.id}" title="${fmtDate(x.g.date)} · ${esc(x.g.opponent)} · ${x.us}–${x.them}" aria-label="${esc(x.g.opponent)}, ${x.us}–${x.them}">
        <i class="${d >= 0 ? 'up' : 'dn'}" style="height:${h}%"></i><span class="${d >= 0 ? 'up' : 'dn'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)}</span></button>`;
    }).join('')}</div>
    <p class="hint">Diferença final nos últimos ${gamesTxt(last.length)}. Toca numa barra para abrir o jogo.</p></div>`;
}

function averagesCard(fin) {
  const full = fin.filter(x => !isBox(x.g)), n = fin.length, nf = full.length, tracked = full.filter(x => x.st.oppReb), nt = tracked.length;
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0), T = k => sum(full, x => x.st.team[k]);
  const s = { pts: T('pts'), fgm: T('fgm'), fga: T('fga'), tpm: T('tpm'), tpa: T('tpa'), fta: T('fta') };
  const duel = (t, a, b) => {
    const m = Math.max(a, b) || 1;
    return `<div class="duel"><b class="${a >= b ? 'win' : ''}">${a.toFixed(1)}</b><span class="t">${t}</span><b class="${b > a ? 'win' : ''}">${b.toFixed(1)}</b>
      <span class="tr"><i class="u" style="width:${(100 * a / m).toFixed(1)}%"></i></span><span class="tr"><i class="h" style="width:${(100 * b / m).toFixed(1)}%"></i></span></div>`;
  };
  return `<div class="card avg"><div class="rowline"><h2>Por jogo</h2><span class="sides"><i class="u"></i>Nós <i class="h"></i>Adversário</span></div>
    ${duel('Pontos', sum(fin, x => x.us) / n, sum(fin, x => x.them) / n)}
    ${nt ? duel('Pontos de 2.ª oportunidade', sum(tracked, x => x.st.sc.us) / nt, sum(tracked, x => x.st.sc.them) / nt) : ''}
    ${nf ? `<dl class="nums"><div><dt>eFG%</dt><dd>${efg(s)}</dd></div><div><dt>TS%</dt><dd>${ts(s)}</dd></div><div><dt>Triplos</dt><dd>${pct(s.tpm, s.tpa)}</dd></div><div><dt>Perdas</dt><dd>${(T('tov') / nf).toFixed(1)}</dd></div></dl>` : ''}
    ${nf && nf < n ? `<p class="hint">Os pontos contam todos os jogos; o resto, os ${nf} com registo ao vivo.</p>` : ''}</div>`;
}

function scorerCard(fin) {
  const by = {};
  fin.forEach(x => Object.entries(x.st.pl).forEach(([id, s]) => { if (P[id] && s.pts) { const b = by[id] || (by[id] = { pts: 0, hi: 0 }); b.pts += s.pts; b.hi = Math.max(b.hi, s.pts); } }));
  const [first, ...rest] = Object.entries(by).sort((a, b) => b[1].pts - a[1].pts).slice(0, 4);
  if (!first) return '';
  const p = P[first[0]], avg = b => (b.pts / fin.length).toFixed(1);
  return `<div class="card scorer"><button class="star" data-g="atleta" data-v="${p.id}"><span class="jersey">${p.num}</span>
      <span><small>Melhor marcadora</small><b>${esc(surname(p))}</b><span class="v">${avg(first[1])} <small>pts por jogo</small></span></span></button>
    <div class="rest">${rest.map(([id, b]) => `<button data-g="atleta" data-v="${id}"><span class="n">${P[id].num}</span><span class="nm">${esc(surname(P[id]))}</span><b>${avg(b)}</b></button>`).join('')}</div></div>`;
}

function gameRows(rows) {
  const flows = new Map(rows.map(x => [x.g.id, flowOf(x.g)]));
  // a mesma escala em todos, cortada nos 20 pontos para os jogos renhidos não ficarem uma linha reta
  const max = Math.min(20, Math.max(10, ...[...flows.values()].filter(Boolean).flatMap(f => f.pts.map(p => Math.abs(p.d)))));
  let month = null;
  return rows.map(x => {
    const { g, us, them } = x, fin = g.status === 'final', key = 'delgame:' + g.id, f = flows.get(g.id), [, m, d] = g.date.split('-');
    const head = g.date.slice(0, 7) !== month ? `<h3>${MONTHS[+m - 1]}</h3>` : ''; month = g.date.slice(0, 7);
    const r = !fin ? 'now' : us > them ? 'w' : us < them ? 'l' : 'e';
    return `${head}<div class="grow ${r} ${g.id === db.meta.currentGameId ? 'on' : ''}">
      <button class="gopen" data-g="open" data-v="${g.id}">
        <span class="gd">${+d}</span><span class="gwl">${{ now: '●', w: 'V', l: 'D', e: 'E' }[r]}</span>
        <span class="gn"><b>${esc(g.opponent)}</b><small>${fin ? '' : '<em>a decorrer</em> · '}${esc(g.comp)} · ${g.home ? 'casa' : 'fora'}${isBox(g) ? ' · boletim' : ''}</small></span>
        <span class="gs">${f ? flowSvg(f, max) : ''}</span>
        <span class="gr"><b class="${us >= them ? 'win' : ''}">${us}</b><i>–</i><b class="${them > us ? 'win' : ''}">${them}</b></span></button>
      ${mode.viewer ? '' : `<button class="gx ${isConfirming(key) ? 'confirm' : ''}" data-g="delete" data-v="${g.id}" aria-label="Apagar o jogo contra ${esc(g.opponent)}">${isConfirming(key) ? 'Apagar?' : '×'}</button>`}</div>`;
  }).join('');
}

export function seasonPage() {
  const G = UI.games;
  const rows = db.games.filter(g => G.filter === 'Todos' || g.comp === G.filter).map(g => { const st = stats(g); return { g, st, us: st.team.pts, them: st.opp }; })
    .sort((a, b) => b.g.date.localeCompare(a.g.date) || (a.g.status === 'final') - (b.g.status === 'final'));
  const fin = rows.filter(x => x.g.status === 'final').reverse();
  const head = `<div class="pagehead"><h1>Jogos</h1><span class="seg">${['Todos', ...TEAMS].map(c => `<button data-g="filter" data-v="${c}" aria-pressed="${G.filter === c}">${c}</button>`).join('')}</span>
    ${G.creating || mode.viewer ? '' : '<button class="btn-sm go new" data-g="new">+ Novo jogo</button>'}</div>`;
  if (!rows.length) return head + `<div class="card"><h2>Ainda sem jogos${G.filter === 'Todos' ? '' : ' dos ' + esc(G.filter)}</h2><p class="hint">${mode.viewer ? 'Aparecem aqui assim que forem registados.' : 'Cria o primeiro em “+ Novo jogo”: ao vivo, ou só com o boletim.'}</p></div>`;
  return head + hero(rows[0])
    + (fin.length ? `<div class="trio">${formCard(fin)}${averagesCard(fin)}${scorerCard(fin)}</div>` : '')
    + `<div class="card glist"><div class="rowline"><h2>Todos os jogos</h2><span class="hint">O desenho é a diferença no marcador: para cima vamos à frente, para baixo vamos atrás.</span></div>${gameRows(rows)}${mode.viewer && fin.length < rows.length ? '<p class="hint">Os jogos a decorrer vão-se atualizando sozinhos enquanto a app está aberta.</p>' : ''}</div>`;
}
