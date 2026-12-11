import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { db, P, short } from './state.js';
import { stats, isBox, efg, ts, poss, insights, playedIn, compute, blank } from './stats.js';
import { teamAnalysis, playerRows } from './analysis.js';
import { zone, ZONES } from './court.js';
import { pct, pc, sgn, qLabel } from './util.js';
// emblema do clube, embutido no código para o relatório funcionar sem internet
import LOGO from './assets/logo-clube.png?inline';

/* Relatórios em A4, desenhados em vetorial (texto e campo nítidos em qualquer zoom):
   - buildReport: relatório de jogo da equipa;
   - buildPlayerReport: relatório individual de uma jogadora num jogo;
   - buildPlayerSeasonReport: relatório individual de uma jogadora na época de uma equipa. */

const C = {
  ink: [23, 27, 33], mute: [112, 120, 132], line: [222, 225, 230], soft: [245, 244, 241],
  accent: [214, 138, 30], made: [35, 150, 95], miss: [206, 68, 68], white: [255, 255, 255], court: [150, 156, 166]
};
const W = 210, H = 297, M = 14;
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
// Helvetica do PDF usa WinAnsi: troca os poucos símbolos que lá não existem
const clean = s => String(s).replace(/−/g, '-').replace(/→/g, '->').replace(/[✓✗]/g, '');
const longDate = s => { const [y, m, d] = s.split('-'); return `${+d} de ${MESES[+m - 1]} de ${y}`; };
const shortDate = s => { const [, m, d] = s.split('-'); return `${+d} ${MES[+m - 1]}`; };
const num = id => P[id] ? P[id].num : '?';
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const f1 = v => v == null || !isFinite(v) ? '–' : (Math.abs(v) < .05 ? 0 : v).toFixed(1);
const s1 = v => v == null || !isFinite(v) ? '–' : (v >= .05 ? '+' : '') + f1(v);

/* Ferramentas comuns a todos os relatórios. */
function kit(doc) {
  const fill = c => doc.setFillColor(...c), stroke = c => doc.setDrawColor(...c), color = c => doc.setTextColor(...c);
  const text = (s, x, y, o = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal'); doc.setFontSize(o.size || 10); color(o.color || C.ink);
    doc.text(clean(s), x, y, { align: o.align || 'left', baseline: o.baseline || 'alphabetic', maxWidth: o.maxWidth });
  };
  const widthOf = (s, size, bold) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); return doc.getTextWidth(clean(s)); };
  // tamanho de letra que faz o texto caber em maxW (nunca maior do que size)
  const fitSize = (s, maxW, size, bold = true) => Math.min(size, size * maxW / widthOf(s, size, bold));
  const section = (title, y) => { text(title.toUpperCase(), M, y, { size: 8.5, bold: true, color: C.mute }); stroke(C.line); doc.setLineWidth(.3); doc.line(M, y + 2, W - M, y + 2); return y + 7; };
  const tableBase = {
    theme: 'plain', margin: { left: M, right: M },
    styles: { font: 'helvetica', fontSize: 8, cellPadding: { top: 1.6, bottom: 1.6, left: 1.4, right: 1.4 }, textColor: C.ink, lineColor: C.line, halign: 'right' },
    headStyles: { fontStyle: 'bold', textColor: C.mute, fontSize: 7, lineWidth: { bottom: .3 } },
    bodyStyles: { lineWidth: { bottom: .15 } },
    footStyles: { fontStyle: 'bold', lineWidth: { top: .4 }, textColor: C.ink }
  };
  // colunas de texto (índices em leftCols) alinhadas à esquerda, também no cabeçalho
  const table = (opts, leftCols = [0]) => {
    const inner = opts.didParseCell;
    autoTable(doc, { ...opts, didParseCell: d => { if (leftCols.includes(d.column.index)) d.cell.styles.halign = 'left'; if (inner) inner(d); } });
  };
  // mosaicos, 5 por linha; devolve o y a seguir
  const tw = (W - 2 * M - 4 * 3) / 5, th = 13.5, gap = 2.5;
  const tiles = (list, y) => {
    list.forEach(([v, k, c], i) => {
      const x = M + (i % 5) * (tw + 3), yy = y + Math.floor(i / 5) * (th + gap);
      fill(C.soft); doc.roundedRect(x, yy, tw, th, 1.5, 1.5, 'F');
      text(v, x + 3, yy + 7, { size: 13, bold: true, color: c || C.ink });
      text(k, x + 3, yy + 11, { size: 6.8, color: C.mute, maxWidth: tw - 5 });
    });
    return y + Math.ceil(list.length / 5) * (th + gap) + 6;
  };
  // +/- a verde/vermelho e linhas alternadas
  const pmColor = col => d => {
    if (d.section === 'body' && d.column.index === col) { const v = +String(d.cell.raw).replace('+', ''); d.cell.styles.textColor = v > 0 ? C.made : v < 0 ? C.miss : C.ink; }
    if (d.section === 'body' && d.row.index % 2 === 1) d.cell.styles.fillColor = C.soft;
  };
  // emblema num círculo branco (as partes brancas da bandeira são transparentes)
  const logo = (lx, ly, LR = 8.5) => {
    const ls = LR * 13.4 / 8.5;
    fill(C.white); doc.circle(lx, ly, LR, 'F');
    doc.addImage(LOGO, 'PNG', lx - ls / 2, ly - ls / 2, ls, ls, 'logo', 'FAST');   // comprimido: sem isto só o emblema ocupa ~600 KB no PDF
  };
  // número de página em todas as páginas
  const pageNumbers = () => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); text(`${i}/${pages}`, W - M, H - 8, { size: 7, color: C.mute, align: 'right' }); }
  };
  return { doc, fill, stroke, color, text, widthOf, fitSize, section, tableBase, table, tiles, pmColor, logo, pageNumbers };
}
const pmTxt = v => v > 0 ? C.made : v < 0 ? C.miss : C.ink;

