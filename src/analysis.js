import { db, P } from './state.js';
import { stats, isBox, blank, poss } from './stats.js';
import { zone, ZONES } from './court.js';

/* Análise de equipa: junta os jogos terminados de uma equipa (Sub18, Sub22, Seniores).
   Os jogos só com boletim contam para o resultado, pontos, triplos marcados, lances livres, faltas e +/−;
   tudo o que precisa de tentativas de campo, ressaltos, perdas ou de quem estava em campo usa só os jogos com registo ao vivo.
   As posses do adversário não são registadas: usa-se a estimativa habitual de que são iguais às nossas. */

export const teamGames = team => db.games
  .filter(g => g.comp === team && g.status === 'final')
  .sort((a, b) => a.date.localeCompare(b.date));

const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);

/* Minutos de um jogo: 4 períodos de 10 minutos e 5 por cada prolongamento. */
export function gameMinutes(g) {
  const lastQ = Math.max(4, g.q || 0, ...g.events.map(e => e.q || 0));
  return 40 + 5 * (lastQ - 4);
}
const addInto = (t, s) => { Object.keys(t).forEach(k => { t[k] += s[k] || 0; }); return t; };
const ratio = (a, b) => b > 0 ? a / b : null;
export const plays = s => s.fga + .44 * s.fta + s.tov;

/* Os 4 fatores (e afins) de um conjunto de jogos com registo ao vivo. */
export function factors(live) {
  const t = blank();
  live.forEach(x => addInto(t, x.st.team));
  const p = poss(t), against = sum(live, x => x.st.opp);
  const tr = live.filter(x => x.st.oppReb);
  const drb = sum(tr, x => x.st.team.drb), oppOrb = sum(tr, x => x.st.oppOrb);
  return {
    n: live.length, t, poss: p, against,
    efg: ratio(t.fgm + .5 * t.tpm, t.fga),
    ts: ratio(t.pts, 2 * (t.fga + .44 * t.fta)),
    tov: ratio(t.tov, p),
    orb: ratio(t.orb, t.fga - t.fgm),
    ftr: ratio(t.ftm, t.fga),
    drb: ratio(drb, drb + oppOrb), nt: tr.length,
    ortg: p > 0 ? 100 * t.pts / p : null,
    drtg: p > 0 ? 100 * against / p : null,
    // ritmo: posses por 40 minutos (as do adversário contam-se iguais às nossas)
    pace: live.length && p > 0 ? 40 * p / sum(live, x => gameMinutes(x.g)) : null,
    scUs: sum(live, x => x.st.sc.us), scThem: sum(tr, x => x.st.sc.them)
  };
}

export function zoneTable(shots) {
  const z = {};
  Object.keys(ZONES).forEach(k => { z[k] = { m: 0, a: 0 }; });
  shots.forEach(e => { const k = zone(e.x, e.y); z[k].a++; if (e.made) z[k].m++; });
  return z;
}

export function teamAnalysis(team) {
  const games = teamGames(team).map(g => ({ g, st: stats(g), box: isBox(g) }));
  const live = games.filter(x => !x.box);
  const won = x => x.st.team.pts > x.st.opp, lost = x => x.st.team.pts < x.st.opp;
  const A = {
    team, games, live, n: games.length, nl: live.length,
    w: games.filter(won).length, l: games.filter(lost).length,
    ptsFor: sum(games, x => x.st.team.pts), ptsAg: sum(games, x => x.st.opp),
    all: factors(live), inWins: factors(live.filter(won)), inLosses: factors(live.filter(lost))
  };

  /* Por período: média dos jogos que têm esse período (os de boletim só se tiverem os parciais). Prolongamentos juntos. */
  const per = {};
  games.forEach(x => {
    const g = {};
    Object.entries(x.st.qs).forEach(([q, v]) => {
      const k = Math.min(+q, 5); g[k] = g[k] || { us: 0, them: 0 };
      g[k].us += v.us; g[k].them += v.them;
    });
    Object.entries(g).forEach(([k, v]) => {
      const r = per[k] || (per[k] = { q: +k, us: 0, them: 0, n: 0, won: 0, lost: 0 });
      r.us += v.us; r.them += v.them; r.n++;
      if (v.us > v.them) r.won++; else if (v.us < v.them) r.lost++;
    });
  });
  A.periods = Object.values(per).sort((a, b) => a.q - b.q);

  A.shots = live.flatMap(x => x.g.events.filter(e => e.t === 'shot'));
  A.zones = zoneTable(A.shots);

  /* Quintetos da época: soma dos quintetos de todos os jogos com registo. */
  const lu = {};
  live.forEach(x => x.st.lineups.forEach(l => {
    const key = l.on.slice().sort().join(',');
    const r = lu[key] || (lu[key] = { on: l.on, for: 0, against: 0, poss: 0, games: 0 });
    r.for += l.for; r.against += l.against; r.poss += l.poss; r.games++;
  }));
  A.lineups = Object.values(lu);

  A.players = playerRows(games);
  A.pairs = pairRows(live);
  A.assists = assistLinks(live);
  A.trans = transitionStats(live);
  // ritmo de cada jogo com registo ao vivo
  A.pace = live.map(x => {
    const p = poss(x.st.team), min = gameMinutes(x.g);
    return { g: x.g, poss: p, min, pace: p > 0 ? 40 * p / min : null, us: x.st.team.pts, them: x.st.opp };
  });
  return A;
}

