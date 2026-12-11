import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { db, P, short, TEAMS } from './state.js';
import { stats, isBox, efg, ts, poss, insights, playedIn, compute, blank } from './stats.js';
import { playerRows } from './analysis.js';
import { zone, ZONES } from './court.js';
import { pct, pc, sgn, qLabel } from './util.js';
// emblema do clube, embutido no código para o relatório funcionar sem internet
import LOGO from './assets/logo-clube.png?inline';

/* Relatórios em A4, desenhados em vetorial (texto e campo nítidos em qualquer zoom):
   - buildReport: relatório de jogo da equipa;
   - buildPlayerReport: relatório individual de uma jogadora num jogo;
   - buildPlayerSeasonReport: relatório individual de uma jogadora na época, com todas as equipas em que jogou. */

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

/* Ferramentas comuns a todos os relatórios. o: tamanhos (os relatórios individuais apertam-nos para encher as folhas). */
const NORMAL = { th: 13.5, gap: 2.5, after: 6, vfont: 13, kfont: 6.8, pad: 1.6, font: 8 };
function kit(doc, o = NORMAL) {
  const L = { ...NORMAL, ...o };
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
    styles: { font: 'helvetica', fontSize: L.font, cellPadding: { top: L.pad, bottom: L.pad, left: 1.4, right: 1.4 }, textColor: C.ink, lineColor: C.line, halign: 'right' },
    headStyles: { fontStyle: 'bold', textColor: C.mute, fontSize: L.font - 1, lineWidth: { bottom: .3 } },
    bodyStyles: { lineWidth: { bottom: .15 } },
    footStyles: { fontStyle: 'bold', lineWidth: { top: .4 }, textColor: C.ink }
  };
  // colunas de texto (índices em leftCols) alinhadas à esquerda, também no cabeçalho
  const table = (opts, leftCols = [0]) => {
    const inner = opts.didParseCell;
    autoTable(doc, { ...opts, didParseCell: d => { if (leftCols.includes(d.column.index)) d.cell.styles.halign = 'left'; if (inner) inner(d); } });
  };
  // mosaicos, 5 por linha; devolve o y a seguir
  const tw = (W - 2 * M - 4 * 3) / 5, th = L.th, gap = L.gap;
  const tiles = (list, y) => {
    list.forEach(([v, k, c], i) => {
      const x = M + (i % 5) * (tw + 3), yy = y + Math.floor(i / 5) * (th + gap);
      fill(C.soft); doc.roundedRect(x, yy, tw, th, 1.5, 1.5, 'F');
      text(v, x + 3, yy + th - 6.5, { size: L.vfont, bold: true, color: c || C.ink });
      text(k, x + 3, yy + th - 2.5, { size: L.fit ? Math.max(5.6, fitSize(k, tw - 5, L.kfont, false)) : L.kfont, color: C.mute, maxWidth: tw - 5 });
    });
    return y + Math.ceil(list.length / 5) * (th + gap) + L.after;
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
  return { doc, fill, stroke, color, text, widthOf, fitSize, section, tableBase, table, tiles, tw, pmColor, logo, pageNumbers };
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

/* ---------- Relatórios individuais ----------
   Para não haver folhas quase vazias (uma folha só com a legenda, por exemplo), cada relatório é primeiro medido em
   três tamanhos, do normal ao mais apertado. Fica o que precisa de menos folhas e, entre esses, o de letra maior.
   Os blocos que vêm depois das tabelas são arrumados para as folhas ficarem cheias: os blocos extra (máximos da época,
   casa e fora, comparação com a época) entram quando há espaço, e o mapa de lançamentos e o gráfico crescem até ao fundo. */

const LEVELS = [
  { ...NORMAL, fit: true },
  { th: 12.5, gap: 2, after: 5, vfont: 12.5, kfont: 6.5, pad: 1.2, font: 7.6, fit: true },
  { th: 11.8, gap: 1.8, after: 4, vfont: 12, kfont: 6.2, pad: .85, font: 7.2, fit: true }
];
const BOTTOM = H - 14;                // por baixo fica o número da página
const TOP = 18;                       // onde começam as folhas seguintes
const GAP = 7;                        // espaço entre blocos
const CW_MIN = 70, CW_MAX = 100;      // largura do campo (mm)
const CH_MIN = 34, CH_MAX = 90;       // altura do gráfico (mm)
// altura dos blocos, já com o espaço a seguir
const courtH = (cw, zonesH) => 7 + Math.max(cw * 14 / 15 + 8, zonesH) + GAP;
const chartH = ch => 7 + ch + 6 + GAP;
// e o contrário: o tamanho do campo e do gráfico para a altura que lhes calhou
const cwFor = h => Math.max(CW_MIN, Math.min(CW_MAX, (h - GAP - 15) * 15 / 14));
const chFor = h => Math.max(CH_MIN, Math.min(CH_MAX, h - chartH(0)));

/* Dá a altura mínima a cada bloco e o que sobra aos que crescem (primeiro o mapa, depois o gráfico). */
function grow(list, avail) {
  let free = avail - list.reduce((a, b) => a + b.min, 0);
  if (free < -.01) return null;
  const size = {};
  list.forEach(b => { size[b.id] = b.min; });
  list.filter(b => b.max > b.min).sort((a, b) => a.pri - b.pri).forEach(b => { const d = Math.max(0, Math.min(free, b.max - b.min)); size[b.id] += d; free -= d; });
  return { size, gap: Math.max(0, free) };
}

/* Arruma os blocos que vêm depois das tabelas. blocks: [{ id, min, max, opt, pri }] pela ordem do relatório;
   opt: bloco extra, só entra se couber. room: espaço até ao fundo da folha onde as tabelas acabam.
   two: não cabe tudo nessa folha, e uma parte vai para uma folha nova (que também tem de ficar cheia).
   Experimenta todas as combinações e fica com a que deixa menos espaço vazio. */
function arrange(blocks, room, legendH, two) {
  const opt = blocks.filter(b => b.opt);
  let best = null;
  for (let mask = 0; mask < 1 << opt.length; mask++) {
    const used = blocks.filter(b => !b.opt || mask & 1 << opt.indexOf(b)), extra = used.filter(b => b.opt).length;
    for (let side = 0; side < (two ? 1 << used.length : 1); side++) {
      const A = used.filter((b, i) => !(side & 1 << i)), B = used.filter((b, i) => side & 1 << i);
      // quando a folha acaba num bloco, o espaço que vem a seguir a ele não é preciso
      const fa = grow(A, two ? room + (A.length ? GAP : 0) : room - legendH), fb = two ? grow(B, BOTTOM - TOP - legendH) : { size: {}, gap: 0 };
      if (!fa || !fb) continue;
      const cost = fa.gap ** 2 + fb.gap ** 2 - 10 * extra;
      if (!best || cost < best.cost) best = { cost, here: A.map(b => b.id), next: B.map(b => b.id), size: { ...fa.size, ...fb.size } };
    }
  }
  return best;
}

/* Mede o relatório em cada tamanho e escolhe: menos folhas; depois letra maior; depois folhas mais cheias. */
function choose(measure, blocksOf) {
  let best = null;
  LEVELS.forEach((L, i) => {
    const m = measure(L), blocks = blocksOf(m), room = BOTTOM - m.y;
    let plan = arrange(blocks, room, m.legendH, false), pages = m.pages;
    if (!plan) { plan = arrange(blocks, room, m.legendH, true); pages++; }
    if (!plan) return;
    const score = pages * 1e6 + i * 2500 + plan.cost;
    if (!best || score < best.score) best = { score, L, plan };
  });
  if (best) return best;
  // não deve acontecer: tudo numa folha nova, no tamanho mínimo
  const m = measure(LEVELS[2]), blocks = blocksOf(m), size = {};
  blocks.filter(b => !b.opt).forEach(b => { size[b.id] = b.min; });
  return { L: LEVELS[2], plan: { here: [], next: Object.keys(size), size } };
}

/* Faixa escura do topo: emblema, número e nome da jogadora; à direita, o contexto (jogo ou época). */
function playerBand(K, p, label, meta, right1, right2, right2Color, final) {
  const { doc, fill, text, fitSize } = K;
  fill(C.ink); doc.rect(0, 0, W, 40, 'F');
  text(label, M, 11, { size: 8, bold: true, color: C.accent });
  text(meta, W - M, 11, { size: 8, color: [190, 195, 204], align: 'right' });
  const LR = 8.5;
  // nas medições não se põe o emblema (é o que mais demora)
  if (final) K.logo(M + LR, 24.5, LR); else { fill(C.white); doc.circle(M + LR, 24.5, LR, 'F'); }
  const nx = M + 2 * LR + 4, rightW = 62;
  text(String(p.num), nx, 31, { size: 30, bold: true, color: C.accent });
  const nameX = nx + K.widthOf(String(p.num), 30, true) + 4, maxW = W - M - rightW - nameX - 4;
  const ns = Math.max(9, fitSize(p.name, maxW, 20));
  text(cut(K, p.name, maxW, ns, true), nameX, 25.5, { size: ns, bold: true, color: C.white });
  text([p.pos, ...(p.teams || [])].filter(Boolean).join(' · '), nameX, 32, { size: 8, color: [190, 195, 204], maxWidth: maxW });
  text(right1, W - M, 25.5, { size: Math.max(9, fitSize(right1, rightW, 13)), bold: true, color: C.white, align: 'right', maxWidth: rightW });
  text(right2, W - M, 32.5, { size: 9, bold: true, color: right2Color || [190, 195, 204], align: 'right' });
}

const resultColor = (us, them, fin = true) => !fin ? C.accent : us >= them ? [110, 210, 150] : [240, 120, 120];
const fileName = (p, rest) => `relatorio-individual-${p.num}-${slug(p.name)}-${rest}.pdf`;
const newDoc = title => { const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true }); doc.setProperties({ title }); return doc; };
const vd = (us, them) => us > them ? 'V' : us < them ? 'D' : 'E';
// corta um texto com reticências para caber em maxW
const cut = (K, s, maxW, size, bold = false) => {
  s = clean(s);
  if (K.widthOf(s, size, bold) <= maxW) return s;
  while (s.length > 4 && K.widthOf(s + '...', size, bold) > maxW) s = s.slice(0, -1);
  return s.trimEnd() + '...';
};
// colunas curtas que não partem (data, equipa, resultado) e adversário cortado com reticências
const noWrap = cols => Object.fromEntries(cols.map(c => [c, { cellWidth: 'wrap' }]));