/* Meio-campo com os lançamentos, a partir de (ox, oy) e com cw mm de largura. Devolve o y do fundo, com a legenda. */
function drawCourt(K, shots, ox, oy, cw) {
  const { doc, fill, stroke, text } = K, s = cw / 150;
  const X = x => ox + x * s, Y = v => oy + v * s;
  const arc = (cx, cy, r, a0, a1, n = 40) => { for (let i = 0; i < n; i++) { const t0 = a0 + (a1 - a0) * i / n, t1 = a0 + (a1 - a0) * (i + 1) / n; doc.line(X(cx + r * Math.cos(t0)), Y(cy + r * Math.sin(t0)), X(cx + r * Math.cos(t1)), Y(cy + r * Math.sin(t1))); } };
  const rad = d => d * Math.PI / 180;
  fill(C.soft); doc.rect(X(0), Y(0), 150 * s, 140 * s, 'F');
  fill([236, 233, 226]); doc.rect(X(50.5), Y(0), 49 * s, 58 * s, 'F');
  stroke(C.court); doc.setLineWidth(.3);
  doc.rect(X(0), Y(0), 150 * s, 140 * s, 'S');
  doc.rect(X(50.5), Y(0), 49 * s, 58 * s, 'S');
  doc.line(X(9), Y(0), X(9), Y(29.9)); doc.line(X(141), Y(0), X(141), Y(29.9));
  const a3 = Math.atan2(29.9 - 15.75, 9 - 75), b3 = Math.atan2(29.9 - 15.75, 141 - 75);
  arc(75, 15.75, 67.5, a3, b3, 60);
  arc(75, 58, 18, rad(180), 0);
  doc.setLineDashPattern([.8, .8], 0); arc(75, 58, 18, rad(180), rad(360)); doc.setLineDashPattern([], 0);
  arc(75, 15.75, 12.5, rad(180), 0);
  arc(75, 140, 18, rad(180), rad(360));
  doc.setLineWidth(.5); doc.line(X(66), Y(12), X(84), Y(12));
  stroke(C.accent); doc.circle(X(75), Y(15.75), 2.25 * s, 'S');
  shots.forEach(e => {
    if (e.made) { fill(C.made); stroke(C.white); doc.setLineWidth(.2); doc.circle(X(e.x), Y(e.y), 1.1, 'FD'); }
    else { stroke(C.miss); doc.setLineWidth(.35); const d = .9; doc.line(X(e.x) - d, Y(e.y) - d, X(e.x) + d, Y(e.y) + d); doc.line(X(e.x) - d, Y(e.y) + d, X(e.x) + d, Y(e.y) - d); }
  });
  const courtBottom = Y(140);
  fill(C.made); doc.circle(ox + 1, courtBottom + 3.6, 1, 'F');
  text('cesto', ox + 3, courtBottom + 4.5, { size: 7, color: C.mute });
  text('×', ox + 13, courtBottom + 4.6, { size: 9, bold: true, color: C.miss });
  text('falhado', ox + 16, courtBottom + 4.5, { size: 7, color: C.mute });
  return courtBottom;
}

