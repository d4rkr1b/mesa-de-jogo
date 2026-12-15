import { db, P, UI, app, save, refreshP, activeR, replaceAll, flush, TEAMS, teamsOf, sharedTeam, mode } from '../state.js';
import { $, esc, uid, toast, fmtDate, ageOf, pc, sgn, pmCls, today, confirmTap, isConfirming, shareFile } from '../util.js';
import { stats, isBox, efg, playedIn, blank } from '../stats.js';
import * as sync from '../sync.js';
import { preloadReport, reportModule } from '../pdf.js';

const POSITIONS = ['Base', 'Base/Extremo', 'Extremo', 'Extremo/Poste', 'Poste'];
const STATUS = { 'Disponível': 'good', 'Condicionada': 'warn', 'Lesionada': 'bad', 'Indisponível': 'warn' };
const pill = st => `<span class="pill ${STATUS[st] || ''}">${esc(st || 'Disponível')}</span>`;
const byNum = (a, b) => a.num - b.num;

export function render() {
  const A = UI.atl;
  const subs = [['plantel', 'Plantel e fichas'], ['dados', 'Conta e dados']];
  const seg = `<div class="rowline" style="margin:0"><div class="seg big-seg">${subs.map(([k, v]) => `<button data-a="sub" data-v="${k}" aria-pressed="${A.sub === k}">${v}</button>`).join('')}</div></div>`;
  $('v-atl').innerHTML = seg + (A.sub === 'plantel' ? plantelView() : dadosView());
}

/* Plantel dividido por equipas. Uma atleta em duas equipas aparece nas duas. */
function plantelView() {
  const A = UI.atl, act = activeR().slice().sort(byNum), old = db.roster.filter(p => p.active === false).sort(byNum);
  if (!A.editing && !P[A.sel]) A.sel = act[0] && act[0].id;
  if (mode.viewer) A.editing = null;
  else if (!act.length && !A.editing) A.editing = 'new';
  const row = (p, team) => {
    const also = teamsOf(p).filter(t => t !== team);
    const sub = [p.pos, p.selecao, also.length ? 'também ' + also.join(', ') : ''].filter(Boolean).map(esc).join(' · ');
    return `<button class="arow ${A.sel === p.id && !A.editing ? 'on' : ''} ${p.active === false ? 'old' : ''}" data-a="sel" data-v="${p.id}">
      <span class="num">${p.num}</span><span style="min-width:0"><span class="nm" style="display:block">${esc(p.name)}</span><span class="sub">${sub}</span></span>${p.active === false ? '<span class="pill">Saiu</span>' : mode.viewer ? '' : pill(p.status)}</button>`;
  };
  const group = (title, list, team, addTeam) => `<div class="rowline teamhead"><span class="label">${esc(title)} · ${list.length}</span>${addTeam && !mode.viewer ? `<button class="btn-ghost" data-a="new" data-v="${esc(addTeam)}">+ Atleta</button>` : ''}</div>
    <div class="stack" style="gap:4px">${list.map(p => row(p, team)).join('') || '<p class="hint" style="margin:0">Ainda sem atletas nesta equipa.</p>'}</div>`;
  const none = act.filter(p => !teamsOf(p).length);
  const groups = act.length
    ? TEAMS.map(t => group(t, act.filter(p => teamsOf(p).includes(t)), t, t)).join('')
      + (none.length ? group('Sem equipa', none, null) + (mode.viewer ? '' : '<p class="legend" style="margin-top:6px">Abre a ficha e escolhe a equipa. Até lá, aparecem nos jogos de todas as equipas.</p>') : '')
    : `<p class="hint">${mode.viewer ? 'Ainda sem atletas.' : 'Ainda sem atletas. Preenche a ficha ao lado para adicionar a primeira.'}</p>`;
  const list = `<div class="card alist">
      <div class="rowline"><h2>Plantel · ${act.length}</h2>${mode.viewer ? '' : '<button class="btn-sm go" data-a="new">+ Adicionar atleta</button>'}</div>
      ${groups}
      ${old.length ? `<div class="rowline teamhead"><span class="label">Já não estão no plantel · ${old.length}</span></div><div class="stack" style="gap:4px">${old.map(p => row(p, null)).join('')}</div>` : ''}
    </div>`;
  return `<div class="atlayout">${list}<div class="stack">${A.editing ? formView() : fichaView(P[A.sel])}</div></div>`;
}

