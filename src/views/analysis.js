import { db, P, UI, app, save, TEAMS, surname, short, mode } from '../state.js';
import { $, esc, fmtDate, pct, sgn, pmCls, qLabel, pc, toast, shareFile } from '../util.js';
import { preloadReport, reportModule } from '../pdf.js';
import { teamAnalysis, FAST, LEAD, leaders, gameRecords, CLOSE, closeMoments, pointSources, zoneTable } from '../analysis.js';
import { playedIn } from '../stats.js';
import { ZONES, FINE, courtLines, mark } from '../court.js';
import { C_US, C_THEM, ZCOLORS, lineChart, bindCharts, shotsCard, flowChart, diffBars, zoneMap, fineTable, pairMatrix, assistNet, scatterChart, pppBars, groupBars } from './charts.js';

/* Aba Análise: dados avançados de uma equipa (Sub18, Sub22, Seniores) e das suas jogadoras, só com os jogos terminados,
   divididos por assunto em separadores (TABS).
   Líderes e recordes, jogos apertados, origem dos pontos e comparar jogadoras: por enquanto só na conta admin. */

const f1 = v => v == null || !isFinite(v) ? '–' : (Math.abs(v) < .05 ? 0 : v).toFixed(1);
const s1 = v => v == null || !isFinite(v) ? '–' : (v >= .05 ? '+' : '') + f1(v);
const cls = v => v == null ? '' : pmCls(Math.round(v * 10));
const games = n => `${n} ${n === 1 ? 'jogo' : 'jogos'}`;
const tile = (v, k, c = '') => `<div class="tile"><div class="v ${c}">${v}</div><div class="k">${k}</div></div>`;

function defaultTeam() {
  const last = db.games.filter(g => g.status === 'final' && TEAMS.includes(g.comp)).sort((a, b) => b.date.localeCompare(a.date))[0];
  return last ? last.comp : TEAMS[0];
}

/* [chave, nome, o que tem, conteúdo, só na conta admin] */
const TABS = [
  ['resumo', 'Resumo', 'Como está a correr a época: resultados, os quatro fatores e a evolução jogo a jogo.', an => summaryView(an)],
  ['periodos', 'Períodos e ritmo', 'Como correm os jogos: cada período, o marcador, o ritmo e a transição.',
    an => periodsCard(an) + flowCard(an) + (an.nl && !mode.viewer ? closeCard(an) : '') + paceCard(an) + transitionCard(an)],
  ['lancamento', 'Lançamento', 'De onde lançamos e onde rende mais.',
    an => (mode.viewer ? '' : sourcesCard(an)) + shotsCard(an.shots, an.nl, 'Lançamento da equipa') + teamZonesCard(an)],
  ['quintetos', 'Quintetos e duplas', 'Quem joga melhor com quem.', an => (an.nl ? lineupsCard(an) : '') + onOffCard(an) + pairsCard(an) + assistCard(an)],
  ['jogadoras', 'Jogadoras', 'Os números de cada uma. Toca numa jogadora para ver a análise dela.', an => playersView(an)],
  ['recordes', 'Líderes e recordes', 'Quem lidera cada categoria e as melhores marcas num jogo.', an => leadersCard(an) + recordsCard(an), true],
  ['comparar', 'Comparar', 'Duas jogadoras lado a lado.', an => compareView(an), true]
];

export function render() {
  const A = UI.ana;
  if (!TEAMS.includes(A.team)) A.team = defaultTeam();
  const tabs = TABS.filter(t => !t[4] || !mode.viewer), cur = tabs.find(([k]) => k === A.sub) || tabs[0];
  A.sub = cur[0];
  const an = teamAnalysis(A.team);
  const nb = an.n - an.nl;
  const head = `<div class="card"><div class="rowline" style="margin:0"><h2>Análise</h2>
      <span class="seg big-seg">${TEAMS.map(t => `<button data-n="team" data-v="${t}" aria-pressed="${A.team === t}">${t}</button>`).join('')}</span></div>
      ${an.n ? `<p class="hint" style="margin:6px 0 0">${an.n} ${an.n === 1 ? 'jogo terminado' : 'jogos terminados'} dos ${esc(A.team)}${nb ? ` · ${an.nl} com registo ao vivo, ${nb} só com boletim` : ''}</p>
      <div class="anatabs" role="group" aria-label="Partes da análise">${tabs.map(([k, v]) => `<button data-n="sub" data-v="${k}" aria-pressed="${A.sub === k}">${v}</button>`).join('')}</div>
      <p class="hint" style="margin:8px 0 0">${cur[2]}</p>` : ''}</div>`;
  let body;
  if (!an.n) body = `<div class="card"><p class="hint" style="margin:0">Ainda não há jogos terminados dos ${esc(A.team)}. A análise aparece quando terminares o primeiro.</p></div>`;
  else body = cur[3](an) || `<div class="card"><p class="hint" style="margin:0">Esta parte precisa de jogos com registo ao vivo, e os ${esc(A.team)} só têm jogos com boletim.</p></div>`;
  $('v-ana').innerHTML = head + body;
}

function playersView(an) {
  const A = UI.ana, r = A.sel && an.players.find(x => x.id === A.sel && P[x.id]);
  if (!r) A.sel = null;
  return r ? playerView(an, r) : playersTable(an) + effCard(an);
}

/* ---------- Resumo ---------- */