/* Tabela das zonas ao lado do campo. Devolve o y a seguir à nota. */
function zonesTable(K, shots, y, left, s) {
  const zs = {}; Object.keys(ZONES).forEach(k => { zs[k] = { m: 0, a: 0 }; });
  shots.forEach(e => { const k = zone(e.x, e.y); zs[k].a++; if (e.made) zs[k].m++; });
  K.table({
    ...K.tableBase, startY: y, margin: { left, right: M },
    head: [['Zona', 'Conv./Tent.', '%', 'Pts/lanç.']],
    body: Object.keys(ZONES).map(k => { const v = zs[k], pv = k === 'c3' || k === 'a3' ? 3 : 2; return [ZONES[k], `${v.m}/${v.a}`, pct(v.m, v.a), v.a ? (v.m * pv / v.a).toFixed(2) : '–']; }),
    foot: [['Total', `${s.fgm}/${s.fga}`, pct(s.fgm, s.fga), s.fga ? ((s.pts - s.ftm) / s.fga).toFixed(2) : '–']],
    columnStyles: { 0: { halign: 'left' } }
  });
  const zy = K.doc.lastAutoTable.finalY + 5;
  K.text('Pts/lanç. compara zonas com valores diferentes: um triplo a 33% vale o mesmo que um lançamento de 2 a 50%.', left, zy, { size: 7, color: C.mute, maxWidth: W - M - left });
  return zy;
}

