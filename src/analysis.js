import { db } from './state.js';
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
    pace: live.length && p > 0 ? p / live.length : null,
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
  return A;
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