function summaryView(an) {
  const F = an.all, n = an.n, nl = an.nl;
  const live = nl < n ? ` · ${games(nl)} com registo` : '';
  const results = `<div class="card"><h2>Resultados e eficiência</h2><div class="tiles">
      ${tile(`${an.w}–${an.l}`, `Vitórias–derrotas (${games(n)})`)}
      ${tile(f1(an.ptsFor / n), 'Pontos marcados por jogo')}
      ${tile(f1(an.ptsAg / n), 'Pontos sofridos por jogo')}
      ${tile(s1((an.ptsFor - an.ptsAg) / n), 'Saldo por jogo', cls(an.ptsFor - an.ptsAg))}
      ${nl ? tile(f1(F.ortg), `Pontos marcados por 100 posses${live}`) + tile(f1(F.drtg), `Pontos sofridos por 100 posses${live}`)
        + tile(s1(F.ortg - F.drtg), `Saldo por 100 posses${live}`, cls(F.ortg - F.drtg)) + tile(f1(F.pace), `Ritmo: posses por 40 minutos${live}`) : ''}
    </div>
    <p class="legend">Por 100 posses compara jogos com ritmos diferentes. Posses (estimativa) = lançamentos de campo − ressaltos ofensivos + perdas de bola + 0,44 × lances livres; as do adversário contam-se iguais às nossas. O ritmo é o número de posses por 40 minutos (cada prolongamento conta 5 minutos).${nl ? '' : ' Os números por posse precisam de jogos com registo ao vivo.'}</p></div>`;
  return (nl ? insightsCard(an) : '') + results + (nl ? factorsCard(an) : '') + evolutionCard(an);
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

const nums = l => l.on.map(i => P[i] ? P[i].num : '?').join('-');

function lineupsCard(an) {
  // só os 5 quintetos que jogaram mais posses juntos; os outros juntam-se numa linha
  const played = an.lineups.filter(l => l.for || l.against || l.poss > 0);
  const lu = played.slice().sort((a, b) => b.poss - a.poss || (b.for - b.against) - (a.for - a.against)).slice(0, 5);
  const rest = played.filter(l => !lu.includes(l));
  const sumOf = (list, k) => list.reduce((s, l) => s + l[k], 0);
  const F = an.all, tot = `<tr class="tot"><td>Total · ${played.length} ${played.length === 1 ? 'quinteto' : 'quintetos'}</td><td></td><td>${Math.round(F.poss)}</td><td>${F.t.pts}</td><td>${F.against}</td><td class="${pmCls(F.t.pts - F.against)}">${sgn(F.t.pts - F.against)}</td><td>${F.poss >= 1 ? s1(100 * (F.t.pts - F.against) / F.poss) : '–'}</td></tr>`;
  const others = rest.length ? (() => {
    const f = sumOf(rest, 'for'), a = sumOf(rest, 'against'), p = sumOf(rest, 'poss');
    return `<tr class="dim"><td>Outros ${rest.length} ${rest.length === 1 ? 'quinteto' : 'quintetos'}</td><td></td><td>${Math.max(0, Math.round(p))}</td><td>${f}</td><td>${a}</td><td>${sgn(f - a)}</td><td>${p >= 1 ? s1(100 * (f - a) / p) : '–'}</td></tr>`;
  })() : '';
  const rows = lu.map(l => {
    const d = l.for - l.against;
    return `<tr><td><span class="nn">${l.on.map(i => P[i] ? P[i].num : '?').join(' · ')}</span><span class="hint">${l.on.map(i => P[i] ? esc(surname(P[i])) : '').join(', ')}</span></td><td>${l.games}</td><td>${Math.max(0, Math.round(l.poss))}</td><td>${l.for}</td><td>${l.against}</td><td class="${pmCls(d)}">${sgn(d)}</td><td>${l.poss >= 1 ? s1(100 * d / l.poss) : '–'}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>Quintetos da época</h2><div class="tablewrap"><table>
    <thead><tr><th>Quinteto</th><th>Jogos</th><th>Posses</th><th>Marcados</th><th>Sofridos</th><th>+/−</th><th>Saldo / 100 posses</th></tr></thead>
    <tbody>${rows ? rows + others + tot : '<tr><td colspan="7">Sem dados ainda.</td></tr>'}</tbody></table></div>
    <p class="legend">Soma de todos os jogos com registo ao vivo. Aparecem os 5 quintetos que jogaram mais posses juntos, do que jogou mais para o que jogou menos; os outros juntam-se numa linha. Os marcados e sofridos de todos os quintetos somam os pontos da época. Com poucas posses, o saldo por 100 posses muda muito de jogo para jogo.</p></div>`;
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

/* ---------- Líderes e recordes da época ---------- */

const who = id => `#${P[id].num} ${esc(short(P[id]))}`;

function leadersCard(an) {
  const by = UI.ana.lead, cats = leaders(an, by).map(c => ({ ...c, rows: c.rows.filter(x => P[x.id]) })).filter(c => c.rows.length);
  if (!cats.length) return '';
  const box = c => {
    const top = c.rows.slice(0, 3), same = c.rows.slice(3).filter(x => x.v === top[2].v).length;
    const fmt = v => by === 'avg' ? f1(v) : String(v);
    return `<div class="lead"><div class="label">${c.t}</div>${top.map((x, i) => `<button data-n="lead" data-v="${x.id}" class="${i ? '' : 'first'}">
      <span class="n">${P[x.id].num}</span><span class="nm">${esc(short(P[x.id]))}</span><b>${fmt(x.v)}</b></button>`).join('')}
      ${same ? `<div class="hint">e mais ${same} com ${fmt(top[2].v)}</div>` : ''}</div>`;
  };
  const mins = [...new Set(cats.map(c => c.min))].filter(m => m > 1), nb = an.n > an.nl;
  return `<div class="card"><div class="rowline"><h2>Líderes da época</h2>
      <div class="seg">${[['avg', 'Média por jogo'], ['tot', 'Total']].map(([k, t]) => `<button data-n="leadby" data-v="${k}" aria-pressed="${by === k}">${t}</button>`).join('')}</div></div>
    <div class="leads">${cats.map(box).join('')}</div>
    <p class="legend">${nb ? 'Pontos, triplos e lances livres (marcados) contam todos os jogos; ressaltos, assistências e roubos, só os jogos com registo ao vivo. ' : 'Triplos e lances livres são os marcados. '}${by === 'avg' && mins.length
      ? `Na média só entra quem jogou pelo menos um terço dos jogos (${mins.sort((a, b) => a - b).join(' ou ')}). ` : ''}Toca numa jogadora para ver a análise dela.</p></div>`;
}

function recordsCard(an) {
  const { best, top } = gameRecords(an);
  const cats = LEAD.filter(c => top[c.k].some(x => P[x.id]));
  if (!cats.length) return '';
  const vs = g => `vs ${esc(g.opponent)} · ${fmtDate(g.date)}`;
  const rows = cats.map(c => {
    const t = top[c.k].filter(x => P[x.id]), x = t[0], more = t.slice(1);
    const eq = more.length === 1 ? ` <span class="hint">${more[0].id === x.id ? 'e outra vez' : `igualado por ${who(more[0].id)}`} (${fmtDate(more[0].g.date)})</span>` : more.length ? ` <span class="hint">igualado mais ${more.length} vezes</span>` : '';
    return `<tr class="click" data-n="open" data-v="${x.g.id}"><td>${c.t}</td><td><b class="rec">${x.v}</b></td><td style="text-align:left">${who(x.id)}${eq}</td><td style="text-align:left">${vs(x.g)}</td></tr>`;
  }).join('');
  const pl = an.players.filter(r => P[r.id]).sort((a, b) => P[a.id].num - P[b.id].num);
  const cell = (r, c) => {
    const b = best[r.id][c.k];
    if (!b) return '<td><span class="hint">–</span></td>';
    if (!b.v) return '<td>0</td>';
    return `<td class="pb" data-n="open" data-v="${b.g.id}" title="${vs(b.g)}"><b class="${b.v === top[c.k][0].v ? 'rec' : ''}">${b.v}</b><span>${fmtDate(b.g.date)}</span></td>`;
  };
  return `<div class="card"><h2>Recordes num jogo</h2>
    <div class="tablewrap"><table><thead><tr><th>Categoria</th><th>Recorde</th><th style="text-align:left">Jogadora</th><th style="text-align:left">Jogo</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="label" style="margin:18px 0 6px">A melhor marca de cada jogadora</div>
    <div class="tablewrap"><table class="anatable"><thead><tr><th>Jogadora</th>${cats.map(c => `<th>${c.ab}</th>`).join('')}</tr></thead>
      <tbody>${pl.map(r => `<tr><td><span class="nn">${P[r.id].num}</span>${esc(short(P[r.id]))}</td>${cats.map(c => cell(r, c)).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="legend">A laranja, o recorde da equipa. ${cats.map(c => `${c.ab} ${c.t.toLowerCase()}`).join(' · ')}.${an.n > an.nl ? ' Os jogos só com boletim contam para os pontos, triplos e lances livres.' : ''} Toca numa marca para abrir esse jogo.</p></div>`;
}

/* ---------- Jogos apertados ---------- */

function closeCard(an) {
  const c = closeMoments(an.live), t = c.team;
  const what = `4.º período ou prolongamento com ${CLOSE} pontos ou menos de diferença`;
  if (!c.games.length) return `<div class="card"><h2>Jogos apertados</h2><p class="hint" style="margin:0">Ainda não houve nenhum jogo com registo ao vivo que chegasse ao ${what}.</p></div>`;
  const efg = s => s.fga ? (s.fgm + .5 * s.tpm) / s.fga : null, n = c.games.length;
  const tiles = tile(`${c.won}–${c.lost}`, `Vitórias–derrotas ${n === 1 ? 'no jogo apertado' : `nos ${n} jogos apertados`} (de ${an.nl} com registo)`)
    + tile(`${t.pts}–${c.against}`, 'Pontos marcados e sofridos nesses momentos', pmCls(t.pts - c.against))
    + tile(pc(efg(t)), `eFG% nesses momentos (${pc(an.all.efg)} na época)`)
    + tile(`${t.ftm}/${t.fta}`, `Lances livres${t.fta ? ` (${pct(t.ftm, t.fta)})` : ''}`)
    + tile(String(t.tov), 'Perdas de bola');
  const rows = c.rows.filter(r => P[r.id]).sort((a, b) => b.pts - a.pts || b.fga - a.fga || b.n - a.n || P[a.id].num - P[b.id].num);
  const ma = (m, a) => a ? `${m}/${a}` : '<span class="hint">–</span>';
  return `<div class="card"><h2>Jogos apertados</h2><div class="tiles" style="margin-bottom:12px">${tiles}</div>
    <div class="tablewrap"><table class="anatable"><thead><tr><th>Jogadora</th><th>J</th><th>PTS</th><th>LC</th><th>3P</th><th>LL</th><th>eFG%</th><th>PB</th><th>+/−</th></tr></thead>
      <tbody>${rows.map(r => `<tr class="click" data-n="lead" data-v="${r.id}"><td><span class="nn">${P[r.id].num}</span>${esc(short(P[r.id]))}</td><td>${r.n}</td><td><b>${r.pts}</b></td><td>${ma(r.fgm, r.fga)}</td><td>${ma(r.tpm, r.tpa)}</td><td>${ma(r.ftm, r.fta)}</td><td>${pc(efg(r))}</td><td>${r.tov}</td><td class="${pmCls(r.pm)}">${sgn(r.pm)}</td></tr>`).join('')}</tbody></table></div>
    <p class="legend">Só as jogadas do ${what}: conta a diferença no marcador no momento de cada jogada. Mostra em quem a equipa confia quando o jogo aperta, quem marca, quem falha e quem perde a bola.
      J jogos em que esteve em campo nesses momentos · LC lançamentos de campo · LL lances livres · PB perdas de bola · +/− o saldo da equipa com ela em campo. São poucas jogadas por jogo: só com vários jogos é que os números dizem alguma coisa. Só os jogos com registo ao vivo.</p></div>`;
}

/* ---------- De onde vêm os pontos ---------- */

function sourcesCard(an) {
  const won = x => x.st.team.pts > x.st.opp, lost = x => x.st.team.pts < x.st.opp;
  const S = pointSources(an.live), W = pointSources(an.live.filter(won)), L = pointSources(an.live.filter(lost));
  if (!S.pts) return '';
  const parts = [['paint', 'No garrafão'], ['mid', 'Média distância'], ['three', 'Triplos'], ['ft', 'Lances livres']];
  const side = [['start', 'Cinco inicial'], ['bench', 'Banco']];
  const bars = list => list.map(([k, label]) => ({
    label, v: S[k] / S.n, vt: f1(S[k] / S.n), sub: n => pct(S[k], S.pts) + (n ? '' : ' dos pontos'),
    tip: { head: label, rows: [{ k: C_US, b: f1(S[k] / S.n), t: 'pontos por jogo' }, { b: pct(S[k], S.pts), t: 'dos pontos da equipa' }, { b: String(S[k]), t: `pontos em ${games(S.n)}` }] }
  }));
  const chart = groupBars('src', [{ title: 'Pontos por jogo', color: C_US, rows: bars(parts) }, { title: 'Cinco inicial e banco', color: C_US, rows: bars(side) }], { aria: 'Pontos por jogo, por origem' });
  const row = ([k, label]) => `<tr><td>${label}</td>${[W, L].map(x => `<td>${f1(x[k] / x.n)}</td><td>${pct(x[k], x.pts)}</td>`).join('')}<td class="${cls(W[k] / W.n - L[k] / L.n)}">${s1(W[k] / W.n - L[k] / L.n)}</td></tr>`;
  const wl = W.n && L.n ? `<div class="label" style="margin:16px 0 6px">Nas vitórias e nas derrotas</div><div class="tablewrap"><table>
      <thead><tr><th>Origem</th><th>Vitórias (${W.n})</th><th>%</th><th>Derrotas (${L.n})</th><th>%</th><th>Dif.</th></tr></thead><tbody>${[...parts, ...side].map(row).join('')}</tbody></table></div>` : '';
  return `<div class="card"><h2>De onde vêm os pontos</h2>${chart}${wl}
    <p class="legend">Os pontos no garrafão são os cestos de 2 marcados dentro da área pintada, e a média distância os outros cestos de 2, pelo sítio marcado no campo. O cinco inicial é quem estava em campo na primeira jogada de cada jogo; o banco são todas as outras.
      ${wl ? 'Na tabela, pontos por jogo e a parte dos pontos da equipa (%); Dif. é o que se marcou a mais nas vitórias. ' : ''}Só os jogos com registo ao vivo. Toca numa barra para ver os números.</p></div>`;
}

/* ---------- Fluxo do marcador ---------- */

function flowCard(an) {
  const live = an.live.filter(x => x.g.events.some(e => (e.t === 'shot' || e.t === 'ft') && e.made || e.t === 'opp'));
  if (!live.length) return '';
  const A = UI.ana, cur = live.find(x => x.g.id === A.flow) || live[live.length - 1];
  const opts = live.slice().reverse().map(x => `<option value="${x.g.id}"${x === cur ? ' selected' : ''}>${fmtDate(x.g.date)} · ${esc(x.g.opponent)} · ${x.st.team.pts}–${x.st.opp}</option>`).join('');
  return `<div class="card"><div class="rowline"><h2>Fluxo do marcador</h2><select class="pick" data-n="flow" aria-label="Jogo">${opts}</select></div>
    ${flowChart('flow', cur.g)}</div>`;
}

/* ---------- Zonas quentes e frias ---------- */

const swatches = (lo = 'Mais fria', hi = 'Mais quente') => `<div class="zlegend"><span>${lo}</span><span class="zsw">${ZCOLORS.map(c => `<i style="background:${c}"></i>`).join('')}</span><span>${hi}</span></div>`;

function zonesCard(id, shots, { ref, refName, min, compare }) {
  if (!shots.length) return '';
  const { html, info } = zoneMap(id, shots, { ref, refName, min });
  const ok = info.filter(x => x.d != null).sort((a, b) => b.d - a.d);
  const fmt = x => `${FINE[x.k].toLowerCase()} (${x.m}/${x.a}, ${x.p.toFixed(2)} pts por lançamento, ${x.d >= 0 ? '+' : '−'}${Math.abs(x.d).toFixed(2)})`;
  const hot = ok.filter(x => x.d >= .05), cold = ok.filter(x => x.d <= -.05).reverse();
  const sum = [];
  if (hot.length) sum.push(`<li class="zhot">Mais quente: ${fmt(hot[0])}.</li>`);
  if (cold.length) sum.push(`<li class="zcold">Mais fria: ${fmt(cold[0])}.</li>`);
  if (!hot.length && !cold.length) sum.push(`<li>Nenhuma zona se afasta da referência mais de 0,05 pts por lançamento.</li>`);
  return `<div class="card"><h2>Zonas quentes e frias</h2><div class="shotlayout">${html}
    <div>${swatches()}<ul class="insights" style="margin:10px 0 0">${sum.join('')}</ul>
      <p class="legend">Cada zona tem a percentagem e os lançamentos (marcados/tentados). A cor compara os pontos por lançamento na zona com ${compare}: cinzento é quase igual (menos de 0,05 de diferença); cada tom a mais de laranja ou azul é uma diferença maior (0,05, 0,15 e 0,30 ou mais). Zonas com menos de ${min} lançamentos ficam escuras, sem comparação. Toca numa zona para ver os números.</p></div></div></div>`;
}

function teamZonesCard(an) {
  const a = an.shots.length; if (!a) return '';
  const ref = an.shots.reduce((s, e) => s + (e.made ? (e.three ? 3 : 2) : 0), 0) / a;
  return zonesCard('zones-team', an.shots, { ref, refName: 'média da equipa em todos os lançamentos', min: 10, compare: `a média de todos os lançamentos da equipa (${ref.toFixed(2)} pts por lançamento)` });
}

/* ---------- Com e sem cada jogadora em campo ---------- */

function onOffCard(an) {
  const MIN = 20;
  const all = an.players.filter(r => P[r.id] && r.nl);
  const ok = all.filter(r => r.onNet != null && r.offNet != null && r.on.poss >= MIN && r.off.poss >= MIN)
    .sort((a, b) => (b.onNet - b.offNet) - (a.onNet - a.offNet));
  if (!ok.length) return '';
  const out = all.filter(r => !ok.includes(r)).sort((a, b) => P[a.id].num - P[b.id].num);
  const rows = ok.map(r => {
    const p = P[r.id], d = r.onNet - r.offNet;
    return {
      label: `${p.num} · ${short(p)}`, v: d, vt: s1(d),
      tip: { head: `#${p.num} ${p.name}`, rows: [
        { b: s1(r.onNet), t: `por 100 posses com ela em campo (~${Math.round(r.on.poss)} posses)` },
        { b: s1(r.offNet), t: `com ela no banco (~${Math.round(r.off.poss)} posses)` },
        { b: s1(d), t: 'diferença' }
      ] }
    };
  });
  return `<div class="card"><h2>Com e sem cada jogadora em campo</h2>${diffBars('onoff', rows)}
    <p class="legend">Cada barra é a diferença entre o saldo da equipa por 100 posses com a jogadora em campo e com ela no banco: para a direita, a equipa é melhor com ela; para a esquerda, sem ela. Toca numa barra para ver os dois saldos.
      Só os jogos com registo ao vivo, e só quem tem pelo menos ${MIN} posses em campo e ${MIN} no banco${out.length ? ` (ficam de fora: ${out.map(r => '#' + P[r.id].num).join(', ')})` : ''}. Com poucos jogos, uma diferença grande pode ser acaso: vê também as posses.</p></div>`;
}

