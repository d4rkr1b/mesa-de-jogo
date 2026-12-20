import { $, esc, pct, fmtClock, qLabel } from '../util.js';
import { P, short } from '../state.js';
import { zoneTable, clockPeriods } from '../analysis.js';
import { ZONES, FINE, RA, TAN, BX, BY, courtLines, mark, fineZone, finePts } from '../court.js';

/* Gráficos e mapa de lançamentos partilhados pela Análise e pela ficha da atleta. */

// cores dos gráficos (validadas para daltonismo sobre o fundo escuro): nós a laranja, o adversário a azul (na conta admin, as de admin.css)
export const C_US = 'var(--us)', C_THEM = 'var(--them)';
const games = n => `${n} ${n === 1 ? 'jogo' : 'jogos'}`;
const tile = (v, k) => `<div class="tile"><div class="v">${v}</div><div class="k">${k}</div></div>`;

/* ---------- Gráfico de linhas ----------
   Um só eixo; legenda quando há mais de uma série; o valor do último jogo ao lado da linha;
   tocar ou passar o rato mostra os números desse jogo. Os jogos sem o número (ex.: boletim no eFG%) ficam em branco.
   ref: linha de referência tracejada (ex.: a média), com o nome à direita.
   zero: false deixa o eixo começar perto do valor mais baixo (para números que mudam pouco, como o ritmo). */
const charts = {};
const CH = 190, CL = 36, CR = 46, CT = 12, CB = 24;
// desenhado à largura real do cartão (altura fixa), para o texto ficar sempre do mesmo tamanho
const chartWidth = host => { const w = $(host).clientWidth; return w ? Math.max(300, Math.min(1100, w - 34)) : 640; };