/* Períodos em que o relógio da app correu: há tempos diferentes que se espalham por pelo menos um minuto.
   Nos outros, o tempo das jogadas não serve para medir segundos. */
export function clockPeriods(g) {
  const by = {};
  g.events.forEach(e => { if (e.q && typeof e.clock === 'number') (by[e.q] || (by[e.q] = [])).push(e.clock); });
  const ok = new Set();
  Object.entries(by).forEach(([q, c]) => {
    if (c.length > 1 && new Set(c).size >= Math.min(3, c.length) && Math.max(...c) - Math.min(...c) >= 60) ok.add(+q);
  });
  return ok;
}

/* As posses de um jogo, pela ordem dos registos. Cada uma diz de quem é (us/them), como começou (trig) e quando
   (t0, segundos que faltavam no período), quando houve a primeira ação (t1: lançamento, lance livre ou perda; para o
   adversário, o cesto, o nosso desarme, ressalto defensivo ou roubo) e os pontos marcados.
   Começos nossos: 'stl' roubo, 'drb' ressalto defensivo, 'opp' depois de pontos sofridos.
   Começos do adversário: 'tov' perda nossa, 'miss' lançamento ou lance livre nosso falhado, 'made' cesto nosso.
   '?' quando não se sabe (início do período, ou a posse anterior acabou sem registo, como uma perda do adversário
   sem roubo). As faltas, assistências e substituições não mudam a posse. */
const US_EV = new Set(['shot', 'ft', 'tov', 'orb']), THEM_EV = new Set(['opp', 'oorb', 'blk']);
export function possessionsOf(g) {
  const out = [], ok = clockPeriods(g);
  let cur = null, pend = null, q = null;
  const open = (team, e, trig, t0) => { cur = { team, q: e.q, trig, t0, t1: null, pts: 0, clock: ok.has(e.q) }; out.push(cur); pend = null; };
  // a posse anterior acabou (pend diz para quem passou a bola); se agora regista a mesma equipa, a outra teve uma posse
  // sem registos (por exemplo uma perda sem roubo): conta-se com 0 pontos e a nova começa sem se saber como
  const fromPend = (team, e) => {
    if (pend && pend.team === team) return open(team, e, pend.trig, pend.clock);
    if (pend) open(pend.team, e, pend.trig, pend.clock);
    open(team, e, '?', null);
  };
  const act = e => { if (cur.t1 == null) cur.t1 = e.clock; };
  for (const e of g.events) {
    if (!e.q || !(US_EV.has(e.t) || THEM_EV.has(e.t) || e.t === 'stl' || e.t === 'drb')) continue;
    if (e.q !== q) { q = e.q; cur = null; pend = null; }
    if (e.t === 'stl' || e.t === 'drb') {
      // a posse do adversário acaba aqui (a falha ou a perda dele); se não tinha registos, abre-se agora
      if (pend && pend.team === 'them') open('them', e, pend.trig, pend.clock);
      if (cur && cur.team === 'them' && !pend) act(e);
      open('us', e, e.t, e.clock);
      continue;
    }
    if (US_EV.has(e.t)) {
      // continua a mesma posse: lances livres a seguir a um lançamento ou a outro lance livre; ressalto ofensivo a seguir a uma falha
      const cont = cur && cur.team === 'us' && (!pend || pend.team === 'them' && (e.t === 'ft' && pend.trig !== 'tov' || e.t === 'orb' && pend.trig === 'miss'));
      if (cont) pend = null; else fromPend('us', e);
      if (e.t === 'orb') continue;
      act(e);
      if (e.t === 'shot') { if (e.made) cur.pts += e.three ? 3 : 2; pend = { team: 'them', trig: e.made ? 'made' : 'miss', clock: e.clock }; }
      else if (e.t === 'ft') { if (e.made) cur.pts += 1; pend = { team: 'them', trig: e.made ? 'made' : 'miss', clock: e.clock }; }
      else pend = { team: 'them', trig: 'tov', clock: e.clock };
      continue;
    }
    // registos do adversário: pontos, ressalto ofensivo dele, desarme nosso
    const cont = cur && cur.team === 'them' && (!pend || pend.team === 'us' && (e.t === 'opp' || e.t === 'oorb'));
    if (cont) pend = null; else fromPend('them', e);
    if (e.t === 'oorb') continue;
    act(e);
    if (e.t === 'opp') { cur.pts += e.pts || 0; pend = { team: 'us', trig: 'opp', clock: e.clock }; }
  }
  return out;
}