/* ---------- Transição ---------- */

function transitionCard(an) {
  const T = an.trans, nl = an.nl, z = { n: 0, pts: 0 };
  const u = k => T.by.us[k] || z, t = k => T.by.them[k] || z;
  if (!T.all.us.n) return '';
  const stl = u('stl'), tov = t('tov'), ppp = o => o.n ? (o.pts / o.n).toFixed(2) : '–';
  const c = T.clk, hasClk = c.us.fast.n + c.us.set.n + c.them.fast.n + c.them.set.n > 0;
  const share = (a, b) => a.pts + b.pts ? pct(a.pts, a.pts + b.pts) : '–';
  const tiles = tile(f1(stl.pts / nl), `Pontos por jogo depois de um roubo de bola (${stl.pts} em ${stl.n} ${stl.n === 1 ? 'roubo' : 'roubos'})`)
    + tile(f1(tov.pts / nl), `Pontos sofridos por jogo depois de uma perda de bola (${tov.pts} em ${tov.n} ${tov.n === 1 ? 'perda' : 'perdas'})`)
    + tile(s1((stl.pts - tov.pts) / nl), 'Saldo por jogo: o que ganhamos com os roubos menos o que perdemos com as perdas', cls(stl.pts - tov.pts))
    + (hasClk ? tile(share(c.us.fast, c.us.set), `Dos nossos pontos em contra-ataque (até ${FAST} s)`)
      + tile(share(c.them.fast, c.them.set), `Dos pontos sofridos em contra-ataque do adversário (até ${FAST} s)`) : '');
  const groups = [
    { title: 'Ataque · pontos por posse', color: C_US, ref: T.all.us.pts / T.all.us.n, refName: 'média das nossas posses', rows: [
      { label: 'Após roubo de bola', ...u('stl') }, { label: 'Após ressalto defensivo', ...u('drb') }, { label: 'Após pontos sofridos', ...u('opp') }] },
    { title: 'Defesa · pontos sofridos por posse', color: C_THEM, ref: T.all.them.n ? T.all.them.pts / T.all.them.n : null, refName: 'média das posses do adversário', rows: [
      { label: 'Após perda nossa', ...t('tov') }, { label: 'Após falha nossa', ...t('miss') }, { label: 'Após pontos nossos', ...t('made') }] }
  ];
  if (hasClk) groups.push({ title: `Contra-ataque (até ${FAST} s) e organizado`, color: C_US, rows: [
    { label: 'Nós: contra-ataque', ...c.us.fast }, { label: 'Nós: ataque organizado', ...c.us.set },
    { label: 'Adversário: contra-ataque', ...c.them.fast, color: C_THEM }, { label: 'Adversário: organizado', ...c.them.set, color: C_THEM }] });
  const clkNote = hasClk
    ? ` Contra-ataque: a primeira ação da posse (lançamento, lance livre ou perda) acontece até ${FAST} segundos depois de recuperarmos a bola (roubo, ressalto defensivo ou depois de pontos sofridos), e o mesmo para o adversário. Só conta nos períodos em que o relógio da app correu (${T.periods} ${T.periods === 1 ? 'período' : 'períodos'} em ${games(T.games)}).`
    : '';
  return `<div class="card"><h2>Transição</h2><div class="tiles" style="margin-bottom:12px">${tiles}</div>
    ${pppBars('trans', groups)}
    <p class="legend">Cada posse começa quando ganhamos a bola e acaba quando a perdemos (cesto, falha sem ressalto ofensivo ou perda); os ressaltos ofensivos e os lances livres ficam na mesma posse.
      As barras mostram quantos pontos vale, em média, uma posse conforme começa (depois de um roubo, de um ressalto defensivo…); a linha tracejada é a média de todas, e o número a seguir ao valor é o número de posses.
     ${clkNote} As perdas de bola do adversário sem roubo não são registadas, por isso os pontos depois de perdas do adversário contam só os roubos. Só os jogos com registo ao vivo. Toca numa barra para ver os números.</p></div>`;
}

