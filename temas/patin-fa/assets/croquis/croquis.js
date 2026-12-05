// Croquis del club (El Quinto Elemento; Flor, 04/12/2026). Su dibujo a mano (C:\patin-fa\gala-2026\croquis-flor) redibujado
// en 3D en un canvas: el club de 33 Orientales y Constitución visto desde Constitución, con la pista (y el logo de la
// escuela), el telón, las tribunas con sus butacas, los vestidores, las mesas, los baños, la entrada, el buffet y el
// estacionamiento. Encima, en movimiento: el público (la ola, palitos de luz, flashes), las patinadoras en su sector,
// patinadoras en la pista (tutú, reflejo en el piso, brillitos y cañones de luz que las siguen), la gente que entra y
// el humo de la parrilla. Cada sector lleva su nombre en letras (José, 05/12: sin números); tocarlo lo resalta y dice
// qué se puede y qué no. Unidades del mundo: las del plano limpio de 1000 × 1340 (x a la derecha; y=0 es Cochabamba
// y crece hacia Constitución; z para arriba). Corre solo mientras se ve; con "reducir movimiento", queda quieto.
(() => {
'use strict';
const raiz = document.getElementById('croquis');
if (!raiz) return;
const marco = raiz.querySelector('.croquis-marco'), lienzo = raiz.querySelector('#croquis-lienzo'), g = lienzo.getContext('2d');
const capaRotulos = raiz.querySelector('#croquis-rotulos'), cartel = raiz.querySelector('#croquis-nota');
const QUIETO = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TACTIL = matchMedia('(pointer: coarse)').matches, MOUSE = matchMedia('(hover: hover)').matches;
const TAU = Math.PI * 2;

// ───── Los sectores (las referencias de Flor). zona: [x0, y0, x1, y1, alto]; en: dónde va el nombre; tipo: no / si / info ─────
const COL = { pat: '#cfa8f2', no: '#ff4a3d', agua: '#5b9cff', tierra: '#4cd98a', aire: '#ffc53d', gris: '#c9c3da' };
const ZONAS = [
  { rotulo: 'Vestidores', c: COL.pat, zona: [94, 94, 906, 140, 60], en: [300, 117, 64], tipo: 'info', nota: 'Los vestidores de las patinadoras, contra Cochabamba.' },
  { rotulo: 'Mesas patinadoras', c: COL.pat, zona: [94, 142, 906, 214, 30], en: [590, 180, 30], tipo: 'si', nota: 'Las patinadoras se arreglan y apoyan sus cosas acá.' },
  { rotulo: 'Telón', c: COL.no, zona: [118, 228, 787, 252, 100], en: [250, 248, 62], tipo: 'no', nota: 'Nadie puede patinar detrás del telón.' },
  { rotulo: 'Audio', c: COL.no, zona: [772, 226, 906, 316, 88], en: [856, 322, 96], tipo: 'no', nota: 'Nadie puede pasar por detrás de la mesa de audio: están los cables.' },
  { rotulo: 'Pista', c: COL.no, zona: [262, 248, 787, 960, 10], en: [524, 900, 8], tipo: 'no', nota: 'La pista no se puede cruzar.' },
  { rotulo: 'Sector patinadores', c: COL.pat, zona: [96, 262, 258, 960, 66], en: [214, 560, 44], giro: [[214, 900], [214, 300]], tipo: 'si', nota: 'Desde acá los patinadores miran el espectáculo.' },
  { rotulo: 'Baños', c: COL.agua, zona: [98, 600, 169, 810, 66], en: [133, 705, 70], giro: [[133, 800], [133, 610]], tipo: 'info', nota: 'Los baños, a la izquierda de la pista.' },
  { rotulo: 'Público', c: COL.agua, zona: [787, 318, 870, 1086, 58], en: [829, 640, 46], giro: [[829, 340], [829, 1060]], tipo: 'info', nota: 'Tribuna del público.' },
  { rotulo: 'Público', c: COL.agua, zona: [197, 962, 791, 1086, 58], en: [494, 1028, 46], tipo: 'info', nota: 'Tribuna del público.' },
  { rotulo: 'Entrada', c: COL.tierra, zona: [70, 1092, 344, 1250, 80], en: [226, 1172, 24], tipo: 'info', nota: 'La entrada al club. Puertas 16 h.' },
  { rotulo: 'Buffet y parrilla', c: COL.aire, zona: [344, 1092, 644, 1250, 66], en: [494, 1186, 66], tipo: 'info', nota: 'Buffet y parrilla.' },
  { rotulo: 'Estacionamiento', c: COL.gris, zona: [644, 1092, 940, 1250, 36], en: [792, 1228, 36], tipo: 'info', nota: 'Estacionamiento.' },
];

// ───── Cámara: desde arriba de Constitución, mirando hacia Cochabamba ─────
const INCL = 56 * Math.PI / 180, DIST = 2700, OBJ_Y = 640;
const CY = OBJ_Y + DIST * Math.cos(INCL), CZ = DIST * Math.sin(INCL);
const FY = -Math.cos(INCL), FZ = -Math.sin(INCL), UY = -Math.sin(INCL), UZ = Math.cos(INCL);
const crudo = (x, y, z) => { const vy = y - CY, vz = z - CZ, p = vy * FY + vz * FZ; return [(x - 500) / p, -(vy * UY + vz * UZ) / p, p]; };
const SW = 1000;   // ancho de la escena (px de escena); el canvas la escala a su tamaño
let A0 = Infinity, A1 = -Infinity, B0 = Infinity, B1 = -Infinity;
for (const [x, y, z] of [[-72, -72, 0], [1072, -72, 0], [-72, 1420, 0], [1072, 1420, 0], [500, 60, 100]]) {
  const [a, b] = crudo(x, y, z); A0 = Math.min(A0, a); A1 = Math.max(A1, a); B0 = Math.min(B0, b); B1 = Math.max(B1, b);
}
const K = SW / (A1 - A0), SH = Math.round((B1 - B0) * K);
const P = (x, y, z = 0) => { const [a, b] = crudo(x, y, z); return [(a - A0) * K, (b - B0) * K]; };
const esc = (x, y, z = 0) => K / crudo(x, y, z)[2];          // px de escena por unidad del mundo, en ese punto
const ESC_MEDIA = esc(500, 640, 0);

// ───── Colores ─────
function rgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; }
function mezcla(h, f) {            // f > 0 aclara hacia blanco, f < 0 oscurece
  const [r, gg, b] = rgb(h), t = f < 0 ? 0 : 255, k = Math.abs(f);
  return `rgb(${Math.round(r + (t - r) * k)},${Math.round(gg + (t - gg) * k)},${Math.round(b + (t - b) * k)})`;
}
const rgba = (h, a) => { const [r, gg, b] = rgb(h); return `rgba(${r},${gg},${b},${a})`; };

// ───── Dibujo en 3D ─────
function camino(c, pts) { c.beginPath(); pts.forEach((q, i) => { const [a, b] = P(q[0], q[1], q[2] || 0); i ? c.lineTo(a, b) : c.moveTo(a, b); }); c.closePath(); }
function cara(c, pts, color) { camino(c, pts); c.fillStyle = color; c.fill(); }
// Degradé vertical (en la pantalla) para una cara: de c1 arriba a c2 abajo
function degrade(c, pts, c1, c2) {
  let y0 = Infinity, y1 = -Infinity;
  for (const q of pts) { const b = P(q[0], q[1], q[2] || 0)[1]; y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
  const d = c.createLinearGradient(0, y0, 0, Math.max(y1, y0 + .5)); d.addColorStop(0, c1); d.addColorStop(1, c2); return d;
}
function piso(c, x0, y0, x1, y1, z, color) { cara(c, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], color); }
let SOMBRA_SUAVE = false;
// La sombra en el piso (la luz viene de atrás a la izquierda): se dibuja antes que la caja
function sombra(c, x0, y0, x1, y1, h, z = 5.3, fuerza = .3) {
  const dx = h * .42, dy = h * .3;
  c.save(); if (SOMBRA_SUAVE) c.filter = `blur(${Math.max(1, h * .05 * ESC_MEDIA * PX_FONDO)}px)`;
  cara(c, [[x0, y0, z], [x1, y0, z], [x1 + dx, y0 + dy, z], [x1 + dx, y1 + dy, z], [x0 + dx, y1 + dy, z], [x0, y1, z]], `rgba(8,4,24,${fuerza})`);
  c.restore();
}
// Una caja: arriba, el frente (mira a Constitución) y el costado que da a la cámara, con luz y un filo claro
function caja(c, x0, y0, x1, y1, z0, z1, base, filo = true) {
  const lado = x1 <= 500 ? x1 : x0 >= 500 ? x0 : null;
  if (lado !== null) { const q = [[lado, y0, z1], [lado, y1, z1], [lado, y1, z0], [lado, y0, z0]]; cara(c, q, degrade(c, q, mezcla(base, -.3), mezcla(base, -.52))); }
  const fr = [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]];
  cara(c, fr, degrade(c, fr, mezcla(base, -.12), mezcla(base, -.4)));
  const ar = [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  cara(c, ar, degrade(c, ar, mezcla(base, .16), mezcla(base, .02)));
  if (filo) linea(c, [[x0, y1, z1], [x1, y1, z1]], .7, 'rgba(255,255,255,.35)');
}
function linea(c, pts, ancho, color, guiones) {
  c.beginPath(); pts.forEach((q, i) => { const [a, b] = P(q[0], q[1], q[2] || 0); i ? c.lineTo(a, b) : c.moveTo(a, b); });
  const m = pts[pts.length >> 1], k = esc(m[0], m[1], m[2] || 0); c.lineWidth = ancho * k; c.strokeStyle = color;
  c.setLineDash(guiones ? guiones.map(v => v * k) : []); c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); c.setLineDash([]);
}
function disco(c, x, y, z, r, color, lados = 30) { cara(c, Array.from({ length: lados }, (_, i) => [x + r * Math.cos(i / lados * TAU), y + r * Math.sin(i / lados * TAU), z]), color); }
function bezier(p0, p1, p2, n = 16) { return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1], u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2]]; }); }
// Un resplandor (degradé radial) en un punto
function resplandor(c, x, y, z, r, color, alfa, achata = 1) {
  const [a, b] = P(x, y, z), rr = r * esc(x, y, z), d = c.createRadialGradient(a, b, 0, a, b, rr);
  d.addColorStop(0, rgba(color, alfa)); d.addColorStop(1, rgba(color, 0));
  c.save(); c.translate(a, b); c.scale(1, achata); c.translate(-a, -b); c.fillStyle = d; c.beginPath(); c.arc(a, b, rr, 0, TAU); c.fill(); c.restore();
}

