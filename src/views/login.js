import { UI, app } from '../state.js';
import { $, toast } from '../util.js';
import * as sync from '../sync.js';

/* Página de entrada: com a sincronização configurada, a app só abre depois de entrar com uma conta
   (a conta admin ou a conta de consulta das jogadoras). */

export function render() {
  const v = $('v-login');
  if (v.querySelector('form')) return;   // não apagar o que já está escrito
  v.innerHTML = `<div class="welcome loginpage">
    <h1>Stats App</h1>
    <p>Estatísticas de jogo e fichas das atletas. Entra com a tua conta.</p>
    <form class="card loginbox" id="loginForm" novalidate>
      <label class="field"><span class="label">Email</span><input id="lemail" name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" inputmode="email"></label>
      <label class="field"><span class="label">Palavra-passe</span><input id="lpass" name="password" type="password" autocomplete="current-password"></label>
      <button class="btn-sm go" type="submit" id="lgo">Entrar</button>
      <p class="hint">As jogadoras e os treinadores entram com a conta de consulta que lhes foi dada.</p>
    </form></div>`;
}

export function init() {
  $('v-login').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('lemail').value.trim(), pass = $('lpass').value, b = $('lgo');
    if (!email || !pass) { toast('Escreve o email e a palavra-passe'); return; }
    b.disabled = true; b.textContent = 'A entrar…';
    const err = await sync.login(email, pass);
    if (err) { toast(err); b.disabled = false; b.textContent = 'Entrar'; return; }
    // a palavra-passe não fica na página
    $('v-login').innerHTML = '';
    UI.view = 'games';
    Object.assign(UI.atl, { sub: 'plantel', sel: null, editing: null });
    app.render();
  });
}