export function lineChart(id, labels, series, { unit = '', host = 'v-ana', ref = null, width = null, signed = false, zero = true } = {}) {
  const CW = width || chartWidth(host);
  const all = series.flatMap(s => s.vals).filter(v => v != null);
  if (!all.length) return '<p class="hint">Sem dados ainda.</p>';
  const withRef = ref && ref.value != null ? [...all, ref.value] : all;
  let lo = zero ? Math.min(0, ...all) : Math.min(...withRef), hi = zero ? Math.max(...all, 1) : Math.max(...withRef);
  if (!zero) { const pad = Math.max(1, (hi - lo) * .15); lo -= pad; hi += pad; }
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find(s => (hi - lo) / s <= 4) || 100;
  const top = Math.ceil(hi / step) * step, bot = Math.floor(lo / step) * step;
  const n = labels.length, w = CW - CL - CR, dx = n > 1 ? w / (n - 1) : w;
  const X = i => n > 1 ? CL + i * dx : CL + w / 2;
  const Y = v => CT + (CH - CT - CB) * (1 - (v - bot) / (top - bot));
  const fmt = v => (signed && v > 0 ? '+' : '') + v + unit;
  charts[id] = { labels, series, fmt, n, dx, X, W: CW };
  let svg = '';
  for (let v = bot; v <= top; v += step) svg += `<line class="cg${v === 0 && bot < 0 ? ' zero' : ''}" x1="${CL}" x2="${CW - CR}" y1="${Y(v)}" y2="${Y(v)}"/><text class="cy" x="${CL - 6}" y="${Y(v) + 4}" text-anchor="end">${v}${unit}</text>`;
  const every = Math.ceil(n / 8);
  labels.forEach((l, i) => { if (i % every === 0 || i === n - 1) svg += `<text class="cx" x="${X(i)}" y="${CH - 6}" text-anchor="middle">${esc(l.s)}</text>`; });
  if (ref && ref.value != null) {
    const y = Y(ref.value).toFixed(1);
    svg += `<line class="cref" x1="${CL}" x2="${CW - CR}" y1="${y}" y2="${y}"/><text class="cv cref-t" x="${CW - CR + 4}" y="${+y + 4}">${esc(ref.label)}</text>`;
  }
  svg += `<line class="xh" x1="0" x2="0" y1="${CT}" y2="${CH - CB}" visibility="hidden"/>`;
  series.forEach(s => {
    let d = '', pen = false;
    s.vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
    svg += `<path class="cl" d="${d}" stroke="${s.color}"/>`;
    s.vals.forEach((v, i) => { if (v != null) svg += `<circle class="cm" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="4" fill="${s.color}"/>`; });
  });
  // valor do último jogo, só se não ficar por cima de outro valor ou da linha de referência
  const ends = series.map(s => s.vals[n - 1]).filter(v => v != null);
  const marks = ref && ref.value != null ? [...ends, ref.value] : ends;
  const apart = ends.every(v => marks.every(u => u === v || Math.abs(Y(v) - Y(u)) >= 13)) && ends.length === new Set(ends).size;
  if (apart) series.forEach(s => { const v = s.vals[n - 1]; if (v != null) svg += `<text class="cv" x="${X(n - 1) + 9}" y="${Y(v) + 4}">${fmt(v)}</text>`; });
  labels.forEach((_, i) => {
    const x0 = Math.max(CL - 10, X(i) - dx / 2), x1 = Math.min(CW - CR + 10, X(i) + dx / 2);
    svg += `<rect class="chit" data-ci="${i}" x="${x0}" y="0" width="${Math.max(1, x1 - x0)}" height="${CH}"/>`;
  });
  const legend = series.length > 1 ? `<div class="clegend">${series.map(s => `<span><i style="border-color:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `<div class="chart" data-chart="${id}">${legend}<svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${esc(series.map(s => s.name).join(' e '))} por jogo">${svg}</svg><div class="ctip" hidden></div></div>`;
}

/* Linhas da dica: { head, rows: [{ k: cor (opcional), b: valor a negrito (opcional), t: texto }] }. */
function tipOf(c, i) {
  if (c.tip) return c.tip(i);
  return { head: c.labels[i].t, rows: c.series.map(s => ({ k: s.color, b: s.vals[i] == null ? '–' : c.fmt(s.vals[i]), t: s.name })) };
}
function showTip(hit, ev) {
  const box = hit.closest('.chart'), c = charts[box.dataset.chart]; if (!c) return;
  const i = +hit.dataset.ci, svg = box.querySelector('svg'), tip = box.querySelector('.ctip'), xh = box.querySelector('.xh');
  const { head, rows } = tipOf(c, i);
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 'th'; h.textContent = head; tip.appendChild(h);
  rows.forEach(r => {
    const row = document.createElement('div'); row.className = 'tr';
    if (r.k) { const k = document.createElement('i'); k.style.borderColor = r.k; row.appendChild(k); }
    if (r.b != null && r.b !== '') { const b = document.createElement('b'); b.textContent = r.b; row.appendChild(b); }
    const t = document.createElement('span'); t.textContent = r.t; row.appendChild(t);
    tip.appendChild(row);
  });
  tip.hidden = false;
  const wrap = box.getBoundingClientRect();
  if (xh && c.X) {
    // gráficos com eixo do tempo: cursor vertical e dica ao lado
    xh.setAttribute('x1', c.X(i)); xh.setAttribute('x2', c.X(i)); xh.setAttribute('visibility', 'visible');
    const px = c.X(i) * svg.getBoundingClientRect().width / c.W;
    const left = px > wrap.width * .6 ? px - tip.offsetWidth - 12 : px + 12;
    tip.style.left = Math.max(0, left) + 'px';
    tip.style.top = (box.querySelector('.clegend') ? 22 : 0) + 'px';
  } else {
    // barras e zonas: a dica fica junto ao dedo ou ao rato
    const px = ev.clientX - wrap.left, py = ev.clientY - wrap.top;
    const left = px > wrap.width * .55 ? px - tip.offsetWidth - 14 : px + 14;
    tip.style.left = Math.max(0, Math.min(wrap.width - tip.offsetWidth, left)) + 'px';
    tip.style.top = Math.max(0, Math.min(wrap.height - tip.offsetHeight, py - tip.offsetHeight - 10)) + 'px';
  }
}
function hideTips(host, except) {
  host.querySelectorAll('.chart').forEach(b => {
    if (b === except) return;
    b.querySelector('.ctip').hidden = true;
    const xh = b.querySelector('.xh'); if (xh) xh.setAttribute('visibility', 'hidden');
  });
}

/* Liga o toque e o rato aos gráficos de uma vista (uma vez, no arranque). */
export function bindCharts(host) {
  const hover = e => {
    const hit = e.target.closest && e.target.closest('.chart [data-ci]');
    if (hit) { hideTips(host, hit.closest('.chart')); showTip(hit, e); } else hideTips(host);
  };
  host.addEventListener('pointermove', hover);
  host.addEventListener('pointerdown', hover);
  host.addEventListener('pointerleave', () => hideTips(host));
}

/* ---------- Mapa de lançamentos com a tabela por zona ----------
   marks: os lançamentos que aparecem no mapa (por omissão, todos); controls: botões por cima do mapa. */
export function shotsCard(shots, n, title, { marks = shots, controls = '' } = {}) {
  if (!shots.length) return '';
  const z = zoneTable(shots), m = shots.filter(e => e.made).length;
  const rows = Object.keys(ZONES).map(k => {
    const v = z[k], pv = k === 'c3' || k === 'a3' ? 3 : 2;
    return `<tr><td>${ZONES[k]}</td><td>${v.m}/${v.a}</td><td>${pct(v.m, v.a)}</td><td>${v.a ? (v.m * pv / v.a).toFixed(2) : '–'}</td><td>${pct(v.a, shots.length)}</td></tr>`;
  }).join('');
  return `<div class="card"><div class="rowline"><h2>${title}</h2>${controls}</div><div class="shotlayout">
    <svg class="dense" viewBox="-2 -2 154 144" aria-label="Mapa de lançamentos">${courtLines()}${marks.map(e => mark(e)).join('')}</svg>
    <div>
      <div class="tiles" style="margin-bottom:12px">${tile(`${m}/${shots.length}`, `Lançamentos de campo · ${pct(m, shots.length)} · ${games(n)}`)}</div>
      <div class="tablewrap"><table><thead><tr><th>Zona</th><th>Conv./Tent.</th><th>%</th><th>Pts/lanç.</th><th>Dos lanç.</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="legend">● cesto · ✕ falhado. "Dos lanç." é a parte dos lançamentos tentados dessa zona. "Pts/lanç." compara zonas com valores diferentes: um triplo a 33% vale o mesmo que um lançamento de 2 a 50%.</p>
    </div></div></div>`;
}

/* ---------- Fluxo do marcador de um jogo ----------
   A diferença no marcador ao longo do jogo: acima de zero estamos à frente (laranja), abaixo estamos atrás (azul).
   Cada período ocupa o seu tempo (10 minutos; prolongamentos 5). Nos períodos em que o relógio da app correu,
   cada ponto fica no seu minuto; nos outros, os pontos ficam espalhados pela ordem em que foram registados.
   Marca o maior parcial a favor e o maior contra (pelo menos 6–0). */
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
const periodName = q => q > 4 ? 'Prolongamento' + (q > 5 ? ' ' + (q - 4) : '') : qLabel(q) + ' período';

export function flowChart(id, g, { host = 'v-ana', width = null } = {}) {
  const CW = width || chartWidth(host), CH = 220, L = 38, R = 14, T = 26, B = 24;
  const evs = g.events.filter(e => e.q);
  const lastQ = Math.max(4, ...evs.map(e => e.q));
  const dur = q => q > 4 ? 300 : 600, start = {}, clockOk = {}, cnt = {}, seen = {}, okSet = clockPeriods(g);
  let tot = 0;
  for (let q = 1; q <= lastQ; q++) { start[q] = tot; tot += dur(q); clockOk[q] = okSet.has(q); }
  evs.forEach(e => { cnt[e.q] = (cnt[e.q] || 0) + 1; });
  const w = CW - L - R, X = t => L + w * t / tot;
  const pts = []; let us = 0, them = 0, lastT = 0;
  evs.forEach(e => {
    seen[e.q] = (seen[e.q] || 0) + 1;
    let t = clockOk[e.q] ? start[e.q] + Math.min(dur(e.q), Math.max(0, dur(e.q) - e.clock)) : start[e.q] + dur(e.q) * seen[e.q] / (cnt[e.q] + 1);
    t = Math.max(lastT, t); lastT = t;
    let side = null, n = 0;
    if (e.t === 'shot' && e.made) { side = 'us'; n = e.three ? 3 : 2; }
    else if (e.t === 'ft' && e.made) { side = 'us'; n = 1; }
    else if (e.t === 'opp' && e.pts) { side = 'them'; n = e.pts; }
    if (!side) return;
    if (side === 'us') us += n; else them += n;
    pts.push({ x: X(t), us, them, d: us - them, e, side, n });
  });
  if (!pts.length) return '<p class="hint">Este jogo ainda não tem pontos registados.</p>';
  const xe = X(g.status === 'final' ? tot : lastT);

  const ds = pts.map(p => p.d), lo = Math.min(0, ...ds), hi = Math.max(0, ...ds);
  const step = [2, 5, 10, 15, 20, 25].find(s => Math.max(hi - lo, 4) / s <= 4) || 30;
  const top = Math.max(step, Math.ceil(hi / step) * step), bot = Math.min(-step, Math.floor(lo / step) * step);
  const Y = v => T + (CH - T - B) * (top - v) / (top - bot), y0 = Y(0);

  // parciais: pontos seguidos da mesma equipa sem resposta
  const runs = []; let cur = null;
  pts.forEach((p, i) => {
    if (cur && cur.side === p.side) { cur.n += p.n; cur.to = i; }
    else { if (cur) runs.push(cur); cur = { side: p.side, n: p.n, from: i, to: i }; }
  });
  runs.push(cur);
  const best = s => runs.filter(r => r.side === s && r.n >= 6).sort((a, b) => b.n - a.n)[0];
  const bands = [best('us'), best('them')].filter(Boolean);

  let svg = `<defs><clipPath id="${id}-up"><rect x="0" y="0" width="${CW}" height="${y0}"/></clipPath><clipPath id="${id}-dn"><rect x="0" y="${y0}" width="${CW}" height="${CH - y0}"/></clipPath></defs>`;
  bands.forEach(r => {
    const a = pts[r.from].x - 3, b = pts[r.to].x + 3;
    svg += `<rect class="fband" x="${a.toFixed(1)}" y="${T}" width="${(b - a).toFixed(1)}" height="${CH - T - B}"/>`;
    svg += `<text class="cv" x="${((a + b) / 2).toFixed(1)}" y="${T - 9}" text-anchor="middle">${r.side === 'us' ? r.n + '–0' : '0–' + r.n}</text>`;
  });
  for (let v = bot; v <= top; v += step) svg += `<line class="cg${v === 0 ? ' zero' : ''}" x1="${L}" x2="${CW - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="cy" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${signed(v)}</text>`;
  for (let q = 1; q <= lastQ; q++) {
    if (q > 1) svg += `<line class="cg qsep" x1="${X(start[q])}" x2="${X(start[q])}" y1="${T}" y2="${CH - B}"/>`;
    svg += `<text class="cx" x="${X(start[q] + dur(q) / 2)}" y="${CH - 6}" text-anchor="middle">${q > 4 ? 'P' + (q - 4) : qLabel(q)}</text>`;
  }
  let d = `M${L} ${y0.toFixed(1)}`;
  pts.forEach(p => { d += `H${p.x.toFixed(1)}V${Y(p.d).toFixed(1)}`; });
  d += `H${xe.toFixed(1)}`;
  const area = `${d}V${y0.toFixed(1)}Z`;
  svg += `<path class="farea" d="${area}" fill="${C_US}" clip-path="url(#${id}-up)"/><path class="farea" d="${area}" fill="${C_THEM}" clip-path="url(#${id}-dn)"/>`;
  svg += `<path class="cl fline" d="${d}"/>`;
  svg += `<line class="xh" x1="0" x2="0" y1="${T}" y2="${CH - B}" visibility="hidden"/>`;
  pts.forEach((p, i) => {
    const a = i ? (pts[i - 1].x + p.x) / 2 : L, b = i < pts.length - 1 ? (p.x + pts[i + 1].x) / 2 : xe + 8;
    svg += `<rect class="chit" data-ci="${i}" x="${a.toFixed(1)}" y="0" width="${Math.max(1, b - a).toFixed(1)}" height="${CH}"/>`;
  });

  charts[id] = {
    W: CW, X: i => pts[i].x,
    tip: i => {
      const p = pts[i], e = p.e, pl = P[e.p];
      const who = p.side === 'them' ? 'Adversário' : pl ? `#${pl.num} ${short(pl)}${e.t === 'ft' ? ' · lance livre' : e.three ? ' · triplo' : ''}` : 'Nós';
      const on = (e.on || []).map(x => P[x] ? P[x].num : '?').join(' · ');
      return {
        head: periodName(e.q) + (clockOk[e.q] ? ' · ' + fmtClock(e.clock) : ''),
        rows: [
          { b: `${p.us}–${p.them}`, t: p.d > 0 ? `à frente por ${p.d}` : p.d < 0 ? `atrás por ${-p.d}` : 'empatado' },
          { k: p.side === 'us' ? C_US : C_THEM, b: '+' + p.n, t: who },
          ...(on ? [{ t: 'Em campo: ' + on }] : [])
        ]
      };
    }
  };
  const hiP = pts.reduce((a, p) => p.d > a.d ? p : a, pts[0]), loP = pts.reduce((a, p) => p.d < a.d ? p : a, pts[0]);
  const note = [];
  if (hiP.d > 0) note.push(`Maior vantagem: ${signed(hiP.d)} (${periodName(hiP.e.q)}).`);
  if (loP.d < 0) note.push(`Maior desvantagem: ${signed(loP.d)} (${periodName(loP.e.q)}).`);
  bands.forEach(r => note.push(`Maior parcial ${r.side === 'us' ? 'a favor' : 'contra'}: ${r.side === 'us' ? r.n + '–0' : '0–' + r.n} (${periodName(pts[r.from].e.q)}).`));
  const noClock = Object.keys(clockOk).filter(q => cnt[q] && !clockOk[q]).map(Number);
  const legend = `<div class="clegend"><span><i class="sq" style="background:${C_US}"></i>À frente no marcador</span><span><i class="sq" style="background:${C_THEM}"></i>Atrás no marcador</span></div>`;
  return `<div class="chart" data-chart="${id}">${legend}<svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="Diferença no marcador ao longo do jogo">${svg}</svg><div class="ctip" hidden></div></div>
    <p class="legend">${note.join(' ')} As faixas marcam os maiores parciais sem resposta. Toca no gráfico para ver o marcador, quem marcou e quem estava em campo.${noClock.length ? ` ${noClock.length === lastQ || noClock.length === Object.keys(cnt).length ? 'O relógio da app não correu neste jogo, por isso' : `Nos períodos sem relógio (${noClock.map(q => q > 4 ? 'P' + (q - 4) : qLabel(q)).join(', ')}),`} os pontos aparecem pela ordem em que foram registados, não no minuto certo.` : ''}</p>`;
}

