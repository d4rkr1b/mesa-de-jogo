/* O gerador de PDF é carregado à parte e antecipadamente: no iPad, a partilha tem de acontecer logo a seguir ao toque. */
let mod = null;
export const preloadReport = () => { if (!mod) import('./report.js').then(m => { mod = m; }).catch(() => {}); };
export const reportModule = () => mod;