/* Transição: pontos a seguir a roubos e a perdas, e (nos períodos com relógio) o contra-ataque.
   Uma posse conta como contra-ataque quando a primeira ação acontece até FAST segundos depois de começar.
   Com menos de 1 segundo não se conta (o relógio provavelmente estava parado). */
export const FAST = 8;
export function transitionStats(live) {
  const blankT = () => ({ n: 0, pts: 0 });
  const by = { us: {}, them: {} }, clk = { us: { fast: blankT(), set: blankT() }, them: { fast: blankT(), set: blankT() } };
  const all = { us: blankT(), them: blankT() };
  let periods = 0; const games = new Set();
  live.forEach(({ g }) => {
    const ok = clockPeriods(g);
    if (ok.size) { periods += ok.size; games.add(g.id); }
    possessionsOf(g).forEach(p => {
      const b = by[p.team][p.trig] || (by[p.team][p.trig] = blankT());
      b.n++; b.pts += p.pts; all[p.team].n++; all[p.team].pts += p.pts;
      if (!p.clock || p.t0 == null || p.t1 == null || p.trig === '?') return;
      const d = p.t0 - p.t1;
      if (d < 1) return;
      const c = clk[p.team][d <= FAST ? 'fast' : 'set'];
      c.n++; c.pts += p.pts;
    });
  });
  return { by, clk, all, periods, games: games.size };
}

/* Pontos (o que contam as posses) de um registo, como nos quintetos e no com e sem: f marcados, a sofridos, p posses. */
function swing(e) {
  if (e.t === 'shot') return { f: e.made ? (e.three ? 3 : 2) : 0, a: 0, p: 1 };
  if (e.t === 'ft') return { f: e.made ? 1 : 0, a: 0, p: .44 };
  if (e.t === 'tov') return { f: 0, a: 0, p: 1 };
  if (e.t === 'orb') return { f: 0, a: 0, p: -1 };
  if (e.t === 'opp') return { f: 0, a: e.pts, p: 0 };
  return null;
}

/* Duplas: para cada par de jogadoras, o que a equipa fez com as duas em campo ao mesmo tempo.
   Chave 'idA|idB' (ids por ordem). */
export function pairRows(live) {
  const pr = {};
  live.forEach(({ g }) => g.events.forEach(e => {
    const s = e.on && swing(e); if (!s) return;
    const on = e.on.slice().sort();
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const k = on[i] + '|' + on[j], r = pr[k] || (pr[k] = { a: on[i], b: on[j], for: 0, against: 0, poss: 0 });
      r.for += s.f; r.against += s.a; r.poss += s.p;
    }
  }));
  return pr;
}

/* Rede de assistências: a app regista a assistência logo a seguir ao cesto, por isso quem marcou é o do cesto anterior.
   links: [{ from (quem assistiu), to (quem marcou), n, pts }]; made: cestos de campo; assisted: os que tiveram assistência. */