/* ---------- Ritmo jogo a jogo ---------- */

function paceCard(an) {
  const rows = an.pace.filter(r => r.pace != null);
  if (!rows.length) return '';
  const avg = an.all.pace, wl = r => r.us > r.them ? 'w' : r.us < r.them ? 'l' : 'd';
  const mean = list => list.length ? list.reduce((s, r) => s + r.pace, 0) / list.length : null;
  const won = rows.filter(r => wl(r) === 'w'), lost = rows.filter(r => wl(r) === 'l');
  const fast = rows.filter(r => r.pace > avg), slow = rows.filter(r => r.pace <= avg);
  const rec = list => `${list.filter(r => wl(r) === 'w').length}–${list.filter(r => wl(r) === 'l').length}`;
  const res = r => `${wl(r) === 'w' ? 'V' : wl(r) === 'l' ? 'D' : 'E'} ${r.us}–${r.them}`;
  const top = rows.reduce((a, r) => r.pace > a.pace ? r : a), low = rows.reduce((a, r) => r.pace < a.pace ? r : a);
  const labels = rows.map(r => ({ s: fmtDate(r.g.date), t: `${fmtDate(r.g.date)} · vs ${r.g.opponent} · ${res(r)}${r.min > 40 ? ' · prolongamento' : ''}` }));
  const chart = lineChart('team-pace', labels, [{ name: 'Ritmo', color: C_US, vals: rows.map(r => Math.round(r.pace * 10) / 10) }],
    { ref: { value: Math.round(avg * 10) / 10, label: 'média' }, zero: false });
  const tiles = tile(f1(avg), `Ritmo médio: posses por 40 minutos (${games(rows.length)})`)
    + (won.length ? tile(f1(mean(won)), `Ritmo nas vitórias (${games(won.length)})`) : '')
    + (lost.length ? tile(f1(mean(lost)), `Ritmo nas derrotas (${games(lost.length)})`) : '')
    + (rows.length >= 2 ? tile(rec(fast), `Vitórias–derrotas nos jogos mais rápidos do que a média (${games(fast.length)})`)
      + tile(rec(slow), `Nos jogos mais lentos (${games(slow.length)})`) : '');
  const ends = rows.length >= 2 ? ` O jogo mais rápido foi contra ${esc(top.g.opponent)} (${f1(top.pace)}, ${res(top)}) e o mais lento contra ${esc(low.g.opponent)} (${f1(low.pace)}, ${res(low)}).` : '';
  return `<div class="card"><h2>Ritmo jogo a jogo</h2><div class="tiles" style="margin-bottom:12px">${tiles}</div>
    <div class="label" style="margin-bottom:6px">Posses por 40 minutos</div>${chart}
    <p class="legend">O ritmo é o número de posses por 40 minutos: quanto mais alto, mais rápido se jogou (cada prolongamento conta 5 minutos). As posses são a estimativa habitual, a mesma da tabela da evolução, e as do adversário contam-se iguais às nossas.
      Comparar o ritmo das vitórias com o das derrotas mostra se a equipa ganha mais quando acelera ou quando controla o jogo.${ends} Só os jogos com registo ao vivo. Toca num ponto para ver o jogo.</p></div>`;
}

