import { $, esc, pct } from '../util.js';
import { zoneTable } from '../analysis.js';
import { ZONES, courtLines, mark } from '../court.js';

/* Gráficos e mapa de lançamentos partilhados pela Análise e pela ficha da atleta. */

// cores dos gráficos (validadas para daltonismo sobre o fundo escuro): nós a laranja, o adversário a azul
export const C_US = '#D4882C', C_THEM = '#5A93E8';
const games = n => `${n} ${n === 1 ? 'jogo' : 'jogos'}`;
const tile = (v, k) => `<div class="tile"><div class="v">${v}</div><div class="k">${k}</div></div>`;

/* ---------- Gráfico de linhas ----------
   Um só eixo; legenda quando há mais de uma série; o valor do último jogo ao lado da linha;
   tocar ou passar o rato mostra os números desse jogo. Os jogos sem o número (ex.: boletim no eFG%) ficam em branco.
   ref: linha de referência tracejada (ex.: a média), com o nome à direita. */
const charts = {};
const CH = 190, CL = 36, CR = 46, CT = 12, CB = 24;
// desenhado à largura real do cartão (altura fixa), para o texto ficar sempre do mesmo tamanho
const chartWidth = host => { const w = $(host).clientWidth; return w ? Math.max(300, Math.min(1100, w - 34)) : 640; };

export function lineChart(id, labels, series, { unit = '', host = 'v-ana', ref = null, width = null, signed = false } = {}) {
  const CW = width || chartWidth(host);
  const all = series.flatMap(s => s.vals).filter(v => v != null);
  if (!all.length) return '<p class="hint">Sem dados ainda.</p>';
  const lo = Math.min(0, ...all), hi = Math.max(...all, 1);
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

function showTip(hit) {
  const box = hit.closest('.chart'), c = charts[box.dataset.chart]; if (!c) return;
  const i = +hit.dataset.ci, svg = box.querySelector('svg'), tip = box.querySelector('.ctip'), xh = box.querySelector('.xh');
  xh.setAttribute('x1', c.X(i)); xh.setAttribute('x2', c.X(i)); xh.setAttribute('visibility', 'visible');
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 'th'; h.textContent = c.labels[i].t; tip.appendChild(h);
  c.series.forEach(s => {
    const row = document.createElement('div'); row.className = 'tr';
    const k = document.createElement('i'); k.style.borderColor = s.color;
    const b = document.createElement('b'); b.textContent = s.vals[i] == null ? '–' : c.fmt(s.vals[i]);
    const t = document.createElement('span'); t.textContent = s.name;
    row.append(k, b, t); tip.appendChild(row);
  });
  tip.hidden = false;
  const scale = svg.getBoundingClientRect().width / c.W, px = c.X(i) * scale, wrap = box.getBoundingClientRect().width;
  const left = px > wrap * .6 ? px - tip.offsetWidth - 12 : px + 12;
  tip.style.left = Math.max(0, left) + 'px';
  tip.style.top = (box.querySelector('.clegend') ? 22 : 0) + 'px';
}
function hideTips(host, except) {
  host.querySelectorAll('.chart').forEach(b => {
    if (b === except) return;
    b.querySelector('.ctip').hidden = true;
    b.querySelector('.xh').setAttribute('visibility', 'hidden');
  });
}

/* Liga o toque e o rato aos gráficos de uma vista (uma vez, no arranque). */
export function bindCharts(host) {
  const hover = e => {
    const hit = e.target.closest && e.target.closest('.chit');
    if (hit) { hideTips(host, hit.closest('.chart')); showTip(hit); } else hideTips(host);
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
