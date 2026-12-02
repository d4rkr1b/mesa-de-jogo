import { db, P, short } from './state.js';
import { pct, sgn, qLabel } from './util.js';

export const blank = () => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 });

export function compute(events) {
  const pl = {};
  db.roster.forEach(p => { pl[p.id] = blank(); });
  const team = blank(); let opp = 0; const oppPf = {}, qs = {}, lu = {};
  const lkey = on => on.slice().sort((a, b) => (P[a] ? P[a].num : 0) - (P[b] ? P[b].num : 0)).join(',');
  const L = on => { const k = lkey(on); return lu[k] || (lu[k] = { on: k.split(','), for: 0, against: 0, poss: 0 }); };
  /* Pontos de 2.ª oportunidade: os que entram na mesma posse depois de um ressalto ofensivo (cesto de 2 ou 3, ou lances livres).
     ch.us / ch.them: null = posse normal; 'live' = posse que vem de um ressalto ofensivo;
     'ft' = o cesto já entrou ou começaram os lances livres, e só contam mais lances livres (ex.: 2+1). */
  const sc = { us: 0, them: 0 }, ch = { us: null, them: null };
  let oppOrb = 0, lastQ = null;
  for (const e of events) {
    if (e.q !== lastQ) { ch.us = ch.them = null; lastQ = e.q; }
    qs[e.q] = qs[e.q] || { us: 0, them: 0, tov: 0 };
    if (e.p && !pl[e.p]) pl[e.p] = blank();
    const s = e.p ? pl[e.p] : null;
    const add = (k, v = 1) => { s[k] += v; team[k] += v; };
    const scored = pts => {
      add('pts', pts); qs[e.q].us += pts;
      e.on.forEach(id => { if (pl[id]) pl[id].pm += pts; });
      team.pm += pts; L(e.on).for += pts;
    };
    switch (e.t) {
      case 'shot': add('fga'); L(e.on).poss += 1; if (e.three) add('tpa'); if (e.made) { add('fgm'); if (e.three) add('tpm'); scored(e.three ? 3 : 2); } break;
      case 'ft': add('fta'); L(e.on).poss += .44; if (e.made) { add('ftm'); scored(1); } break;
      case 'orb': add('orb'); L(e.on).poss -= 1; break;
      case 'tov': add('tov'); L(e.on).poss += 1; qs[e.q].tov++; break;
      case 'drb': case 'ast': case 'stl': case 'blk': case 'pf': add(e.t); break;
      case 'opp': opp += e.pts; qs[e.q].them += e.pts; e.on.forEach(id => { if (pl[id]) pl[id].pm -= e.pts; }); team.pm -= e.pts; L(e.on).against += e.pts; break;
      case 'oppf': oppPf[e.q] = (oppPf[e.q] || 0) + 1; break;
      case 'oorb': oppOrb++; break;
    }
    // 2.ª oportunidade (faltas, assistências e substituições não mudam a posse)
    if (e.t === 'orb') ch.us = 'live';
    else if (e.t === 'shot') { if (e.made && ch.us === 'live') { sc.us += e.three ? 3 : 2; ch.us = 'ft'; } else ch.us = null; }
    else if (e.t === 'ft') { if (ch.us) { if (e.made) sc.us++; ch.us = 'ft'; } }
    else if (e.t === 'tov' || e.t === 'drb' || e.t === 'stl') ch.us = null;
    else if (e.t === 'oorb') { ch.them = 'live'; ch.us = null; }
    else if (e.t === 'opp') {
      ch.us = null;
      if (ch.them === 'live' || (ch.them === 'ft' && e.pts === 1)) { sc.them += e.pts; ch.them = 'ft'; } else ch.them = null;
    }
    if (['shot', 'ft', 'orb', 'tov', 'drb', 'stl', 'blk'].includes(e.t)) ch.them = null;
  }
  return { pl, team, opp, qs, lineups: Object.values(lu), oppPf, sc, oppOrb };
}

export const efg = s => s.fga ? Math.round(100 * (s.fgm + .5 * s.tpm) / s.fga) + '%' : '–';
export const ts = s => (s.fga + s.fta) ? Math.round(100 * s.pts / (2 * (s.fga + .44 * s.fta))) + '%' : '–';
export const poss = s => s.fga - s.orb + s.tov + .44 * s.fta;
/* Jogo só com boletim (sem vídeo): g.kind === 'boletim'.
   g.box = { idAtleta: { p2, p3, ftm, fta, pf, pm } } (lançamentos de 2 e triplos marcados, LL marcados/tentados, faltas, +/−),
   g.opp = pontos do adversário, g.parts = [{ us, them }] parciais por período (opcional).
   Não há tentativas de campo, ressaltos, assistências, perdas nem quintetos: ficam a 0 aqui,
   e quem faz médias tem de usar só os jogos que os têm (ver isBox). */
export const isBox = g => !!g && g.kind === 'boletim';
const n0 = v => (v == null || v === '' || isNaN(+v)) ? 0 : +v;
export const boxPts = b => 2 * n0(b.p2) + 3 * n0(b.p3) + n0(b.ftm);

function fromBox(g) {
  const pl = {};
  db.roster.forEach(p => { pl[p.id] = blank(); });
  const team = blank();
  Object.entries(g.box || {}).forEach(([id, b]) => {
    const s = pl[id] || (pl[id] = blank());
    const v = { pts: boxPts(b), fgm: n0(b.p2) + n0(b.p3), tpm: n0(b.p3), ftm: n0(b.ftm), fta: n0(b.fta), pf: n0(b.pf), pm: n0(b.pm) };
    Object.keys(v).forEach(k => { s[k] += v[k]; team[k] += v[k]; });
  });
  const opp = n0(g.opp);
  team.pm = team.pts - opp;
  const qs = {};
  (g.parts || []).forEach((p, i) => { if (p && (p.us != null || p.them != null)) qs[i + 1] = { us: n0(p.us), them: n0(p.them), tov: 0 }; });
  return { pl, team, opp, qs, lineups: [], oppPf: {}, sc: { us: 0, them: 0 }, oppOrb: 0, box: true };
}