/* ---------- Eficiência e volume ---------- */

function effCard(an) {
  const MIN = 10;
  const all = an.players.filter(r => P[r.id] && r.nl && r.lv.fga + r.lv.fta > 0);
  const ok = all.filter(r => r.lv.fga >= MIN && r.usage != null);
  if (!ok.length || an.all.ts == null) return '';
  const out = all.filter(r => !ok.includes(r)).sort((a, b) => P[a.id].num - P[b.id].num);
  const pts = ok.map(r => {
    const p = P[r.id], l = r.lv, ts = l.pts / (2 * (l.fga + .44 * l.fta));
    return { x: r.usage, y: ts, label: String(p.num), tip: { head: `#${p.num} ${p.name}`, rows: [
      { b: pc(ts), t: 'TS% (eficiência real)' },
      { b: pc(r.usage), t: 'uso: posses que acabam nela em campo' },
      { b: f1(l.fga / r.nl), t: `lançamentos de campo por jogo (${games(r.nl)})` },
      { b: f1(l.pts / r.nl), t: 'pontos por jogo' }
    ] } };
  });
  return `<div class="card"><h2>Eficiência e volume</h2>${scatterChart('eff', pts, { xRef: .2, yRef: an.all.ts })}
    <p class="legend">Cada ponto é uma jogadora (o número da camisola). Para a direita, mais posses da equipa acabam nela enquanto está em campo (lançamento, lance livre ou perda); para cima, marca mais pontos por lançamento (TS%, conta triplos e lances livres).
      As linhas tracejadas são as médias: uso de 20% (uma em cada cinco em campo) e o TS% da equipa (${pc(an.all.ts)}). Em cima à esquerda, quem pode lançar mais; em baixo à direita, quem deve escolher melhor os lançamentos. Toca num ponto para ver os números.
      Só os jogos com registo ao vivo, e só quem tem pelo menos ${MIN} lançamentos de campo${out.length ? ` (ficam de fora: ${out.map(r => '#' + P[r.id].num).join(', ')})` : ''}.</p></div>`;
}