function formView() {
  const A = UI.atl, isNew = A.editing === 'new';
  const p = isNew ? { num: '', name: '', pos: 'Extremo', status: 'Disponível', hand: 'Direita', teams: A.newTeam ? [A.newTeam] : [] } : P[A.editing];
  const opt = (arr, v) => arr.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
  const del = 'remove:' + A.editing;
  return `<div class="card">
    <h2>${isNew ? 'Nova atleta' : 'Editar · #' + p.num + ' ' + esc(p.name)}</h2>
    <div class="fform">
      <label class="field"><span class="label">Número</span><input id="fnum" type="number" min="0" max="99" inputmode="numeric" value="${esc(p.num)}"></label>
      <label class="field span2"><span class="label">Nome</span><input id="fname" type="text" value="${esc(p.name)}" placeholder="Nome e apelido" autocomplete="off"></label>
      <div class="field span3"><span class="label">Equipas</span>
        <div class="seg big-seg" id="fteams">${TEAMS.map(t => `<button type="button" data-a="team" data-v="${t}" aria-pressed="${teamsOf(p).includes(t)}">${t}</button>`).join('')}</div>
        <span class="hint">Podes escolher mais do que uma, por exemplo uma atleta Sub18 que também joga nos Seniores.</span></div>
      <label class="field"><span class="label">Posição</span><select id="fpos">${opt(POSITIONS, p.pos)}</select></label>
      <label class="field"><span class="label">Estado</span><select id="fstatus">${opt(Object.keys(STATUS), p.status || 'Disponível')}</select></label>
      <label class="field"><span class="label">Mão dominante</span><select id="fhand">${opt(['Direita', 'Esquerda'], p.hand || 'Direita')}</select></label>
      <label class="field"><span class="label">Data de nascimento</span><input id="fbirth" type="date" value="${esc(p.birth)}"></label>
      <label class="field"><span class="label">Altura (cm)</span><input id="fheight" type="number" min="140" max="215" inputmode="numeric" value="${esc(p.height)}"></label>
      <label class="field"><span class="label">Seleção</span><input id="fsel" type="text" value="${esc(p.selecao)}" placeholder="ex.: Seleção Sub20"></label>
      <label class="field span3"><span class="label">Notas (lesões, objetivos, pontos a trabalhar…)</span><textarea id="fnotes" rows="4">${esc(p.notes)}</textarea></label>
    </div>
    <div class="rowline" style="margin:14px 0 0">
      <span style="display:flex;gap:6px"><button class="btn-sm go" data-a="save">${isNew ? 'Adicionar ao plantel' : 'Guardar alterações'}</button>${activeR().length ? '<button class="btn-sm" data-a="cancel">Cancelar</button>' : ''}</span>
      ${isNew ? '' : `<button class="btn-ghost ${isConfirming(del) ? 'confirm' : ''}" data-a="remove">${isConfirming(del) ? 'Confirmar: tirar do plantel?' : 'Tirar do plantel'}</button>`}
    </div>
    ${isNew ? '' : '<p class="legend">Tirar do plantel não apaga nada: as estatísticas antigas ficam guardadas e podes voltar a pô-la no plantel.</p>'}
  </div>`;
}