export function assistLinks(live) {
  const links = {}; let made = 0, assisted = 0;
  live.forEach(({ g }) => g.events.forEach((e, i, ev) => {
    if (e.t === 'shot' && e.made) made++;
    if (e.t !== 'ast' || !e.p) return;
    for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
      const s = ev[j];
      if (s.t !== 'shot') continue;
      if (s.made && s.p && s.p !== e.p) {
        const k = e.p + '>' + s.p, r = links[k] || (links[k] = { from: e.p, to: s.p, n: 0, pts: 0 });
        r.n++; r.pts += s.three ? 3 : 2; assisted++;
      }
      break;
    }
  }));
  return { links: Object.values(links), made, assisted };
}

/* Uma linha por jogadora que jogou nestes jogos ([{ g, st, box }]). Para cada uma, o que a equipa fez com ela em campo
   (pontos marcados e sofridos, posses e jogadas terminadas) sai dos registos, que guardam sempre as cinco em campo. */
export function playerRows(games) {
  const rows = {};
  const R = id => rows[id] || (rows[id] = { id, n: 0, nl: 0, all: blank(), lv: blank(), lines: [], on: { for: 0, against: 0, poss: 0, plays: 0 } });
  const team = { for: 0, against: 0, poss: 0 };
  games.forEach(x => {
    const { g, st, box } = x;
    const ids = new Set(box ? Object.keys(g.box || {}) : g.onCourt);
    if (!box) g.events.forEach(e => { if (e.p) ids.add(e.p); (e.on || []).forEach(id => ids.add(id)); });
    ids.forEach(id => {
      const r = R(id), s = st.pl[id] || blank();
      r.n++; addInto(r.all, s); r.lines.push({ g, st, box, s });
      if (!box) { r.nl++; addInto(r.lv, s); }
    });
    if (box) return;
    for (const e of g.events) {
      if (!e.on) continue;
      let f = 0, a = 0, p = 0, pl = 0;
      if (e.t === 'shot') { p = 1; pl = 1; if (e.made) f = e.three ? 3 : 2; }
      else if (e.t === 'ft') { p = .44; pl = .44; if (e.made) f = 1; }
      else if (e.t === 'tov') { p = 1; pl = 1; }
      else if (e.t === 'orb') p = -1;
      else if (e.t === 'opp') a = e.pts;
      else continue;
      team.for += f; team.against += a; team.poss += p;
      e.on.forEach(id => { const o = R(id).on; o.for += f; o.against += a; o.poss += p; o.plays += pl; });
    }
  });
  return Object.values(rows).map(r => {
    const off = { for: team.for - r.on.for, against: team.against - r.on.against, poss: team.poss - r.on.poss };
    const net = o => o.poss >= 1 ? 100 * (o.for - o.against) / o.poss : null;
    r.off = off;
    r.onNet = net(r.on); r.offNet = net(off);
    // sem jogos fora de campo não há termo de comparação
    if (off.poss < 1) r.offNet = null;
    r.usage = r.on.plays > 0 ? Math.min(1, plays(r.lv) / r.on.plays) : null;
    return r;
  });
}

/* ---------- Líderes e recordes ---------- */

/* live: só existe nos jogos com registo ao vivo; os outros contam também nos jogos só com boletim. */
export const LEAD = [
  { k: 'pts', t: 'Pontos', ab: 'PTS', of: s => s.pts },
  { k: 'tpm', t: 'Triplos', ab: '3P', of: s => s.tpm },
  { k: 'ftm', t: 'Lances livres', ab: 'LL', of: s => s.ftm },
  { k: 'reb', t: 'Ressaltos', ab: 'RT', of: s => s.orb + s.drb, live: true },
  { k: 'ast', t: 'Assistências', ab: 'AST', of: s => s.ast, live: true },
  { k: 'stl', t: 'Roubos', ab: 'RB', of: s => s.stl, live: true }
];

/* Quem lidera cada categoria na época, por média ('avg') ou no total ('tot'). Nas médias só entra quem jogou pelo menos
   um terço dos jogos que contam para essa categoria, para um jogo isolado não ficar à frente. */
export function leaders(an, by = 'avg') {
  const num = x => P[x.id] ? P[x.id].num : 99;
  return LEAD.map(c => {
    const min = by === 'avg' ? Math.ceil((c.live ? an.nl : an.n) / 3) : 1;
    const rows = an.players.map(r => {
      const g = c.live ? r.nl : r.n, tot = c.of(c.live ? r.lv : r.all);
      return { id: r.id, g, tot, v: by === 'avg' ? tot / g : tot };
    }).filter(x => x.g >= min && x.tot > 0).sort((a, b) => b.v - a.v || a.g - b.g || num(a) - num(b));
    return { ...c, min, rows };
  });
}