/* ---------- Duplas ---------- */

function pairsCard(an) {
  const MIN = 15, F = an.all;
  if (!F.poss || F.poss < 1) return '';
  const ref = 100 * (F.t.pts - F.against) / F.poss;
  const ids = an.players.filter(r => P[r.id] && r.on.poss >= MIN).map(r => r.id).sort((a, b) => P[a].num - P[b].num);
  if (ids.length < 2) return '';
  const list = Object.values(an.pairs).filter(r => r.poss >= MIN && ids.includes(r.a) && ids.includes(r.b))
    .map(r => ({ ...r, net: 100 * (r.for - r.against) / r.poss })).sort((a, b) => b.net - a.net);
  const tag = r => { const [x, y] = [P[r.a], P[r.b]].sort((p, q) => p.num - q.num); return `#${x.num} ${esc(surname(x))} e #${y.num} ${esc(surname(y))} (${s1(r.net)} em ~${Math.round(r.poss)} posses)`; };
  const k = Math.min(3, Math.floor(list.length / 2));
  const sum = k ? `<ul class="insights" style="margin:10px 0 0">
      <li class="zhot">${k === 1 ? 'Melhor dupla' : 'Melhores duplas'}: ${list.slice(0, k).map(tag).join('; ')}.</li>
      <li class="zcold">${k === 1 ? 'Pior dupla' : 'Piores duplas'}: ${list.slice(-k).reverse().map(tag).join('; ')}.</li></ul>` : '';
  return `<div class="card"><h2>Duplas</h2><div class="shotlayout">${pairMatrix('pairs', ids, an.pairs, { ref, min: MIN })}
    <div>${swatches('Pior', 'Melhor')}${sum}
    <p class="legend">Cada quadrado é um par de jogadoras (os números da linha e da coluna) com o saldo da equipa por 100 posses quando as duas estão em campo ao mesmo tempo.
      A cor compara com a média da equipa (${s1(ref)} por 100 posses): laranja melhor, azul pior, cinzento quase igual. Quadrados escuros: menos de ${MIN} posses juntas, sem comparação.
      Quadrados vazios: nunca jogaram juntas. Toca num quadrado para ver os números. Com poucas posses, o saldo muda muito de jogo para jogo.</p></div></div></div>`;
}

