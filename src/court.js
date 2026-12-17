/* Geometria do meio-campo FIBA, em decímetros: 150 × 140, cesto a 1,575 m da linha de fundo. */
export const BX = 75, BY = 15.75, R3 = 67.5, CORNER_Y = 29.9;

export function zone(x, y) {
  if (y <= CORNER_Y && (x < 9 || x > 141)) return 'c3';
  if (Math.hypot(x - BX, y - BY) > R3) return 'a3';
  if (x >= 50.5 && x <= 99.5 && y <= 58) return 'paint';
  return 'mid';
}
export const ZONES = { paint: 'Garrafão', mid: 'Média distância', c3: 'Triplo de canto', a3: 'Triplo frontal/lateral' };
export const isThree = z => z === 'c3' || z === 'a3';

export function courtLines() {
  return `<rect class="floor" x="0" y="0" width="150" height="140"/>
  <rect class="paintz" x="50.5" y="0" width="49" height="58"/>
  <rect class="ln" x="0" y="0" width="150" height="140"/>
  <rect class="ln" x="50.5" y="0" width="49" height="58"/>
  <path class="ln" d="M9 0 V29.9 A67.5 67.5 0 0 0 141 29.9 V0"/>
  <path class="ln" d="M57 58 A18 18 0 0 0 93 58"/>
  <path class="ln dash" d="M57 58 A18 18 0 0 1 93 58"/>
  <path class="ln" d="M62.5 15.75 A12.5 12.5 0 0 0 87.5 15.75"/>
  <path class="ln" d="M57 140 A18 18 0 0 1 93 140"/>
  <line class="ln" x1="66" y1="12" x2="84" y2="12" style="stroke-width:.9"/>
  <circle class="hoop" cx="75" cy="15.75" r="2.25"/>`;
}

export function mark(e, cls) {
  if (e.made) return `<circle class="mk-made ${cls || ''}" cx="${e.x.toFixed(1)}" cy="${e.y.toFixed(1)}" r="2.6"/>`;
  const s = 2.1, x = e.x, y = e.y;
  return `<g class="mk-miss ${cls || ''}"><line x1="${x - s}" y1="${y - s}" x2="${x + s}" y2="${y + s}"/><line x1="${x - s}" y1="${y + s}" x2="${x + s}" y2="${y - s}"/></g>`;
}

/* Zonas finas, para o mapa de zonas quentes e frias: perto do cesto (1,25 m) e o resto do garrafão;
   a média distância e o triplo divididos em esquerda, centro e direita pelas retas que saem do cesto
   pelos cantos da linha de lance livre; e os dois triplos de canto. Esquerda e direita como se vê no mapa. */
export const FINE = {
  ra: 'Perto do cesto', paint: 'Resto do garrafão',
  midL: 'Média distância à esquerda', midC: 'Média distância ao centro', midR: 'Média distância à direita',
  c3L: 'Triplo de canto esquerdo', c3R: 'Triplo de canto direito',
  a3L: 'Triplo à esquerda', a3C: 'Triplo frontal', a3R: 'Triplo à direita'
};
export const RA = 12.5;
export const TAN = 24.5 / 42.25;
const side = (x, y) => { const dx = x - BX, dy = y - BY; return dy > 0 && Math.abs(dx) <= dy * TAN ? 'C' : dx < 0 ? 'L' : 'R'; };
export function fineZone(x, y) {
  const z = zone(x, y);
  if (z === 'c3') return x < BX ? 'c3L' : 'c3R';
  if (z === 'paint') return Math.hypot(x - BX, y - BY) <= RA ? 'ra' : 'paint';
  return (z === 'mid' ? 'mid' : 'a3') + side(x, y);
}
export const finePts = k => k.startsWith('a3') || k.startsWith('c3') ? 3 : 2;