/* legenda em letra pequena; devolve a altura que ocupa */
const legendHeight = (K, s) => { K.doc.setFont('helvetica', 'normal'); K.doc.setFontSize(6.5); return K.doc.splitTextToSize(clean(s), W - 2 * M).length * 2.64 + 1; };
const drawLegend = (K, s, y) => K.text(s, M, y + 2, { size: 6.5, color: C.mute, maxWidth: W - 2 * M });
// altura de um bloco, desenhado numa folha à parte do documento de medição
const heightOf = (doc, draw) => { doc.addPage(); return draw(TOP) - TOP; };

/* altura da tabela das zonas (com a nota). Mede-se com o campo mais largo: a tabela fica mais estreita e a nota pode ocupar mais linhas. */
function zonesHeight(K, shots, s) {
  K.doc.addPage();
  return zonesTable(K, shots, TOP, M + CW_MAX + 8, s) - TOP + 4;
}

function courtSection(K, title, shots, s, y, cw) {
  y = K.section(title, y);
  const bottom = drawCourt(K, shots, M, y, cw), zy = zonesTable(K, shots, y, M + cw + 8, s);
  return Math.max(bottom + 8, zy + 4) + GAP;
}

/* Gráfico de colunas: pontos em cada jogo, com a média. hl: o jogo a destacar (os outros ficam a cinzento). */
function pointsChart(K, lines, x0, y0, w, h, hl = -1) {
  const { doc, fill, stroke, text } = K;
  const vals = lines.map(l => l.s.pts), n = vals.length, max = Math.max(...vals, 1);
  const step = [1, 2, 5, 10, 20, 25].find(v => max / v <= 4) || 50, top = Math.ceil(max / step) * step;
  const L = x0 + 8, R = x0 + w - 15, B = y0 + h, T = y0 + 2, slot = (R - L) / n;
  const Y = v => B - (B - T) * v / top;
  doc.setLineWidth(.15); stroke(C.line);
  for (let v = 0; v <= top; v += step) { doc.line(L, Y(v), R, Y(v)); text(String(v), L - 2, Y(v) + 1, { size: 6.3, color: C.mute, align: 'right' }); }
  const bw = Math.min(7, slot * .62), r = Math.min(.8, bw / 2), every = Math.max(1, Math.ceil(n / Math.floor((R - L) / 13)));
  vals.forEach((v, i) => {
    const cx = L + slot * (i + .5), x = cx - bw / 2, y = Y(v), on = hl < 0 || i === hl;
    if (v > 0) {
      fill(on ? C.accent : [208, 211, 217]);
      doc.roundedRect(x, y, bw, B - y, r, r, 'F');
      if (B - y > r) doc.rect(x, B - Math.max(r, (B - y) / 2), bw, Math.max(r, (B - y) / 2), 'F');   // base reta
    }
    if (slot >= 4.2) text(String(v), cx, y - 1, { size: 6.3, bold: true, align: 'center', color: on ? C.ink : C.mute });
    if (i % every === 0 || i === n - 1 || i === hl) text(shortDate(lines[i].g.date), cx, B + 3.8, { size: 6, bold: i === hl, color: i === hl ? C.ink : C.mute, align: 'center' });
  });
  // média
  const avg = vals.reduce((a, b) => a + b, 0) / n;
  stroke(C.ink); doc.setLineWidth(.3); doc.line(L, Y(avg), R, Y(avg));
  text('média', R + 1.5, Y(avg) - .4, { size: 6.3, color: C.mute });
  text(f1(avg), R + 1.5, Y(avg) + 2.4, { size: 6.5, bold: true });
}