export function buildReport(g) {
  const st = stats(g), t = st.team, box = isBox(g);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `Relatório · ${g.comp} vs ${g.opponent} · ${g.date}` });
  const K = kit(doc), { fill, text, widthOf, fitSize, section, tableBase, table, pmColor } = K;

  /* ---------- página 1 ---------- */
  const us = t.pts, them = st.opp, fin = g.status === 'final';
  const result = !fin ? 'Jogo a decorrer' : us > them ? 'Vitória' : us < them ? 'Derrota' : 'Empate';
  fill(C.ink); doc.rect(0, 0, W, 40, 'F');
  text('RELATÓRIO DE JOGO', M, 11, { size: 8, bold: true, color: C.accent });
  text(`${longDate(g.date)} · ${g.home ? 'Casa' : 'Fora'} · ${g.comp}`, W - M, 11, { size: 8, color: [190, 195, 204], align: 'right' });
  const LR = 8.5;
  K.logo(M + LR, 24.5, LR);
  // nomes compridos (ex.: Seniores Femininas) encolhem até 11 pt para não tocar no resultado; se ainda assim não couberem, partem em duas linhas
  const score = `${us} – ${them}`, nameX = M + 2 * LR + 3.5, half = widthOf(score, 26, true) / 2 + 7;
  const teamName = (s, x, maxW, align) => text(s, x, 27, { size: Math.max(11, fitSize(s, maxW, 20)), bold: true, color: C.white, align, maxWidth: maxW });
  teamName(g.comp, nameX, W / 2 - half - nameX, 'left');
  text(score, W / 2, 28, { size: 26, bold: true, color: C.white, align: 'center' });
  teamName(g.opponent, W - M, W - M - (W / 2 + half), 'right');
  text(result, W / 2, 35, { size: 9, bold: true, color: !fin ? C.accent : us >= them ? [110, 210, 150] : [240, 120, 120], align: 'center' });

  let y = 50;
  const qs = Object.keys(st.qs).map(Number).sort((a, b) => a - b);
  if (qs.length) {
    y = section('Parciais', y);
    // tabela centrada; a 1.ª coluna alarga para nomes compridos
    const nameW = Math.min(60, Math.max(26, ...[g.comp, g.opponent].map(s => widthOf(s, 8, true) + 3.5)));
    const partW = nameW + 16 * (qs.length + 1), partM = (W - partW) / 2;
    table({
      ...tableBase, startY: y, tableWidth: partW, margin: { left: partM, right: partM },
      head: [['', ...qs.map(qLabel), 'Total']],
      body: [[g.comp, ...qs.map(q => st.qs[q].us), us], [clean(g.opponent), ...qs.map(q => st.qs[q].them), them]],
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: nameW } }
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  const drawTiles = list => { y = K.tiles(list, y); };
  const drawInsights = () => {
    // no PDF, os parciais e os ressaltos do adversário já estão na tabela e nos mosaicos de cima
    const ins = insights(st).filter(i => !(i.k === 'parts' && qs.length) && !(i.k === 'oppReb' && st.oppReb));
    if (!ins.length) return;
    y = section('Leitura automática', y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    ins.forEach(i => {
      const lines = doc.splitTextToSize(clean(i.t), W - 2 * M - 6);
      fill(i.c === 'good' ? C.made : i.c === 'bad' ? C.miss : i.c === 'warn' ? C.accent : C.court);
      doc.circle(M + 1.2, y - 1.1, 1, 'F');
      K.color(C.ink); doc.text(lines, M + 5, y);
      y += lines.length * 4.2 + 1.2;
    });
    y += 4;
  };
  const players = db.roster.filter(p => playedIn(g, p.id) || Object.values(st.pl[p.id] || {}).some(v => v)).sort((a, b) => a.num - b.num);

  /* jogo só com boletim: uma página, só com o que vem na folha oficial */
  if (box) {
    y = section('Equipa', y);
    drawTiles([[String(t.pts), 'Pontos'], [String(t.fgm - t.tpm), 'Lançamentos de 2 marcados'], [String(t.tpm), 'Triplos marcados'], [`${t.ftm}/${t.fta}`, `Lances livres · ${pct(t.ftm, t.fta)}`], [String(t.pf), 'Faltas pessoais']]);
    drawInsights();
    y = section('Ficha de jogo', y);
    const bline = s => [s.pts, s.fgm - s.tpm, s.tpm, `${s.ftm}/${s.fta}`, pct(s.ftm, s.fta), s.pf];
    table({
      ...tableBase, startY: y,
      head: [['#', 'Jogadora', 'PTS', '2PT', '3PT', 'LL', 'LL%', 'FP', '+/-']],
      body: players.map(p => { const s = st.pl[p.id]; return [p.num, clean(p.name), ...bline(s), sgn(s.pm)]; }),
      foot: [['', 'Equipa', ...bline(t), '']],
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 7 }, 1: { halign: 'left', cellWidth: 60 }, 2: { fontStyle: 'bold' } },
      didParseCell: pmColor(8)
    }, [0, 1]);
    y = doc.lastAutoTable.finalY + 4;
    text('2PT lançamentos de 2 marcados · 3PT triplos marcados · LL lances livres marcados/tentados · FP faltas pessoais · +/- saldo em campo', M, y + 2, { size: 6.5, color: C.mute, maxWidth: W - 2 * M });
    text('Jogo registado só com o boletim: não tem tentativas de lançamento de campo, ressaltos, assistências, perdas de bola nem quintetos.', M, y + 7, { size: 6.5, color: C.mute, maxWidth: W - 2 * M });
    return finish(false);
  }

  y = section('Equipa', y);
  const P0 = poss(t);
  drawTiles([
    [efg(t), 'eFG%'], [ts(t), 'TS%'], [String(Math.round(P0)), 'Posses (est.)'], [P0 > 0 ? (t.pts / P0).toFixed(2) : '–', 'Pontos por posse'], [String(t.tov), 'Perdas de bola'],
    [`${t.fgm}/${t.fga}`, `Lanç. campo · ${pct(t.fgm, t.fga)}`], [`${t.tpm}/${t.tpa}`, `Triplos · ${pct(t.tpm, t.tpa)}`], [`${t.ftm}/${t.fta}`, `Lances livres · ${pct(t.ftm, t.fta)}`], [`${t.orb + t.drb}`, `Ressaltos (${t.orb} of. · ${t.drb} def.)`], [`${t.ast} · ${t.stl}`, 'Assistências · roubos'],
    // 2.ª oportunidade: só nos jogos em que se registaram os ressaltos ofensivos do adversário
    // (nos outros, os pontos de 2.ª oportunidade marcados vêm na leitura automática)
    ...(st.oppReb ? [
      [String(st.sc.us), 'Pts de 2.ª oport. marcados'], [String(st.sc.them), 'Pts de 2.ª oport. sofridos'],
      [String(st.oppOrb), 'Ress. of. do adversário'], [pct(t.drb, t.drb + st.oppOrb), `Ress. defensivos · ${t.drb} de ${t.drb + st.oppOrb}`]
    ] : [])
  ]);
  drawInsights();

  y = section('Ficha de jogo', y);
  const line = s => [s.pts, `${s.fgm}/${s.fga}`, pct(s.fgm, s.fga), `${s.tpm}/${s.tpa}`, `${s.ftm}/${s.fta}`, s.orb, s.drb, s.orb + s.drb, s.ast, s.stl, s.blk, s.tov, s.pf];
  table({
    // linhas um pouco mais baixas, para caberem 12 jogadoras na 1.ª página
    ...tableBase, startY: y, styles: { ...tableBase.styles, cellPadding: { top: 1.25, bottom: 1.25, left: 1.4, right: 1.4 } },
    head: [['#', 'Jogadora', 'PTS', 'LC', 'LC%', '3P', 'LL', 'RO', 'RD', 'RT', 'AST', 'RB', 'DS', 'PB', 'FP', '+/-', 'eFG%']],
    body: players.map(p => { const s = st.pl[p.id]; return [p.num, clean(p.name), ...line(s), sgn(s.pm), efg(s)]; }),
    foot: [['', 'Equipa', ...line(t), '', efg(t)]],
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 7 }, 1: { halign: 'left', cellWidth: 36 }, 2: { fontStyle: 'bold' } },
    didParseCell: pmColor(15)
  }, [0, 1]);
  y = doc.lastAutoTable.finalY + 4;
  text('LC lançamentos de campo · 3P triplos · LL lances livres · RO/RD/RT ressaltos · AST assistências · RB roubos · DS desarmes · PB perdas de bola · FP faltas pessoais · +/- saldo em campo · eFG% = (LC + 0,5×3P) / LCT · TS% = PTS / (2×(LCT + 0,44×LLT)) · 2.ª oportunidade: pontos na mesma posse depois de um ressalto ofensivo', M, y + 2, { size: 6.5, color: C.mute, maxWidth: W - 2 * M });

  /* ---------- página 2 ---------- */
  doc.addPage();
  y = 18;
  text('Lançamentos e quintetos', M, y, { size: 16, bold: true });
  text(`${g.comp} vs ${g.opponent} · ${longDate(g.date)}`, W - M, y, { size: 8.5, color: C.mute, align: 'right' });
  y += 8;
  y = section('Mapa de lançamentos', y);

  const shots = g.events.filter(e => e.t === 'shot');
  const cw = 92;
  const courtBottom = drawCourt(K, shots, M, y, cw);
  const zy = zonesTable(K, shots, y, M + cw + 8, t);

  y = Math.max(courtBottom + 17, zy + 12);
  y = section('Lançamentos por jogadora', y);
  const zcell = (list, k) => { const l = list.filter(e => zone(e.x, e.y) === k), m = l.filter(e => e.made).length; return l.length ? `${m}/${l.length}` : '–'; };
  const shooters = players.filter(p => shots.some(e => e.p === p.id));
  table({
    ...tableBase, startY: y,
    head: [['#', 'Jogadora', 'Garrafão', 'Média dist.', 'Triplo canto', 'Triplo front./lat.', 'Total', '%']],
    body: shooters.map(p => { const l = shots.filter(e => e.p === p.id), m = l.filter(e => e.made).length; return [p.num, clean(short(p)), zcell(l, 'paint'), zcell(l, 'mid'), zcell(l, 'c3'), zcell(l, 'a3'), `${m}/${l.length}`, pct(m, l.length)]; }),
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold', cellWidth: 7 }, 1: { halign: 'left' } },
    didParseCell: d => { if (d.section === 'body' && d.row.index % 2 === 1) d.cell.styles.fillColor = C.soft; }
  }, [0, 1]);
  y = doc.lastAutoTable.finalY + 12;

  // todos os quintetos que jogaram, para os marcados e sofridos somarem o resultado do jogo
  const lu = st.lineups.filter(l => l.for || l.against || l.poss > 0).sort((a, b) => (b.for - b.against) - (a.for - a.against));
  if (lu.length) {
    if (y > H - 50) { doc.addPage(); y = 18; }
    y = section('Quintetos', y);
    table({
      ...tableBase, startY: y,
      head: [['Quinteto', 'Jogadoras', 'Marcados', 'Sofridos', '+/-', 'Posses (est.)', 'PPP']],
      body: lu.map(l => { const d = l.for - l.against; return [l.on.map(num).join(' · '), clean(l.on.map(i => P[i] ? short(P[i]).split(' ').pop() : '').join(', ')), l.for, l.against, sgn(d), Math.max(0, Math.round(l.poss)), l.poss >= 1 ? (l.for / l.poss).toFixed(2) : '–']; }),
      foot: [['Total', `${lu.length} ${lu.length === 1 ? 'quinteto' : 'quintetos'}`, us, them, sgn(us - them), Math.round(P0), P0 > 0 ? (us / P0).toFixed(2) : '–']],
      columnStyles: { 0: { halign: 'left', fontStyle: 'bold' }, 1: { halign: 'left', textColor: C.mute } },
      didParseCell: d => { if (d.section === 'body' && d.column.index === 4) { const v = +String(d.cell.raw).replace('+', ''); d.cell.styles.textColor = v > 0 ? C.made : v < 0 ? C.miss : C.ink; } }
    }, [0, 1]);
  }

  return finish(true);

  /* rodapé: número de página em todas; explicação do PPP só na última (e só quando há PPP) */
  function finish(withPpp) {
    K.pageNumbers();
    if (withPpp) {
      const ppp = 'PPP (pontos por posse)';
      text(ppp, M, H - 8, { size: 7, bold: true, color: C.mute });
      text(' = pontos marcados ÷ posses (est.), sendo posses = lanç. campo tent. + 0,44×lances livres tent. – ressaltos of. + perdas de bola',
        M + widthOf(ppp, 7, true), H - 8, { size: 7, color: C.mute });
    }
    return { blob: doc.output('blob'), name: `relatorio-${g.date}-${slug(g.comp)}-vs-${slug(g.opponent) || 'adversario'}.pdf` };
  }
}