/* ---------- Barras para os dois lados do zero ----------
   rows: [{ label, v, vt (texto do valor), tip }]: à direita os valores positivos (verde), à esquerda os negativos (vermelho). */
export function diffBars(id, rows, { host = 'v-ana', width = null } = {}) {
  if (!rows.length) return '<p class="hint">Sem dados ainda.</p>';
  const CW = width || chartWidth(host), RH = 30, T = 4, B = 22, BH = 14;
  const narrow = CW < 420, LW = Math.min(170, Math.round(CW * (narrow ? .3 : .34))), VW = narrow ? 36 : 44, CH = T + rows.length * RH + B;
  const m = Math.max(...rows.map(r => Math.abs(r.v)), 1);
  const step = [5, 10, 20, 25, 50, 100].find(s => m / s <= 2) || 200, max = Math.ceil(m / step) * step;
  const x0 = LW + VW, x1 = CW - VW, zx = (x0 + x1) / 2, S = v => zx + (x1 - x0) / 2 * v / max;
  let svg = '';
  for (let v = -max; v <= max; v += step) svg += `<line class="cg${v === 0 ? ' zero' : ''}" x1="${S(v)}" x2="${S(v)}" y1="${T}" y2="${CH - B}"/><text class="cx" x="${S(v)}" y="${CH - 6}" text-anchor="middle">${v > 0 ? '+' + v : v < 0 ? '−' + -v : 0}</text>`;
  rows.forEach((r, i) => {
    const y = T + i * RH, by = y + (RH - BH) / 2, b = S(r.v), len = Math.abs(b - zx), rr = Math.min(4, len);
    svg += `<text class="cy rl" x="0" y="${y + RH / 2 + 4}">${esc(r.label)}</text>`;
    if (len >= .5) svg += r.v > 0
      ? `<path class="bpos" d="M${zx} ${by}H${b - rr}Q${b} ${by} ${b} ${by + rr}V${by + BH - rr}Q${b} ${by + BH} ${b - rr} ${by + BH}H${zx}Z"/>`
      : `<path class="bneg" d="M${zx} ${by}H${b + rr}Q${b} ${by} ${b} ${by + rr}V${by + BH - rr}Q${b} ${by + BH} ${b + rr} ${by + BH}H${zx}Z"/>`;
    svg += `<text class="cv" x="${r.v >= 0 ? b + 6 : b - 6}" y="${y + RH / 2 + 4}" text-anchor="${r.v >= 0 ? 'start' : 'end'}">${esc(r.vt)}</text>`;
    svg += `<rect class="chit" data-ci="${i}" x="0" y="${y}" width="${CW}" height="${RH}"/>`;
  });
  charts[id] = { W: CW, tip: i => rows[i].tip };
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="Barras">${svg}</svg><div class="ctip" hidden></div></div>`;
}

/* ---------- Zonas quentes e frias ----------
   O campo dividido nas zonas finas, cada uma pintada pela diferença entre os pontos por lançamento lá e a referência
   (ref: um número igual para todas as zonas, ou uma tabela por zona). Cinzento: perto do mesmo; azul: abaixo; laranja (vermelho na conta admin): acima.
   Zonas com menos de min lançamentos ficam escuras e de fora da comparação. */
export const ZCOLORS = [0, 1, 2, 3, 4, 5, 6].map(i => `var(--z${i})`), HEAT = ZCOLORS.map(c => c.replace('z', 'h'));
const ZFEW = 'var(--zfew)';
const zlevel = d => { const a = Math.abs(d), s = a < .05 ? 0 : a < .15 ? 1 : a < .3 ? 2 : 3; return 3 + Math.sign(d) * s; };
export function fineTable(shots) {
  const z = {};
  Object.keys(FINE).forEach(k => { z[k] = { m: 0, a: 0 }; });
  shots.forEach(e => { const k = fineZone(e.x, e.y); z[k].a++; if (e.made) z[k].m++; });
  return z;
}
export const ppsOf = (v, k) => v && v.a ? v.m * finePts(k) / v.a : null;
const ZPOS = { ra: [75, 25], paint: [75, 44], midL: [28, 40], midC: [75, 69], midR: [122, 40], c3L: [4.5, 13], c3R: [145.5, 13], a3L: [16, 100], a3C: [75, 113], a3R: [134, 100] };

export function zoneMap(id, shots, { ref, refName, min = 5 }) {
  const z = fineTable(shots), keys = Object.keys(FINE);
  const info = keys.map(k => {
    const v = z[k], p = ppsOf(v, k), r = typeof ref === 'number' ? ref : ppsOf(ref[k], k);
    const ok = v.a >= min && r != null;
    return { k, m: v.m, a: v.a, p, r, d: ok ? p - r : null, lv: ok ? zlevel(p - r) : null };
  });
  const I = k => keys.indexOf(k), fill = k => { const x = info[I(k)]; return x.lv == null ? ZFEW : HEAT[x.lv]; };
  const ex = (140 - BY) * TAN;
  const sec = { L: `M${BX} ${BY}L${(BX - ex).toFixed(2)} 140H0V0H${BX}Z`, C: `M${BX} ${BY}L${(BX - ex).toFixed(2)} 140H${(BX + ex).toFixed(2)}Z`, R: `M${BX} ${BY}L${(BX + ex).toFixed(2)} 140H150V0H${BX}Z` };
  // por camadas: o triplo, por cima a média distância (só dentro da linha de 3), o garrafão, perto do cesto e os cantos
  let s = `<defs><clipPath id="${id}-in3"><path d="M9 0V29.9A67.5 67.5 0 0 0 141 29.9V0Z"/></clipPath></defs>`;
  ['L', 'C', 'R'].forEach(sd => { s += `<path class="zf" d="${sec[sd]}" fill="${fill('a3' + sd)}" data-ci="${I('a3' + sd)}"/>`; });
  ['L', 'C', 'R'].forEach(sd => { s += `<path class="zf" d="${sec[sd]}" fill="${fill('mid' + sd)}" data-ci="${I('mid' + sd)}" clip-path="url(#${id}-in3)"/>`; });
  s += `<rect class="zf" x="50.5" y="0" width="49" height="58" fill="${fill('paint')}" data-ci="${I('paint')}"/>`;
  s += `<circle class="zf" cx="${BX}" cy="${BY}" r="${RA}" fill="${fill('ra')}" data-ci="${I('ra')}"/>`;
  s += `<rect class="zf" x="0" y="0" width="9" height="29.9" fill="${fill('c3L')}" data-ci="${I('c3L')}"/><rect class="zf" x="141" y="0" width="9" height="29.9" fill="${fill('c3R')}" data-ci="${I('c3R')}"/>`;
  s += courtLines();
  info.forEach(x => {
    const [cx, cy] = ZPOS[x.k], sm = x.k.startsWith('c3') ? ' sm' : '';
    if (x.a >= min) s += `<text class="zl${sm}" x="${cx}" y="${cy}" text-anchor="middle">${Math.round(100 * x.m / x.a)}%</text>`;
    if (x.a) s += `<text class="zs${sm}" x="${cx}" y="${cy + (sm ? 4.2 : 5)}" text-anchor="middle">${x.m}/${x.a}</text>`;
  });
  charts[id] = {
    tip: i => {
      const x = info[i];
      return {
        head: FINE[x.k],
        rows: [
          { b: `${x.m}/${x.a}`, t: x.a ? `${Math.round(100 * x.m / x.a)}% · ${x.p.toFixed(2)} pts por lançamento` : 'sem lançamentos' },
          { b: x.r == null ? '–' : x.r.toFixed(2), t: refName },
          x.d != null ? { b: (x.d >= 0 ? '+' : '−') + Math.abs(x.d).toFixed(2), t: 'diferença' } : { t: `Menos de ${min} lançamentos: fica de fora da comparação` }
        ]
      };
    }
  };
  const html = `<div class="chart zmap" data-chart="${id}"><svg viewBox="-2 -2 154 144" role="img" aria-label="Zonas quentes e frias">${s}</svg><div class="ctip" hidden></div></div>`;
  return { html, info };
}

/* ---------- Duplas ----------
   Um quadro com uma célula por par de jogadoras (só metade, porque o par A–B é o mesmo que B–A).
   A célula tem o saldo da equipa por 100 posses com as duas em campo; a cor compara-o com a média da equipa
   (laranja melhor, azul pior, cinzento quase igual). Pares com menos de min posses juntas ficam escuros, sem número. */
const pLevel = d => { const a = Math.abs(d), s = a < 5 ? 0 : a < 15 ? 1 : a < 30 ? 2 : 3; return 3 + Math.sign(d) * s; };
const darkInk = lv => lv === 0 || lv === 6;
const s1t = v => (v >= .5 ? '+' : v <= -.5 ? '−' : '') + Math.abs(Math.round(v));

export function pairMatrix(id, ids, pairs, { ref, min = 15, host = 'v-ana', width = null } = {}) {
  const CW = width || chartWidth(host), n = ids.length;
  if (n < 2) return '<p class="hint">Sem dados ainda.</p>';
  const wide = CW >= 560, LW = wide ? 112 : 30, TOP = 20;
  const cs = Math.max(18, Math.min(46, Math.floor((CW - LW) / (n - 1))));
  const CH = TOP + (n - 1) * cs + 4, W = LW + (n - 1) * cs;
  const pair = (a, b) => pairs[a < b ? a + '|' + b : b + '|' + a];
  const lab = id => P[id] ? (wide ? `${P[id].num} · ${short(P[id]).split(' ').pop()}` : String(P[id].num)) : '?';
  const cells = [];
  let svg = '';
  for (let j = 0; j < n - 1; j++) svg += `<text class="cx" x="${LW + j * cs + cs / 2}" y="${TOP - 6}" text-anchor="middle">${P[ids[j]] ? P[ids[j]].num : '?'}</text>`;
  for (let i = 1; i < n; i++) {
    const y = TOP + (i - 1) * cs;
    svg += `<text class="cy rl" x="${LW - 6}" y="${y + cs / 2 + 4}" text-anchor="end">${esc(lab(ids[i]))}</text>`;
    for (let j = 0; j < i; j++) {
      const r = pair(ids[i], ids[j]), x = LW + j * cs;
      const ok = r && r.poss >= min, net = ok ? 100 * (r.for - r.against) / r.poss : null, lv = ok ? pLevel(net - ref) : null;
      const ci = cells.length; cells.push({ a: ids[i], b: ids[j], r, net });
      svg += `<rect ${ok || (r && r.poss > 0) ? 'class="pc" ' : ''}data-ci="${ci}" x="${x + 1}" y="${y + 1}" width="${cs - 2}" height="${cs - 2}" rx="3" ${ok ? `fill="${ZCOLORS[lv]}"` : r && r.poss > 0 ? `fill="${ZFEW}"` : 'class="pc pe"'}/>`;
      if (ok && cs >= 22) svg += `<text class="pcv${darkInk(lv) ? ' dk' : ''}" x="${x + cs / 2}" y="${y + cs / 2 + 4}" text-anchor="middle">${s1t(net)}</text>`;
    }
  }
  charts[id] = {
    tip: i => {
      const c = cells[i], r = c.r, [A, B] = [P[c.a], P[c.b]].sort((p, q) => (p ? p.num : 0) - (q ? q.num : 0));
      const head = `#${A ? A.num : '?'} ${A ? short(A) : ''} e #${B ? B.num : '?'} ${B ? short(B) : ''}`;
      if (!r || r.poss < 1) return { head, rows: [{ t: 'Nunca estiveram juntas em campo' }] };
      return { head, rows: [
        { b: c.net == null ? '–' : (c.net >= 0 ? '+' : '−') + Math.abs(c.net).toFixed(1), t: `por 100 posses juntas (~${Math.round(r.poss)} posses)` },
        { b: `${r.for}–${r.against}`, t: 'pontos marcados e sofridos com as duas em campo' },
        { b: (ref >= 0 ? '+' : '−') + Math.abs(ref).toFixed(1), t: 'média da equipa' },
        ...(c.net == null ? [{ t: `Menos de ${min} posses juntas: fica de fora da comparação` }] : [])
      ] };
    }
  };
  return `<div class="chart pmat" data-chart="${id}"><svg viewBox="0 0 ${W} ${CH}" style="max-width:${W}px" role="img" aria-label="Saldo de cada dupla">${svg}</svg><div class="ctip" hidden></div></div>`;
}

