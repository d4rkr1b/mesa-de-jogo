import { db, P, UI, app, save, TEAMS, surname, short } from '../state.js';
import { $, esc, fmtDate, pct, sgn, pmCls, qLabel, pc, toast, shareFile } from '../util.js';
import { preloadReport, reportModule } from '../pdf.js';
import { teamAnalysis, zoneTable } from '../analysis.js';
import { playedIn } from '../stats.js';
import { ZONES, courtLines, mark } from '../court.js';

/* Aba Análise: dados avançados de uma equipa (Sub18, Sub22, Seniores) e das suas jogadoras, só com os jogos terminados. */

// cores dos gráficos (validadas para daltonismo sobre o fundo escuro): nós a laranja, o adversário a azul
const C_US = '#D4882C', C_THEM = '#5A93E8';
const f1 = v => v == null || !isFinite(v) ? '–' : (Math.abs(v) < .05 ? 0 : v).toFixed(1);
const s1 = v => v == null || !isFinite(v) ? '–' : (v >= .05 ? '+' : '') + f1(v);
const cls = v => v == null ? '' : pmCls(Math.round(v * 10));
const games = n => `${n} ${n === 1 ? 'jogo' : 'jogos'}`;
const tile = (v, k, c = '') => `<div class="tile"><div class="v ${c}">${v}</div><div class="k">${k}</div></div>`;

function defaultTeam() {
  const last = db.games.filter(g => g.status === 'final' && TEAMS.includes(g.comp)).sort((a, b) => b.date.localeCompare(a.date))[0];
  return last ? last.comp : TEAMS[0];
}

export function render() {
  const A = UI.ana;
  if (!TEAMS.includes(A.team)) A.team = defaultTeam();
  const an = teamAnalysis(A.team);
  charts = {};
  const nb = an.n - an.nl;
  const head = `<div class="card"><div class="rowline" style="margin:0"><h2>Análise</h2>
      <span class="btnrow"><span class="seg big-seg">${TEAMS.map(t => `<button data-n="team" data-v="${t}" aria-pressed="${A.team === t}">${t}</button>`).join('')}</span>
      <span class="seg big-seg">${[['equipa', 'Equipa'], ['jogadoras', 'Jogadoras']].map(([k, v]) => `<button data-n="sub" data-v="${k}" aria-pressed="${A.sub === k}">${v}</button>`).join('')}</span></span></div>
      ${an.n ? `<p class="hint" style="margin:8px 0 0">${games(an.n)} terminados dos ${esc(A.team)}${nb ? ` · ${an.nl} com registo ao vivo, ${nb} só com boletim` : ''}</p>` : ''}</div>`;
  let body;
  if (!an.n) body = `<div class="card"><p class="hint" style="margin:0">Ainda não há jogos terminados dos ${esc(A.team)}. A análise aparece quando terminares o primeiro.</p></div>`;
  else if (A.sub === 'jogadoras') {
    const r = A.sel && an.players.find(x => x.id === A.sel && P[x.id]);
    if (!r) A.sel = null;
    body = r ? playerView(an, r) : playersTable(an);
  } else body = teamView(an);
  $('v-ana').innerHTML = head + body;
}

/* ---------- Equipa ---------- */

function teamView(an) {
  const F = an.all, n = an.n, nl = an.nl;
  const live = nl < n ? ` · ${games(nl)} com registo` : '';
  const results = `<div class="card"><h2>Resultados e eficiência</h2><div class="tiles">
      ${tile(`${an.w}–${an.l}`, `Vitórias–derrotas (${games(n)})`)}
      ${tile(f1(an.ptsFor / n), 'Pontos marcados por jogo')}
      ${tile(f1(an.ptsAg / n), 'Pontos sofridos por jogo')}
      ${tile(s1((an.ptsFor - an.ptsAg) / n), 'Saldo por jogo', cls(an.ptsFor - an.ptsAg))}
      ${nl ? tile(f1(F.ortg), `Pontos marcados por 100 posses${live}`) + tile(f1(F.drtg), `Pontos sofridos por 100 posses${live}`)
        + tile(s1(F.ortg - F.drtg), `Saldo por 100 posses${live}`, cls(F.ortg - F.drtg)) + tile(f1(F.pace), `Ritmo: posses por jogo${live}`) : ''}
    </div>
    <p class="legend">Por 100 posses compara jogos com ritmos diferentes. Posses (estimativa) = lançamentos de campo − ressaltos ofensivos + perdas de bola + 0,44 × lances livres; as do adversário contam-se iguais às nossas.${nl ? '' : ' Os números por posse precisam de jogos com registo ao vivo.'}</p></div>`;
  if (!nl) return results + periodsCard(an) + evolutionCard(an);
  return insightsCard(an) + results + factorsCard(an) + periodsCard(an) + shotsCard(an.shots, an.nl, 'Lançamento da equipa') + lineupsCard(an) + evolutionCard(an);
}