// ───── El fondo: todo lo que no se mueve (se pinta una vez por tamaño) ─────
const logo = new Image(); logo.src = 'assets/croquis/logo-pista.webp';
const PISTA = { x0: 262, y0: 248, x1: 787, y1: 960 }, CENTRO = [524.5, 604];
let PX_FONDO = 1;

function ruido(c) {   // textura de asfalto: puntitos claros y oscuros
  const t = document.createElement('canvas'); t.width = t.height = 96;
  const x = t.getContext('2d'); let s = 3;
  const r = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) { x.fillStyle = r() < .5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.12)'; x.fillRect(r() * 96, r() * 96, 1 + r(), 1 + r()); }
  return c.createPattern(t, 'repeat');
}
function arbol(c, x, y) {
  sombra(c, x - 18, y - 12, x + 18, y + 12, 50, 5.1, .25);
  linea(c, [[x, y, 5], [x, y, 46]], 5, '#4a3226');
  const k = esc(x, y, 60);
  for (const [dx, dz, r, c1, c2] of [[-10, 52, 21, '#2a8a55', '#155a35'], [11, 56, 20, '#30965c', '#18603a'], [0, 70, 23, '#3fb06c', '#1d6b40'], [-5, 78, 13, '#6be59a', '#2f9a5c']]) {
    const [a, b] = P(x + dx, y, dz), rr = r * k, d = c.createRadialGradient(a - rr * .35, b - rr * .4, rr * .1, a, b, rr);
    d.addColorStop(0, c1); d.addColorStop(1, c2); c.beginPath(); c.arc(a, b, rr, 0, TAU); c.fillStyle = d; c.fill();
  }
}
function farol(c, x, y, sentido) {   // poste con luz cálida y su charco de luz en el piso
  c.save(); c.globalCompositeOperation = 'screen'; resplandor(c, x + sentido * 18, y, .5, 120, '#ffcf7a', .32, .62); c.restore();
  linea(c, [[x, y, 0], [x, y, 92], [x + sentido * 18, y, 96]], 2.4, '#2a2340');
  c.save(); c.globalCompositeOperation = 'lighter'; resplandor(c, x + sentido * 18, y, 92, 22, '#ffe2a0', .9); c.restore();
}
function rotuloCalle(c, texto, a, b) {
  const [ax, ay] = P(...a), [bx, by] = P(...b), k = esc((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0);
  c.save(); c.translate((ax + bx) / 2, (ay + by) / 2); c.rotate(Math.atan2(by - ay, bx - ax)); c.scale(1, .82);
  c.font = `800 ${27 * k}px Poppins, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  if ('letterSpacing' in c) c.letterSpacing = `${5 * k}px`;
  c.fillStyle = 'rgba(255,255,255,.78)'; c.fillText(texto, 0, 0); c.restore();
}
function rayas(c, a, b) {
  const largo = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / largo, uy = (b[1] - a[1]) / largo;
  for (let d = 0; d < largo; d += 80) linea(c, [[a[0] + ux * d, a[1] + uy * d, .5], [a[0] + ux * (d + 38), a[1] + uy * (d + 38), .5]], 4, 'rgba(255,230,160,.45)');
}
function auto(c, x, y0, color) {
  const y1 = y0 + 60;
  sombra(c, x - 17, y0, x + 17, y1, 26, 5.5, .35);
  caja(c, x - 17, y0, x + 17, y1, 7, 18, color);
  const vid = [[x - 13, y0 + 13, 30], [x + 13, y0 + 13, 30], [x + 15, y1 - 16, 19], [x - 15, y1 - 16, 19]];
  cara(c, vid, degrade(c, vid, '#bcd3ff', '#3d5a96'));
  piso(c, x - 13, y0 + 11, x + 13, y0 + 13, 30, mezcla(color, .05));
  piso(c, x - 13, y0 + 4, x + 13, y0 + 13, 30.1, mezcla(color, .12));
  for (const dx of [-11, 11]) { const [a, b] = P(x + dx, y1, 13), k = esc(x, y1, 13); c.beginPath(); c.arc(a, b, 2.8 * k, 0, TAU); c.fillStyle = '#fff3c4'; c.fill(); }
  for (const [dx, dy] of [[-17, 12], [17, 12], [-17, 48], [17, 48]]) { const [a, b] = P(x + dx, y0 + dy, 6), k = esc(x, y0, 6); c.beginPath(); c.ellipse(a, b, 2 * k, 5 * k, 0, 0, TAU); c.fillStyle = '#141018'; c.fill(); }
}
function mesaRedonda(c, x, y, sombrilla) {
  sombra(c, x - 16, y - 16, x + 16, y + 16, 22, 5.6, .25);
  for (const [dx, dy] of [[-21, 4], [21, 4], [0, 23]]) caja(c, x + dx - 4.5, y + dy - 4.5, x + dx + 4.5, y + dy + 4.5, 5, 14, '#efe6ff');
  linea(c, [[x, y, 5], [x, y, 20]], 3, '#5b4a3a');
  disco(c, x, y, 20, 15, '#f8ecd2'); disco(c, x, y, 20.4, 11, '#fff7e6');
  if (!sombrilla) return;
  linea(c, [[x, y, 20], [x, y, 56]], 2, '#e6e0f5');
  for (let i = 0; i < 10; i++) {
    const a0 = i / 10 * TAU, a1 = (i + 1) / 10 * TAU;
    cara(c, [[x, y, 62], [x + 30 * Math.cos(a0), y + 30 * Math.sin(a0), 50], [x + 30 * Math.cos(a1), y + 30 * Math.sin(a1), 50]], i % 2 ? '#ff5a4d' : '#fff5e0');
  }
}
// Una butaca (asiento + respaldo bajo). atras: hacia dónde queda el respaldo ('x-', 'x+', 'y+')
function butaca(c, x, y, z, color, atras) {
  const r = 5.4;
  if (atras === 'x-') caja(c, x - r - 1.6, y - r, x - r + .4, y + r, z, z + 9, mezcla(color, -.08), false);
  if (atras === 'x+') caja(c, x + r - .4, y - r, x + r + 1.6, y + r, z, z + 9, mezcla(color, -.08), false);
  caja(c, x - r, y - r, x + r, y + r, z, z + 3.2, color, false);
  if (atras === 'y+') caja(c, x - r, y + r - .4, x + r, y + r + 1.6, z, z + 7, mezcla(color, -.08), false);
}
// Las tribunas: escalones de cemento y butacas. Las mismas medidas sirven para sentar a la gente.
const TRIB = {
  izq: { filas: 9, x0: 98, x1: 258, y0: 262, y1: 960, z: i => 9 + i * 6.4, color: '#cfa8f2' },
  der: { filas: 5, x0: 791, x1: 868, y0: 318, y1: 1084, z: i => 9 + i * 7, color: '#5b9cff' },
  abajo: { filas: 7, y0: 964, y1: 1084, x0: 197, x1: 791, z: j => 9 + j * 6.2, color: '#5b9cff' },
};
const PASO_BUTACA = 19;
const huecoBanos = (i, y) => i >= 5 && y > 590 && y < 820;
function tribunaIzq(c, desde, hasta, tramo) {
  const T = TRIB.izq, w = (T.x1 - T.x0) / T.filas;
  for (let i = desde; i >= hasta; i--) {
    const x1 = T.x1 - i * w, x0 = x1 - w, z = T.z(i), xc = (x0 + x1) / 2;
    for (const [y0, y1] of tramo(i)) {
      caja(c, x0, y0, x1, y1, 5, z, '#8b7fb0');
      for (let y = y0 + PASO_BUTACA / 2; y < y1 - 4; y += PASO_BUTACA) butaca(c, xc + 1, y, z, i % 2 ? '#c49be9' : '#d6b5f5', 'x-');
    }
  }
}

function pintarFondo(c) {
  SOMBRA_SUAVE = 'filter' in c && typeof c.filter === 'string';
  // Asfalto con textura, rayas, sendas peatonales en la esquina de la entrada y los nombres de las calles
  piso(c, -900, -700, 1900, 1900, 0, '#2b2444');
  c.save(); c.fillStyle = ruido(c); c.fillRect(0, 0, SW, SH); c.restore();
  rayas(c, [-20, -700], [-20, 1900]); rayas(c, [1020, -700], [1020, 1900]); rayas(c, [-900, -20], [1900, -20]); rayas(c, [-900, 1362], [1900, 1362]);
  for (let i = 0; i < 6; i++) { const x = -70 + i * 18; piso(c, x, 1312, x + 9, 1354, .6, 'rgba(255,255,255,.55)'); }
  for (let i = 0; i < 6; i++) { const y = 1308 + i * 18; piso(c, 46, y, 88, y + 9, .6, 'rgba(255,255,255,.55)'); }
  rotuloCalle(c, 'CALLE 33 ORIENTALES', [-20, 1000], [-20, 330]);
  rotuloCalle(c, 'CALLE QUINTINO BOCAYUVA', [1020, 240], [1020, 1000]);
  rotuloCalle(c, 'CALLE COCHABAMBA', [300, -34], [700, -34]);
  rotuloCalle(c, 'CALLE CONSTITUCIÓN', [300, 1362], [700, 1362]);
  // Veredas (con sus baldosas), faroles y los árboles de Cochabamba
  caja(c, 40, 40, 960, 1300, 0, 5, '#7a70a0', false);
  c.save(); camino(c, [[40, 40, 5], [960, 40, 5], [960, 1300, 5], [40, 1300, 5]]); c.clip();
  for (let x = 40; x <= 960; x += 25) linea(c, [[x, 40, 5.1], [x, 1300, 5.1]], .8, 'rgba(30,20,60,.25)');
  for (let y = 40; y <= 1300; y += 25) linea(c, [[40, y, 5.1], [960, y, 5.1]], .8, 'rgba(30,20,60,.25)');
  c.restore();
  for (const [x, y, s] of [[52, 60, 1], [52, 420, 1], [52, 800, 1], [948, 60, -1], [948, 420, -1], [948, 800, -1], [948, 1110, -1]]) farol(c, x, y, s);
  for (const x of [150, 250, 750, 850]) arbol(c, x, 62);   // en el medio no: taparían el nombre de la calle
  // El terreno del club: piso de cemento alisado, y los pisos de la entrada, el buffet y el estacionamiento
  const lote = [[90, 90, 5.2], [910, 90, 5.2], [910, 1250, 5.2], [90, 1250, 5.2]];
  cara(c, lote, degrade(c, lote, '#463a70', '#3a2f60'));
  c.save(); camino(c, lote); c.clip();
  for (let x = 90; x < 910; x += 58) linea(c, [[x, 90, 5.3], [x, 1250, 5.3]], 1, 'rgba(255,255,255,.045)');
  for (let y = 90; y < 1250; y += 58) linea(c, [[90, y, 5.3], [910, y, 5.3]], 1, 'rgba(255,255,255,.045)');
  c.restore();
  for (let x = 94; x < 344; x += 25) for (let y = 1092; y < 1246; y += 25) piso(c, x, y, Math.min(x + 25, 344), Math.min(y + 25, 1246), 5.4, ((x - 94) / 25 + (y - 1092) / 25) % 2 ? '#2f7357' : '#286349');
  piso(c, 344, 1092, 644, 1246, 5.4, '#6a4a32');
  for (let x = 344; x < 644; x += 22) linea(c, [[x, 1092, 5.5], [x, 1246, 5.5]], .9, 'rgba(0,0,0,.2)');
  piso(c, 644, 1092, 906, 1246, 5.4, '#2c2840');
  c.save(); c.fillStyle = ruido(c); camino(c, [[644, 1092, 5.4], [906, 1092, 5.4], [906, 1246, 5.4], [644, 1246, 5.4]]); c.fill(); c.restore();
  for (const x of [662, 712, 762, 812, 862]) linea(c, [[x, 1102, 5.6], [x, 1172, 5.6]], 2.4, 'rgba(255,255,255,.7)');
  // La alfombra: de la puerta de 33 Orientales a las tribunas
  cara(c, [[94, 1150, 5.6], [182, 1150, 5.6], [182, 972, 5.6], [146, 972, 5.6], [146, 1192, 5.6], [94, 1192, 5.6]], '#a3193f');
  linea(c, [[94, 1150, 5.7], [182, 1150, 5.7], [182, 972, 5.7]], 1.6, '#ffc53d'); linea(c, [[146, 972, 5.7], [146, 1192, 5.7], [94, 1192, 5.7]], 1.6, '#ffc53d');
  // La pista: piso brillante con reflejos, los cuatro elementos en ronda y el logo de la escuela
  const pista = [[PISTA.x0, PISTA.y0, 5.6], [PISTA.x1, PISTA.y0, 5.6], [PISTA.x1, PISTA.y1, 5.6], [PISTA.x0, PISTA.y1, 5.6]];
  cara(c, pista, degrade(c, pista, '#fdfbff', '#d9cff2'));
  c.save(); camino(c, pista); c.clip();
  c.globalCompositeOperation = 'multiply'; resplandor(c, CENTRO[0], CENTRO[1], 5.6, 560, '#efe6ff', 1); c.globalCompositeOperation = 'source-over';
  for (const x of [230, 380, 530, 680]) resplandor(c, x, 290, 5.6, 90, '#ffffff', .55, .55);
  for (let i = 0; i < 6; i++) { const x = 280 + i * 110; cara(c, [[x, PISTA.y0, 5.7], [x + 40, PISTA.y0, 5.7], [x - 170, PISTA.y1, 5.7], [x - 210, PISTA.y1, 5.7]], 'rgba(255,255,255,.13)'); }
  c.restore();
  linea(c, [[PISTA.x0, PISTA.y0, 6], [PISTA.x1, PISTA.y0, 6], [PISTA.x1, PISTA.y1, 6], [PISTA.x0, PISTA.y1, 6], [PISTA.x0, PISTA.y0, 6]], 4, '#cfa8f2');
  const anillo = (r0, r1, a0, a1, color) => {
    const pts = [];
    for (let i = 0; i <= 28; i++) { const a = a0 + (a1 - a0) * i / 28; pts.push([CENTRO[0] + r1 * Math.cos(a), CENTRO[1] + r1 * Math.sin(a), 5.8]); }
    for (let i = 28; i >= 0; i--) { const a = a0 + (a1 - a0) * i / 28; pts.push([CENTRO[0] + r0 * Math.cos(a), CENTRO[1] + r0 * Math.sin(a), 5.8]); }
    cara(c, pts, color);
  };
  anillo(198, 202, 0, TAU, 'rgba(207,168,242,.75)');
  ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff'].forEach((col, i) => anillo(172, 187, (i * 90 + 8) * Math.PI / 180 - Math.PI / 2, (i * 90 + 82) * Math.PI / 180 - Math.PI / 2, col));
  if (logo.complete && logo.naturalWidth) {
    // Renglón por renglón: cada fila del logo cae en una línea horizontal de la pantalla, así queda en perspectiva exacta
    const R = 156, N = 240, L = logo.naturalHeight;
    c.save(); c.globalAlpha = .96;
    for (let i = 0; i < N; i++) {
      const y = CENTRO[1] - R + (i + .5) * 2 * R / N, [ax, ay] = P(CENTRO[0] - R, y, 5.9), [bx] = P(CENTRO[0] + R, y, 5.9);
      const [, ay2] = P(CENTRO[0], y + 2 * R / N, 5.9);
      c.drawImage(logo, 0, i * L / N, logo.naturalWidth, L / N, ax, ay - (ay2 - ay) / 2, bx - ax, (ay2 - ay) + .7);
    }
    c.restore();
  }
  // Paredes de atrás y de los costados (con la puerta sobre 33 Orientales y el portón sobre Quintino Bocayuva)
  const pared = '#9488c2';
  caja(c, 84, 84, 916, 94, 5, 34, pared);
  caja(c, 84, 94, 94, 1112, 5, 34, pared); caja(c, 84, 1228, 94, 1250, 5, 34, pared);
  caja(c, 906, 94, 916, 1142, 5, 34, pared); caja(c, 906, 1236, 916, 1250, 5, 34, pared);
  for (const y of [200, 360, 520, 680, 860, 1010]) { arbol(c, 66, y); arbol(c, 934, y); }
  // Vestidores: una fila de cuartos con su puerta, una estrella y una lucecita
  const ancho = 812 / 12;
  sombra(c, 94, 94, 906, 140, 54);
  for (let i = 0; i < 12; i++) {
    const x0 = 94 + i * ancho, x1 = x0 + ancho - 2.5, xm = (x0 + x1) / 2;
    caja(c, x0, 94, x1, 140, 5, 58, i % 2 ? '#9a68cc' : '#ab78db');
    const pu = [[xm - 11, 140.1, 42], [xm + 11, 140.1, 42], [xm + 11, 140.1, 5], [xm - 11, 140.1, 5]];
    cara(c, pu, degrade(c, pu, '#3a2160', '#1e1036'));
    const [sa, sb] = P(xm, 140.2, 50), k = esc(xm, 140, 50);
    c.fillStyle = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff'][i % 4]; c.beginPath();
    for (let j = 0; j < 10; j++) { const a = j * Math.PI / 5 - Math.PI / 2, r = (j % 2 ? 2.2 : 5) * k; c.lineTo(sa + r * Math.cos(a), sb + r * Math.sin(a) * .8); }
    c.closePath(); c.fill();
  }
  // Mesas de las patinadoras, con sillas, espejitos y sus cosas encima
  const mesas = [[118, 150], [214, 156], [330, 150], [452, 156], [572, 150], [690, 156], [800, 150], [150, 186], [270, 182], [400, 188], [520, 182], [640, 188], [760, 182]];
  const cosas = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#cfa8f2', '#ffffff'];
  mesas.sort((a, b) => a[1] - b[1]).forEach(([x, y], k) => {
    sombra(c, x, y, x + 44, y + 18, 18, 5.4, .25);
    caja(c, x, y, x + 44, y + 18, 5, 22, '#e3b17c');
    caja(c, x + 15, y + 1, x + 29, y + 3, 22, 34, '#d8e6ff');
    caja(c, x + 4, y + 5, x + 12, y + 12, 22, 27, cosas[k % 6], false); caja(c, x + 30, y + 6, x + 39, y + 13, 22, 25, cosas[(k + 3) % 6], false);
    for (const dx of [8, 28]) caja(c, x + dx, y + 21, x + dx + 9, y + 29, 5, 14, '#efe6ff', false);
  });
  // Telón: barra de luces arriba, terciopelo con pliegues (un poco abierto en el medio), bambalina con ondas y fleco dorado
  for (const x of [122, 772]) caja(c, x, 236, x + 11, 250, 5, 80, '#6a0d2a');
  const pliegues = 40, paso = (772 - 133) / pliegues;
  for (let i = 0; i < pliegues; i++) {
    const xa = 133 + i * paso, xb = xa + paso;
    if (xa > 447 && xb < 459) continue;
    const pa = P(xa, 246, 40)[0], pb = P(xb, 246, 40)[0], d = c.createLinearGradient(pa, 0, pb, 0);
    d.addColorStop(0, '#5a0a24'); d.addColorStop(.45, '#d23a5c'); d.addColorStop(.6, '#b02648'); d.addColorStop(1, '#5a0a24');
    cara(c, [[xa, 246, 70], [xb, 246, 70], [xb, 246.5, 5 + (i % 2) * 1.5], [xa, 246.5, 5 + (i % 2) * 1.5]], d);
  }
  const bajo = [[133, 246, 30], [772, 246, 30], [772, 246, 5], [133, 246, 5]];
  cara(c, bajo, degrade(c, bajo, 'rgba(20,0,10,0)', 'rgba(20,0,10,.45)'));
  cara(c, [[447, 246, 70], [459, 246, 70], [459, 246, 5], [447, 246, 5]], '#14081a');
  piso(c, 128, 236, 777, 248, 82, '#4a0a1e');
  const swag = [];
  for (let x = 128; x <= 777; x += 4) swag.push([x, 248, 70 + 4.5 * Math.abs(Math.sin((x - 128) / 649 * Math.PI * 7))]);
  cara(c, [[128, 248, 82], [777, 248, 82], ...swag.slice().reverse()], '#7d1030');
  linea(c, swag, 1.6, '#f0c060');
  for (let i = 0; i < swag.length; i += 2) linea(c, [swag[i], [swag[i][0], 248, swag[i][2] - 3]], .9, '#f0c060');
  linea(c, [[128, 248, 82], [777, 248, 82]], 1.6, '#f0c060');
  for (const x of [134, 766]) { const [a, b] = P(x, 247, 32), k = esc(x, 247, 32); c.beginPath(); c.ellipse(a, b, 4 * k, 2.2 * k, 0, 0, TAU); c.fillStyle = '#f0c060'; c.fill(); }
  caja(c, 140, 238, 765, 244, 96, 101, '#3a3a46');
  for (const x of TRUSS) caja(c, x - 5, 237, x + 5, 245, 87, 96, '#22222c', false);
  // Mesa de audio: los cables por detrás (hasta la pared), los parlantes y la consola
  for (const [p0, p1, p2] of [[[842, 262, 5.8], [884, 236, 5.8], [906, 250, 5.8]], [[842, 286, 5.8], [870, 318, 5.8], [906, 300, 5.8]], [[836, 254, 5.8], [870, 250, 5.8], [880, 226, 5.8]], [[790, 254, 5.8], [800, 236, 5.8], [770, 234, 5.8]]]) linea(c, bezier(p0, p1, p2), 2.4, '#0b0b10');
  sombra(c, 776, 232, 842, 300, 60);
  for (const x of [776, 824]) {
    caja(c, x, 232, x + 18, 250, 5, 84, '#2e2e38');
    for (const [z, r] of [[30, 6], [56, 4], [72, 2.6]]) { const [a, b] = P(x + 9, 250.2, z), k = esc(x + 9, 250, z); c.beginPath(); c.ellipse(a, b, r * k, r * k * .62, 0, 0, TAU); c.fillStyle = '#0c0c10'; c.fill(); c.strokeStyle = '#5a5a66'; c.lineWidth = .8 * k; c.stroke(); }
  }
  caja(c, 776, 254, 842, 300, 5, 30, '#3c3c4c');
  piso(c, 781, 258, 837, 296, 30.4, '#121218');
  for (let i = 0; i < 9; i++) linea(c, [[786 + i * 6, 274, 30.6], [786 + i * 6, 292, 30.6]], 1, 'rgba(220,220,235,.55)');
  // Sector patinadores: tribuna a la izquierda que sube hacia la pared, con los baños en el medio
  tribunaIzq(c, 8, 5, i => [[262, 596]]);
  sombra(c, 98, 600, 169, 810, 64);
  caja(c, 98, 600, 169, 810, 5, 64, '#3fc1c9');
  for (const y of [632, 724]) {
    const pu = [[169.1, y, 42], [169.1, y + 40, 42], [169.1, y + 40, 5], [169.1, y, 5]];
    cara(c, pu, degrade(c, pu, '#1f6f76', '#124a50'));
    const [a, b] = P(169, y + 20, 52), k = esc(169, y + 20, 52);
    c.fillStyle = '#fff'; c.beginPath(); c.arc(a, b - 4 * k, 2.6 * k, 0, TAU); c.fill(); c.fillRect(a - 2.2 * k, b - 1 * k, 4.4 * k, 7 * k);
  }
  tribunaIzq(c, 8, 5, i => [[814, 960]]);
  tribunaIzq(c, 4, 0, i => [[262, 960]]);
  // Tribuna del público a la derecha (sube hacia Quintino Bocayuva)
  const D = TRIB.der, wD = (D.x1 - D.x0) / D.filas;
  for (let i = D.filas - 1; i >= 0; i--) {
    const x0 = D.x0 + i * wD, x1 = x0 + wD, z = D.z(i), xc = (x0 + x1) / 2;
    caja(c, x0, D.y0, x1, D.y1, 5, z, '#8b7fb0');
    for (let y = D.y0 + PASO_BUTACA / 2; y < D.y1 - 4; y += PASO_BUTACA) butaca(c, xc - 1, y, z, i % 2 ? '#4f8ff2' : '#6aa8ff', 'x+');
  }
  // Tribuna del público abajo de la pista (sube hacia Constitución)
  const B = TRIB.abajo, dA = (B.y1 - B.y0) / B.filas;
  for (let j = 0; j < B.filas; j++) {
    const y0 = B.y0 + j * dA, y1 = y0 + dA, z = B.z(j), yc = (y0 + y1) / 2;
    caja(c, B.x0, y0, B.x1, y1, 5, z, '#8b7fb0');
    for (let x = B.x0 + PASO_BUTACA / 2; x < B.x1 - 4; x += PASO_BUTACA) butaca(c, x, yc - 1, z, j % 2 ? '#4f8ff2' : '#6aa8ff', 'y+');
  }
  // Vallas de la pista (acrílico con baranda lila)
  for (const [q, base] of [[[259, 262, 262, 960], 'x'], [[787, 318, 790, 960], 'x'], [[262, 960, 787, 963], 'y']]) {
    const [x0, y0, x1, y1] = q;
    const fr = base === 'y' ? [[x0, y1, 16], [x1, y1, 16], [x1, y1, 5], [x0, y1, 5]] : [[x0 < 500 ? x1 : x0, y0, 16], [x0 < 500 ? x1 : x0, y1, 16], [x0 < 500 ? x1 : x0, y1, 5], [x0 < 500 ? x1 : x0, y0, 5]];
    cara(c, fr, 'rgba(235,225,255,.28)');
    linea(c, base === 'y' ? [[x0, y1, 16], [x1, y1, 16]] : [[x0 < 500 ? x1 : x0, y0, 16], [x0 < 500 ? x1 : x0, y1, 16]], 2.2, '#d9bff7');
  }
  // Entrada: el arco de la puerta sobre 33 Orientales, el control de entradas y unas macetas
  caja(c, 78, 1104, 98, 1118, 5, 68, '#e6dcfa'); caja(c, 78, 1222, 98, 1236, 5, 68, '#e6dcfa');
  linea(c, Array.from({ length: 21 }, (_, i) => { const a = Math.PI * i / 20; return [88, 1170 - 59 * Math.cos(a), 68 + 26 * Math.sin(a)]; }), 4.5, '#ffc53d');
  sombra(c, 196, 1112, 250, 1130, 22); caja(c, 196, 1112, 250, 1130, 5, 24, '#f1eafc');
  for (const [x, y] of [[112, 1100], [112, 1240], [320, 1104]]) {
    caja(c, x - 7, y - 7, x + 7, y + 7, 5, 16, '#b06a3a');
    const [a, b] = P(x, y, 25), r = 11 * esc(x, y, 25), d = c.createRadialGradient(a - r * .3, b - r * .3, r * .1, a, b, r);
    d.addColorStop(0, '#6be59a'); d.addColorStop(1, '#1d6b40'); c.beginPath(); c.arc(a, b, r, 0, TAU); c.fillStyle = d; c.fill();
  }
  // Buffet y parrilla: mostrador con pizarra y toldo a rayas, mesas con sombrilla y la parrilla con su campana
  sombra(c, 372, 1100, 612, 1122, 30);
  caja(c, 372, 1100, 612, 1122, 5, 30, '#ffc53d');
  cara(c, [[420, 1122.2, 26], [470, 1122.2, 26], [470, 1122.2, 12], [420, 1122.2, 12]], '#1f2a24');
  for (let i = 0; i < 3; i++) linea(c, [[426, 1122.4, 22 - i * 4], [458 - i * 6, 1122.4, 22 - i * 4]], .8, 'rgba(255,255,255,.7)');
  for (const x of [374, 610]) linea(c, [[x, 1126, 5], [x, 1126, 52]], 1.6, '#e6e0f5');
  const tiras = 12, tw = 248 / tiras;
  for (let i = 0; i < tiras; i++) { const q = [[368 + i * tw, 1096, 62], [368 + (i + 1) * tw, 1096, 62], [368 + (i + 1) * tw, 1128, 50], [368 + i * tw, 1128, 50]]; cara(c, q, degrade(c, q, i % 2 ? '#ffffff' : '#ffc53d', i % 2 ? '#f0e2c0' : '#e8a010')); }
  for (let x = 368; x < 616; x += tw / 2) { const [a, b] = P(x + tw / 4, 1128, 50), k = esc(x, 1128, 50); c.beginPath(); c.arc(a, b, tw / 4 * k, 0, Math.PI); c.fillStyle = Math.round((x - 368) / (tw / 2)) % 2 ? '#ffffff' : '#ffb020'; c.fill(); }
  mesaRedonda(c, 398, 1168, true); mesaRedonda(c, 478, 1206, true); mesaRedonda(c, 398, 1226, false);
  sombra(c, 560, 1180, 628, 1224, 40);
  caja(c, 560, 1180, 628, 1224, 5, 26, '#3b3b46');
  const [ga, gb] = P(594, 1202, 26.5), brasa = c.createRadialGradient(ga, gb, 0, ga, gb, 34 * esc(594, 1202, 26));
  brasa.addColorStop(0, '#ffe08a'); brasa.addColorStop(.45, '#ff7a2e'); brasa.addColorStop(1, '#5a1a10');
  piso(c, 564, 1184, 624, 1220, 26.5, brasa);
  for (let x = 568; x < 622; x += 6) linea(c, [[x, 1184, 27], [x, 1220, 27]], .9, 'rgba(30,30,30,.7)');
  for (const x of [562, 626]) linea(c, [[x, 1182, 26], [x, 1182, 62]], 1.4, '#55555f');
  cara(c, [[566, 1186, 62], [622, 1186, 62], [628, 1196, 54], [560, 1196, 54]], '#5a5a66');
  caja(c, 588, 1184, 600, 1192, 62, 82, '#4a4a55', false);
  // Estacionamiento: tres autos y el portón sobre Quintino Bocayuva
  auto(c, 687, 1106, '#ff4a3d'); auto(c, 737, 1106, '#eeeaf6'); auto(c, 837, 1106, '#5b9cff');
  caja(c, 900, 1136, 916, 1142, 5, 48, '#e6dcfa'); caja(c, 900, 1236, 916, 1242, 5, 48, '#e6dcfa');
  // La pared de adelante (Constitución), sus árboles y faroles, lo más cerca de todo
  caja(c, 84, 1250, 916, 1260, 5, 30, pared);
  for (const x of [160, 310, 460, 610, 760, 880]) arbol(c, x, 1282);
  for (const x of [235, 535, 835]) farol(c, x, 1290, -1);
  // Un velo suave en los bordes, para que la mirada vaya al centro
  const vel = c.createRadialGradient(SW / 2, SH * .5, SH * .42, SW / 2, SH * .5, SH * .9);
  vel.addColorStop(0, 'rgba(18,11,36,0)'); vel.addColorStop(1, 'rgba(18,11,36,.4)'); c.fillStyle = vel; c.fillRect(0, 0, SW, SH);
}
const TRUSS = [200, 300, 400, 505, 605, 705];

// ───── La gente: figuritas dibujadas una vez (con detalle) y estampadas en cada cuadro ─────
let semilla = 7;
const azar = () => (semilla = semilla * 16807 % 2147483647) / 2147483647;
const CAMISAS = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#ffffff', '#cfa8f2', '#ff8fc7', '#2a2342', '#f2a65a', '#9be7ff', '#e6e0f5', '#7b4cb0', '#1f6fd1', '#e0457b'];
const PIELES = ['#f6d2b5', '#e2b08a', '#b9825d', '#8a5a3c'], PELOS = ['#2b1a12', '#5a3a22', '#c99a5b', '#16161c', '#8a3a1e', '#bdb6c8'];
const TRAJES = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#cfa8f2'];
const PASO_GENTE = TACTIL ? 1.25 : 1;   // en el celu, un poco menos de gente
const gente = [];
{
  const T = TRIB.izq, wI = (T.x1 - T.x0) / T.filas;
  for (let i = 0; i < T.filas; i++) {
    const x = T.x1 - (i + .5) * wI + 1, z = T.z(i) + 3.2;
    for (let y = T.y0 + PASO_BUTACA / 2; y < T.y1 - 4; y += PASO_BUTACA) if (!huecoBanos(i, y) && azar() < .62 / PASO_GENTE) gente.push({ x, y, z, tipo: 1, u: 0 });
  }
  const D = TRIB.der, wD = (D.x1 - D.x0) / D.filas;
  for (let i = 0; i < D.filas; i++) {
    const x = D.x0 + (i + .5) * wD - 1, z = D.z(i) + 3.2;
    for (let y = D.y0 + PASO_BUTACA / 2; y < D.y1 - 4; y += PASO_BUTACA) if (azar() < .82 / PASO_GENTE) gente.push({ x, y, z, tipo: 0, u: (y - D.y0) / (D.y1 - D.y0) * .5 });
  }
  const B = TRIB.abajo, dA = (B.y1 - B.y0) / B.filas;
  for (let j = 0; j < B.filas; j++) {
    const y = B.y0 + (j + .5) * dA - 1, z = B.z(j) + 3.2;
    for (let x = B.x0 + PASO_BUTACA / 2; x < B.x1 - 4; x += PASO_BUTACA) if (azar() < .82 / PASO_GENTE) gente.push({ x, y, z, tipo: 0, espaldas: true, u: .5 + (B.x1 - x) / (B.x1 - B.x0) * .5 });
  }
}
for (const p of gente) {
  Object.assign(p, { camisa: azar() * (p.tipo ? TRAJES.length : CAMISAS.length) | 0, piel: azar() * 4 | 0, pelo: azar() * PELOS.length | 0,
    peinado: p.tipo ? 3 : azar() * 5 | 0, fase: azar() * TAU, festeja: .8 + azar() * .5,
    celu: !p.tipo && azar() < .07, palito: azar() < (p.tipo ? .12 : .06) ? TRAJES[azar() * 5 | 0] : null });
  p.sy = P(p.x, p.y, p.z)[1];
}
gente.sort((a, b) => a.sy - b.sy);

const figuritas = new Map();
let PX = 1, AGRANDA = 1;   // px de canvas por px de escena; en el celu las figuras crecen un poco
const FIG_W = 22, FIG_H = 34, FIG_BASE = 30;   // en unidades del mundo; la base (el asiento) a 30 desde arriba
function redondeado(x, a, b, w, h, r) { x.beginPath(); x.roundRect ? x.roundRect(a, b, w, h, r) : x.rect(a, b, w, h); x.fill(); }
function figurita(p, pose) {   // pose: 0 sentado, 1 brazos arriba, 2 con el celu en alto
  const clave = `${p.tipo}|${p.camisa}|${p.piel}|${p.pelo}|${p.peinado}|${p.espaldas ? 1 : 0}|${pose}`;
  let f = figuritas.get(clave);
  if (f) return f;
  const k = ESC_MEDIA * PX * AGRANDA * 2;   // dibujada al doble y achicada al estampar: bordes más suaves
  f = document.createElement('canvas'); f.width = Math.ceil(FIG_W * k); f.height = Math.ceil(FIG_H * k);
  const x = f.getContext('2d'); x.scale(k, k); x.translate(FIG_W / 2, FIG_BASE);
  const ropa = p.tipo ? TRAJES[p.camisa] : CAMISAS[p.camisa], piel = PIELES[p.piel], pelo = p.tipo ? (p.pelo % 2 ? '#3a2418' : '#6b4226') : PELOS[p.pelo];
  const clara = mezcla(ropa, .22), oscura = mezcla(ropa, -.3);
  x.lineCap = 'round'; x.lineJoin = 'round';
  // Sombra en el asiento
  x.fillStyle = 'rgba(15,8,35,.3)'; x.beginPath(); x.ellipse(0, 1, 8, 2.4, 0, 0, TAU); x.fill();
  // Pelo largo (por detrás de la cabeza)
  if (!p.espaldas && p.peinado === 1) { x.fillStyle = mezcla(pelo, -.1); redondeado(x, -5.6, -24.5, 11.2, 12.5, 4); }
  if (!p.espaldas && p.peinado === 2) { x.fillStyle = pelo; x.beginPath(); x.ellipse(5.4, -17.5, 2, 4.5, -.3, 0, TAU); x.fill(); }
  // Brazos abajo (las mangas, a los costados del cuerpo)
  if (pose !== 1) { x.fillStyle = oscura; redondeado(x, -8.6, -13.5, 3.4, 10.5, 1.7); if (pose === 0) redondeado(x, 5.2, -13.5, 3.4, 10.5, 1.7); }
  // El cuerpo: hombros redondeados, con luz arriba
  const tg = x.createLinearGradient(0, -15.5, 0, 0); tg.addColorStop(0, clara); tg.addColorStop(1, oscura);
  x.fillStyle = tg; x.beginPath(); x.moveTo(-6.8, -10.5); x.quadraticCurveTo(-6.6, -15.4, -2.4, -15.6); x.lineTo(2.4, -15.6); x.quadraticCurveTo(6.6, -15.4, 6.8, -10.5); x.lineTo(5.8, 0); x.lineTo(-5.8, 0); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(20,10,40,.35)'; x.lineWidth = .45; x.stroke();
  if (p.tipo) {   // patinadora: tutú y brillitos en el traje
    x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.ellipse(0, -3.2, 8.6, 2.8, 0, 0, TAU); x.fill();
    x.fillStyle = clara; x.beginPath(); x.ellipse(0, -3.6, 7.8, 2.2, 0, 0, TAU); x.fill();
    x.fillStyle = '#ffffff'; for (const [a, b] of [[-2.5, -11], [2, -8.5], [-.5, -13.5], [3.2, -12]]) { x.beginPath(); x.arc(a, b, .55, 0, TAU); x.fill(); }
  } else if (!p.espaldas) {   // un detalle de la ropa: cuello o estampa
    x.fillStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.ellipse(0, -14.6, 2.6, 1, 0, 0, TAU); x.fill();
  }
  // Manos
  x.fillStyle = piel;
  if (pose === 0 && !p.espaldas) { x.beginPath(); x.arc(-4.4, -3, 1.5, 0, TAU); x.arc(4.4, -3, 1.5, 0, TAU); x.fill(); }
  if (pose === 1) {   // brazos arriba
    for (const s of [-1, 1]) { x.strokeStyle = oscura; x.lineWidth = 3; x.beginPath(); x.moveTo(5.2 * s, -13.5); x.lineTo(7.6 * s, -19.5); x.stroke(); x.strokeStyle = piel; x.lineWidth = 2.3; x.beginPath(); x.moveTo(7.6 * s, -19.5); x.lineTo(9 * s, -25.5); x.stroke(); x.beginPath(); x.arc(9.2 * s, -26.4, 1.5, 0, TAU); x.fill(); }
  }
  if (pose === 2) {   // el celu en alto
    x.strokeStyle = oscura; x.lineWidth = 3; x.beginPath(); x.moveTo(5.4, -13); x.lineTo(7.4, -18.5); x.stroke(); x.strokeStyle = piel; x.lineWidth = 2.3; x.beginPath(); x.moveTo(7.4, -18.5); x.lineTo(7.8, -23); x.stroke();
    x.fillStyle = '#16161c'; redondeado(x, 6.2, -28, 3.4, 5.4, .7); x.fillStyle = '#9ec2ff'; redondeado(x, 6.7, -27.4, 2.4, 4.2, .4);
  }
  // Cuello y cabeza (con luz arriba a la izquierda)
  x.fillStyle = mezcla(piel, -.15); x.fillRect(-1.5, -17.4, 3, 2.6);
  const hg = x.createRadialGradient(-1.4, -22, .4, 0, -20.4, 5.4); hg.addColorStop(0, mezcla(piel, .18)); hg.addColorStop(1, mezcla(piel, -.14));
  x.fillStyle = hg; x.beginPath(); x.arc(0, -20.6, 4.6, 0, TAU); x.fill();
  // El pelo
  x.fillStyle = pelo;
  if (p.espaldas) {   // de espaldas: se ve el pelo entero
    x.beginPath(); x.arc(0, -20.8, 4.85, 0, TAU); x.fill();
    if (p.peinado === 1) redondeado(x, -4.9, -21, 9.8, 8.5, 3.4);
    if (p.peinado === 2) { x.beginPath(); x.ellipse(0, -14.8, 1.8, 3.6, 0, 0, TAU); x.fill(); }
    if (p.peinado === 3) { x.beginPath(); x.arc(0, -25.6, 2.6, 0, TAU); x.fill(); }
    if (p.peinado === 4) { x.fillStyle = CAMISAS[(p.camisa + 5) % CAMISAS.length]; x.beginPath(); x.arc(0, -21.6, 4.9, Math.PI, 0); x.fill(); }
    x.fillStyle = 'rgba(255,255,255,.14)'; x.beginPath(); x.arc(-1.4, -22.6, 2.2, 0, TAU); x.fill();
  } else if (p.peinado === 4) {   // gorra
    x.fillStyle = CAMISAS[(p.camisa + 5) % CAMISAS.length]; x.beginPath(); x.arc(0, -21.4, 4.9, Math.PI, 0); x.fill(); x.beginPath(); x.ellipse(0, -21.2, 5.8, 1.4, 0, 0, TAU); x.fill();
  } else {
    x.beginPath(); x.arc(0, -21.2, 4.85, Math.PI * 1.02, Math.PI * 1.98); x.quadraticCurveTo(2.5, -22.6, -.5, -21.4); x.quadraticCurveTo(-3, -22, -4.8, -20.4); x.fill();
    if (p.peinado === 3) { x.beginPath(); x.arc(0, -26.2, 2.7, 0, TAU); x.fill(); }
    x.fillStyle = 'rgba(255,255,255,.16)'; x.beginPath(); x.ellipse(-1.6, -24.2, 2, .9, -.3, 0, TAU); x.fill();
  }
  if (p.tipo) {   // el moño de la patinadora, del color del traje
    x.fillStyle = ropa; x.beginPath(); x.moveTo(0, -25); x.lineTo(-2.8, -26.6); x.lineTo(-2.8, -23.6); x.closePath(); x.moveTo(0, -25); x.lineTo(2.8, -26.6); x.lineTo(2.8, -23.6); x.closePath(); x.fill();
  }
  figuritas.set(clave, f);
  return f;
}

// Brillitos ya dibujados (se estampan: mucho más liviano que un degradé por punto)
function brillo(color) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'), d = x.createRadialGradient(32, 32, 0, 32, 32, 32), [r, gg, b] = rgb(color);
  d.addColorStop(0, `rgba(${r},${gg},${b},1)`); d.addColorStop(.22, `rgba(${r},${gg},${b},.6)`); d.addColorStop(.55, `rgba(${r},${gg},${b},.14)`); d.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  x.fillStyle = d; x.fillRect(0, 0, 64, 64); return cv;
}
const BRILLOS = Object.fromEntries(['#ffffff', '#ffe2a0', '#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#cfa8f2', '#ff8fc7'].map(c => [c, brillo(c)]));
const estampar = (c, color, a, b, s) => c.drawImage(BRILLOS[color] || BRILLOS['#ffffff'], a - s / 2, b - s / 2, s, s);

// ───── Patinadoras en la pista: de costado, con tutú y patines; se deslizan, hacen el arabesque o giran ─────
const PATINAN = [
  { col: '#ff4a3d', camino: t => [CENTRO[0] + 210 * Math.cos(t * .4), CENTRO[1] + 300 * Math.sin(t * .4)] },
  { col: '#5b9cff', camino: t => [CENTRO[0] + 210 * Math.cos(t * .4 + Math.PI), CENTRO[1] + 300 * Math.sin(t * .4 + Math.PI)] },
  { col: '#ffc53d', camino: t => [CENTRO[0] + 175 * Math.sin(t * .46), CENTRO[1] + 245 * Math.sin(t * .46) * Math.cos(t * .46)] },
  { col: '#4cd98a', camino: t => [CENTRO[0] - 175 * Math.sin(t * .46 + 2), CENTRO[1] + 245 * Math.sin(t * .46 + 2) * Math.cos(t * .46 + 2)] },
  { col: '#cfa8f2', camino: t => [CENTRO[0] + 118 * Math.cos(-t * .62), CENTRO[1] + 165 * Math.sin(-t * .62)] },
  { col: '#ffffff', camino: t => [CENTRO[0] + 8 * Math.cos(t * 3), 432 + 6 * Math.sin(t * 3)], gira: true },
];
const PIEL_P = '#ffd9c2', MEDIAS = '#f3c4a6';
// La figura, en unidades: los patines en 0 y la cabeza en -62; mira a la derecha (se da vuelta con la escala)
function figuraPatinadora(c, col, t, fase, gira) {
  const arab = gira ? 0 : Math.max(0, Math.sin(t * .9 + fase)) ** 1.5, brazosArriba = gira ? 1 : 0;
  c.lineCap = 'round'; c.lineJoin = 'round';
  const piePat = (x, y, ang) => {   // bota blanca y cuatro rueditas
    c.save(); c.translate(x, y); c.rotate(ang);
    c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(-3, -7); c.lineTo(1, -7); c.lineTo(1.6, -3.2); c.lineTo(6, -2.4); c.lineTo(6, -.8); c.lineTo(-3.4, -.8); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(80,60,110,.5)'; c.lineWidth = .4; c.stroke();
    c.fillStyle = '#7b6a96'; c.fillRect(-3.6, -.9, 10, 1.1);
    c.fillStyle = mezcla(col === '#ffffff' ? '#cfa8f2' : col, -.1); for (const w of [-2.4, 0, 2.6, 5]) { c.beginPath(); c.arc(w, .8, 1.25, 0, TAU); c.fill(); }
    c.restore();
  };
  // Pierna de apoyo y pierna libre (en el arabesque, atrás y arriba)
  const cadera = [0, -31];
  const libre = [-4 - arab * 19, -7 - arab * 20];
  const rodLibre = [-2.2 - arab * 9, -19 - arab * 8];
  c.strokeStyle = MEDIAS;
  c.lineWidth = 3.6; c.beginPath(); c.moveTo(cadera[0] - 1, cadera[1]); c.quadraticCurveTo(rodLibre[0], rodLibre[1], libre[0], libre[1]); c.stroke();
  piePat(libre[0] - 1, libre[1] + 6.4, -arab * .9);
  c.lineWidth = 3.8; c.beginPath(); c.moveTo(cadera[0] + 1, cadera[1]); c.quadraticCurveTo(1.8, -18, 1, -7); c.stroke();
  piePat(.4, 0, 0);
  // Tutú: capas con luz y brillitos
  c.save(); c.translate(0, -31); c.rotate(-.08 - arab * .18);
  for (const [ry, a, cc] of [[3.6, 12.5, mezcla(col, -.18)], [3, 11.5, col], [2.2, 10, mezcla(col, .35)]]) { c.fillStyle = cc; c.beginPath(); c.ellipse(0, 0, a, ry, 0, 0, TAU); c.fill(); }
  c.fillStyle = '#fff'; for (const s of [-7, -2, 4, 8]) { c.beginPath(); c.arc(s, -.6, .5, 0, TAU); c.fill(); }
  c.restore();
  // Cuerpo (malla) inclinado hacia adelante en el arabesque
  c.save(); c.translate(0, -32); c.rotate(arab * .42);
  const cg = c.createLinearGradient(-3, -16, 3, 0); cg.addColorStop(0, mezcla(col, .28)); cg.addColorStop(1, mezcla(col, -.22));
  c.fillStyle = cg; c.beginPath(); c.moveTo(-3.6, 0); c.quadraticCurveTo(-4.4, -9, -3.2, -15.5); c.lineTo(3, -15.5); c.quadraticCurveTo(4.2, -9, 3.6, 0); c.closePath(); c.fill();
  c.fillStyle = '#fff'; for (const [a, b] of [[-1, -12], [1.4, -8], [-.6, -4]]) { c.beginPath(); c.arc(a, b, .5, 0, TAU); c.fill(); }
  // Brazos: uno adelante y otro atrás (o los dos arriba cuando gira)
  c.strokeStyle = PIEL_P; c.lineWidth = 2.2;
  const vaiven = Math.sin(t * 1.7 + fase);
  if (brazosArriba) { c.beginPath(); c.moveTo(-1.5, -14.5); c.quadraticCurveTo(-5, -22, -1, -28); c.moveTo(1.5, -14.5); c.quadraticCurveTo(5, -22, 1, -28); c.stroke(); }
  else { c.beginPath(); c.moveTo(1.4, -14.2); c.quadraticCurveTo(7, -16 - vaiven * 2, 12.5, -19 - vaiven * 3); c.moveTo(-1.4, -14.2); c.quadraticCurveTo(-7, -13 + arab * 2, -12, -11 - arab * 6); c.stroke(); }
  // Cabeza con rodete y moño
  c.fillStyle = mezcla(PIEL_P, -.1); c.fillRect(-1.2, -18.4, 2.4, 3.2);
  const hg = c.createRadialGradient(.2, -22.4, .3, .8, -21.4, 4.4); hg.addColorStop(0, mezcla(PIEL_P, .25)); hg.addColorStop(1, mezcla(PIEL_P, -.12));
  c.fillStyle = hg; c.beginPath(); c.arc(.8, -21.6, 3.9, 0, TAU); c.fill();
  c.fillStyle = '#3a2418'; c.beginPath(); c.arc(.4, -22.2, 4, Math.PI * .95, Math.PI * 1.98); c.fill();
  c.beginPath(); c.arc(-2.8, -24.6, 2.3, 0, TAU); c.fill();
  c.fillStyle = col === '#ffffff' ? '#cfa8f2' : col; c.beginPath(); c.arc(-1.6, -23.2, .9, 0, TAU); c.fill();
  c.restore();
}
function dibujarPatinadora(c, s, i, t) {
  const [x, y] = s.camino(t), [x2, y2] = s.camino(t + .04);
  const [a, b] = P(x, y, 5.8), [sa] = P(x2, y2, 5.8), k = esc(x, y) * AGRANDA * 1.35;
  const giro = s.gira ? Math.cos(t * 4.2) : 1, lado = s.gira ? (giro >= 0 ? 1 : -1) : (sa >= a ? 1 : -1), ancho = s.gira ? Math.max(.25, Math.abs(giro)) : 1;
  // Estela de brillitos detrás
  c.save(); c.globalCompositeOperation = 'lighter';
  for (let j = 1; j <= 12; j++) {
    const [px, py] = s.camino(t - j * .07), [pa, pb] = P(px, py, 26 + 5 * Math.sin(j * .8 + t * 4));
    c.globalAlpha = (1 - j / 13) * .7; estampar(c, j % 2 ? (BRILLOS[s.col] ? s.col : '#ffffff') : '#ffe2a0', pa, pb, (1 - j / 13) * 26 * esc(px, py) * AGRANDA);
  }
  c.restore();
  // Sombra y reflejo en el piso brillante
  c.fillStyle = 'rgba(40,20,80,.25)'; c.beginPath(); c.ellipse(a, b, 9 * k, 3 * k, 0, 0, TAU); c.fill();
  c.save(); c.globalAlpha = .17; c.translate(a, b); c.scale(lado * ancho * k, -.5 * k); figuraPatinadora(c, s.col, t, i * 1.7, s.gira); c.restore();
  c.save(); c.translate(a, b); c.scale(lado * ancho * k, k); figuraPatinadora(c, s.col, t, i * 1.7, s.gira); c.restore();
}

// ───── Gente que entra por la puerta de 33 Orientales y va a las tribunas o al buffet ─────
const RECORRIDOS = [
  [[70, 1172], [164, 1172], [164, 990], [214, 970]],
  [[70, 1168], [300, 1168], [420, 1146]],
  [[70, 1176], [164, 1176], [164, 1000], [120, 960], [120, 930]],
  [[430, 1146], [250, 1110], [176, 1060], [176, 990]],
];
const caminantes = Array.from({ length: TACTIL ? 5 : 8 }, (_, i) => ({ r: i % RECORRIDOS.length, d: i * 37, v: 34 + (i * 7) % 14, camisa: (i * 5) % CAMISAS.length, piel: i % 4, pelo: (i * 3) % PELOS.length }));
function enRecorrido(rec, d) {
  for (let i = 1; i < rec.length; i++) {
    const [x0, y0] = rec[i - 1], [x1, y1] = rec[i], l = Math.hypot(x1 - x0, y1 - y0);
    if (d <= l) return [x0 + (x1 - x0) * d / l, y0 + (y1 - y0) * d / l];
    d -= l;
  }
  return null;
}
const LARGOS = RECORRIDOS.map(rec => rec.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - rec[i][0], q[1] - rec[i][1]), 0));
function caminante(c, w, t) {
  const largo = LARGOS[w.r], d = (t * w.v + w.d) % (largo + 60), q = enRecorrido(RECORRIDOS[w.r], d);
  if (!q) return;
  const alfa = Math.min(1, d / 20, (largo - d) / 20); if (alfa <= 0) return;
  const [a, b] = P(q[0], q[1], 5.8), k = esc(q[0], q[1]) * AGRANDA * 1.05, paso = Math.sin(t * 8 + w.d), ropa = CAMISAS[w.camisa];
  c.save(); c.globalAlpha = alfa; c.translate(a, b); c.scale(k, k); c.lineCap = 'round';
  c.fillStyle = 'rgba(15,8,35,.3)'; c.beginPath(); c.ellipse(0, 0, 6, 2, 0, 0, TAU); c.fill();
  c.strokeStyle = '#2b2346'; c.lineWidth = 2.8; c.beginPath(); c.moveTo(-1.3, -13); c.lineTo(-1.3 - 3 * paso, 0); c.moveTo(1.3, -13); c.lineTo(1.3 + 3 * paso, 0); c.stroke();
  const tg = c.createLinearGradient(0, -26, 0, -12); tg.addColorStop(0, mezcla(ropa, .2)); tg.addColorStop(1, mezcla(ropa, -.3));
  c.fillStyle = tg; c.beginPath(); c.moveTo(-5, -13); c.quadraticCurveTo(-5.4, -25, -1.8, -25.4); c.lineTo(1.8, -25.4); c.quadraticCurveTo(5.4, -25, 5, -13); c.closePath(); c.fill();
  c.strokeStyle = mezcla(ropa, -.3); c.lineWidth = 2.4; c.beginPath(); c.moveTo(-4.8, -23); c.lineTo(-5.6 + 2 * paso, -15); c.moveTo(4.8, -23); c.lineTo(5.6 - 2 * paso, -15); c.stroke();
  c.fillStyle = PIELES[w.piel]; c.beginPath(); c.arc(0, -29.6, 4, 0, TAU); c.fill();
  c.fillStyle = PELOS[w.pelo]; c.beginPath(); c.arc(0, -30.2, 4.2, Math.PI * 1.02, Math.PI * 1.98); c.fill();
  c.restore();
}

// Lucecitas: el arco de la entrada, guirnaldas sobre las paredes y el toldo, los tachos de la barra y la consola
const FOCOS = [];
for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; FOCOS.push([88, 1170 - 59 * Math.cos(a), 68 + 26 * Math.sin(a), '#ffe2a0']); }
for (let y = 130; y < 1100; y += 46) { FOCOS.push([89, y, 40 + 4 * Math.sin(y / 46 * Math.PI), '#ffe2a0']); FOCOS.push([911, y, 40 + 4 * Math.sin(y / 46 * Math.PI), '#ffe2a0']); }
for (let x = 132; x < 880; x += 44) FOCOS.push([x, 89, 40 + 4 * Math.sin(x / 44 * Math.PI), '#ffe2a0']);
for (let x = 372; x <= 612; x += 20) FOCOS.push([x, 1128, 49, '#ffffff']);
const LEDS = Array.from({ length: 10 }, (_, i) => [786 + i * 5.4, 266, 30.8, ['#4cd98a', '#4cd98a', '#ffc53d', '#ff4a3d'][i % 4]]);
// Un haz de luz: de la barra a un punto del piso
function haz(c, desde, hasta, color, ancho, alfa) {
  const [sx, sy] = P(...desde), [px, py] = P(...hasta), w = ancho * esc(...hasta);
  const dx = px - sx, dy = py - sy, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, [r, gg, b] = rgb(color);
  const d = c.createLinearGradient(sx, sy, px, py); d.addColorStop(0, `rgba(${r},${gg},${b},${alfa})`); d.addColorStop(1, `rgba(${r},${gg},${b},${alfa * .3})`);
  c.fillStyle = d; c.beginPath(); c.moveTo(sx + nx * 2, sy + ny * 2); c.lineTo(px + nx * w, py + ny * w); c.lineTo(px - nx * w, py - ny * w); c.lineTo(sx - nx * 2, sy - ny * 2); c.fill();
  c.save(); c.translate(px, py); c.scale(1, .62);
  const cc = c.createRadialGradient(0, 0, 0, 0, 0, w * 1.5); cc.addColorStop(0, `rgba(${r},${gg},${b},${Math.min(1, alfa * 1.7)})`); cc.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  c.fillStyle = cc; c.beginPath(); c.arc(0, 0, w * 1.5, 0, TAU); c.fill(); c.restore();
}

// ───── Resaltar un sector: lo demás se oscurece y el sector queda con un borde que corre ─────
function cascara(z) {   // la silueta (envolvente convexa) de la caja del sector
  const [x0, y0, x1, y1, h] = z, pts = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const zz of [0, h]) pts.push(P(x, y, zz));
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const abajo = [], arriba = [];
  for (const p of pts) { while (abajo.length >= 2 && cruz(abajo[abajo.length - 2], abajo[abajo.length - 1], p) <= 0) abajo.pop(); abajo.push(p); }
  for (const p of pts.slice().reverse()) { while (arriba.length >= 2 && cruz(arriba[arriba.length - 2], arriba[arriba.length - 1], p) <= 0) arriba.pop(); arriba.push(p); }
  return abajo.slice(0, -1).concat(arriba.slice(0, -1));
}
ZONAS.forEach(r => { r.cascara = cascara(r.zona); });
let elegida = null, mouse = null, desde = 0;

// ───── Pintar un cuadro ─────
const fondo = document.createElement('canvas');
function pintarCuadro(c, t, conFondo = fondo, conZona = true) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(conFondo, 0, 0);
  c.setTransform(PX, 0, 0, PX, 0, 0);
  // Los tachos de la barra de luces cambian de color; dos cañones siguen a dos patinadoras y dos barren la pista
  c.save(); c.globalCompositeOperation = 'screen';
  const COLORES = ['#ff8fc7', '#cfa8f2', '#ffe2a0', '#9fc0ff'];
  TRUSS.forEach((x, i) => {
    const col = COLORES[(i + Math.floor(t / 2.5)) % 4];
    const destino = i === 1 ? [...PATINAN[0].camino(t), 6] : i === 4 ? [...PATINAN[2].camino(t), 6]
      : i === 2 || i === 3 ? [CENTRO[0] + 190 * Math.sin(t * .45 + i * 1.9), CENTRO[1] + 250 * Math.sin(t * .33 + i * 2.6), 6] : null;
    if (destino) haz(c, [x, 241, 87], destino, col, 46, .28);
    const [a, b] = P(x, 245, 86); estampar(c, col, a, b, 20 * esc(x, 245, 86));
  });
  c.restore();
  // Las patinadoras de la pista, de atrás para adelante
  PATINAN.map((s, i) => [s, i, s.camino(t)[1]]).sort((a, b) => a[2] - b[2]).forEach(([s, i]) => dibujarPatinadora(c, s, i, t));
  // El público y las patinadoras sentadas: la ola (cada 16 s), festejos, palitos de luz y celulares
  const ola = (t % 16) / 4.2;
  for (const p of gente) {
    let sube = 0, pose = p.celu ? 2 : 0;
    if (p.tipo === 0 && ola < 1.25) { const d = (p.u - ola) / .065; sube = Math.exp(-d * d); if (sube > .45) pose = 1; }
    if (p.tipo === 1 && Math.sin(t * p.festeja + p.fase) > .975) { sube = .6; pose = 1; }
    const f = figurita(p, pose), [a, b] = P(p.x, p.y, p.z + sube * 7), s = esc(p.x, p.y, p.z) / ESC_MEDIA;
    const w = FIG_W * ESC_MEDIA * AGRANDA * s, h = FIG_H * ESC_MEDIA * AGRANDA * s, base = FIG_BASE / FIG_H * h;
    const mece = Math.sin(t * 2.1 + p.fase) * .5;
    c.drawImage(f, a - w / 2, b - base + mece, w, h);
    if (p.palito) {
      const ang = Math.sin(t * 3 + p.fase) * .7, k = esc(p.x, p.y, p.z) * AGRANDA, hx = a + 5 * k, hy = b - 14 * k;
      const tx = hx + Math.sin(ang) * 11 * k, ty = hy - Math.cos(ang) * 11 * k;
      c.strokeStyle = p.palito; c.lineWidth = 2.2 * k; c.lineCap = 'round'; c.beginPath(); c.moveTo(hx, hy); c.lineTo(tx, ty); c.stroke();
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = .75; estampar(c, p.palito, tx, ty, 16 * k); c.restore();
    }
    if (p.celu) {
      const luz = Math.max(0, Math.sin(t * .9 + p.fase * 3)) ** 4, k = esc(p.x, p.y, p.z) * AGRANDA;
      if (luz > .03) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = luz; estampar(c, '#ffffff', a + 8 * k, b - 26 * k, 22 * k); c.restore(); }
    }
  }
  // Gente que entra
  for (const w of caminantes) caminante(c, w, t);
  // Humo de la parrilla (sale por la campana)
  for (let i = 0; i < 7; i++) {
    const v = ((t * .25 + i / 7) % 1), [a, b] = P(594 + v * 30 + Math.sin(v * 6 + i) * 6, 1188 - v * 10, 84 + v * 80), r = (6 + v * 24) * esc(594, 1188, 84);
    c.globalAlpha = (1 - v) * .26; c.fillStyle = '#ece8f4'; c.beginPath(); c.arc(a, b, r, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
  // Lucecitas
  c.save(); c.globalCompositeOperation = 'lighter';
  FOCOS.forEach(([x, y, z, col], i) => { const [a, b] = P(x, y, z); c.globalAlpha = .45 + .4 * (.5 + .5 * Math.sin(t * 2.4 + i * 1.7)); estampar(c, col, a, b, 13 * esc(x, y, z)); });
  LEDS.forEach(([x, y, z, col], i) => { const [a, b] = P(x, y, z); c.globalAlpha = Math.sin(t * 6 + i * 2.1) > -.2 ? .95 : .15; estampar(c, col, a, b, 8 * esc(x, y, z)); });
  c.restore();
  // El sector elegido (o el que señala el mouse)
  const r = conZona ? (elegida || mouse) : null;
  if (r) {
    const pts = r.cascara, f = Math.min(1, (t - desde) / .35);
    c.save(); c.beginPath(); c.rect(0, 0, SW, SH); pts.forEach(([a, b], i) => i ? c.lineTo(a, b) : c.moveTo(a, b)); c.closePath();
    c.fillStyle = `rgba(14,8,30,${.6 * f})`; c.fill('evenodd');
    c.beginPath(); pts.forEach(([a, b], i) => i ? c.lineTo(a, b) : c.moveTo(a, b)); c.closePath();
    c.lineJoin = 'round'; c.lineWidth = 10; c.strokeStyle = rgba(r.c, .22 * f); c.stroke();
    c.strokeStyle = r.c; c.lineWidth = 3; c.setLineDash([12, 8]); c.lineDashOffset = -t * 30; c.globalAlpha = f; c.stroke(); c.restore();
  }
}

// ───── Tamaño y nombres de los sectores ─────
function medir() {
  const w = marco.clientWidth; if (!w) return false;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  lienzo.width = Math.round(w * dpr); lienzo.height = Math.round(w * SH / SW * dpr);
  PX = PX_FONDO = lienzo.width / SW; AGRANDA = Math.min(1.5, Math.max(1, 720 / w));
  fondo.width = lienzo.width; fondo.height = lienzo.height;
  const f = fondo.getContext('2d'); f.setTransform(PX, 0, 0, PX, 0, 0); pintarFondo(f);
  figuritas.clear();
  return true;
}
lienzo.style.aspectRatio = `${SW} / ${SH}`;

const ICONO = { no: '🚫', si: '✔', info: '' };
const rotulos = [];
function mostrar(r) {
  for (const b of rotulos) b.setAttribute('aria-pressed', String(b._zona === elegida));
  if (!cartel) return;
  if (!r) { cartel.hidden = true; return; }
  cartel.hidden = false; cartel.dataset.tipo = r.tipo;
  cartel.innerHTML = `<b>${ICONO[r.tipo] ? ICONO[r.tipo] + ' ' : ''}${r.rotulo}</b> ${r.nota}`;
}
function elegir(r) {
  elegida = elegida === r ? null : r; desde = reloj();
  mostrar(elegida);
  if (QUIETO || !andando) dibujar();
}
ZONAS.forEach(r => {
  const [a, b] = P(...r.en), bot = document.createElement('button');
  bot.type = 'button'; bot.className = 'croquis-rotulo'; bot.dataset.tipo = r.tipo; bot._zona = r;
  bot.style.left = `${a / SW * 100}%`; bot.style.top = `${b / SH * 100}%`; bot.style.setProperty('--c', r.c);
  // Los sectores largos y angostos llevan el nombre a lo largo (como las calles): así no tapan la pista
  if (r.giro) { const [p, q] = r.giro.map(([x, y]) => P(x, y, r.en[2])); bot.style.setProperty('--giro', `${Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI}deg`); bot.classList.add('girado'); }
  bot.setAttribute('aria-pressed', 'false'); bot.setAttribute('aria-label', `${r.rotulo}: ${r.nota}`);
  bot.textContent = r.rotulo;
  bot.addEventListener('click', () => elegir(r));
  if (MOUSE) {
    bot.addEventListener('pointerenter', () => { mouse = r; if (!elegida) desde = reloj(); if (!andando) dibujar(); });
    bot.addEventListener('pointerleave', () => { mouse = null; if (!andando) dibujar(); });
  }
  capaRotulos.append(bot); rotulos.push(bot);
});
// Botón para esconder los nombres y ver el dibujo limpio (tocar un sector igual lo nombra en el cartel)
const verNombres = raiz.querySelector('#croquis-ver');
verNombres?.addEventListener('click', () => {
  const ver = verNombres.getAttribute('aria-pressed') !== 'true';
  verNombres.setAttribute('aria-pressed', String(ver)); marco.classList.toggle('sin-nombres', !ver);
  verNombres.textContent = ver ? 'Ocultar nombres' : 'Mostrar nombres';
});
// Tocar el dibujo también elige: el sector más chico que tenga ese punto (o nada, para soltarlo)
lienzo.addEventListener('click', ev => {
  const caja = lienzo.getBoundingClientRect(), x = (ev.clientX - caja.left) / caja.width * SW, y = (ev.clientY - caja.top) / caja.height * SH;
  const adentro = pts => { let s = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) s = !s; } return s; };
  const area = pts => Math.abs(pts.reduce((s, [a, b], i) => { const [c2, d] = pts[(i + 1) % pts.length]; return s + a * d - b * c2; }, 0));
  const r = ZONAS.filter(z => adentro(z.cascara)).sort((a, b) => area(a.cascara) - area(b.cascara))[0];
  if (r) elegir(r); else if (elegida) elegir(elegida);
});

// ───── Andar: solo mientras se ve; en el celu, a 30 cuadros ─────
const reloj = () => performance.now() / 1000;
let andando = false, visible = false, ultimo = 0, listo = false;
const T_QUIETO = 3.4;
function dibujar() { if (listo) pintarCuadro(g, QUIETO ? T_QUIETO : reloj()); }
function cuadro(ahora) {
  if (!andando) return;
  requestAnimationFrame(cuadro);
  if (TACTIL && ahora - ultimo < 30) return;
  ultimo = ahora; dibujar();
}
function arrancar() { if (andando || QUIETO || !visible || document.hidden) return; andando = true; requestAnimationFrame(cuadro); }
function frenar() { andando = false; }
new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? arrancar() : frenar(); }, { rootMargin: '120px' }).observe(marco);
document.addEventListener('visibilitychange', () => { document.hidden ? frenar() : arrancar(); });
let ancho = 0;
new ResizeObserver(() => { if (marco.clientWidth === ancho) return; ancho = marco.clientWidth; listo = medir(); dibujar(); }).observe(marco);
const repintar = () => { if (medir()) { listo = true; dibujar(); } };
logo.addEventListener('load', repintar);
document.fonts?.load('800 20px Poppins').then(repintar, () => {});

// ───── Descargar el croquis como imagen (para mandar por WhatsApp): el dibujo con los nombres y los avisos ─────
const bajar = raiz.querySelector('#croquis-bajar');
bajar?.addEventListener('click', async () => {
  bajar.disabled = true;
  try {
    await document.fonts?.load('800 30px Poppins').catch(() => {});
    const W = 1600, pxAntes = PX, agrAntes = AGRANDA;
    PX = PX_FONDO = W / SW; AGRANDA = 1; figuritas.clear();
    const esc2 = document.createElement('canvas'); esc2.width = W; esc2.height = Math.round(SH * PX);
    const fe = esc2.getContext('2d'); fe.setTransform(PX, 0, 0, PX, 0, 0); pintarFondo(fe);
    const dib = document.createElement('canvas'); dib.width = W; dib.height = esc2.height;
    pintarCuadro(dib.getContext('2d'), T_QUIETO, esc2, false);
    PX = PX_FONDO = pxAntes; AGRANDA = agrAntes; figuritas.clear();
    // Los avisos de la página (los mismos textos)
    const grupos = [...raiz.querySelectorAll('.aviso-club')].map(a => ({ tipo: a.dataset.tipo, titulo: a.querySelector('b').textContent.trim(), items: [...a.querySelectorAll('li')].map(li => li.textContent.trim()) }));
    const x0 = document.createElement('canvas').getContext('2d'); x0.font = '400 27px Poppins, sans-serif';
    const partir = (txt, ancho) => { const pal = txt.split(' '), out = []; let l = ''; for (const p of pal) { const n = l ? l + ' ' + p : p; if (x0.measureText(n).width > ancho && l) { out.push(l); l = p; } else l = n; } if (l) out.push(l); return out; };
    const anchoTexto = W - 120 - 90;
    let altoAvisos = 0; for (const gr of grupos) { gr.lineas = gr.items.map(it => partir(it, anchoTexto)); altoAvisos += 70 + gr.lineas.reduce((s, l) => s + l.length * 38 + 10, 0) + 24; }
    const cab = 190, alto = cab + dib.height + 40 + altoAvisos + 80;
    const im = document.createElement('canvas'); im.width = W; im.height = alto;
    const x = im.getContext('2d');
    x.fillStyle = '#120b24'; x.fillRect(0, 0, W, alto);
    ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff'].forEach((col, i) => { x.fillStyle = col; x.fillRect(i * W / 4, 0, W / 4, 10); });
    x.fillStyle = '#cfa8f2'; x.font = '600 26px Poppins, sans-serif'; if ('letterSpacing' in x) x.letterSpacing = '8px'; x.fillText('CROQUIS DEL CLUB', 60, 76);
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.fillStyle = '#ffffff'; x.font = '800 58px Poppins, sans-serif'; x.fillText('El Quinto Elemento · Show ’26', 60, 146);
    x.fillStyle = '#bcb1d6'; x.font = '400 26px Poppins, sans-serif'; x.textAlign = 'right'; x.fillText('Treinta y Tres Orientales 1182 · Boedo', W - 60, 146); x.textAlign = 'left';
    x.drawImage(dib, 0, cab);
    // Los nombres de los sectores, encima del dibujo (como en la página)
    x.font = '800 23px Poppins, sans-serif'; x.textBaseline = 'middle';
    for (const r of ZONAS) {
      const [a, b] = P(...r.en), cx = a * W / SW, cy = cab + b * W / SW, txt = r.rotulo.toUpperCase();
      if ('letterSpacing' in x) x.letterSpacing = '1.5px';
      x.save(); x.translate(cx, cy); if (r.giro) { const [p, q] = r.giro.map(([gx, gy]) => P(gx, gy, r.en[2])); x.rotate(Math.atan2(q[1] - p[1], q[0] - p[0])); } x.translate(-cx, -cy);
      const tw = x.measureText(txt).width + 30, th = 40;
      x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.roundRect(cx - tw / 2 + 2, cy - th / 2 + 4, tw, th, 20); x.fill();
      x.fillStyle = r.tipo === 'no' ? '#ff4a3d' : '#ffffff'; x.beginPath(); x.roundRect(cx - tw / 2, cy - th / 2, tw, th, 20); x.fill();
      x.lineWidth = 3; x.strokeStyle = r.tipo === 'no' ? '#ffffff' : r.c; x.stroke();
      x.fillStyle = r.tipo === 'no' ? '#ffffff' : '#1a0f33'; x.textAlign = 'center'; x.fillText(txt, cx, cy + 1);
      x.restore();
    }
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    // Los avisos
    let y = cab + dib.height + 40;
    const COLA = { no: ['rgba(255,74,61,.14)', 'rgba(255,74,61,.75)', '#ffb3ab'], si: ['rgba(76,217,138,.12)', 'rgba(76,217,138,.7)', '#9ff0c2'], info: ['rgba(207,168,242,.12)', 'rgba(207,168,242,.6)', '#e3ccfa'] };
    for (const gr of grupos) {
      const [fondoC, borde, titulo] = COLA[gr.tipo] || COLA.info, h = 70 + gr.lineas.reduce((s, l) => s + l.length * 38 + 10, 0);
      x.fillStyle = fondoC; x.strokeStyle = borde; x.lineWidth = 3; x.beginPath(); x.roundRect(60, y, W - 120, h, 24); x.fill(); x.stroke();
      x.fillStyle = titulo; x.font = '800 30px Poppins, sans-serif'; x.fillText(gr.titulo, 90, y + 50);
      let yy = y + 96; x.font = '400 27px Poppins, sans-serif';
      for (const l of gr.lineas) { x.fillStyle = titulo; x.font = '800 30px Poppins, sans-serif'; x.fillText('*', 92, yy + 4); x.font = '400 27px Poppins, sans-serif'; x.fillStyle = '#f7f2fc'; l.forEach((ln, i) => x.fillText(ln, 120, yy + i * 38)); yy += l.length * 38 + 10; }
      y += h + 24;
    }
    x.fillStyle = '#bcb1d6'; x.font = '400 24px Poppins, sans-serif'; x.fillText('Domingo 13 de diciembre · Puertas 16 h · Show 17 h', 60, alto - 36);
    const blob = await new Promise(ok => im.toBlob(ok, 'image/jpeg', .9));   // JPG: pesa la cuarta parte que el PNG
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'croquis-el-quinto-elemento.jpg'; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } finally { bajar.disabled = false; }
});
})();