/* ---------- Rede de assistências ----------
   À esquerda quem assiste, à direita quem marca; a grossura de cada linha é o número de assistências entre as duas.
   Passar por cima de uma jogadora (ou de uma linha) deixa só as ligações dela. */
export function assistNet(id, links, { host = 'v-ana', width = null } = {}) {
  if (!links.length) return '<p class="hint">Ainda não há assistências registadas.</p>';
  const CW = width || chartWidth(host), RH = 28, T = 26, B = 6;
  const tot = (key) => { const m = {}; links.forEach(l => { m[l[key]] = (m[l[key]] || 0) + l.n; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const left = tot('from'), right = tot('to'), rows = Math.max(left.length, right.length);
  const CH = T + rows * RH + B, LW = Math.min(150, Math.round(CW * .3)), max = Math.max(...links.map(l => l.n));
  const lx = LW + 8, rx = CW - LW - 8, ly = i => T + i * RH + RH / 2;
  const li = Object.fromEntries(left.map(([id], i) => [id, i])), ri = Object.fromEntries(right.map(([id], i) => [id, i]));
  const name = id => P[id] ? `${P[id].num} · ${short(P[id])}` : '?';
  let svg = `<text class="cx" x="${LW}" y="14" text-anchor="end">Assiste</text><text class="cx" x="${CW - LW}" y="14">Marca</text>`;
  let css = '';
  const sorted = links.slice().sort((a, b) => a.n - b.n);
  sorted.forEach((l, k) => {
    const y1 = ly(li[l.from]), y2 = ly(ri[l.to]), xm = (lx + rx) / 2, w = 1.5 + 8.5 * l.n / max;
    const d = `M${lx} ${y1}C${xm} ${y1} ${xm} ${y2} ${rx} ${y2}`;
    svg += `<path class="lk f${li[l.from]} t${ri[l.to]} x${k}" d="${d}" stroke="${C_US}" stroke-width="${w.toFixed(1)}"/>`;
    svg += `<path class="lh x${k}" data-ci="${k}" d="${d}" stroke-width="${Math.max(12, w + 6)}"/>`;
    css += `[data-chart="${id}"]:has(.lh.x${k}:hover) .lk:not(.x${k}){stroke-opacity:.08}`;
  });
  left.forEach(([pid, n], i) => {
    svg += `<rect class="nd" x="${lx - 6}" y="${ly(i) - 7}" width="6" height="14" rx="2"/><text class="cy rl" x="${lx - 12}" y="${ly(i) + 4}" text-anchor="end">${esc(name(pid))} <tspan class="nn2">(${n})</tspan></text>`;
    svg += `<rect class="nh chit l${i}" data-ci="${sorted.length + i}" x="0" y="${ly(i) - RH / 2}" width="${lx}" height="${RH}"/>`;
    css += `[data-chart="${id}"]:has(.nh.l${i}:hover) .lk:not(.f${i}){stroke-opacity:.08}`;
  });
  right.forEach(([pid, n], i) => {
    svg += `<rect class="nd" x="${rx}" y="${ly(i) - 7}" width="6" height="14" rx="2"/><text class="cy rl" x="${rx + 12}" y="${ly(i) + 4}">${esc(name(pid))} <tspan class="nn2">(${n})</tspan></text>`;
    svg += `<rect class="nh chit r${i}" data-ci="${sorted.length + left.length + i}" x="${rx}" y="${ly(i) - RH / 2}" width="${CW - rx}" height="${RH}"/>`;
    css += `[data-chart="${id}"]:has(.nh.r${i}:hover) .lk:not(.t${i}){stroke-opacity:.08}`;
  });
  const tag = id => P[id] ? `#${P[id].num} ${short(P[id])}` : '?';
  charts[id] = {
    tip: i => {
      if (i < sorted.length) { const l = sorted[i]; return { head: `${tag(l.from)} → ${tag(l.to)}`, rows: [{ b: String(l.n), t: l.n === 1 ? 'assistência' : 'assistências' }, { b: String(l.pts), t: 'pontos desses cestos' }] }; }
      const isL = i < sorted.length + left.length, [pid, n] = isL ? left[i - sorted.length] : right[i - sorted.length - left.length];
      const mine = links.filter(l => (isL ? l.from : l.to) === pid).sort((a, b) => b.n - a.n);
      return { head: tag(pid), rows: [
        { b: String(n), t: isL ? (n === 1 ? 'assistência' : 'assistências') : (n === 1 ? 'cesto assistido' : 'cestos assistidos') },
        ...mine.slice(0, 5).map(l => ({ k: C_US, b: String(l.n), t: (isL ? 'para ' : 'de ') + tag(isL ? l.to : l.from) }))
      ] };
    }
  };
  return `<div class="chart anet" data-chart="${id}"><style>${css}</style><svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="Rede de assistências">${svg}</svg><div class="ctip" hidden></div></div>`;
}

/* ---------- Eficiência e volume ----------
   Um ponto por jogadora: para a direita, mais posses acabam nela (uso); para cima, mais eficiente (TS%).
   As linhas tracejadas são as médias (uso de 20%: uma em cada cinco; TS% da equipa) e dividem o gráfico em quatro. */
export function scatterChart(id, pts, { xRef, yRef, host = 'v-ana', width = null } = {}) {
  if (!pts.length) return '<p class="hint">Sem dados ainda.</p>';
  const CW = width || chartWidth(host), CH = 300, L = 46, R = 14, T = 14, B = 40;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const xmax = Math.max(.3, Math.ceil((Math.max(...xs, xRef) + .03) * 20) / 20);
  const ylo = Math.max(0, Math.floor((Math.min(...ys, yRef) - .05) * 10) / 10), yhi = Math.min(1.2, Math.ceil((Math.max(...ys, yRef) + .05) * 10) / 10);
  const X = v => L + (CW - L - R) * v / xmax, Y = v => T + (CH - T - B) * (yhi - v) / (yhi - ylo);
  let svg = '';
  for (let v = ylo; v <= yhi + 1e-9; v += .1) svg += `<line class="cg" x1="${L}" x2="${CW - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="cy" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`;
  for (let v = 0; v <= xmax + 1e-9; v += .05) if (Math.round(v * 100) % 10 === 0 || xmax <= .3) svg += `<text class="cx" x="${X(v)}" y="${CH - B + 16}" text-anchor="middle">${Math.round(v * 100)}%</text>`;
  svg += `<text class="cx" x="${(L + CW - R) / 2}" y="${CH - 4}" text-anchor="middle">Uso: parte das posses que acabam nela →</text>`;
  svg += `<text class="cx" transform="translate(11 ${(T + CH - B) / 2}) rotate(-90)" text-anchor="middle">TS% (eficiência) →</text>`;
  svg += `<line class="cref" x1="${X(xRef)}" x2="${X(xRef)}" y1="${T}" y2="${CH - B}"/><line class="cref" x1="${L}" x2="${CW - R}" y1="${Y(yRef)}" y2="${Y(yRef)}"/>`;
  const q = (x, y, t, a) => `<text class="qt" x="${x}" y="${y}" text-anchor="${a}">${t}</text>`;
  const wide = CW >= 520;
  svg += q(CW - R - 4, T + 12, 'Muito e bem', 'end') + q(L + 6, T + 12, wide ? 'Pouco e bem: pode lançar mais' : 'Pouco e bem', 'start')
    + q(CW - R - 4, CH - B - 6, wide ? 'Muito e mal: escolher melhor' : 'Muito e mal', 'end') + q(L + 6, CH - B - 6, 'Pouco e mal', 'start');
  // números ao lado dos pontos: à direita, ou à esquerda se chocarem com outro já posto
  const placed = [];
  pts.slice().sort((a, b) => a.y - b.y).forEach(p => {
    const cx = X(p.x), cy = Y(p.y);
    let lx = cx + 9, anchor = 'start';
    if (placed.some(o => Math.abs(o.y - cy) < 12 && o.x1 > lx - 2 && o.x0 < lx + 20)) { lx = cx - 9; anchor = 'end'; }
    placed.push({ x0: anchor === 'start' ? lx : lx - 20, x1: anchor === 'start' ? lx + 20 : lx, y: cy });
    p._l = { x: lx, y: cy + 4, a: anchor };
  });
  pts.forEach((p, i) => {
    svg += `<circle class="sd" cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="6" fill="${C_US}"/>`;
    svg += `<text class="cv" x="${p._l.x.toFixed(1)}" y="${p._l.y.toFixed(1)}" text-anchor="${p._l.a}">${esc(p.label)}</text>`;
    svg += `<circle class="chit" data-ci="${i}" cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="13"/>`;
  });
  charts[id] = { tip: i => pts[i].tip };
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="Eficiência e volume de lançamento">${svg}</svg><div class="ctip" hidden></div></div>`;
}

/* ---------- Pontos por posse, por grupos ----------
   groups: [{ title, color, ref, refName, rows: [{ label, pts, n, color? }] }]. Uma barra por linha com os pontos por
   posse e o número de posses; a linha tracejada de cada grupo é a média (ref). */
export function pppBars(id, groups, opts = {}) {
  const f2 = v => v.toFixed(2);
  return groupBars(id, groups.map(g => ({ ...g, rows: g.rows.filter(r => r.n > 0).map(r => {
    const v = r.pts / r.n;
    return { label: r.label, color: r.color, v, vt: f2(v), sub: n => `${r.n}${n ? '' : r.n === 1 ? ' posse' : ' posses'}`, tip: { head: r.label, rows: [
      { k: r.color || g.color, b: f2(v), t: 'pontos por posse' },
      { b: String(r.pts), t: r.pts === 1 ? 'ponto' : 'pontos' },
      { b: String(r.n), t: r.n === 1 ? 'posse' : 'posses' },
      ...(g.ref != null ? [{ b: f2(g.ref), t: g.refName || 'média' }] : [])
    ] } };
  }) })), { aria: 'Pontos por posse', min: .5, ...opts });
}

/* ---------- Barras por grupos ----------
   groups: [{ title, color, ref, rows: [{ label, v, vt, sub(estreito), color?, tip }] }]. Uma barra por linha, a começar
   no zero, com o valor (vt) e uma nota (sub) à direita; a linha tracejada de cada grupo é a referência (ref). */
export function groupBars(id, groups, { host = 'v-ana', width = null, aria = '', min = 1 } = {}) {
  groups = groups.filter(g => g.rows.length);
  if (!groups.length) return '<p class="hint">Sem dados ainda.</p>';
  // em ecrãs estreitos o nome fica por cima da barra, para a barra ter a largura toda
  const CW = width || chartWidth(host), narrow = CW < 480, RH = narrow ? 40 : 28, GH = 30, BH = 14, B = 22;
  const longest = Math.max(...groups.flatMap(g => g.rows.map(r => r.label.length)));
  const LW = narrow ? -8 : Math.min(Math.round(CW * .34), Math.round(longest * 6.6) + 10), VW = narrow ? 76 : 112;
  const barY = y => narrow ? y + 18 : y + (RH - BH) / 2, labY = y => narrow ? y + 12 : y + RH / 2 + 4, valY = y => barY(y) + BH / 2 + 4;
  const vals = groups.flatMap(g => g.rows.map(r => r.v).concat(g.ref != null ? [g.ref] : []));
  const m = Math.max(min, ...vals), step = [.25, .5, 1, 2, 5, 10, 20].find(s => m / s <= (s > 1 ? 5 : 4)) || 50, max = Math.ceil(m / step) * step;
  const x0 = LW + 8, x1 = CW - VW, X = v => x0 + (x1 - x0) * v / max;
  const CH = groups.length * GH + groups.reduce((a, g) => a + g.rows.length, 0) * RH + B;
  let svg = '', y = 0; const tips = [];
  groups.forEach(g => {
    svg += `<text class="gt" x="0" y="${y + 19}">${esc(g.title)}</text>`;
    const top = y + GH; y = top;
    for (let v = 0; v <= max + 1e-9; v += step) svg += `<line class="cg${v === 0 ? ' zero' : ''}" x1="${X(v)}" x2="${X(v)}" y1="${top}" y2="${top + g.rows.length * RH}"/>`;
    if (g.ref != null) svg += `<line class="cref" x1="${X(g.ref)}" x2="${X(g.ref)}" y1="${top + 2}" y2="${top + g.rows.length * RH - 2}"/>`;
    g.rows.forEach(r => {
      const by = barY(y), b = X(r.v), len = b - x0, rr = Math.min(4, len), ci = tips.length;
      svg += `<text class="cy rl${narrow ? ' halo' : ''}" x="0" y="${labY(y)}">${esc(r.label)}</text>`;
      if (len >= .5) svg += `<path d="M${x0} ${by}H${b - rr}Q${b} ${by} ${b} ${by + rr}V${by + BH - rr}Q${b} ${by + BH} ${b - rr} ${by + BH}H${x0}Z" fill="${r.color || g.color}"/>`;
      svg += `<text class="cv halo" x="${b + 6}" y="${valY(y)}">${r.vt} <tspan class="nn2">· ${r.sub(narrow)}</tspan></text>`;
      svg += `<rect class="chit" data-ci="${ci}" x="0" y="${y}" width="${CW}" height="${RH}"/>`;
      tips.push(r.tip);
      y += RH;
    });
  });
  for (let v = 0; v <= max + 1e-9; v += step) svg += `<text class="cx" x="${X(v)}" y="${CH - 6}" text-anchor="${v === 0 && x0 < 10 ? 'start' : 'middle'}">${+v.toFixed(2)}</text>`;
  charts[id] = { tip: i => tips[i] };
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${esc(aria)}">${svg}</svg><div class="ctip" hidden></div></div>`;
}