const FACTORS = [
  ['efg', 'no lançamento (eFG%)', .4], ['tov', 'nas perdas de bola (% de posses perdidas)', .25],
  ['orb', 'nos ressaltos ofensivos (% dos lançamentos falhados)', .2], ['ftr', 'nos lances livres (LL marcados por lançamento de campo)', .15]
];

function insightsCard(an) {
  const out = [], W = an.inWins, L = an.inLosses;
  // o fator que mais separa vitórias e derrotas (pesos de Dean Oliver: 40/25/20/15)
  if (W.n && L.n) {
    const gaps = FACTORS.filter(([k]) => W[k] != null && L[k] != null).map(([k, t, w]) => ({ k, t, d: Math.abs(W[k] - L[k]) * w })).sort((a, b) => b.d - a.d);
    if (gaps.length) {
      const g = gaps[0];
      out.push({ c: '', t: `A maior diferença entre vitórias e derrotas está ${g.t}: ${pc(W[g.k])} nas vitórias, ${pc(L[g.k])} nas derrotas.` });
    }
  }
  const ps = an.periods.filter(p => p.q <= 4 && p.n);
  if (ps.length > 1) {
    const d = p => (p.us - p.them) / p.n, best = ps.reduce((a, p) => d(p) > d(a) ? p : a), worst = ps.reduce((a, p) => d(p) < d(a) ? p : a);
    out.push({ c: d(worst) < 0 ? 'warn' : '', t: `Melhor período: ${qLabel(best.q)} (${s1(d(best))} por jogo). ${d(worst) < 0 ? 'Pior' : 'Mais fraco'}: ${qLabel(worst.q)} (${s1(d(worst))} por jogo).` });
  }
  const z = Object.entries(an.zones).filter(([, v]) => v.a >= 8).map(([k, v]) => ({ k, v, e: v.m * (k === 'c3' || k === 'a3' ? 3 : 2) / v.a })).sort((a, b) => b.e - a.e);
  if (z.length > 1) out.push({ c: '', t: `Zona mais rentável: ${ZONES[z[0].k].toLowerCase()} (${z[0].e.toFixed(2)} pts por lançamento). A menos rentável: ${ZONES[z[z.length - 1].k].toLowerCase()} (${z[z.length - 1].e.toFixed(2)}).` });
  const lu = an.lineups.filter(l => l.poss >= 10).sort((a, b) => (b.for - b.against) / b.poss - (a.for - a.against) / a.poss);
  if (lu.length) out.push({ c: 'good', t: `Quinteto com melhor saldo por posse: ${nums(lu[0])} (${s1(100 * (lu[0].for - lu[0].against) / lu[0].poss)} por 100 posses em ~${Math.round(lu[0].poss)} posses).` });
  const pl = an.players.filter(r => P[r.id] && r.on.poss >= 20);
  const us = pl.filter(r => r.usage != null).sort((a, b) => b.usage - a.usage)[0];
  if (us) out.push({ c: '', t: `Quem mais termina as posses em campo: #${P[us.id].num} ${esc(short(P[us.id]))} (uso de ${pc(us.usage)}).` });
  const oo = pl.filter(r => r.offNet != null && r.off.poss >= 20).sort((a, b) => (b.onNet - b.offNet) - (a.onNet - a.offNet))[0];
  if (oo && oo.onNet - oo.offNet > 0) out.push({ c: 'good', t: `Maior diferença com ela em campo: #${P[oo.id].num} ${esc(short(P[oo.id]))} (${s1(oo.onNet)} por 100 posses em campo, ${s1(oo.offNet)} fora).` });
  return out.length ? `<div class="card"><h2>Leitura automática</h2><ul class="insights">${out.map(i => `<li class="${i.c}">${i.t}</li>`).join('')}</ul></div>` : '';
}