/* ---------- Rede de assistências ---------- */

function assistCard(an) {
  const { links, made, assisted } = an.assists;
  const ok = links.filter(l => P[l.from] && P[l.to]);
  if (!ok.length) return '';
  const tag = id => `#${P[id].num} ${esc(short(P[id]))}`;
  const by = key => { const m = {}; ok.forEach(l => { m[l[key]] = (m[l[key]] || 0) + l.n; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const top = by('from')[0], recv = by('to')[0], best = ok.slice().sort((a, b) => b.n - a.n)[0];
  const mates = new Set(ok.filter(l => l.from === top[0]).map(l => l.to)).size;
  return `<div class="card"><h2>Rede de assistências</h2>
    <div class="tiles" style="margin-bottom:12px">
      <div class="tile"><div class="v">${pct(assisted, made)}</div><div class="k">Cestos de campo com assistência (${assisted} de ${made})</div></div>
      <div class="tile"><div class="v">#${P[top[0]].num}</div><div class="k">Mais assistências: ${esc(short(P[top[0]]))} (${top[1]}, para ${mates} ${mates === 1 ? 'colega' : 'colegas'})</div></div>
      <div class="tile"><div class="v">#${P[recv[0]].num}</div><div class="k">Mais cestos assistidos: ${esc(short(P[recv[0]]))} (${recv[1]})</div></div>
      <div class="tile"><div class="v">${P[best.from].num} → ${P[best.to].num}</div><div class="k">Ligação mais forte: ${best.n} assistências, ${best.pts} pontos</div></div>
    </div>
    ${assistNet('anet', ok)}
    <p class="legend">À esquerda quem faz a assistência, à direita quem marca; quanto mais grossa a linha, mais vezes aconteceu. Entre parênteses, o total de cada uma.
      Passa por cima ou toca numa jogadora ou numa linha para ver só essas ligações. Só os jogos com registo ao vivo.</p></div>`;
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
        <span class="btnrow">${mode.viewer ? '' : `<button class="btn-sm" data-n="cmpwith" data-v="${p.id}">Comparar</button>`}<button class="btn-sm" data-n="back">← Todas as jogadoras</button></span>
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
  const zones = zonesCard('zones-pl', shots, { ref: fineTable(an.shots), refName: 'a equipa nesta zona', min: 5, compare: 'a equipa na mesma zona' });
  return head + tiles + evo + shotsCard(shots, r.nl, 'Lançamento') + zones + log;
}

/* ---------- Comparar duas jogadoras ---------- */

function compareView(an) {
  const C = UI.ana.cmp, list = an.players.filter(r => P[r.id]);
  if (list.length < 2) return '<div class="card"><p class="hint" style="margin:0">Para comparar são precisas pelo menos duas jogadoras com jogos terminados nesta equipa.</p></div>';
  // sem escolha (ou se uma não jogou nesta equipa), ficam as que marcam mais pontos por jogo
  const byPts = list.slice().sort((a, b) => b.all.pts / b.n - a.all.pts / a.n);
  [0, 1].forEach(i => { if (!list.some(r => r.id === C[i]) || (i && C[1] === C[0])) C[i] = byPts.find(r => r.id !== C[1 - i]).id; });
  const R = C.map(id => line(list.find(r => r.id === id))), col = [C_US, C_THEM];
  const opts = cur => list.slice().sort((a, b) => P[a.id].num - P[b.id].num).map(r => `<option value="${r.id}"${r.id === cur ? ' selected' : ''}>#${P[r.id].num} ${esc(P[r.id].name)}</option>`).join('');
  const pick = i => `<div class="cmphead"><i style="background:${col[i]}"></i><select class="pick" data-n="cmp" data-i="${i}" aria-label="${i ? 'Segunda' : 'Primeira'} jogadora">${opts(C[i])}</select>
      <span class="hint">${games(R[i].n)}${R[i].nl < R[i].n ? ` · ${R[i].nl} com registo` : ''}</span></div>`;

  const lv = k => x => x.nl ? x.r.lv[k] / x.nl : null;
  // [nome, valor, formato, o que é melhor: 1 mais, -1 menos, 0 não se compara, barra?]
  const M = [
    ['Pontos por jogo', x => x.pts, f1, 1], ['eFG%', x => x.efg, pc, 1], ['TS%', x => x.ts, pc, 1],
    ['Triplos marcados por jogo', x => x.r.all.tpm / x.n, f1, 1], ['Lances livres (%)', x => x.r.all.fta ? x.r.all.ftm / x.r.all.fta : null, pc, 1],
    ['Ressaltos ofensivos', lv('orb'), f1, 1], ['Ressaltos defensivos', lv('drb'), f1, 1], ['Assistências', lv('ast'), f1, 1],
    ['Roubos', lv('stl'), f1, 1], ['Desarmes', lv('blk'), f1, 1], ['Perdas de bola', lv('tov'), f1, -1], ['Faltas', x => x.r.all.pf / x.n, f1, -1],
    ['Uso (posses que acabam nela)', x => x.usage, pc, 0], ['Posses em campo por jogo', x => x.nl ? Math.max(0, x.r.on.poss) / x.nl : null, v => v == null ? '–' : String(Math.round(v)), 0],
    ['+/− por jogo', x => x.pm, s1, 1, true], ['Saldo por 100 posses em campo', x => x.onNet, s1, 1, true]
  ];
  const rows = M.map(([t, get, fmt, good, signed]) => {
    const v = R.map(get);
    if (v[0] == null && v[1] == null) return '';
    const same = v[0] == null || v[1] == null || !good || fmt(v[0]) === fmt(v[1]);
    const win = same ? -1 : (v[0] - v[1]) * good > 0 ? 0 : 1, max = Math.max(...v.map(x => x || 0));
    const bar = i => `<span class="bar ${i ? 'r' : 'l'}">${signed || !v[i] || max <= 0 ? '' : `<i style="width:${Math.max(2, 100 * v[i] / max).toFixed(1)}%;background:${col[i]}"></i>`}</span>`;
    const val = i => `<b class="${i ? 'r' : 'l'} ${win === i ? 'win' : ''}">${fmt(v[i])}</b>`;
    return `<div class="cmprow">${val(0)}${bar(0)}<span class="t">${t}</span>${bar(1)}${val(1)}</div>`;
  }).join('');
  const table = `<div class="card"><div class="cmppick">${pick(0)}${pick(1)}</div><div class="cmp">${rows}</div>
    <p class="legend">A negrito, quem está melhor em cada linha (nas perdas e nas faltas, quem tem menos). Só os jogos dos ${esc(an.team)}: os pontos, triplos, lances livres, faltas e +/− contam todos; o resto, só os jogos com registo ao vivo.
      ${an.nl ? 'As posses em campo mostram quem joga mais, já que não temos os minutos: quem está mais tempo em campo tem mais ocasiões para tudo.' : ''}</p></div>`;

  const shots = C.map(id => an.shots.filter(e => e.p === id));
  if (!shots[0].length && !shots[1].length) return table;
  const map = i => {
    const s = shots[i], m = s.filter(e => e.made).length;
    return `<div><div class="cmphead" style="margin-bottom:8px"><i style="background:${col[i]}"></i><b>${who(C[i])}</b><span class="hint">${s.length ? `${m}/${s.length} · ${pct(m, s.length)}` : 'sem lançamentos'}</span></div>
      <svg class="dense" viewBox="-2 -2 154 144" role="img" aria-label="Mapa de lançamentos de ${esc(P[C[i]].name)}">${courtLines()}${s.map(e => mark(e)).join('')}</svg></div>`;
  };
  const Z = shots.map(zoneTable), zcell = (i, k) => { const z = Z[i][k]; return z.a ? `<td><b>${pct(z.m, z.a)}</b> ${z.m}/${z.a}<span>${pct(z.a, shots[i].length)} dos dela</span></td>` : '<td><span>não lançou</span></td>'; };
  return table + `<div class="card"><h2>Lançamentos</h2><div class="cmpmaps">${map(0)}${map(1)}</div>
    <div class="tablewrap" style="margin-top:14px"><table class="cmpzones"><thead>
      <tr><th>Zona</th>${C.map(id => `<th>${who(id)}</th>`).join('')}</tr></thead>
      <tbody>${Object.keys(ZONES).map(k => `<tr><td>${ZONES[k]}</td>${zcell(0, k)}${zcell(1, k)}</tr>`).join('')}</tbody></table></div>
    <p class="legend">● cesto · ✕ falhado. Por baixo da percentagem, a parte dos lançamentos dela que foram nessa zona. Só os jogos com registo ao vivo.</p></div>`;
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
    else if (a === 'leadby') { A.lead = val; app.render(); return; }
    else if (a === 'lead') { A.sub = 'jogadoras'; A.sel = val; }
    else if (a === 'cmpwith') { A.sub = 'comparar'; A.cmp = [val, A.cmp[1] === val ? null : A.cmp[1]]; }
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
  // jogo escolhido no fluxo do marcador
  v.addEventListener('change', e => {
    if (e.target.dataset.n === 'flow') { UI.ana.flow = e.target.value; app.render(); }
    else if (e.target.dataset.n === 'cmp') {
      // escolher a que já está do outro lado troca as duas de lugar
      const C = UI.ana.cmp, i = +e.target.dataset.i, id = e.target.value;
      if (C[1 - i] === id) C[1 - i] = C[i];
      C[i] = id; app.render();
    }
  });
  bindCharts(v);
  // ao rodar o iPad, volta a desenhar os gráficos à nova largura
  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { if (UI.view === 'ana') app.render(); }, 200); });
}
