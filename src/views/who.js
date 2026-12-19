import { app, mode } from '../state.js';
import { toast } from '../util.js';
import * as sync from '../sync.js';

/* Pop-up da conta das jogadoras: a conta é de toda a equipa, por isso a app pergunta quem a está a usar.
   Aparece a quem entra e não sai da frente até se escrever o primeiro e o último nome (ou sair da conta).
   O nome fica guardado no dispositivo até terminar a sessão; para trocar de pessoa: Atletas → Conta e dados. */

let dlg = null, changing = false;
const isOpen = () => !!dlg && dlg.open;

/* "maria  DA silva" → "Maria da Silva", para a mesma pessoa aparecer sempre escrita da mesma maneira. */
const tidy = s => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt')
  .replace(/\p{L}+/gu, w => /^(de|da|do|das|dos|e)$/.test(w) ? w : w[0].toLocaleUpperCase('pt') + w.slice(1));
const FIELDS = [['whoFirst', 'Primeiro nome', 'given-name', 'next'], ['whoLast', 'Último nome', 'family-name', 'go']];

function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'whodlg';
  dlg.setAttribute('aria-labelledby', 'whoTitle');
  document.body.appendChild(dlg);
  // Esc (ou o botão de voltar, no Android) só fecha quando já há um nome
  dlg.addEventListener('cancel', e => { if (!changing) e.preventDefault(); });
  // há browsers que fecham na mesma à segunda vez que se carrega em Esc: volta a perguntar
  dlg.addEventListener('close', () => { changing = false; setTimeout(refresh, 0); });
  dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-w]'); if (!b) return;
    if (b.dataset.w === 'cancel') dlg.close();
    else if (b.dataset.w === 'logout') {
      b.disabled = true;
      await sync.logout();
      toast('Sessão terminada. Os dados da conta de consulta saíram deste dispositivo.');
      app.render();
    }
  });
  dlg.addEventListener('submit', e => {
    e.preventDefault();
    const inputs = FIELDS.map(([id]) => dlg.querySelector('#' + id)), vals = inputs.map(i => tidy(i.value));
    // pelo menos duas letras em cada um
    const bad = vals.findIndex(v => (v.match(/\p{L}/gu) || []).length < 2);
    if (bad >= 0) {
      const err = dlg.querySelector('#whoErr');
      err.textContent = bad ? 'Falta o último nome.' : 'Falta o primeiro nome.'; err.hidden = false;
      inputs[bad].focus();
      return;
    }
    sync.setWho(vals.join(' '));
    dlg.close();
    toast(`Olá, ${vals[0]}!`);
    app.render();
  });
}

function open() {
  if (!dlg) build();
  dlg.innerHTML = `<div class="whobox">
    <h2 id="whoTitle">Quem está a usar a app?</h2>
    <p>Escreve o teu primeiro e último nome. Quem gere a app fica a saber que entraste e quando.</p>
    <form class="whoform" novalidate>
      ${FIELDS.map(([id, label, auto, key]) => `<label class="field"><span class="label">${label}</span><input id="${id}" type="text" maxlength="28" autocomplete="${auto}" autocapitalize="words" spellcheck="false" enterkeyhint="${key}"></label>`).join('')}
      <p class="hint neg" id="whoErr" role="alert" hidden></p>
      <button class="btn-sm go" type="submit">Continuar</button>
    </form>
    <button type="button" class="btn-ghost" data-w="${changing ? 'cancel' : 'logout'}">${changing ? 'Cancelar' : 'Sair da conta'}</button>
  </div>`;
  dlg.showModal();
  dlg.querySelector('#whoFirst').focus();
}

/* Trocar de pessoa, a partir de Atletas → Conta e dados. */
export function change() { if (mode.viewer && !isOpen()) { changing = true; open(); } }

/* Chamado sempre que a app desenha ou a sincronização muda: pergunta se faz falta, fecha se já não faz. */
export function refresh() {
  const inside = mode.viewer && sync.status.ready && sync.signedIn();
  const ask = inside && !sync.whoName();
  if (ask && !isOpen()) open();
  else if (isOpen() && !ask && !(changing && inside)) dlg.close();
}