/* ---------- Relatórios individuais ---------- */

/* Faixa escura do topo: emblema, número e nome da jogadora; à direita, o contexto (jogo ou época). */
function playerBand(K, p, label, meta, right1, right2, right2Color) {
  const { doc, fill, text, fitSize } = K;
  fill(C.ink); doc.rect(0, 0, W, 40, 'F');
  text(label, M, 11, { size: 8, bold: true, color: C.accent });
  text(meta, W - M, 11, { size: 8, color: [190, 195, 204], align: 'right' });
  const LR = 8.5;
  K.logo(M + LR, 24.5, LR);
  const nx = M + 2 * LR + 4, rightW = 62;
  text(String(p.num), nx, 31, { size: 30, bold: true, color: C.accent });
  const nameX = nx + K.widthOf(String(p.num), 30, true) + 4, maxW = W - M - rightW - nameX - 4;
  text(p.name, nameX, 25.5, { size: Math.max(11, fitSize(p.name, maxW, 20)), bold: true, color: C.white, maxWidth: maxW });
  text([p.pos, ...(p.teams || [])].filter(Boolean).join(' · '), nameX, 32, { size: 8, color: [190, 195, 204], maxWidth: maxW });
  text(right1, W - M, 25.5, { size: Math.max(9, fitSize(right1, rightW, 13)), bold: true, color: C.white, align: 'right', maxWidth: rightW });
  text(right2, W - M, 32.5, { size: 9, bold: true, color: right2Color || [190, 195, 204], align: 'right' });
}