/* A melhor marca num jogo: por categoria (top: todas as que chegaram ao máximo, da mais antiga para a mais recente)
   e de cada jogadora (best[id][k] = { v, g }, a primeira vez que lá chegou). */
export function gameRecords(an) {
  const best = {}, top = {};
  LEAD.forEach(c => { top[c.k] = []; });
  an.players.forEach(r => {
    best[r.id] = {};
    r.lines.forEach(({ g, box, s }) => LEAD.forEach(c => {
      if (c.live && box) return;
      const v = c.of(s), b = best[r.id][c.k], t = top[c.k];
      if (!b || v > b.v) best[r.id][c.k] = { v, g };
      if (v > 0 && (!t.length || v >= t[0].v)) { if (t.length && v > t[0].v) t.length = 0; t.push({ id: r.id, v, g }); }
    }));
  });
  Object.values(top).forEach(t => t.sort((a, b) => a.g.date.localeCompare(b.g.date)));
  return { best, top };
}

/* ---------- Jogos apertados ----------
   As jogadas do 4.º período e dos prolongamentos feitas com uma diferença de CLOSE pontos ou menos (antes da jogada).
   Não precisa do relógio: basta o período e a ordem dos registos. */
export const CLOSE = 5;
export function closeMoments(live) {
  const row = () => ({ n: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0, pm: 0 });
  const team = row(), rows = {}, games = [];
  let against = 0;
  live.forEach(x => {
    let us = 0, them = 0; const on = new Set();
    let any = false;
    for (const e of x.g.events) {
      const f = e.made && e.t === 'shot' ? (e.three ? 3 : 2) : e.made && e.t === 'ft' ? 1 : 0, a = e.t === 'opp' ? e.pts || 0 : 0;
      if (e.q >= 4 && Math.abs(us - them) <= CLOSE && ['shot', 'ft', 'tov', 'opp'].includes(e.t)) {
        any = true;
        const R = id => rows[id] || (rows[id] = { id, ...row() });
        const both = e.p ? [team, R(e.p)] : [team];
        both.forEach(s => {
          s.pts += f;
          if (e.t === 'shot') { s.fga++; if (e.three) s.tpa++; if (e.made) { s.fgm++; if (e.three) s.tpm++; } }
          else if (e.t === 'ft') { s.fta++; if (e.made) s.ftm++; }
          else if (e.t === 'tov') s.tov++;
        });
        against += a; team.pm += f - a;
        (e.on || []).forEach(id => { on.add(id); R(id).pm += f - a; });
      }
      us += f; them += a;
    }
    if (!any) return;
    on.forEach(id => { rows[id].n++; });
    games.push(x);
  });
  const won = games.filter(x => x.st.team.pts > x.st.opp).length, lost = games.filter(x => x.st.team.pts < x.st.opp).length;
  return { team, against, rows: Object.values(rows), games, won, lost };
}

/* ---------- De onde vêm os pontos ---------- */

/* O cinco inicial: quem estava em campo na primeira jogada (uma substituição antes dela é só um acerto). */
export const startersOf = g => (g.events.find(e => e.t !== 'sub' && e.on && e.on.length) || { on: g.onCourt }).on;

/* Pontos por origem e do cinco inicial / banco, num conjunto de jogos com registo ao vivo. */
export function pointSources(live) {
  const r = { n: live.length, pts: 0, paint: 0, mid: 0, three: 0, ft: 0, start: 0, bench: 0 };
  live.forEach(({ g }) => {
    const five = new Set(startersOf(g));
    g.events.forEach(e => {
      if (!e.made || (e.t !== 'shot' && e.t !== 'ft')) return;
      const v = e.t === 'ft' ? 1 : e.three ? 3 : 2;
      r.pts += v;
      r[e.t === 'ft' ? 'ft' : e.three ? 'three' : zone(e.x, e.y) === 'paint' ? 'paint' : 'mid'] += v;
      r[five.has(e.p) ? 'start' : 'bench'] += v;
    });
  });
  return r;
}
