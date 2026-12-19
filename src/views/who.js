import { db, activeR, app, mode } from '../state.js';
import { esc, toast } from '../util.js';
import * as sync from '../sync.js';

/* Pop-up da conta das jogadoras: a conta é de toda a equipa, por isso a app pergunta quem a está a usar.
   Aparece a quem entra e não sai da frente até se escolher um nome (ou sair da conta). O nome fica guardado
   no dispositivo até terminar a sessão; para trocar de pessoa: Atletas → Conta e dados. */

let dlg = null, changing = false;
const isOpen = () => !!dlg && dlg.open;

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'whodlg';
  dlg.setAttribute('aria-labelledby', 'whoTitle');
  document.body.appendChild(dlg);
  // Esc (ou o botão de voltar, no Android) só fecha quando já há um nome escolhido
  dlg.addEventListener('cancel', e => { if (!changing) e.preventDefault(); });
  // há browsers que fecham na mesma à segunda vez que se carrega em Esc: volta a perguntar
  dlg.addEventListener('close', () => { changing = false; setTimeout(refresh, 0); });
  dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-w]'); if (!b) return;
    if (b.dataset.w === 'pick') choose(b.dataset.v);
    else if (b.dataset.w === 'cancel') dlg.close();
    else if (b.dataset.w === 'logout') {
      b.disabled = true;
      await sync.logout();
      toast('Sessão terminada. Os dados da conta de consulta saíram deste dispositivo.');
      app.render();
    }
  });
  dlg.addEventListener('submit', e => {
    e.preventDefault();
    const name = dlg.querySelector('#whoName').value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { dlg.querySelector('#whoErr').hidden = false; dlg.querySelector('#whoName').focus(); return; }
    choose(name);
  });
}

function choose(name) {
  sync.setWho(name);
  dlg.close();
  toast(`Olá, ${name.split(' ')[0]}!`);
  app.render();
}

function open() {
  if (!dlg) build();
  const now = sync.whoName();
  const list = activeR().slice().sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  dlg.innerHTML = `<div class="whobox">
    <h2 id="whoTitle">Quem está a usar a app?</h2>
    <p>${list.length ? 'Toca no teu nome.' : 'Escreve o teu nome.'} Quem gere a app fica a saber que entraste e quando.</p>
    ${list.length ? `<div class="wholist">${list.map(p => `<button type="button" data-w="pick" data-v="${esc(p.name)}" aria-pressed="${p.name === now}"><b>${esc(p.num)}</b><span>${esc(p.name)}</span></button>`).join('')}</div>` : ''}
    <form class="whoother" novalidate>
      <label class="field"><span class="label">${list.length ? 'Não estás na lista? Escreve o teu nome' : 'Nome'}</span><input id="whoName" type="text" maxlength="60" autocomplete="name" autocapitalize="words" spellcheck="false" enterkeyhint="go"></label>
      <button class="btn-sm go" type="submit">Continuar</button>
      <p class="hint neg" id="whoErr" role="alert" hidden>Escreve o teu nome.</p>
    </form>
    <button type="button" class="btn-ghost" data-w="${changing ? 'cancel' : 'logout'}">${changing ? 'Cancelar' : 'Sair da conta'}</button>
  </div>`;
  dlg.showModal();
  // sem teclado a saltar logo no telemóvel: o foco fica no título, não no primeiro nome nem na caixa de texto
  const t = dlg.querySelector('#whoTitle'); t.tabIndex = -1; t.focus();
}

/* Trocar de pessoa, a partir de Atletas → Conta e dados. */
export function change() { if (mode.viewer && !isOpen()) { changing = true; open(); } }

/* Chamado sempre que a app desenha ou a sincronização muda: pergunta se faz falta, fecha se já não faz. */
export function refresh() {
  const inside = mode.viewer && sync.status.ready && sync.signedIn();
  // espera pela primeira sincronização, que traz os nomes do plantel
  const ask = inside && db.meta.started && !sync.whoName();
  if (ask && !isOpen()) open();
  else if (isOpen() && !ask && !(changing && inside)) dlg.close();
}
