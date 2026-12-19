export const $ = id => document.getElementById(id);
export const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const uid = (prefix = '') => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function rng(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* datas */
export const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => iso(new Date());
export const fmtDate = s => { const [, m, d] = s.split('-'); return `${+d} ${MES[+m - 1]}`; };
export const ageOf = b => {
  if (!b) return null;
  const d = new Date(b + 'T00:00'), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return a;
};
export const fmtClock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
export const qLabel = q => q > 4 ? 'P' + (q - 4) : q + '.º';

/* números */
export const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
export const sgn = n => n > 0 ? '+' + n : String(n);
export const pmCls = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
export const pc = v => v == null ? '–' : Math.round(v * 100) + '%';

let toastT;
export function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2000);
}

/* Tipo de aparelho e se a app está instalada (aberta pelo ícone, e não numa página do browser).
   Um iPad diz que é um Mac: distingue-se pelo ecrã tátil. */
export function deviceKind() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPod|Android.+Mobile|Mobile.+Firefox/.test(ua)) return 'Telemóvel';
  if (/iPad|Tablet|Android/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'Tablet';
  return 'Computador';
}
export const isInstalled = () => navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

/* No iPad abre a folha de partilha (Ficheiros, WhatsApp, Mail); no PC faz download. */
export function shareFile(blob, name, doneMsg) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: name }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  if (doneMsg) toast(doneMsg);
}

/* confirmação com dois toques, sem diálogos do sistema */
const pending = {};
export function confirmTap(key, rerender) {
  if (pending[key]) { clearTimeout(pending[key]); delete pending[key]; return true; }
  pending[key] = setTimeout(() => { delete pending[key]; rerender(); }, 3000);
  rerender();
  return false;
}
export const isConfirming = key => !!pending[key];