/* O botão de ressalto ofensivo do adversário só existe desde dezembro de 2026: os jogos registados antes não o têm,
   e ficam de fora das contas que dependem dele (ressaltos of. do adversário, 2.ª oportunidade sofrida, % de ressaltos defensivos). */
export const oppRebTracked = g => !!g && !isBox(g) && (!!g.oppReb || g.events.some(e => e.t === 'oorb'));

export const stats = g => isBox(g) ? fromBox(g) : Object.assign(compute(g.events), { oppReb: oppRebTracked(g) });
export const playedIn = (g, pid) => isBox(g) ? !!(g.box && g.box[pid]) : g.events.some(e => e.on && e.on.includes(pid)) || g.onCourt.includes(pid);

export function insights(st) {
  const out = [], t = st.team;
  const qk = Object.keys(st.qs).map(Number).sort((a, b) => a - b);
  if (qk.length) {
    out.push({ c: '', k: 'parts', t: 'Parciais: ' + qk.map(q => `${qLabel(q)} ${st.qs[q].us}–${st.qs[q].them}`).join(' · ') });
    const worst = qk.reduce((a, q) => (st.qs[q].us - st.qs[q].them) < (st.qs[a].us - st.qs[a].them) ? q : a, qk[0]);
    const d = st.qs[worst].us - st.qs[worst].them;
    if (d < 0) out.push({ c: 'bad', t: `O ${qLabel(worst)} período foi o pior (${sgn(d)})` + (st.box ? '.' : `, com ${st.qs[worst].tov} perdas de bola nesse período.`) });
  }
  if (t.fga) {
    const miss = t.fga - t.fgm;
    out.push({ c: t.tpa && t.tpm / t.tpa >= .35 ? 'good' : 'warn', t: `Triplos ${t.tpm}/${t.tpa} (${pct(t.tpm, t.tpa)}). eFG% da equipa: ${efg(t)}; TS%: ${ts(t)}.` });
    out.push({ c: miss && t.orb / miss >= .3 ? 'good' : 'warn', t: `Ressaltos ofensivos: ${t.orb} em ${miss} lançamentos falhados (${pct(t.orb, miss)}), que deram ${st.sc.us} ${st.sc.us === 1 ? 'ponto' : 'pontos'} de 2.ª oportunidade.` });
  }
  if (st.oppReb && t.drb + st.oppOrb > 0) {
    const o = st.oppOrb, dr = t.drb + o;
    out.push(o
      ? { c: t.drb / dr >= .7 ? 'good' : 'warn', k: 'oppReb', t: `O adversário apanhou ${o} ${o === 1 ? 'ressalto ofensivo' : 'ressaltos ofensivos'} e marcou ${st.sc.them} ${st.sc.them === 1 ? 'ponto' : 'pontos'} de 2.ª oportunidade. Ressaltos defensivos: ${t.drb} de ${dr} (${pct(t.drb, dr)}).` }
      : { c: 'good', k: 'oppReb', t: 'O adversário não apanhou nenhum ressalto ofensivo.' });
  }
  const p0 = st.box ? 0 : poss(t);
  if (p0 > 0) out.push({ c: t.tov / p0 > .18 ? 'bad' : '', t: `${t.tov} perdas de bola em ~${Math.round(p0)} posses (${pct(t.tov, p0)}). Pontos por posse: ${(t.pts / p0).toFixed(2)}.` });
  const top = db.roster.map(p => [p, st.pl[p.id]]).filter(x => x[1]).sort((a, b) => b[1].pts - a[1].pts)[0];
  if (top && top[1].pts) {
    const s = top[1], det = st.box
      ? `${s.fgm - s.tpm} de 2, ${s.tpm} triplo${s.tpm === 1 ? '' : 's'}, LL ${s.ftm}/${s.fta}`
      : `${s.fgm}/${s.fga} LC, TS% ${ts(s)}`;
    out.push({ c: 'good', t: `Melhor marcadora: #${top[0].num} ${top[0].name}, ${s.pts} pts (${det}).` });
  }
  if (st.box && t.fta) out.push({ c: t.ftm / t.fta >= .7 ? 'good' : 'warn', t: `Lances livres da equipa: ${t.ftm}/${t.fta} (${pct(t.ftm, t.fta)}).` });
  const foul = db.roster.filter(p => st.pl[p.id] && st.pl[p.id].pf >= 3).map(p => `#${p.num} ${short(p)} (${st.pl[p.id].pf})`);
  if (foul.length) out.push({ c: 'warn', t: `Atenção às faltas: ${foul.join(', ')}.` });
  const lu = st.lineups.filter(l => l.poss >= 4).sort((a, b) => (b.for - b.against) - (a.for - a.against));
  const nums = l => l.on.map(i => P[i] ? P[i].num : '?').join('-');
  if (lu.length > 1) {
    const b = lu[0], w = lu[lu.length - 1];
    out.push({ c: 'good', t: `Quinteto mais eficaz: ${nums(b)} (${sgn(b.for - b.against)}, ${b.for}–${b.against}).` });
    if (w.for - w.against < 0) out.push({ c: 'bad', t: `Quinteto com pior saldo: ${nums(w)} (${sgn(w.for - w.against)}).` });
  }
  return out;
}