function factorsCard(an) {
  const cols = [['Época', an.all], [`Nas vitórias (${an.inWins.n})`, an.inWins], [`Nas derrotas (${an.inLosses.n})`, an.inLosses]];
  const row = (label, f) => `<tr><td>${label}</td>${cols.map(([, F]) => `<td>${F.n ? f(F) : '–'}</td>`).join('')}</tr>`;
  const per = (a, n) => n ? f1(a / n) : '–';
  return `<div class="card"><h2>Os quatro fatores</h2><div class="tablewrap"><table>
    <thead><tr><th></th>${cols.map(([h]) => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>
      ${row('<b>1.</b> eFG% (lançamento efetivo)', F => pc(F.efg))}
      ${row('<b>2.</b> Posses perdidas', F => pc(F.tov))}
      ${row('<b>3.</b> Ressaltos ofensivos (dos lançamentos falhados)', F => pc(F.orb))}
      ${row('<b>4.</b> LL marcados por lançamento de campo', F => pc(F.ftr))}
      ${row('TS% (eficiência real)', F => pc(F.ts))}
      ${row('Ressaltos defensivos (dos ressaltos no nosso cesto)', F => F.nt ? pc(F.drb) : '–')}
      ${row('Pontos de 2.ª oportunidade por jogo', F => per(F.scUs, F.n))}
      ${row('Pontos de 2.ª oportunidade sofridos por jogo', F => F.nt ? per(F.scThem, F.nt) : '–')}
      ${row('Pontos marcados por 100 posses', F => f1(F.ortg))}
      ${row('Pontos sofridos por 100 posses', F => f1(F.drtg))}
    </tbody></table></div>
    <p class="legend">Os quatro fatores são o que mais explica ganhar ou perder, por esta ordem de peso: lançar bem, não perder a bola, ganhar ressaltos ofensivos e ir à linha de lance livre. Usam só os jogos com registo ao vivo; os ressaltos defensivos e a 2.ª oportunidade sofrida usam só os jogos em que se registaram os ressaltos ofensivos do adversário.</p></div>`;
}