/* Os jogos terminados da jogadora, de todas as equipas, por data. */
function seasonLines(pid) {
  const games = db.games.filter(g => g.status === 'final' && playedIn(g, pid)).sort((a, b) => a.date.localeCompare(b.date))
    .map(g => ({ g, st: stats(g), box: isBox(g) }));
  const r = playerRows(games).find(x => x.id === pid);
  return { games, r, lines: r ? r.lines : [] };
}

/* ----- uma jogadora num jogo ----- */

const GAME_LEGEND = 'LC lançamentos de campo · 3P triplos · LL lances livres · RO/RD ressaltos ofensivos/defensivos · RT ressaltos · AST assistências · RB roubos · DS desarmes · PB perdas de bola · FP faltas pessoais · +/- saldo da equipa com ela em campo · eFG% = (LC + 0,5×3P) / LCT · TS% = PTS / (2×(LCT + 0,44×LLT)) · Uso: parte das posses da equipa que acabam nela (lançamento, lance livre ou perda) enquanto está em campo';

/* Uma jogadora num jogo: só as estatísticas dela. */
export function buildPlayerReport(g, pid) {
  const p = P[pid], st = stats(g), s = st.pl[pid] || blank();
  const name = fileName(p, `${g.date}-vs-${slug(g.opponent) || 'adversario'}`);
  if (isBox(g)) return { blob: boletimGame(g, pid, p, st, s).output('blob'), name };
  const ctx = { g, pid, p, st, s, shots: g.events.filter(e => e.t === 'shot' && e.p === pid), S: seasonLines(pid) };
  const best = choose(L => liveGame(ctx, L, null), m => [
    m.compareH && { id: 'compare', min: m.compareH, max: m.compareH, opt: true },
    ctx.S.lines.length >= 3 && { id: 'chart', min: chartH(CH_MIN), max: chartH(CH_MAX), pri: 1, opt: true },
    ctx.shots.length ? { id: 'court', min: courtH(CW_MIN, m.zonesH), max: courtH(CW_MAX, m.zonesH), pri: 0 } : { id: 'noshots', min: 17, max: 17 }
  ].filter(Boolean));
  return { blob: liveGame(ctx, best.L, best.plan).output('blob'), name };
}