function fichaView(p) {
  if (!p) return `<div class="card"><p class="hint">Escolhe uma atleta.</p></div>`;
  preloadReport();
  const age = ageOf(p.birth);
  const facts = [p.pos, age != null ? `${age} anos` : null, p.height ? `${p.height} cm` : null, p.hand ? `mão ${p.hand.toLowerCase()}` : null].filter(Boolean).join(' · ');
  const tags = [...teamsOf(p).map(t => `<span class="pill">${esc(t)}</span>`), p.selecao ? `<span class="pill accent">${esc(p.selecao)}</span>` : ''].join(' ');
  const head = `<div class="card ficha-head">
      <span class="bignum">${p.num}</span>
      <div style="min-width:0;flex:1"><div class="rowline" style="margin:0 0 4px;justify-content:flex-start"><h2 style="margin:0">${esc(p.name)}</h2>${p.active === false ? '<span class="pill">Saiu do plantel</span>' : mode.viewer ? '' : pill(p.status)}</div>
        <div class="hint" style="font-size:14px">${esc(facts)}</div>
        <div style="margin-top:6px">${tags.trim() || (mode.viewer ? '' : '<span class="hint">Sem equipa: edita a ficha para a escolher.</span>')}</div></div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
        <span class="btnrow">${mode.viewer ? '' : `<button class="btn-sm" data-a="edit" data-v="${p.id}">Editar ficha</button>`}${db.games.some(g => g.status === 'final' && playedIn(g, p.id)) ? `<button class="btn-sm go" data-a="pdf" data-v="${p.id}">Relatório PDF</button>` : ''}</span>
        ${p.active === false && !mode.viewer ? `<button class="btn-sm go" data-a="reactivate" data-v="${p.id}">Voltar ao plantel</button>` : ''}
      </div>
    </div>
    ${p.notes ? `<div class="card"><div class="label" style="margin-bottom:6px">Notas</div><p style="margin:0;white-space:pre-wrap;line-height:1.5;max-width:75ch">${esc(p.notes)}</p></div>` : ''}`;
  return head + gamesCard(p);
}

function gamesCard(p) {
  const gs = db.games.filter(g => playedIn(g, p.id)).sort((a, b) => a.date.localeCompare(b.date));
  if (!gs.length) return `<div class="card"><h2>Jogos</h2><p class="hint">Ainda não jogou nenhum jogo registado.</p></div>`;
  const lines = gs.map(g => ({ g, box: isBox(g), s: stats(g).pl[p.id] || blank() }));
  const add = arr => { const t = blank(); arr.forEach(({ s }) => Object.keys(t).forEach(k => { t[k] += s[k]; })); return t; };
  // cada média usa só os jogos que têm esse número: os de boletim não têm tentativas de campo, ressaltos, assistências nem perdas
  const full = lines.filter(l => !l.box), tot = add(lines), tf = add(full);
  const n = lines.length, nf = full.length, nb = n - nf;
  const avg = (v, k) => k ? (v / k).toFixed(1) : '–';
  const tile = (v, k, cls = '') => `<div class="tile"><div class="v ${cls}">${v}</div><div class="k">${k}</div></div>`;
  const all = [
    tile(avg(tot.pts, n), 'Pontos'),
    tile(avg(tot.tpm, n), 'Triplos marcados'),
    tile(pc(tot.fta ? tot.ftm / tot.fta : null), `Lances livres (${tot.ftm}/${tot.fta})`),
    tile(avg(tot.pf, n), 'Faltas pessoais'),
    tile(sgn(tot.pm), '+/− total', pmCls(tot.pm))
  ].join('');
  const live = [
    tile(avg(tf.orb + tf.drb, nf), 'Ressaltos'),
    tile(avg(tf.ast, nf), 'Assistências'),
    tile(pc(tf.fga ? tf.fgm / tf.fga : null), `Lanç. campo (${tf.fgm}/${tf.fga})`),
    tile(pc(tf.tpa ? tf.tpm / tf.tpa : null), `Triplos (${tf.tpm}/${tf.tpa})`),
    tile(efg(tf), 'eFG% da época')
  ].join('');
  const tiles = nb
    ? `<div class="label tilegroup">Todos os jogos · ${n}</div><div class="tiles five">${all}</div>
       <div class="label tilegroup">Só jogos com registo ao vivo · ${nf || 'ainda nenhum'}</div><div class="tiles five">${live}</div>`
    : `<div class="tiles five">${all}</div><div class="tiles five" style="margin-top:8px">${live}</div>`;
  const dash = '<span class="hint">–</span>';
  const rows = lines.slice().reverse().map(({ g, s, box }) => `<tr class="click" data-a="open-game" data-v="${g.id}"><td>${fmtDate(g.date)}</td><td style="text-align:left">${esc(g.opponent)} <span class="hint">${esc(g.comp)}${box ? ' · boletim' : ''}</span></td><td>${s.pts}</td><td>${box ? s.fgm + '/' + dash : s.fgm + '/' + s.fga}</td><td>${box ? s.tpm + '/' + dash : s.tpm + '/' + s.tpa}</td><td>${s.ftm}/${s.fta}</td><td>${box ? dash : s.orb + s.drb}</td><td>${box ? dash : s.ast}</td><td>${box ? dash : s.tov}</td><td>${s.pf}</td><td class="${pmCls(s.pm)}">${sgn(s.pm)}</td></tr>`).join('');
  return `<div class="card"><div class="rowline"><h2>Jogos · ${n}${nb ? ` <span class="hint">(${nb} só com boletim)</span>` : ''}</h2><span class="hint">médias por jogo</span></div>
    ${tiles}
    <div class="tablewrap" style="margin-top:12px"><table>
      <thead><tr><th>Data</th><th style="text-align:left">Adversário</th><th>PTS</th><th>LC</th><th>3P</th><th>LL</th><th>RT</th><th>AST</th><th>PB</th><th>FP</th><th>+/−</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="legend">Toca num jogo para abrir a ficha desse jogo.${nb ? ' Nos jogos só com boletim há apenas lançamentos marcados, lances livres, faltas e +/−.' : ''}</p></div>`;
}