const resultColor = (us, them, fin = true) => !fin ? C.accent : us >= them ? [110, 210, 150] : [240, 120, 120];
const fileName = (p, rest) => `relatorio-individual-${p.num}-${slug(p.name)}-${rest}.pdf`;

/* Uma jogadora num jogo: só as estatísticas dela. */
export function buildPlayerReport(g, pid) {
  const p = P[pid], st = stats(g), s = st.pl[pid] || blank(), box = isBox(g), t = st.team;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `Relatório individual · #${p.num} ${p.name} · ${g.comp} vs ${g.opponent} · ${g.date}` });
  const K = kit(doc), { text, section, tableBase, table } = K;
  const us = t.pts, them = st.opp, fin = g.status === 'final';
  const result = !fin ? 'Jogo a decorrer' : us > them ? 'Vitória' : us < them ? 'Derrota' : 'Empate';
  playerBand(K, p, 'RELATÓRIO INDIVIDUAL · JOGO', `${longDate(g.date)} · ${g.home ? 'Casa' : 'Fora'} · ${g.comp}`,
    `vs ${g.opponent}`, `${us} – ${them} · ${result}`, resultColor(us, them, fin));

  let y = 50;
  if (box) {
    y = section('Estatísticas', y);
    y = K.tiles([
      [String(s.pts), 'Pontos'], [String(s.fgm - s.tpm), 'Lançamentos de 2 marcados'], [String(s.tpm), 'Triplos marcados'],
      [`${s.ftm}/${s.fta}`, `Lances livres · ${pct(s.ftm, s.fta)}`], [String(s.pf), 'Faltas pessoais'],
      [sgn(s.pm), '+/- (saldo com ela em campo)', pmTxt(s.pm)]
    ], y);
    text('Jogo registado só com o boletim: não tem tentativas de lançamento de campo, ressaltos, assistências, perdas de bola nem o mapa de lançamentos.', M, y, { size: 7, color: C.mute, maxWidth: W - 2 * M });
    K.pageNumbers();
    return { blob: doc.output('blob'), name: fileName(p, `${g.date}-vs-${slug(g.opponent) || 'adversario'}`) };
  }

  const r = playerRows([{ g, st, box }]).find(x => x.id === pid);
  const on = r ? r.on : { for: 0, against: 0, poss: 0 };
  y = section('Estatísticas', y);
  y = K.tiles([
    [String(s.pts), 'Pontos'], [`${s.fgm}/${s.fga}`, `Lanç. campo · ${pct(s.fgm, s.fga)}`], [`${s.tpm}/${s.tpa}`, `Triplos · ${pct(s.tpm, s.tpa)}`],
    [`${s.ftm}/${s.fta}`, `Lances livres · ${pct(s.ftm, s.fta)}`], [`${efg(s)} · ${ts(s)}`, 'eFG% · TS%'],
    [String(s.orb + s.drb), `Ressaltos (${s.orb} of. · ${s.drb} def.)`], [String(s.ast), 'Assistências'], [`${s.stl} · ${s.blk}`, 'Roubos · desarmes'],
    [String(s.tov), 'Perdas de bola'], [String(s.pf), 'Faltas pessoais'],
    [sgn(s.pm), '+/- (saldo com ela em campo)', pmTxt(s.pm)], [`${on.for}–${on.against}`, 'Equipa com ela em campo: marcados–sofridos'],
    [String(Math.max(0, Math.round(on.poss))), 'Posses da equipa com ela em campo (est.)'], [pc(r && r.usage), 'Uso: posses que acabam nela'],
    [s.fga ? ((s.pts - s.ftm) / s.fga).toFixed(2) : '–', 'Pontos por lançamento de campo']
  ], y);

  // por período: as mesmas contas, só com os registos de cada período em que esteve em campo
  const qs = [...new Set(g.events.map(e => e.q))].sort((a, b) => a - b)
    .filter(q => g.events.some(e => e.q === q && (e.p === pid || (e.on && e.on.includes(pid)))));
  if (qs.length) {
    y = section('Por período', y);
    const line = x => [x.pts, `${x.fgm}/${x.fga}`, `${x.tpm}/${x.tpa}`, `${x.ftm}/${x.fta}`, x.orb, x.drb, x.ast, x.stl, x.blk, x.tov, x.pf, sgn(x.pm)];
    table({
      ...tableBase, startY: y,
      head: [['Período', 'PTS', 'LC', '3P', 'LL', 'RO', 'RD', 'AST', 'RB', 'DS', 'PB', 'FP', '+/-']],
      body: qs.map(q => [q > 4 ? 'Prolongamento' + (q > 5 ? ' ' + (q - 4) : '') : qLabel(q) + ' período', ...line(compute(g.events.filter(e => e.q === q)).pl[pid] || blank())]),
      foot: [['Total', ...line(s)]],
      columnStyles: { 1: { fontStyle: 'bold' } },
      didParseCell: K.pmColor(12)
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  const shots = g.events.filter(e => e.t === 'shot' && e.p === pid);
  y = section('Mapa de lançamentos', y);
  if (shots.length) {
    const cw = 92, bottom = drawCourt(K, shots, M, y, cw), zy = zonesTable(K, shots, y, M + cw + 8, s);
    y = Math.max(bottom + 12, zy + 8);
  } else { text('Não lançou de campo neste jogo.', M, y + 2, { size: 9, color: C.mute }); y += 10; }

  text('LC lançamentos de campo · 3P triplos · LL lances livres · RO/RD ressaltos ofensivos/defensivos · AST assistências · RB roubos · DS desarmes · PB perdas de bola · FP faltas pessoais · +/- saldo da equipa com ela em campo · eFG% = (LC + 0,5×3P) / LCT · TS% = PTS / (2×(LCT + 0,44×LLT)) · Uso: parte das posses da equipa que acabam nela (lançamento, lance livre ou perda) enquanto está em campo', M, Math.min(y, H - 22), { size: 6.5, color: C.mute, maxWidth: W - 2 * M });
  K.pageNumbers();
  return { blob: doc.output('blob'), name: fileName(p, `${g.date}-vs-${slug(g.opponent) || 'adversario'}`) };
}

/* Uma jogadora na época de uma equipa: médias, jogo a jogo e mapa de lançamentos. */
export function buildPlayerSeasonReport(team, pid) {
  const p = P[pid], A = teamAnalysis(team), r = A.players.find(x => x.id === pid);
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `Relatório individual · #${p.num} ${p.name} · ${team}` });
  const K = kit(doc), { text, section, tableBase, table } = K;
  const lines = r ? r.lines : [], n = lines.length, nl = r ? r.nl : 0, nb = n - nl;
  const w = lines.filter(l => l.st.team.pts > l.st.opp).length, l0 = lines.filter(l => l.st.team.pts < l.st.opp).length;
  const span = n ? `${shortDate(lines[0].g.date)} a ${shortDate(lines[n - 1].g.date)} ${lines[n - 1].g.date.slice(0, 4)}` : '';
  playerBand(K, p, 'RELATÓRIO INDIVIDUAL · ÉPOCA', `${team}${span ? ' · ' + span : ''}`, team, `${n} ${n === 1 ? 'jogo' : 'jogos'} · ${w}V ${l0}D`);

  let y = 50;
  if (!r) {
    text(`Ainda não jogou nenhum jogo terminado dos ${team}.`, M, y, { size: 10, color: C.mute });
    K.pageNumbers();
    return { blob: doc.output('blob'), name: fileName(p, `${slug(team)}-epoca`) };
  }
  const a = r.all, lv = r.lv, per = (v, k) => k ? (v / k).toFixed(1) : '–';
  const diff = r.onNet != null && r.offNet != null ? r.onNet - r.offNet : null;
  y = section('Médias por jogo', y);
  y = K.tiles([
    [per(a.pts, n), 'Pontos'], [per(lv.orb + lv.drb, nl), 'Ressaltos'], [per(lv.ast, nl), 'Assistências'], [per(lv.tov, nl), 'Perdas de bola'], [per(a.pf, n), 'Faltas pessoais'],
    [pct(lv.fgm, lv.fga), `Lanç. campo · ${lv.fgm}/${lv.fga}`], [pct(lv.tpm, lv.tpa), `Triplos · ${lv.tpm}/${lv.tpa}`], [pct(a.ftm, a.fta), `Lances livres · ${a.ftm}/${a.fta}`],
    [efg(lv), 'eFG% (lançamento efetivo)'], [ts(lv), 'TS% (eficiência real)'],
    [s1(a.pm / n), '+/- por jogo', pmTxt(a.pm)], [pc(r.usage), 'Uso: posses que acabam nela'],
    [s1(r.onNet), 'Saldo da equipa por 100 posses com ela', pmTxt(r.onNet || 0)], [s1(r.offNet), 'Saldo da equipa por 100 posses sem ela', pmTxt(r.offNet || 0)],
    [s1(diff), 'Diferença com e sem ela em campo', pmTxt(diff || 0)]
  ], y);
  if (nb) { text(`${nb} ${nb === 1 ? 'jogo só com boletim conta' : 'jogos só com boletim contam'} para os pontos, os lances livres, as faltas e o +/-. O resto usa só os ${nl} jogos com registo ao vivo.`, M, y - 2, { size: 7, color: C.mute, maxWidth: W - 2 * M }); y += 5; }

  y = section('Jogo a jogo', y);
  const dash = '–';
  table({
    ...tableBase, startY: y,
    head: [['Data', 'Adversário', 'Res.', 'PTS', 'LC', '3P', 'LL', 'RO', 'RD', 'AST', 'RB', 'DS', 'PB', 'FP', '+/-']],
    body: lines.map(({ g, st, box, s }) => {
      const res = st.team.pts > st.opp ? 'V' : st.team.pts < st.opp ? 'D' : 'E';
      return [shortDate(g.date), clean(g.opponent) + (box ? ' (boletim)' : ''), `${res} ${st.team.pts}-${st.opp}`, s.pts,
        box ? `${s.fgm}/${dash}` : `${s.fgm}/${s.fga}`, box ? `${s.tpm}/${dash}` : `${s.tpm}/${s.tpa}`, `${s.ftm}/${s.fta}`,
        box ? dash : s.orb, box ? dash : s.drb, box ? dash : s.ast, box ? dash : s.stl, box ? dash : s.blk, box ? dash : s.tov, s.pf, sgn(s.pm)];
    }),
    foot: [['Total', `${n} ${n === 1 ? 'jogo' : 'jogos'}`, `${w}V ${l0}D`, a.pts, `${a.fgm}/${nb ? dash : lv.fga}`, `${a.tpm}/${nb ? dash : lv.tpa}`, `${a.ftm}/${a.fta}`, lv.orb, lv.drb, lv.ast, lv.stl, lv.blk, lv.tov, a.pf, sgn(a.pm)]],
    columnStyles: { 1: { halign: 'left' }, 3: { fontStyle: 'bold' } },
    didParseCell: K.pmColor(14)
  }, [0, 1, 2]);
  y = doc.lastAutoTable.finalY + 10;

  const shots = A.live.flatMap(x => x.g.events.filter(e => e.t === 'shot' && e.p === pid));
  if (shots.length) {
    if (y > H - 95) { doc.addPage(); y = 18; }
    y = section(`Mapa de lançamentos · ${nl} ${nl === 1 ? 'jogo' : 'jogos'} com registo ao vivo`, y);
    const cw = 92, bottom = drawCourt(K, shots, M, y, cw), zy = zonesTable(K, shots, y, M + cw + 8, lv);
    y = Math.max(bottom + 12, zy + 8);
  }
  if (y > H - 24) { doc.addPage(); y = 18; }
  text('LC lançamentos de campo · 3P triplos · LL lances livres · RO/RD ressaltos ofensivos/defensivos · AST assistências · RB roubos · DS desarmes · PB perdas de bola · FP faltas pessoais · +/- saldo da equipa com ela em campo · Uso: parte das posses da equipa que acabam nela enquanto está em campo · Saldo por 100 posses: pontos marcados menos sofridos, por cada 100 posses (estimadas) da equipa', M, y, { size: 6.5, color: C.mute, maxWidth: W - 2 * M });
  K.pageNumbers();
  return { blob: doc.output('blob'), name: fileName(p, `${slug(team)}-epoca`) };
}