/* plan = null: só mede (onde acabam as tabelas e a altura de cada bloco) */
function liveGame({ g, pid, p, st, s, shots, S }, L, plan) {
  const t = st.team, final = !!plan;
  const doc = newDoc(`Relatório individual · #${p.num} ${p.name} · ${g.comp} vs ${g.opponent} · ${g.date}`);
  const K = kit(doc, L), { text, section, tableBase, table } = K;
  const us = t.pts, them = st.opp, fin = g.status === 'final';
  const result = !fin ? 'Jogo a decorrer' : us > them ? 'Vitória' : us < them ? 'Derrota' : 'Empate';
  playerBand(K, p, 'RELATÓRIO INDIVIDUAL · JOGO', `${longDate(g.date)} · ${g.home ? 'Casa' : 'Fora'} · ${g.comp}`,
    `vs ${g.opponent}`, `${us} – ${them} · ${result}`, resultColor(us, them, fin), final);

  const r = playerRows([{ g, st, box: false }]).find(x => x.id === pid);
  const on = r ? r.on : { for: 0, against: 0, poss: 0 };
  let y = section('Estatísticas', 50);
  y = K.tiles([
    [String(s.pts), 'Pontos'], [`${s.fgm}/${s.fga}`, `Lanç. campo · ${pct(s.fgm, s.fga)}`], [`${s.tpm}/${s.tpa}`, `Triplos · ${pct(s.tpm, s.tpa)}`],
    [`${s.ftm}/${s.fta}`, `Lances livres · ${pct(s.ftm, s.fta)}`], [`${efg(s)} · ${ts(s)}`, 'eFG% · TS%'],
    [String(s.orb + s.drb), `Ressaltos (${s.orb} of. · ${s.drb} def.)`], [String(s.ast), 'Assistências'], [`${s.stl} · ${s.blk}`, 'Roubos · desarmes'],
    [String(s.tov), 'Perdas de bola'], [String(s.pf), 'Faltas pessoais'],
    [sgn(s.pm), '+/- (saldo com ela em campo)', pmTxt(s.pm)], [`${on.for}–${on.against}`, 'Marcados–sofridos com ela'],
    [String(Math.max(0, Math.round(on.poss))), 'Posses com ela em campo (est.)'], [pc(r && r.usage), 'Uso: posses que acabam nela'],
    [s.fga ? ((s.pts - s.ftm) / s.fga).toFixed(2) : '–', 'Pontos por lançamento']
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
    y = doc.lastAutoTable.finalY + GAP;
  }

  // comparação com os jogos terminados dela, de todas as equipas
  const compare = yy => {
    const { lines, r: sr } = S, k = lines.length, kl = sr.nl, a = sr.all, lv = sr.lv;
    const per = (v, d) => d ? (v / d).toFixed(1) : '–', dash = '–';
    const best = lines.reduce((x, l) => l.s.pts > x.s.pts ? l : x, lines[0]);
    const one = (v, box) => [v.pts, box ? dash : pct(v.fgm, v.fga), box ? dash : pct(v.tpm, v.tpa), pct(v.ftm, v.fta),
      box ? dash : v.orb + v.drb, box ? dash : v.ast, box ? dash : v.stl, box ? dash : v.tov, v.pf, sgn(v.pm)];
    const teams = new Set(lines.map(l => l.g.comp)).size;
    yy = section(`Comparação com a época · ${k} jogos${teams > 1 ? ' de todas as equipas' : ''}`, yy);
    table({
      ...tableBase, startY: yy,
      head: [['', 'PTS', 'LC%', '3P%', 'LL%', 'RT', 'AST', 'RB', 'PB', 'FP', '+/-']],
      body: [
        ['Neste jogo', ...one(s, false)],
        ['Média por jogo na época', per(a.pts, k), pct(lv.fgm, lv.fga), pct(lv.tpm, lv.tpa), pct(a.ftm, a.fta), per(lv.orb + lv.drb, kl), per(lv.ast, kl), per(lv.stl, kl), per(lv.tov, kl), per(a.pf, k), s1(a.pm / k)],
        [`Melhor jogo: ${shortDate(best.g.date)} vs ${cut(K, best.g.opponent, 38, L.font)}`, ...one(best.s, best.box)]
      ],
      columnStyles: { 0: { fontStyle: 'bold' }, 1: { fontStyle: 'bold' } },
      didParseCell: K.pmColor(10)
    });
    return doc.lastAutoTable.finalY + GAP;
  };
  const draw = {
    compare,
    chart: (yy, h) => {
      const ch = chFor(h), hl = S.lines.findIndex(l => l.g.id === g.id);
      yy = section(`Pontos por jogo na época${hl >= 0 ? ' · a laranja, este jogo' : ''}`, yy);
      pointsChart(K, S.lines, M, yy, W - 2 * M, ch, hl); return yy + ch + 6 + GAP;
    },
    court: (yy, h) => courtSection(K, 'Mapa de lançamentos', shots, s, yy, cwFor(h)),
    noshots: yy => { yy = section('Mapa de lançamentos', yy); text('Não lançou de campo neste jogo.', M, yy + 2, { size: 9, color: C.mute }); return yy + 10; }
  };
  if (!plan) return {
    y, pages: doc.getNumberOfPages(), legendH: legendHeight(K, GAME_LEGEND),
    zonesH: shots.length ? zonesHeight(K, shots, s) : 0,
    compareH: S.lines.length >= 2 ? heightOf(doc, compare) : 0
  };
  plan.here.forEach(id => { y = draw[id](y, plan.size[id]); });
  if (plan.next.length) { doc.addPage(); y = TOP; plan.next.forEach(id => { y = draw[id](y, plan.size[id]); }); }
  drawLegend(K, GAME_LEGEND, y);
  K.pageNumbers();
  return doc;
}

/* Jogo só com boletim: o que vem na folha, a comparação com a época dela e os pontos jogo a jogo. */
function boletimGame(g, pid, p, st, s) {
  const doc = newDoc(`Relatório individual · #${p.num} ${p.name} · ${g.comp} vs ${g.opponent} · ${g.date}`);
  const K = kit(doc, LEVELS[0]), { text, section, tableBase, table } = K;
  const us = st.team.pts, them = st.opp;
  playerBand(K, p, 'RELATÓRIO INDIVIDUAL · JOGO', `${longDate(g.date)} · ${g.home ? 'Casa' : 'Fora'} · ${g.comp}`,
    `vs ${g.opponent}`, `${us} – ${them} · ${us > them ? 'Vitória' : us < them ? 'Derrota' : 'Empate'}`, resultColor(us, them), true);
  let y = section('Estatísticas', 50);
  y = K.tiles([
    [String(s.pts), 'Pontos'], [String(s.fgm - s.tpm), 'Lançamentos de 2 marcados'], [String(s.tpm), 'Triplos marcados'],
    [`${s.ftm}/${s.fta}`, `Lances livres · ${pct(s.ftm, s.fta)}`], [String(s.pf), 'Faltas pessoais'],
    [sgn(s.pm), '+/- (saldo com ela em campo)', pmTxt(s.pm)]
  ], y);
  text('Jogo registado só com o boletim: não tem tentativas de lançamento de campo, ressaltos, assistências, perdas de bola nem o mapa de lançamentos.', M, y - 2, { size: 7, color: C.mute, maxWidth: W - 2 * M });
  y += 6;
  // comparação com os jogos terminados dela (todas as equipas)
  const all = db.games.filter(x => x.status === 'final' && playedIn(x, pid)).sort((a, b) => a.date.localeCompare(b.date)).map(x => ({ g: x, s: stats(x).pl[pid] || blank() }));
  let legend = '2PT lançamentos de 2 marcados · 3PT triplos marcados · LL lances livres marcados/tentados · FP faltas pessoais · +/- saldo da equipa com ela em campo';
  if (all.length > 1) {
    y = section(`Comparação com a época · ${all.length} jogos`, y);
    const n = all.length, sum = k => all.reduce((a, x) => a + x.s[k], 0);
    const best = all.reduce((a, x) => x.s.pts > a.s.pts ? x : a, all[0]);
    const row = (label, v) => [label, v.pts, v.p2, v.tpm, v.ll, v.pf, v.pm];
    const of = x => ({ pts: x.pts, p2: x.fgm - x.tpm, tpm: x.tpm, ll: `${x.ftm}/${x.fta}`, pf: x.pf, pm: sgn(x.pm) });
    table({
      ...tableBase, startY: y,
      head: [['', 'PTS', '2PT', '3PT', 'LL', 'FP', '+/-']],
      body: [
        row('Neste jogo', of(s)),
        row('Média por jogo na época', { pts: f1(sum('pts') / n), p2: f1((sum('fgm') - sum('tpm')) / n), tpm: f1(sum('tpm') / n), ll: `${f1(sum('ftm') / n)}/${f1(sum('fta') / n)}`, pf: f1(sum('pf') / n), pm: s1(sum('pm') / n) }),
        row(`Melhor jogo: ${shortDate(best.g.date)} vs ${cut(K, best.g.opponent, 38, 8)}`, of(best.s))
      ],
      columnStyles: { 0: { fontStyle: 'bold' }, 1: { fontStyle: 'bold' } },
      didParseCell: K.pmColor(6)
    });
    y = doc.lastAutoTable.finalY + GAP;
    // últimos jogos
    const last = all.slice(-8).reverse();
    y = section('Últimos jogos', y);
    table({
      ...tableBase, startY: y,
      head: [['Data', 'Equipa', 'Adversário', 'Res.', 'PTS', '2PT', '3PT', 'LL', 'FP', '+/-']],
      body: last.map(({ g: x, s: v }) => { const t = stats(x); return [shortDate(x.date), clean(x.comp), clean(x.opponent) + (isBox(x) ? ' (boletim)' : ''), `${vd(t.team.pts, t.opp)} ${t.team.pts}-${t.opp}`, v.pts, v.fgm - v.tpm, v.tpm, `${v.ftm}/${v.fta}`, v.pf, sgn(v.pm)]; }),
      columnStyles: { ...noWrap([0, 1, 3]), 2: { overflow: 'ellipsize' }, 4: { fontStyle: 'bold' } },
      didParseCell: K.pmColor(9)
    }, [0, 1, 2, 3]);
    y = doc.lastAutoTable.finalY + GAP;
    // pontos jogo a jogo, com este jogo a laranja, até ao fundo da folha
    const hl = all.findIndex(x => x.g.id === g.id);
    if (hl >= 0) legend += ' · No gráfico, a barra laranja é este jogo';
    const room = BOTTOM - y - legendHeight(K, legend);
    if (room >= chartH(CH_MIN)) {
      const ch = chFor(room);
      y = section('Pontos por jogo na época', y);
      pointsChart(K, all, M, y, W - 2 * M, ch, hl);
      y += ch + 6 + GAP;
    }
  }
  drawLegend(K, legend, y);
  K.pageNumbers();
  return doc;
}

/* ----- uma jogadora na época (todas as equipas) ----- */

const SEASON_LEGEND = 'LC lançamentos de campo · 3P triplos · LL lances livres · RO/RD ressaltos ofensivos/defensivos · RT ressaltos · AST assistências · RB roubos · DS desarmes · PB perdas de bola · FP faltas pessoais · +/- saldo da equipa com ela em campo · Uso: parte das posses da equipa que acabam nela enquanto está em campo · Saldo por 100 posses: pontos marcados menos sofridos, por cada 100 posses (estimadas) da equipa, nos jogos em que jogou';

function seasonData(pid) {
  const { games, r, lines } = seasonLines(pid);
  const order = t => { const i = TEAMS.indexOf(t); return i < 0 ? 99 : i; };
  const teams = [...new Set(games.map(x => x.g.comp))].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const shots = games.filter(x => !x.box).flatMap(x => x.g.events.filter(e => e.t === 'shot' && e.p === pid));
  // por período, só jogos com registo: o que fez em cada período em que esteve em campo (prolongamentos juntos)
  const per = {};
  games.filter(x => !x.box).forEach(({ g }) => {
    const byK = {};
    [...new Set(g.events.map(e => e.q))].forEach(q => {
      if (!g.events.some(e => e.q === q && (e.p === pid || (e.on && e.on.includes(pid))))) return;
      const k = Math.min(q, 5), v = compute(g.events.filter(e => e.q === q)).pl[pid] || blank(), t = byK[k] || (byK[k] = blank());
      Object.keys(t).forEach(key => { t[key] += v[key]; });
    });
    Object.entries(byK).forEach(([k, v]) => {
      const row = per[k] || (per[k] = { q: +k, n: 0, s: blank() });
      row.n++; Object.keys(v).forEach(key => { row.s[key] += v[key]; });
    });
  });
  return { p: P[pid], pid, games, r, teams, multi: teams.length > 1, lines, shots, periods: Object.values(per).sort((a, b) => a.q - b.q) };
}

/* Uma jogadora na época, com os jogos terminados de todas as equipas em que jogou (Sub18, Sub22, Seniores):
   médias, por equipa, jogo a jogo, pontos por jogo, máximos, casa e fora, por período e mapa de lançamentos.
   O saldo com e sem ela conta só os jogos em que jogou. */
export function buildPlayerSeasonReport(pid) {
  const D = seasonData(pid), p = D.p, name = fileName(p, 'epoca');
  if (!D.r) {
    const doc = newDoc(`Relatório individual · #${p.num} ${p.name} · época`), K = kit(doc);
    playerBand(K, p, 'RELATÓRIO INDIVIDUAL · ÉPOCA', '', 'Época', '0 jogos', null, true);
    K.text('Ainda não jogou nenhum jogo terminado.', M, 50, { size: 10, color: C.mute });
    K.pageNumbers();
    return { blob: doc.output('blob'), name };
  }
  const best = choose(L => season(D, L, null), m => [
    D.lines.length >= 3 && { id: 'chart', min: chartH(CH_MIN), max: chartH(CH_MAX), pri: 1, opt: true },
    m.highsH && { id: 'highs', min: m.highsH, max: m.highsH, opt: true },
    m.splitsH && { id: 'splits', min: m.splitsH, max: m.splitsH, opt: true },
    m.periodsH && { id: 'periods', min: m.periodsH, max: m.periodsH },
    m.zonesH && { id: 'court', min: courtH(CW_MIN, m.zonesH), max: courtH(CW_MAX, m.zonesH), pri: 0 }
  ].filter(Boolean));
  return { blob: season(D, best.L, best.plan).output('blob'), name };
}

/* plan = null: só mede */
function season(D, L, plan) {
  const { p, r, teams, multi, lines } = D, final = !!plan;
  const n = lines.length, nl = r.nl, nb = n - nl;
  const doc = newDoc(`Relatório individual · #${p.num} ${p.name} · época`);
  const K = kit(doc, L), { text, section, tableBase, table } = K;
  const won = l => l.st.team.pts > l.st.opp, lost = l => l.st.team.pts < l.st.opp;
  const w = lines.filter(won).length, l0 = lines.filter(lost).length;
  const span = `${shortDate(lines[0].g.date)} a ${shortDate(lines[n - 1].g.date)} ${lines[n - 1].g.date.slice(0, 4)}`;
  playerBand(K, p, 'RELATÓRIO INDIVIDUAL · ÉPOCA', [teams.join(' · '), span].join(' · '),
    multi ? 'Todas as equipas' : teams[0], `${n} ${n === 1 ? 'jogo' : 'jogos'} · ${w}V ${l0}D`, null, final);

  const a = r.all, lv = r.lv, per = (v, k) => k ? (v / k).toFixed(1) : '–';
  const diff = r.onNet != null && r.offNet != null ? r.onNet - r.offNet : null;
  let y = section(multi ? `Médias por jogo · ${teams.join(', ')} juntas` : 'Médias por jogo', 50);
  y = K.tiles([
    [per(a.pts, n), 'Pontos'], [per(lv.orb + lv.drb, nl), 'Ressaltos'], [per(lv.ast, nl), 'Assistências'], [per(lv.tov, nl), 'Perdas de bola'], [per(a.pf, n), 'Faltas pessoais'],
    [pct(lv.fgm, lv.fga), `Lanç. campo · ${lv.fgm}/${lv.fga}`], [pct(lv.tpm, lv.tpa), `Triplos · ${lv.tpm}/${lv.tpa}`], [pct(a.ftm, a.fta), `Lances livres · ${a.ftm}/${a.fta}`],
    [efg(lv), 'eFG% (lançamento efetivo)'], [ts(lv), 'TS% (eficiência real)'],
    [s1(a.pm / n), '+/- por jogo', pmTxt(a.pm)], [pc(r.usage), 'Uso: posses que acabam nela'],
    [s1(r.onNet), 'Saldo por 100 posses com ela', pmTxt(r.onNet || 0)], [s1(r.offNet), 'Saldo por 100 posses sem ela', pmTxt(r.offNet || 0)],
    [s1(diff), 'Diferença com e sem ela', pmTxt(diff || 0)]
  ], y);
  if (nb) { text(`${nb} ${nb === 1 ? 'jogo só com boletim conta' : 'jogos só com boletim contam'} para os pontos, os lances livres, as faltas e o +/-. O resto usa só os ${nl} jogos com registo ao vivo.`, M, y - L.after + 2.5, { size: 6.8, color: C.mute, maxWidth: W - 2 * M }); y += 3.5; }

  // médias de um conjunto de jogos, sempre nas mesmas colunas (por equipa, casa e fora...)
  const row = (label, list) => {
    const all = blank(), live = blank(), k = list.length, kl = list.filter(l => !l.box).length;
    list.forEach(l => { Object.keys(all).forEach(key => { all[key] += l.s[key]; if (!l.box) live[key] += l.s[key]; }); });
    return [label, k, `${list.filter(won).length}-${list.filter(lost).length}`, per(all.pts, k), per(live.orb + live.drb, kl), per(live.ast, kl), per(live.tov, kl),
      pct(live.fgm, live.fga), pct(live.tpm, live.tpa), pct(all.ftm, all.fta), efg(live), s1(all.pm / k)];
  };
  const avgTable = (title, first, body, foot, yy) => {
    yy = section(title, yy);
    table({
      ...tableBase, startY: yy, body, ...(foot ? { foot } : {}),
      head: [[first, 'Jogos', 'V-D', 'PTS', 'RT', 'AST', 'PB', 'LC%', '3P%', 'LL%', 'eFG%', '+/-']],
      columnStyles: { 0: { fontStyle: 'bold' }, 3: { fontStyle: 'bold' } },
      didParseCell: K.pmColor(11)
    });
    return doc.lastAutoTable.finalY + GAP;
  };
  if (multi) y = avgTable('Por equipa', 'Equipa · médias por jogo', teams.map(t => row(t, lines.filter(l => l.g.comp === t))), [row('Todas', lines)], y);

  y = section('Jogo a jogo', y);
  const dash = '–';
  table({
    ...tableBase, startY: y, margin: { left: M, right: M, top: TOP, bottom: H - BOTTOM },
    head: [['Data', ...(multi ? ['Equipa'] : []), 'Adversário', 'Res.', 'PTS', 'LC', '3P', 'LL', 'RO', 'RD', 'AST', 'RB', 'DS', 'PB', 'FP', '+/-']],
    body: lines.map(({ g, st, box, s }) => [shortDate(g.date), ...(multi ? [clean(g.comp)] : []), clean(g.opponent) + (box ? ' (boletim)' : ''), `${vd(st.team.pts, st.opp)} ${st.team.pts}-${st.opp}`, s.pts,
      box ? `${s.fgm}/${dash}` : `${s.fgm}/${s.fga}`, box ? `${s.tpm}/${dash}` : `${s.tpm}/${s.tpa}`, `${s.ftm}/${s.fta}`,
      box ? dash : s.orb, box ? dash : s.drb, box ? dash : s.ast, box ? dash : s.stl, box ? dash : s.blk, box ? dash : s.tov, s.pf, sgn(s.pm)]),
    foot: [['Total', ...(multi ? [''] : []), `${n} ${n === 1 ? 'jogo' : 'jogos'}`, `${w}V ${l0}D`, a.pts, `${a.fgm}/${nb ? dash : lv.fga}`, `${a.tpm}/${nb ? dash : lv.tpa}`, `${a.ftm}/${a.fta}`, lv.orb, lv.drb, lv.ast, lv.stl, lv.blk, lv.tov, a.pf, sgn(a.pm)]],
    columnStyles: { ...noWrap(multi ? [0, 1, 3] : [0, 2]), [multi ? 2 : 1]: { halign: 'left', overflow: 'ellipsize' }, [multi ? 4 : 3]: { fontStyle: 'bold', cellWidth: 'wrap' } },
    didParseCell: K.pmColor(multi ? 15 : 14)
  }, multi ? [0, 1, 2, 3] : [0, 1, 2]);
  y = doc.lastAutoTable.finalY + GAP;
  const pages = doc.getNumberOfPages();

  // blocos que vêm depois da tabela; cada um devolve o y a seguir
  const draw = {
    chart: (yy, h) => { const ch = chFor(h); yy = section('Pontos por jogo', yy); pointsChart(K, lines, M, yy, W - 2 * M, ch); return yy + ch + 6 + GAP; },
    // mosaicos com o máximo e, ao lado do número, o jogo em que o fez
    highs: yy => {
      const live = lines.filter(l => !l.box), { tw } = K, th = L.th;
      const items = [['Pontos', lines, s => s.pts]];
      if (live.length) items.push(['Ressaltos', live, s => s.orb + s.drb], ['Assistências', live, s => s.ast]);
      items.push(['Triplos marcados', lines, s => s.tpm]);
      if (live.length) items.push(['Roubos de bola', live, s => s.stl]);
      yy = section('Máximos da época', yy);
      items.forEach(([k, list, f], i) => {
        const l = list.reduce((x, c) => f(c.s) > f(x.s) ? c : x, list[0]), v = String(f(l.s)), x = M + i * (tw + 3);
        K.fill(C.soft); doc.roundedRect(x, yy, tw, th, 1.5, 1.5, 'F');
        text(v, x + 3, yy + th - 6.5, { size: L.vfont, bold: true });
        text(k, x + 3, yy + th - 2.5, { size: L.kfont, color: C.mute });
        if (+v) {
          const gx = x + 3 + K.widthOf(v, L.vfont, true) + 2.5, gw = x + tw - 2 - gx;
          text(cut(K, shortDate(l.g.date) + (multi ? ' · ' + l.g.comp : ''), gw, 5.8), gx, yy + th - 9.6, { size: 5.8, color: C.mute });
          text(cut(K, 'vs ' + l.g.opponent, gw, 5.8), gx, yy + th - 6.9, { size: 5.8, color: C.mute });
        }
      });
      return yy + th + GAP;
    },
    splits: yy => {
      const body = [['Em casa', lines.filter(l => l.g.home)], ['Fora', lines.filter(l => !l.g.home)], ['Vitórias', lines.filter(won)], ['Derrotas', lines.filter(lost)],
        ...(n > 5 ? [['Últimos 5 jogos', lines.slice(-5)]] : [])].filter(([, list]) => list.length).map(([k, list]) => row(k, list));
      return avgTable('Casa e fora, vitórias e derrotas', 'Médias por jogo', body, null, yy);
    },
    periods: yy => {
      yy = section('Por período · médias por jogo (só jogos com registo)', yy);
      const pv = (v, k) => (v / k).toFixed(1);
      table({
        ...tableBase, startY: yy,
        head: [['Período', 'Jogos', 'PTS', 'LC%', '3P%', 'LL%', 'RT', 'AST', 'PB', 'FP', '+/-']],
        body: D.periods.map(({ q, n: k, s: v }) => [q > 4 ? 'Prolongamentos' : qLabel(q) + ' período', k, pv(v.pts, k), pct(v.fgm, v.fga), pct(v.tpm, v.tpa), pct(v.ftm, v.fta), pv(v.orb + v.drb, k), pv(v.ast, k), pv(v.tov, k), pv(v.pf, k), s1(v.pm / k)]),
        columnStyles: { 2: { fontStyle: 'bold' } },
        didParseCell: K.pmColor(10)
      });
      return doc.lastAutoTable.finalY + GAP;
    },
    court: (yy, h) => courtSection(K, `Mapa de lançamentos · ${nl} ${nl === 1 ? 'jogo' : 'jogos'} com registo ao vivo`, D.shots, lv, yy, cwFor(h))
  };
  if (!plan) return {
    y, pages, legendH: legendHeight(K, SEASON_LEGEND),
    highsH: n >= 3 ? heightOf(doc, draw.highs) : 0,
    splitsH: n >= 4 ? heightOf(doc, draw.splits) : 0,
    periodsH: D.periods.length ? heightOf(doc, draw.periods) : 0,
    zonesH: D.shots.length ? zonesHeight(K, D.shots, lv) : 0
  };
  plan.here.forEach(id => { y = draw[id](y, plan.size[id]); });
  if (plan.next.length) { doc.addPage(); y = TOP; plan.next.forEach(id => { y = draw[id](y, plan.size[id]); }); }
  drawLegend(K, SEASON_LEGEND, y);
  K.pageNumbers();
  return doc;
}