function syncCard() {
  if (!sync.configured) return '';
  const s = sync.status;
  if (s.state === 'signedout') {
    return `<div class="card datacard"><h2>Sincronização</h2>
      <p>Entra com a tua conta para guardar tudo na nuvem e teres os mesmos dados no iPad e no PC. A app continua a funcionar sem internet e envia as alterações quando houver ligação.</p>
      <div class="loginform">
        <label class="field"><span class="label">Email</span><input id="semail" type="email" autocomplete="username" autocapitalize="off" inputmode="email"></label>
        <label class="field"><span class="label">Palavra-passe</span><input id="spass" type="password" autocomplete="current-password"></label>
        <button class="btn-sm go" data-a="login" style="height:46px">Entrar</button>
      </div></div>`;
  }
  const when = s.lastOk ? new Date(s.lastOk).toLocaleString('pt-PT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'ainda não';
  const buttons = `<div class="btnrow"><button class="btn-sm go" data-a="syncnow">Sincronizar agora</button>
    <button class="btn-ghost ${isConfirming('logout') ? 'confirm' : ''}" data-a="logout">${isConfirming('logout') ? 'Confirmar: terminar sessão?' : 'Terminar sessão'}</button></div>`;
  if (mode.viewer) {
    const vline = { ok: 'Tudo atualizado.', syncing: 'A atualizar…', offline: 'Sem internet: estás a ver a última cópia que veio da nuvem.', error: 'Houve um erro na última tentativa. A app volta a tentar sozinha.' }[s.state] || '';
    return `<div class="card datacard"><h2>Conta de consulta</h2>
      <p>Sessão iniciada como <b>${esc(s.email)}</b>. Esta conta é só de consulta: vês os jogos, a Análise, as fichas e os relatórios, mas não alteras nada. ${vline}</p>
      <p class="hint">Última atualização: ${when}${s.state === 'error' && s.message ? ` · ${esc(s.message)}` : ''}. Ao terminar a sessão, a cópia dos dados sai deste dispositivo.</p>
      ${buttons}</div>`;
  }
  const line = { ok: 'Tudo sincronizado.', syncing: 'A sincronizar…', offline: 'Sem internet. As alterações ficam guardadas aqui e são enviadas quando voltar a ligação.', error: 'Houve um erro na última tentativa. A app volta a tentar sozinha.' }[s.state] || '';
  return `<div class="card datacard"><h2>Sincronização</h2>
    <p>Sessão iniciada como <b>${esc(s.email)}</b>. ${line}</p>
    <p class="hint">Última sincronização: ${when}${s.state === 'error' && s.message ? ` · ${esc(s.message)}` : ''}</p>
    ${buttons}</div>`;
}

/* Conta das jogadoras: contas só de consulta ligadas a esta conta (só a conta admin vê este cartão). */
const VW = { list: null, loading: false, error: null, pwFor: null, email: null };
function loadViewers() {
  VW.loading = true;
  sync.listViewers().then(({ data, error }) => { Object.assign(VW, { loading: false, list: data || [], error: error || null }); app.render(); });
}
function viewersCard() {
  if (!sync.configured || mode.viewer || sync.status.state === 'signedout') return '';
  if (VW.email !== sync.status.email) Object.assign(VW, { list: null, error: null, pwFor: null, email: sync.status.email });
  if (VW.list === null && !VW.loading) loadViewers();
  const intro = `<p>Uma conta geral, só de consulta: quem entra com ela vê os jogos (também os que estão a decorrer), a Análise, as fichas de jogo e os relatórios, mas não altera nada. As notas, o estado físico e a data de nascimento das fichas ficam só contigo.</p>`;
  const wrap = body => `<div class="card datacard"><h2>Conta das jogadoras</h2>${intro}${body}</div>`;
  if (VW.error) return wrap(`<p class="hint">${esc(VW.error)}</p><button class="btn-sm" data-a="vwreload">Tentar outra vez</button>`);
  if (VW.list === null) return wrap('<p class="hint">A carregar…</p>');
  const rows = VW.list.map(v => {
    const k = 'vwunlink:' + v.viewer_id;
    const actions = VW.pwFor === v.viewer_id
      ? `<div class="loginform"><label class="field"><span class="label">Nova palavra-passe (mínimo 8)</span><input id="vwpass" type="text" autocomplete="new-password" autocapitalize="off" spellcheck="false"></label>
          <button class="btn-sm go" data-a="vwsetpass" data-v="${v.viewer_id}" style="height:46px">Guardar</button><button class="btn-ghost" data-a="vwcancel" style="height:46px">Cancelar</button></div>`
      : `<span class="btnrow"><button class="btn-sm" data-a="vwpass" data-v="${v.viewer_id}">Mudar palavra-passe</button>
          <button class="btn-ghost ${isConfirming(k) ? 'confirm' : ''}" data-a="vwunlink" data-v="${v.viewer_id}">${isConfirming(k) ? 'Confirmar: desligar?' : 'Desligar'}</button></span>`;
    return `<div class="vwrow"><div class="rowline" style="margin:0"><b>${esc(v.email)}</b><span class="pill good">Ligada</span></div>${actions}</div>`;
  }).join('');
  const form = `<div class="label" style="margin:14px 0 6px">${VW.list.length ? 'Ligar outra conta' : 'Ligar a conta'}</div>
    <div class="loginform vwform"><label class="field"><span class="label">Email da conta</span><input id="vwemail" type="email" autocomplete="off" autocapitalize="off" inputmode="email"></label>
      <button class="btn-sm go" data-a="vwlink" style="height:46px">Ligar conta</button></div>
    <p class="hint">Cria primeiro a conta no Supabase: Authentication → Users → Add user → Create new user, com "Auto Confirm User" ligado. Depois escreve aqui o email dela. O email não precisa de existir.</p>`;
  return wrap(rows + (VW.list.length ? '<p class="hint">Ao mudar a palavra-passe, quem tinha a antiga sai em menos de uma hora e tem de entrar com a nova. Ao desligar, deixa logo de ver os dados.</p>' : '') + form);
}

function dadosView() {
  if (mode.viewer) return syncCard();
  const counts = `${db.roster.length} atletas · ${db.games.length} jogos`;
  const signedIn = sync.configured && sync.status.state !== 'signedout';
  return syncCard() + viewersCard() + `<div class="card datacard"><h2>Cópia de segurança</h2>
      <p>${signedIn ? 'Os dados estão neste dispositivo e na nuvem.' : 'Tudo o que registas fica guardado <b>neste dispositivo</b> e funciona sem internet.'} Podes também exportar uma cópia para um ficheiro (por exemplo, no fim da época) e guardá-la no iCloud Drive ou no email.</p>
      <p class="hint">${counts}</p>
      <div class="btnrow"><button class="btn-sm go" data-a="export">Exportar cópia (.json)</button>
      <label class="btn-sm" style="cursor:pointer">Importar cópia…<input id="importFile" type="file" accept="application/json,.json" hidden></label></div>
    </div>
    ${db.meta.sample ? `<div class="card datacard"><h2>Dados de exemplo</h2><p>A app tem dados inventados para experimentares. Quando quiseres usar a sério, apaga-os e começa com o teu plantel.</p>
      <button class="btn-ghost ${isConfirming('clearSample') ? 'confirm' : ''}" data-a="clearSample">${isConfirming('clearSample') ? 'Confirmar: apagar exemplos?' : 'Apagar exemplos e começar do zero'}</button></div>` : ''}
    <div class="card datacard"><h2>Apagar tudo</h2><p>Apaga atletas e jogos deste dispositivo${signedIn ? ' <b>e da nuvem</b>, porque a sincronização está ligada' : ''}. Exporta uma cópia antes, se precisares.</p>
      <button class="btn-ghost ${isConfirming('wipe') ? 'confirm' : ''}" data-a="wipe">${isConfirming('wipe') ? 'Confirmar: apagar tudo?' : 'Apagar tudo'}</button></div>`;
}

export function startEmpty() {
  replaceAll({ roster: [], games: [], meta: { started: true, sample: false, currentGameId: null } });
  Object.assign(UI.atl, { sub: 'plantel', sel: null, editing: 'new', newTeam: null });
}

export function init() {
  const va = $('v-atl');
  va.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const A = UI.atl, a = b.dataset.a, v = b.dataset.v;
    // a conta de consulta só navega, tira relatórios e gere a sessão
    if (mode.viewer && !['sub', 'sel', 'open-game', 'pdf', 'login', 'syncnow', 'logout'].includes(a)) return;
    // escolher equipas na ficha sem redesenhar (para não perder o que já foi escrito)
    if (a === 'team') { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); return; }
    if (a === 'sub') A.sub = v;
    else if (a === 'sel') { A.sel = v; A.editing = null; }
    else if (a === 'new') { A.editing = 'new'; A.newTeam = v || null; }
    else if (a === 'edit') A.editing = v;
    else if (a === 'cancel') A.editing = null;
    else if (a === 'save') {
      const num = parseInt($('fnum').value, 10), name = $('fname').value.trim().replace(/\s+/g, ' ');
      const teams = TEAMS.filter(t => va.querySelector(`#fteams [data-v="${t}"]`).getAttribute('aria-pressed') === 'true');
      if (!name) { toast('Escreve o nome da atleta'); return; }
      if (isNaN(num) || num < 0 || num > 99) { toast('O número tem de estar entre 0 e 99'); return; }
      // o número só tem de ser único dentro de cada equipa
      const clash = activeR().find(p => p.num === num && p.id !== A.editing && sharedTeam(p, { teams }));
      if (clash) { const t = teams.length && teamsOf(clash).length ? ` no ${sharedTeam(clash, { teams })}` : ''; toast(`O número ${num} já é da ${clash.name}${t}`); return; }
      const data = { num, name, teams, pos: $('fpos').value, status: $('fstatus').value, hand: $('fhand').value, birth: $('fbirth').value, height: parseInt($('fheight').value, 10) || null, selecao: $('fsel').value.trim(), notes: $('fnotes').value.trim() };
      if (A.editing === 'new') {
        const p = Object.assign({ id: uid('p'), active: true }, data);
        db.roster.push(p); A.sel = p.id; toast(`#${num} ${name} adicionada ao plantel`);
      } else { Object.assign(P[A.editing], data); A.sel = A.editing; toast('Ficha guardada'); }
      refreshP(); save('roster'); A.editing = null;
    }
    else if (a === 'remove') {
      const id = A.editing;
      if (db.games.some(g => g.status === 'live' && g.onCourt.includes(id))) { toast('Está em campo num jogo a decorrer. Faz a substituição primeiro.'); return; }
      if (!confirmTap('remove:' + id, app.render)) return;
      P[id].active = false; save('roster'); A.editing = null; A.sel = id; toast(`${P[id].name} saiu do plantel`);
    }
    else if (a === 'reactivate') {
      const p = P[v], clash = activeR().find(x => x.num === p.num && sharedTeam(x, p));
      if (clash) { toast(`O número ${p.num} já é da ${clash.name}. Muda o número primeiro.`); A.editing = v; }
      else { p.active = true; save('roster'); toast(`${p.name} voltou ao plantel`); }
    }
    else if (a === 'open-game') { db.meta.currentGameId = v; save('meta'); UI.view = 'box'; }
    else if (a === 'pdf') {
      // relatório da época com os jogos terminados de todas as equipas
      const mod = reportModule();
      if (!mod) { preloadReport(); toast('A preparar o relatório… toca outra vez daqui a um segundo.'); return; }
      const { blob, name } = mod.buildPlayerSeasonReport(v);
      shareFile(blob, name, 'Relatório descarregado');
      return;
    }
    else if (a === 'export') { exportBackup(); return; }
    else if (a === 'login') {
      const email = $('semail').value, pass = $('spass').value;
      if (!email || !pass) { toast('Escreve o email e a palavra-passe'); return; }
      b.disabled = true; b.textContent = 'A entrar…';
      sync.login(email, pass).then(err => {
        if (err) { toast(err); b.disabled = false; b.textContent = 'Entrar'; return; }
        toast('Sessão iniciada. A sincronizar…'); app.render();
      });
      return;
    }
    else if (a === 'syncnow') { sync.syncNow(); return; }
    else if (a === 'logout') {
      if (!confirmTap('logout', app.render)) return;
      const viewer = mode.viewer;
      sync.logout().then(() => { toast(viewer ? 'Sessão terminada. Os dados da conta de consulta saíram deste dispositivo.' : 'Sessão terminada. Os dados continuam neste dispositivo.'); app.render(); });
      return;
    }
    else if (a === 'vwreload') { loadViewers(); }
    else if (a === 'vwpass') VW.pwFor = v;
    else if (a === 'vwcancel') VW.pwFor = null;
    else if (a === 'vwlink') {
      const email = $('vwemail').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Escreve o email da conta das jogadoras'); return; }
      b.disabled = true;
      sync.linkViewer(email).then(({ error }) => {
        if (error) { toast(error); b.disabled = false; return; }
        toast('Conta ligada. Já se pode entrar com ela.'); loadViewers();
      });
      return;
    }
    else if (a === 'vwsetpass') {
      const pass = $('vwpass').value;
      if (pass.length < 8) { toast('A palavra-passe tem de ter pelo menos 8 caracteres'); return; }
      b.disabled = true;
      sync.setViewerPassword(v, pass).then(({ data, error }) => {
        if (error) { toast(error); b.disabled = false; return; }
        VW.pwFor = null;
        toast(data ? 'Palavra-passe mudada. Quem tinha a antiga sai em menos de uma hora.' : 'Palavra-passe mudada. Quem já tinha entrado continua com sessão até a terminar.');
        app.render();
      });
      return;
    }
    else if (a === 'vwunlink') {
      if (!confirmTap('vwunlink:' + v, app.render)) return;
      sync.unlinkViewer(v).then(({ error }) => { if (error) { toast(error); return; } toast('Conta desligada: deixa de ver os dados.'); loadViewers(); });
      return;
    }
    else if (a === 'clearSample') { if (!confirmTap('clearSample', app.render)) return; startEmpty(); toast('Exemplos apagados. Começa por adicionar o plantel.'); }
    else if (a === 'wipe') { if (!confirmTap('wipe', app.render)) return; startEmpty(); toast('Dados apagados'); }
    else return;
    app.render();
  });
  va.addEventListener('change', async e => {
    if (e.target.id !== 'importFile' || !e.target.files[0] || mode.viewer) return;
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(data.roster) || !Array.isArray(data.games)) throw new Error('formato');
      replaceAll({ roster: data.roster, games: data.games, meta: Object.assign({ started: true, sample: false, currentGameId: null }, data.meta) });
      await flush();
      toast(`Cópia importada: ${data.roster.length} atletas, ${data.games.length} jogos`);
      app.render();
    } catch (err) {
      toast('Não consegui ler esse ficheiro. Escolhe uma cópia exportada pela Mesa de Jogo.');
    }
    e.target.value = '';
  });
}

function exportBackup() {
  const data = { app: 'mesa-de-jogo', version: 2, exportedAt: new Date().toISOString(), roster: db.roster, games: db.games, meta: db.meta };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  shareFile(blob, `mesa-de-jogo-${today()}.json`, 'Cópia exportada');
}