function periodsCard(an) {
  if (!an.periods.length) return '';
  const rows = an.periods.map(p => {
    const d = (p.us - p.them) / p.n;
    return `<tr><td>${p.q > 4 ? 'Prolongamento' : qLabel(p.q) + ' período'}</td><td>${f1(p.us / p.n)}</td><td>${f1(p.them / p.n)}</td><td class="${cls(d)}">${s1(d)}</td><td>${p.won}–${p.lost}</td><td>${p.n}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Por período</h2><div class="tablewrap"><table>
    <thead><tr><th>Período</th><th>Marcados</th><th>Sofridos</th><th>Saldo</th><th>Ganhos–perdidos</th><th>Jogos</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="legend">Média por jogo. Os jogos só com boletim entram se tiverem os parciais.</p></div>`;
}

function shotsCard(shots, n, title) {
  if (!shots.length) return '';
  const z = zoneTable(shots), m = shots.filter(e => e.made).length;
  const rows = Object.keys(ZONES).map(k => {
    const v = z[k], pv = k === 'c3' || k === 'a3' ? 3 : 2;
    return `<tr><td>${ZONES[k]}</td><td>${v.m}/${v.a}</td><td>${pct(v.m, v.a)}</td><td>${v.a ? (v.m * pv / v.a).toFixed(2) : '–'}</td><td>${pct(v.a, shots.length)}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>${title}</h2><div class="shotlayout">
    <svg class="dense" viewBox="-2 -2 154 144" aria-label="Mapa de lançamentos">${courtLines()}${shots.map(e => mark(e)).join('')}</svg>
    <div>
      <div class="tiles" style="margin-bottom:12px">${tile(`${m}/${shots.length}`, `Lançamentos de campo · ${pct(m, shots.length)} · ${games(n)}`)}</div>
      <div class="tablewrap"><table><thead><tr><th>Zona</th><th>Conv./Tent.</th><th>%</th><th>Pts/lanç.</th><th>Dos lanç.</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="legend">● cesto · ✕ falhado. "Dos lanç." é a parte dos lançamentos tentados dessa zona. "Pts/lanç." compara zonas com valores diferentes: um triplo a 33% vale o mesmo que um lançamento de 2 a 50%.</p>
    </div></div></div>`;
}

const nums = l => l.on.map(i => P[i] ? P[i].num : '?').join('-');

function lineupsCard(an) {
  const played = an.lineups.filter(l => l.for || l.against || l.poss > 0);
  let lu = played.filter(l => l.poss >= 5);
  const few = !lu.length;
  if (few) lu = played;
  lu.sort((a, b) => (b.for - b.against) - (a.for - a.against) || b.poss - a.poss);
  const rest = played.filter(l => !lu.includes(l));
  const sumOf = (list, k) => list.reduce((s, l) => s + l[k], 0);
  const F = an.all, tot = `<tr class="tot"><td>Total · ${played.length} ${played.length === 1 ? 'quinteto' : 'quintetos'}</td><td></td><td>${Math.round(F.poss)}</td><td>${F.t.pts}</td><td>${F.against}</td><td class="${pmCls(F.t.pts - F.against)}">${sgn(F.t.pts - F.against)}</td><td>${F.poss >= 1 ? s1(100 * (F.t.pts - F.against) / F.poss) : '–'}</td></tr>`;
  const others = rest.length ? (() => {
    const f = sumOf(rest, 'for'), a = sumOf(rest, 'against'), p = sumOf(rest, 'poss');
    return `<tr class="dim"><td>Outros ${rest.length} ${rest.length === 1 ? 'quinteto' : 'quintetos'} <span class="hint">(menos de 5 posses cada)</span></td><td></td><td>${Math.max(0, Math.round(p))}</td><td>${f}</td><td>${a}</td><td>${sgn(f - a)}</td><td>${p >= 1 ? s1(100 * (f - a) / p) : '–'}</td></tr>`;
  })() : '';
  const rows = lu.map(l => {
    const d = l.for - l.against;
    return `<tr><td><span class="nn">${l.on.map(i => P[i] ? P[i].num : '?').join(' · ')}</span><span class="hint">${l.on.map(i => P[i] ? esc(surname(P[i])) : '').join(', ')}</span></td><td>${l.games}</td><td>${Math.max(0, Math.round(l.poss))}</td><td>${l.for}</td><td>${l.against}</td><td class="${pmCls(d)}">${sgn(d)}</td><td>${l.poss >= 1 ? s1(100 * d / l.poss) : '–'}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Quintetos da época</h2><div class="tablewrap"><table>
    <thead><tr><th>Quinteto</th><th>Jogos</th><th>Posses</th><th>Marcados</th><th>Sofridos</th><th>+/−</th><th>Saldo / 100 posses</th></tr></thead>
    <tbody>${rows ? rows + others + tot : '<tr><td colspan="7">Sem dados ainda.</td></tr>'}</tbody></table></div>
    <p class="legend">Soma de todos os jogos com registo ao vivo.${few ? '' : ' Aparecem à parte os quintetos com pelo menos 5 posses juntas; os outros juntam-se numa linha.'} Os marcados e sofridos de todos os quintetos somam os pontos da época. Com poucas posses, o saldo por 100 posses muda muito de jogo para jogo.</p></div>`;
}

function evolutionCard(an) {
  const labels = an.games.map(x => ({ s: fmtDate(x.g.date), t: `${fmtDate(x.g.date)} · vs ${x.g.opponent}` }));
  const pts = lineChart('team-pts', labels, [
    { name: 'Marcados', color: C_US, vals: an.games.map(x => x.st.team.pts) },
    { name: 'Sofridos', color: C_THEM, vals: an.games.map(x => x.st.opp) }
  ]);
  const ef = an.nl ? lineChart('team-efg', labels, [
    { name: 'eFG%', color: C_US, vals: an.games.map(x => x.box || !x.st.team.fga ? null : Math.round(100 * (x.st.team.fgm + .5 * x.st.team.tpm) / x.st.team.fga)) }
  ], { unit: '%' }) : '';
  const rows = an.games.slice().reverse().map(({ g, st, box }) => {
    const t = st.team, p = box ? 0 : t.fga - t.orb + t.tov + .44 * t.fta, res = t.pts > st.opp ? 'w' : t.pts < st.opp ? 'l' : '';
    const dash = '<span class="hint">–</span>';
    return `<tr class="click" data-n="open" data-v="${g.id}"><td>${fmtDate(g.date)}</td><td style="text-align:left">${esc(g.opponent)}${box ? ' <span class="hint">boletim</span>' : ''}</td>
      <td><span class="wl ${res}">${res === 'w' ? 'V' : res === 'l' ? 'D' : 'E'}</span>${t.pts}–${st.opp}</td>
      <td>${box ? dash : pct(t.fgm + .5 * t.tpm, t.fga)}</td><td>${box ? dash : Math.round(p)}</td><td>${box || p < 1 ? dash : f1(100 * t.pts / p)}</td><td>${box || p < 1 ? dash : f1(100 * st.opp / p)}</td><td>${box ? dash : t.tov}</td><td>${box ? dash : t.orb}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Evolução jogo a jogo</h2>
    <div class="label" style="margin-bottom:6px">Pontos marcados e sofridos</div>${pts}
    ${ef ? `<div class="label" style="margin:14px 0 6px">eFG% por jogo${an.nl < an.n ? ' · só jogos com registo ao vivo' : ''}</div>${ef}` : ''}
    <div class="tablewrap" style="margin-top:14px"><table>
      <thead><tr><th>Data</th><th style="text-align:left">Adversário</th><th>Resultado</th><th>eFG%</th><th>Posses</th><th>Pts / 100</th><th>Sofr. / 100</th><th>PB</th><th>RO</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="legend">Toca num ponto do gráfico para ver os números desse jogo, ou num jogo da tabela para abrir a ficha.</p></div>`;
}

/* ---------- Jogadoras ---------- */

function line(r) {
  const n = r.n, nl = r.nl, a = r.all, l = r.lv;
  return {
    r, p: P[r.id], n, nl, num: P[r.id].num,
    pts: a.pts / n,
    efg: l.fga ? (l.fgm + .5 * l.tpm) / l.fga : null,
    ts: l.fga + l.fta ? l.pts / (2 * (l.fga + .44 * l.fta)) : null,
    reb: nl ? (l.orb + l.drb) / nl : null, ast: nl ? l.ast / nl : null, tov: nl ? l.tov / nl : null,
    astTov: !nl ? null : l.tov ? l.ast / l.tov : l.ast ? 99 : null,
    pm: a.pm / n, usage: r.usage, onNet: r.onNet, offNet: r.offNet,
    diff: r.onNet != null && r.offNet != null ? r.onNet - r.offNet : null
  };
}
const astTovTxt = x => x.astTov == null ? '–' : x.r.lv.tov ? x.astTov.toFixed(1) : '<span class="hint">sem PB</span>';

const COLS = [
  ['num', 'Jogadora'], ['n', 'J'], ['pts', 'PTS'], ['efg', 'eFG%'], ['ts', 'TS%'], ['reb', 'RT'], ['ast', 'AST'], ['tov', 'PB'],
  ['astTov', 'AST/PB'], ['pm', '+/−'], ['usage', 'Uso'], ['onNet', 'Em campo'], ['offNet', 'Fora'], ['diff', 'Dif.']
];

function playersTable(an) {
  // a coluna dos jogos com registo só aparece quando há jogos só com boletim
  const hasBox = an.n > an.nl, cols = hasBox ? [...COLS.slice(0, 2), ['nl', 'J reg.'], ...COLS.slice(2)] : COLS;
  const A = UI.ana, key = cols.some(([k]) => k === A.sort) ? A.sort : 'pts';
  const rows = an.players.filter(r => P[r.id]).map(line);
  const v = x => x[key] == null ? -Infinity : x[key];
  rows.sort((a, b) => key === 'num' ? a.num - b.num : v(b) - v(a) || a.num - b.num);
  const body = rows.map(x => `<tr class="click" data-n="sel" data-v="${x.r.id}">
    <td><span class="nn">${x.num}</span>${esc(x.p.name)}</td><td>${x.n}</td>${hasBox ? `<td>${x.nl}</td>` : ''}<td>${f1(x.pts)}</td><td>${pc(x.efg)}</td><td>${pc(x.ts)}</td>
    <td>${f1(x.reb)}</td><td>${f1(x.ast)}</td><td>${f1(x.tov)}</td><td>${astTovTxt(x)}</td><td class="${cls(x.pm)}">${s1(x.pm)}</td>
    <td>${pc(x.usage)}</td><td class="${cls(x.onNet)}">${s1(x.onNet)}</td><td class="${cls(x.offNet)}">${s1(x.offNet)}</td><td class="${cls(x.diff)}">${s1(x.diff)}</td></tr>`).join('');
  return `<div class="card"><div class="rowline"><h2>Jogadoras · ${esc(A.team)}</h2><span class="hint">médias por jogo · toca no título de uma coluna para ordenar</span></div>
    <div class="tablewrap"><table class="anatable">
      <thead><tr>${cols.map(([k, h]) => `<th data-n="sort" data-v="${k}" class="sort ${key === k ? 'on' : ''}">${h}</th>`).join('')}</tr></thead>
      <tbody>${body || `<tr><td colspan="${cols.length}">Sem dados ainda.</td></tr>`}</tbody></table></div>
    <p class="legend">J jogos${hasBox ? ' · J reg. jogos com registo ao vivo' : ''} · PTS e +/− contam todos os jogos; eFG%, TS%, RT ressaltos, AST assistências, PB perdas de bola e AST/PB só os jogos com registo ao vivo ·
      <b>Uso</b>: parte das posses da equipa que acabam nela (lançamento, lance livre ou perda) enquanto está em campo ·
      <b>Em campo</b> e <b>Fora</b>: saldo da equipa por 100 posses com ela em campo e sem ela · <b>Dif.</b> a diferença entre os dois.
      Toca numa jogadora para ver a análise dela nesta equipa.</p></div>`;
}

function playerView(an, r) {
  const x = line(r), p = x.p, A = UI.ana;
  preloadReport();
  // outras equipas com jogos terminados em que jogou: o relatório PDF junta-as todas
  const others = [...new Set(db.games.filter(g => g.status === 'final' && g.comp !== A.team && playedIn(g, p.id)).map(g => g.comp))];
  const head = `<div class="card ficha-head">
      <span class="bignum">${p.num}</span>
      <div style="min-width:0;flex:1"><h2 style="margin:0 0 4px">${esc(p.name)}</h2>
        <div class="hint" style="font-size:14px">${esc(A.team)} · ${games(x.n)}${x.nl < x.n ? ` (${x.nl} com registo ao vivo)` : ''}</div></div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
        <button class="btn-sm" data-n="back">← Todas as jogadoras</button>
        <span class="btnrow"><button class="btn-sm" data-n="ficha" data-v="${p.id}">Ficha da atleta</button><button class="btn-sm go" data-n="pdf" data-v="${p.id}">Relatório PDF</button></span>
      </div></div>`;
  const tiles = `<div class="card"><div class="tiles">
      ${tile(f1(x.pts), 'Pontos por jogo')}
      ${tile(pc(x.efg), 'eFG% (lançamento efetivo)')}
      ${tile(pc(x.ts), 'TS% (eficiência real)')}
      ${tile(pc(x.usage), 'Uso (posses que acabam nela)')}
      ${tile(f1(x.reb), 'Ressaltos por jogo')}
      ${tile(f1(x.ast), 'Assistências por jogo')}
      ${tile(f1(x.tov), 'Perdas de bola por jogo')}
      ${tile(s1(x.pm), '+/− por jogo', cls(x.pm))}
      ${tile(s1(x.onNet), `Saldo por 100 posses em campo (~${Math.max(0, Math.round(r.on.poss))} posses)`, cls(x.onNet))}
      ${tile(s1(x.offNet), 'Saldo por 100 posses sem ela', cls(x.offNet))}
      ${tile(s1(x.diff), 'Diferença com e sem ela em campo', cls(x.diff))}
    </div>
    <p class="legend">Só os jogos dos ${esc(A.team)}. Pontos e +/− contam todos os jogos; o resto, só os jogos com registo ao vivo.${others.length ? ` O relatório PDF junta os jogos de todas as equipas em que jogou (${[A.team, ...others].map(esc).join(', ')}).` : ''}</p></div>`;
  const lines = r.lines;
  const labels = lines.map(l => ({ s: fmtDate(l.g.date), t: `${fmtDate(l.g.date)} · vs ${l.g.opponent}` }));
  const chartPts = lineChart('pl-pts', labels, [{ name: 'Pontos', color: C_US, vals: lines.map(l => l.s.pts) }]);
  const chartEfg = r.nl ? lineChart('pl-efg', labels, [{ name: 'eFG%', color: C_US, vals: lines.map(l => l.box || !l.s.fga ? null : Math.round(100 * (l.s.fgm + .5 * l.s.tpm) / l.s.fga)) }], { unit: '%' }) : '';
  const evo = `<div class="card"><h2>Evolução jogo a jogo</h2>
    <div class="label" style="margin-bottom:6px">Pontos por jogo</div>${chartPts}
    ${chartEfg ? `<div class="label" style="margin:14px 0 6px">eFG% por jogo · só jogos com registo ao vivo em que lançou</div>${chartEfg}` : ''}</div>`;
  const shots = an.live.flatMap(l => l.g.events.filter(e => e.t === 'shot' && e.p === r.id));
  const dash = '<span class="hint">–</span>';
  const rows = lines.slice().reverse().map(({ g, st, box, s }) => {
    const res = st.team.pts > st.opp ? 'w' : st.team.pts < st.opp ? 'l' : '';
    return `<tr class="click" data-n="open" data-v="${g.id}"><td>${fmtDate(g.date)}</td><td style="text-align:left">${esc(g.opponent)}${box ? ' <span class="hint">boletim</span>' : ''}</td>
      <td><span class="wl ${res}">${res === 'w' ? 'V' : res === 'l' ? 'D' : 'E'}</span>${st.team.pts}–${st.opp}</td>
      <td>${s.pts}</td><td>${box ? s.fgm + '/' + dash : s.fgm + '/' + s.fga}</td><td>${box ? s.tpm + '/' + dash : s.tpm + '/' + s.tpa}</td><td>${s.ftm}/${s.fta}</td>
      <td>${box ? dash : s.orb + s.drb}</td><td>${box ? dash : s.ast}</td><td>${box ? dash : s.tov}</td><td>${s.pf}</td><td class="${pmCls(s.pm)}">${sgn(s.pm)}</td></tr>`;
  }).join('');
  const log = `<div class="card"><h2>Jogos · ${esc(A.team)}</h2><div class="tablewrap"><table>
    <thead><tr><th>Data</th><th style="text-align:left">Adversário</th><th>Resultado</th><th>PTS</th><th>LC</th><th>3P</th><th>LL</th><th>RT</th><th>AST</th><th>PB</th><th>FP</th><th>+/−</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <p class="legend">Toca num jogo para abrir a ficha desse jogo.</p></div>`;
  return head + tiles + evo + shotsCard(shots, r.nl, 'Lançamento') + log;
}

/* ---------- Gráfico de linhas ----------
   Um só eixo; legenda quando há mais de uma série; o valor do último jogo ao lado da linha;
   tocar ou passar o rato mostra os números desse jogo. Os jogos sem o número (ex.: boletim no eFG%) ficam em branco. */
let charts = {};
const CH = 190, CL = 36, CR = 46, CT = 12, CB = 24;
// desenhado à largura real do cartão (altura fixa), para o texto ficar sempre do mesmo tamanho
const chartWidth = () => { const w = $('v-ana').clientWidth; return w ? Math.max(300, Math.min(1100, w - 34)) : 640; };

function lineChart(id, labels, series, { unit = '' } = {}) {
  const CW = chartWidth();
  const all = series.flatMap(s => s.vals).filter(v => v != null);
  if (!all.length) return '<p class="hint">Sem dados ainda.</p>';
  const max = Math.max(...all, 1);
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find(s => max / s <= 4) || 100;
  const top = Math.ceil(max / step) * step;
  const n = labels.length, w = CW - CL - CR, dx = n > 1 ? w / (n - 1) : w;
  const X = i => n > 1 ? CL + i * dx : CL + w / 2;
  const Y = v => CT + (CH - CT - CB) * (1 - v / top);
  charts[id] = { labels, series, unit, n, dx, X, W: CW };
  let svg = '';
  for (let v = 0; v <= top; v += step) svg += `<line class="cg" x1="${CL}" x2="${CW - CR}" y1="${Y(v)}" y2="${Y(v)}"/><text class="cy" x="${CL - 6}" y="${Y(v) + 4}" text-anchor="end">${v}${unit}</text>`;
  const every = Math.ceil(n / 8);
  labels.forEach((l, i) => { if (i % every === 0 || i === n - 1) svg += `<text class="cx" x="${X(i)}" y="${CH - 6}" text-anchor="middle">${esc(l.s)}</text>`; });
  svg += `<line class="xh" x1="0" x2="0" y1="${CT}" y2="${CH - CB}" visibility="hidden"/>`;
  series.forEach(s => {
    let d = '', pen = false;
    s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
    svg += `<path class="cl" d="${d}" stroke="${s.color}"/>`;
    s.vals.forEach((v, i) => { if (v != null) svg += `<circle class="cm" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4" fill="${s.color}"/>`; });
  });
  // valor do último jogo, só se as séries não ficarem por cima umas das outras
  const ends = series.map(s => s.vals[n - 1]).filter(v => v != null);
  const apart = ends.every((v, i) => ends.every((u, j) => i === j || Math.abs(Y(v) - Y(u)) >= 13));
  if (apart) series.forEach(s => { const v = s.vals[n - 1]; if (v != null) svg += `<text class="cv" x="${X(n - 1) + 9}" y="${Y(v) + 4}">${v}${unit}</text>`; });
  labels.forEach((_, i) => {
    const x0 = Math.max(CL - 10, X(i) - dx / 2), x1 = Math.min(CW - CR + 10, X(i) + dx / 2);
    svg += `<rect class="chit" data-ci="${i}" x="${x0}" y="0" width="${Math.max(1, x1 - x0)}" height="${CH}"/>`;
  });
  const legend = series.length > 1 ? `<div class="clegend">${series.map(s => `<span><i style="border-color:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chart" data-chart="${id}">${legend}<svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${esc(series.map(s => s.name).join(' e '))} por jogo">${svg}</svg><div class="ctip" hidden></div></div>`;
}

function showTip(hit) {
  const box = hit.closest('.chart'), c = charts[box.dataset.chart]; if (!c) return;
  const i = +hit.dataset.ci, svg = box.querySelector('svg'), tip = box.querySelector('.ctip'), xh = box.querySelector('.xh');
  xh.setAttribute('x1', c.X(i)); xh.setAttribute('x2', c.X(i)); xh.setAttribute('visibility', 'visible');
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 'th'; h.textContent = c.labels[i].t; tip.appendChild(h);
  c.series.forEach(s => {
    const row = document.createElement('div'); row.className = 'tr';
    const k = document.createElement('i'); k.style.borderColor = s.color;
    const b = document.createElement('b'); b.textContent = s.vals[i] == null ? '–' : s.vals[i] + c.unit;
    const t = document.createElement('span'); t.textContent = s.name;
    row.append(k, b, t); tip.appendChild(row);
  });
  tip.hidden = false;
  const scale = svg.getBoundingClientRect().width / c.W, px = c.X(i) * scale, wrap = box.getBoundingClientRect().width;
  const left = px > wrap * .6 ? px - tip.offsetWidth - 12 : px + 12;
  tip.style.left = Math.max(0, left) + 'px';
  tip.style.top = (box.querySelector('.clegend') ? 22 : 0) + 'px';
}
function hideTips(except) {
  $('v-ana').querySelectorAll('.chart').forEach(b => {
    if (b === except) return;
    b.querySelector('.ctip').hidden = true;
    b.querySelector('.xh').setAttribute('visibility', 'hidden');
  });
}

function openGame(id) {
  if (!db.games.some(g => g.id === id)) return;
  db.meta.currentGameId = id; save('meta');
  Object.assign(UI, { selected: null, pending: null, subMode: false, running: false, shotFilter: 'team' });
  UI.view = 'box';
}

export function init() {
  const v = $('v-ana');
  v.addEventListener('click', e => {
    const b = e.target.closest('[data-n]'); if (!b) return;
    const A = UI.ana, a = b.dataset.n, val = b.dataset.v;
    if (a === 'team') { A.team = val; A.sel = null; }
    else if (a === 'sub') { A.sub = val; A.sel = null; }
    else if (a === 'sort') { A.sort = val; app.render(); return; }
    else if (a === 'sel') A.sel = val;
    else if (a === 'back') A.sel = null;
    else if (a === 'ficha') { Object.assign(UI.atl, { sub: 'plantel', sel: val, editing: null }); UI.view = 'atl'; }
    else if (a === 'open') openGame(val);
    else if (a === 'pdf') {
      const mod = reportModule();
      if (!mod) { preloadReport(); toast('A preparar o relatório… toca outra vez daqui a um segundo.'); return; }
      const { blob, name } = mod.buildPlayerSeasonReport(val);
      shareFile(blob, name, 'Relatório descarregado');
      return;
    }
    else return;
    app.render(); window.scrollTo(0, 0); v.scrollTop = 0;
  });
  const hover = e => {
    const hit = e.target.closest && e.target.closest('.chit');
    if (hit) { hideTips(hit.closest('.chart')); showTip(hit); } else hideTips();
  };
  v.addEventListener('pointermove', hover);
  v.addEventListener('pointerdown', hover);
  v.addEventListener('pointerleave', () => hideTips());
  // ao rodar o iPad, volta a desenhar os gráficos à nova largura
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (UI.view === 'ana') app.render(); }, 200); });
}
