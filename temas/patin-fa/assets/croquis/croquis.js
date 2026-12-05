// Croquis del club (El Quinto Elemento; Flor, 04/12/2026). Su dibujo a mano (C:\patin-fa\gala-2026\croquis-flor) redibujado
// en 3D en un canvas: el club de 33 Orientales y Constitución visto desde Constitución, con la pista (y el logo de la
// escuela), el telón, las tribunas, los vestidores, los baños, la entrada, el buffet y el estacionamiento. Encima, en
// movimiento: el público (con la ola y los flashes), las patinadoras en su sector, patinadoras en la pista con sus
// cintas, las luces, gente que entra y el humo de la parrilla. Los números 1–14 (botones) y la lista resaltan cada lugar.
// Unidades del mundo: las del plano limpio de 1000 × 1340 (x a la derecha; y=0 es Cochabamba, y crece hacia
// Constitución; z para arriba). Corre solo mientras se ve; con "reducir movimiento", queda quieto.
(() => {
'use strict';
const raiz = document.getElementById('croquis');
if (!raiz) return;
const marco = raiz.querySelector('.croquis-marco'), lienzo = raiz.querySelector('#croquis-lienzo'), g = lienzo.getContext('2d');
const capaNumeros = raiz.querySelector('#croquis-numeros'), listaRef = raiz.querySelector('#croquis-refs');
const QUIETO = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TACTIL = matchMedia('(pointer: coarse)').matches;
const TAU = Math.PI * 2;

// ───── Las referencias de Flor. zona: [x0, y0, x1, y1, alto] (lo que se resalta); en: dónde va el número ─────
const COL = { calle: '#e6e0f5', pat: '#cfa8f2', regla: '#ff4a3d', agua: '#5b9cff', tierra: '#4cd98a', aire: '#ffc53d', gris: '#c9c3da' };
const REF = [
  { n: 1, nombre: 'Calle 33 Orientales', c: COL.calle, zona: [-130, -120, 40, 1470, 2], en: [-62, 1020, 2] },
  { n: 2, nombre: 'Calle Constitución', c: COL.calle, zona: [-130, 1300, 1130, 1470, 2], en: [200, 1392, 2] },
  { n: 3, nombre: 'Calle Quintino Bocayuva', c: COL.calle, zona: [960, -120, 1130, 1470, 2], en: [1062, 1020, 2] },
  { n: 4, nombre: 'Calle Cochabamba', c: COL.calle, zona: [-130, -120, 1130, 40, 2], en: [215, -48, 2] },
  { n: 5, nombre: 'Sector patinadores', nota: 'Para ver el espectáculo', c: COL.pat, zona: [96, 262, 258, 960, 62], en: [200, 450, 50] },
  { n: 6, nombre: 'Mesas de las patinadoras', nota: 'Para arreglarse y apoyar sus cosas', c: COL.pat, zona: [94, 142, 906, 214, 30], en: [300, 170, 34] },
  { n: 7, nombre: 'Telón', nota: 'Nadie puede patinar detrás del telón', c: COL.regla, zona: [122, 230, 783, 250, 78], en: [452, 240, 80], regla: true },
  { n: 8, nombre: 'Mesa de audio', nota: 'Nadie pasa por detrás, por los cables', c: COL.regla, zona: [772, 228, 906, 316, 86], en: [880, 272, 50], regla: true },
  { n: 9, nombre: 'Pista', nota: 'No se puede cruzar', c: COL.regla, zona: [262, 248, 787, 960, 8], en: [330, 905, 6], regla: true },
  { n: 10, nombre: 'Baños', c: COL.agua, zona: [98, 600, 169, 810, 64], en: [133, 705, 70] },
  { n: 11, nombre: 'Entrada al club', nota: 'Puertas 16 h', c: COL.tierra, zona: [70, 1092, 344, 1250, 76], en: [230, 1170, 22] },
  { n: 12, nombre: 'Buffet y parrilla', c: COL.aire, zona: [344, 1092, 644, 1250, 64], en: [440, 1110, 70] },
  { n: 13, nombre: 'Estacionamiento', c: COL.gris, zona: [644, 1092, 940, 1250, 34], en: [790, 1214, 34] },
  { n: 14, nombre: 'Vestidores de las patinadoras', c: COL.pat, zona: [94, 94, 906, 140, 60], en: [700, 117, 62] },
];

// ───── Cámara: desde arriba de Constitución, mirando hacia Cochabamba ─────
const INCL = 56 * Math.PI / 180, DIST = 2700, OBJ_Y = 640;
const CY = OBJ_Y + DIST * Math.cos(INCL), CZ = DIST * Math.sin(INCL);
const FY = -Math.cos(INCL), FZ = -Math.sin(INCL), UY = -Math.sin(INCL), UZ = Math.cos(INCL);
const crudo = (x, y, z) => { const vy = y - CY, vz = z - CZ, p = vy * FY + vz * FZ; return [(x - 500) / p, -(vy * UY + vz * UZ) / p, p]; };
const SW = 1000;   // ancho de la escena (px de escena); el canvas la escala a su tamaño
let A0 = Infinity, A1 = -Infinity, B0 = Infinity, B1 = -Infinity;
for (const [x, y, z] of [[-110, -100, 0], [1110, -100, 0], [-110, 1450, 0], [1110, 1450, 0], [500, 60, 95]]) {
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
const tonos = (h, luz = .06) => [mezcla(h, luz), mezcla(h, -.3), mezcla(h, -.46)];   // arriba, frente, costado

// ───── Dibujo en 3D ─────
function camino(c, pts) { c.beginPath(); pts.forEach((q, i) => { const [a, b] = P(q[0], q[1], q[2] || 0); i ? c.lineTo(a, b) : c.moveTo(a, b); }); c.closePath(); }
function cara(c, pts, color) { camino(c, pts); c.fillStyle = color; c.fill(); }
function piso(c, x0, y0, x1, y1, z, color) { cara(c, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], color); }
// Una caja: arriba, el frente (mira a Constitución) y el costado que da a la cámara
function caja(c, x0, y0, x1, y1, z0, z1, col) {
  if (x1 <= 500) cara(c, [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], col[2]);
  else if (x0 >= 500) cara(c, [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], col[2]);
  cara(c, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], col[1]);
  cara(c, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], col[0]);
}
function linea(c, pts, ancho, color, guiones) {
  c.beginPath(); pts.forEach((q, i) => { const [a, b] = P(q[0], q[1], q[2] || 0); i ? c.lineTo(a, b) : c.moveTo(a, b); });
  const m = pts[pts.length >> 1]; c.lineWidth = ancho * esc(m[0], m[1], m[2] || 0); c.strokeStyle = color;
  c.setLineDash(guiones ? guiones.map(v => v * esc(m[0], m[1], m[2] || 0)) : []); c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); c.setLineDash([]);
}
// Un círculo en el piso (o un disco a una altura), como polígono
function disco(c, x, y, z, r, color, lados = 28) { cara(c, Array.from({ length: lados }, (_, i) => [x + r * Math.cos(i / lados * TAU), y + r * Math.sin(i / lados * TAU), z]), color); }
// Curva de Bézier en el mundo, en puntos
function bezier(p0, p1, p2, n = 16) { return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1], u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2]]; }); }

// ───── El fondo: todo lo que no se mueve (se pinta una vez por tamaño) ─────
const logo = new Image(); logo.src = 'assets/croquis/logo-pista.webp';
const PISTA = { x0: 262, y0: 248, x1: 787, y1: 960 }, CENTRO = [524.5, 604];

function arbol(c, x, y) {
  linea(c, [[x, y, 0], [x, y, 44]], 5, '#4a3226');
  const k = esc(x, y, 60);
  for (const [dx, dz, r, col] of [[-9, 50, 20, '#1f6b46'], [10, 54, 19, '#26804f'], [0, 66, 22, '#2f9a5c'], [-4, 72, 13, '#4cd98a']]) {
    const [a, b] = P(x + dx, y, dz); c.beginPath(); c.arc(a, b, r * k, 0, TAU); c.fillStyle = col; c.fill();
  }
}
function rotuloCalle(c, texto, a, b) {
  const [ax, ay] = P(...a), [bx, by] = P(...b), k = esc((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0);
  c.save(); c.translate((ax + bx) / 2, (ay + by) / 2); c.rotate(Math.atan2(by - ay, bx - ax)); c.scale(1, .82);
  c.font = `700 ${26 * k}px Poppins, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
  if ('letterSpacing' in c) c.letterSpacing = `${4 * k}px`;
  c.fillStyle = 'rgba(255,255,255,.66)'; c.fillText(texto, 0, 0); c.restore();
}
function rayas(c, a, b) {
  const largo = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / largo, uy = (b[1] - a[1]) / largo;
  for (let d = 0; d < largo; d += 80) linea(c, [[a[0] + ux * d, a[1] + uy * d, .5], [a[0] + ux * (d + 38), a[1] + uy * (d + 38), .5]], 4, 'rgba(255,230,160,.5)');
}
function auto(c, x, y0, color) {
  const y1 = y0 + 60;
  caja(c, x - 17, y0, x + 17, y1, 5, 18, tonos(color));
  caja(c, x - 14, y0 + 12, x + 14, y1 - 20, 18, 30, ['#8fb0ea', '#3b5a99', '#2f4a80']);
  piso(c, x - 14, y0 + 12, x + 14, y1 - 20, 30.2, mezcla(color, .05));
  for (const dx of [-12, 12]) { const [a, b] = P(x + dx, y1, 12); c.beginPath(); c.arc(a, b, 2.4 * esc(x, y1, 12), 0, TAU); c.fillStyle = '#ffe9a8'; c.fill(); }
}
function mesaRedonda(c, x, y, sombrilla) {
  disco(c, x, y, 5.5, 18, 'rgba(0,0,0,.25)');
  for (const [dx, dy] of [[-20, 4], [20, 4], [0, 22]]) caja(c, x + dx - 4, y + dy - 4, x + dx + 4, y + dy + 4, 5, 13, tonos('#efe6ff'));
  linea(c, [[x, y, 5], [x, y, 20]], 3, '#5b4a3a');
  disco(c, x, y, 20, 14, '#f5e6c8');
  if (!sombrilla) return;
  linea(c, [[x, y, 20], [x, y, 54]], 2, '#e6e0f5');
  for (let i = 0; i < 8; i++) {
    const a0 = i / 8 * TAU, a1 = (i + 1) / 8 * TAU;
    cara(c, [[x, y, 60], [x + 28 * Math.cos(a0), y + 28 * Math.sin(a0), 50], [x + 28 * Math.cos(a1), y + 28 * Math.sin(a1), 50]], i % 2 ? '#ff4a3d' : '#fff5e0');
  }
}

function pintarFondo(c) {
  // Asfalto, rayas, sendas peatonales en la esquina de la entrada
  piso(c, -900, -700, 1900, 1900, 0, '#2a2342');
  rayas(c, [-62, -700], [-62, 1900]); rayas(c, [1062, -700], [1062, 1900]); rayas(c, [-900, -48], [1900, -48]); rayas(c, [-900, 1392], [1900, 1392]);
  for (let i = 0; i < 7; i++) { const x = -118 + i * 21; piso(c, x, 1312, x + 11, 1356, .6, 'rgba(255,255,255,.5)'); }
  for (let i = 0; i < 7; i++) { const y = 1308 + i * 21; piso(c, 46, y, 88, y + 11, .6, 'rgba(255,255,255,.5)'); }
  rotuloCalle(c, 'CALLE 33 ORIENTALES', [-62, 940], [-62, 330]);
  rotuloCalle(c, 'CALLE QUINTINO BOCAYUVA', [1062, 260], [1062, 940]);
  rotuloCalle(c, 'CALLE COCHABAMBA', [330, -48], [690, -48]);
  rotuloCalle(c, 'CALLE CONSTITUCIÓN', [330, 1392], [690, 1392]);
  // Veredas y los árboles de Cochabamba (atrás de todo)
  caja(c, 40, 40, 960, 1300, 0, 5, ['#6a618c', '#4a4170', '#3f375f']);
  for (const x of [150, 270, 390, 610, 730, 850]) arbol(c, x, 62);
  // El terreno del club: piso, y los pisos de la pista, la entrada, el buffet y el estacionamiento
  piso(c, 90, 90, 910, 1250, 5.2, '#3b305e');
  c.save(); camino(c, [[90, 90, 5.2], [910, 90, 5.2], [910, 1250, 5.2], [90, 1250, 5.2]]); c.clip();
  for (let x = 90; x < 910; x += 58) linea(c, [[x, 90, 5.3], [x, 1250, 5.3]], 1, 'rgba(255,255,255,.04)');
  for (let y = 90; y < 1250; y += 58) linea(c, [[90, y, 5.3], [910, y, 5.3]], 1, 'rgba(255,255,255,.04)');
  c.restore();
  piso(c, 94, 1092, 344, 1246, 5.4, '#2c6a52');
  piso(c, 344, 1092, 644, 1246, 5.4, '#5c4130');
  for (let x = 344; x < 644; x += 26) linea(c, [[x, 1092, 5.5], [x, 1246, 5.5]], 1, 'rgba(0,0,0,.18)');
  piso(c, 644, 1092, 906, 1246, 5.4, '#2c2840');
  for (const x of [662, 712, 762, 812, 862]) linea(c, [[x, 1102, 5.6], [x, 1172, 5.6]], 2.4, 'rgba(255,255,255,.65)');
  // La alfombra: de la puerta de 33 Orientales a las tribunas
  cara(c, [[94, 1150, 5.6], [182, 1150, 5.6], [182, 972, 5.6], [146, 972, 5.6], [146, 1192, 5.6], [94, 1192, 5.6]], '#a3193f');
  linea(c, [[94, 1150, 5.7], [182, 1150, 5.7], [182, 972, 5.7]], 1.4, '#ffc53d'); linea(c, [[146, 972, 5.7], [146, 1192, 5.7], [94, 1192, 5.7]], 1.4, '#ffc53d');
  // La pista: brillante, con su borde lila, los cuatro elementos en ronda y el logo de la escuela
  const [px0, py0] = P(CENTRO[0], PISTA.y0, 5.6), [, py1] = P(CENTRO[0], PISTA.y1, 5.6);
  const brillo = c.createLinearGradient(px0, py0, px0, py1); brillo.addColorStop(0, '#fbf8ff'); brillo.addColorStop(1, '#d7cdef');
  piso(c, PISTA.x0, PISTA.y0, PISTA.x1, PISTA.y1, 5.6, brillo);
  c.save(); camino(c, [[PISTA.x0, PISTA.y0, 5.6], [PISTA.x1, PISTA.y0, 5.6], [PISTA.x1, PISTA.y1, 5.6], [PISTA.x0, PISTA.y1, 5.6]]); c.clip();
  const [rx, ry] = P(420, 420, 5.6), luz = c.createRadialGradient(rx, ry, 0, rx, ry, 300 * ESC_MEDIA);
  luz.addColorStop(0, 'rgba(255,255,255,.6)'); luz.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = luz; c.fillRect(0, 0, SW, SH);
  for (let i = 0; i < 5; i++) { const x = 300 + i * 120; cara(c, [[x, PISTA.y0, 5.7], [x + 50, PISTA.y0, 5.7], [x - 160, PISTA.y1, 5.7], [x - 210, PISTA.y1, 5.7]], 'rgba(255,255,255,.12)'); }
  c.restore();
  linea(c, [[PISTA.x0, PISTA.y0, 6], [PISTA.x1, PISTA.y0, 6], [PISTA.x1, PISTA.y1, 6], [PISTA.x0, PISTA.y1, 6], [PISTA.x0, PISTA.y0, 6]], 5, '#cfa8f2');
  caja(c, PISTA.x0, PISTA.y1, PISTA.x1, PISTA.y1 + 4, 5, 10, ['#e6d4fa', '#a982d6', '#8e66bf']);
  const anillo = (r0, r1, a0, a1, color) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const a = a0 + (a1 - a0) * i / 24; pts.push([CENTRO[0] + r1 * Math.cos(a), CENTRO[1] + r1 * Math.sin(a), 5.8]); }
    for (let i = 24; i >= 0; i--) { const a = a0 + (a1 - a0) * i / 24; pts.push([CENTRO[0] + r0 * Math.cos(a), CENTRO[1] + r0 * Math.sin(a), 5.8]); }
    cara(c, pts, color);
  };
  anillo(196, 200, 0, TAU, 'rgba(207,168,242,.7)');
  ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff'].forEach((col, i) => anillo(172, 186, (i * 90 + 8) * Math.PI / 180 - Math.PI / 2, (i * 90 + 82) * Math.PI / 180 - Math.PI / 2, col));
  if (logo.complete && logo.naturalWidth) {
    // Renglón por renglón: cada fila del logo cae en una línea horizontal de la pantalla, así queda en perspectiva exacta
    const R = 156, N = 220, L = logo.naturalHeight;
    c.save(); c.globalAlpha = .95;
    for (let i = 0; i < N; i++) {
      const y = CENTRO[1] - R + (i + .5) * 2 * R / N, [ax, ay] = P(CENTRO[0] - R, y, 5.9), [bx] = P(CENTRO[0] + R, y, 5.9);
      const [, ay2] = P(CENTRO[0], y + 2 * R / N, 5.9);
      c.drawImage(logo, 0, i * L / N, logo.naturalWidth, L / N, ax, ay - (ay2 - ay) / 2, bx - ax, (ay2 - ay) + .7);
    }
    c.restore();
  }
  // Paredes de atrás y de los costados (con la puerta sobre 33 Orientales y el portón sobre Quintino Bocayuva)
  const pared = tonos('#8e82bd');
  caja(c, 84, 84, 916, 94, 5, 34, pared);
  caja(c, 84, 94, 94, 1112, 5, 34, pared); caja(c, 84, 1228, 94, 1250, 5, 34, pared);
  caja(c, 906, 94, 916, 1142, 5, 34, pared); caja(c, 906, 1236, 916, 1250, 5, 34, pared);
  for (const y of [180, 340, 500, 660, 820, 980]) { arbol(c, 64, y); arbol(c, 936, y); }
  // 14) Vestidores: una fila de cuartos con su puerta y una lucecita
  const ancho = 812 / 12;
  for (let i = 0; i < 12; i++) {
    const x0 = 94 + i * ancho, x1 = x0 + ancho - 2.5;
    caja(c, x0, 94, x1, 140, 5, 58, tonos(i % 2 ? '#9a68cc' : '#a874d6'));
    const xm = (x0 + x1) / 2;
    cara(c, [[xm - 11, 140, 5], [xm + 11, 140, 5], [xm + 11, 140, 40], [xm - 11, 140, 40]], '#2a1846');
    cara(c, [[xm - 7, 140.2, 26], [xm - 2, 140.2, 26], [xm - 2, 140.2, 36], [xm - 7, 140.2, 36]], 'rgba(255,210,122,.55)');
  }
  // 6) Mesas de las patinadoras, con sillas y sus cosas encima
  const mesas = [[118, 150], [214, 156], [330, 150], [452, 156], [572, 150], [690, 156], [800, 150], [150, 186], [270, 182], [400, 188], [520, 182], [640, 188], [760, 182]];
  const cosas = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#cfa8f2', '#ffffff'];
  mesas.sort((a, b) => a[1] - b[1]).forEach(([x, y], k) => {
    caja(c, x, y, x + 44, y + 18, 5, 22, tonos('#e0ad78'));
    caja(c, x + 4, y + 4, x + 12, y + 10, 22, 27, tonos(cosas[k % 6])); caja(c, x + 26, y + 5, x + 36, y + 12, 22, 25, tonos(cosas[(k + 3) % 6]));
    for (const dx of [8, 28]) caja(c, x + dx, y + 21, x + dx + 9, y + 29, 5, 14, tonos('#efe6ff'));
  });
  // 7) Telón: terciopelo con pliegues, un poco abierto en el medio, con la bambalina y el fleco dorado
  caja(c, 122, 236, 133, 250, 5, 78, tonos('#6a0d2a')); caja(c, 772, 236, 783, 250, 5, 78, tonos('#6a0d2a'));
  piso(c, 133, 232, 772, 246, 74, '#4a0a1e');
  const pliegues = 36, paso = (772 - 133) / pliegues;
  for (let i = 0; i < pliegues; i++) {
    const xa = 133 + i * paso, xb = xa + paso;
    if (xa > 447 && xb < 458) continue;
    const [ga] = P(xa, 246, 40), [gb] = P(xb, 246, 40), d = c.createLinearGradient(ga, 0, gb, 0);
    d.addColorStop(0, '#6e0c2a'); d.addColorStop(.5, '#c8304f'); d.addColorStop(1, '#6e0c2a');
    cara(c, [[xa, 246, 5], [xb, 246, 5], [xb, 246, 70], [xa, 246, 70]], d);
  }
  cara(c, [[447, 246, 5], [458, 246, 5], [458, 246, 70], [447, 246, 70]], '#1a0b1f');
  caja(c, 128, 240, 777, 248, 60, 78, ['#5e0b23', '#7d1030', '#5e0b23']);
  linea(c, [[128, 248, 61], [777, 248, 61]], 2.2, '#e8b64a');
  for (let x = 132; x < 776; x += 9) linea(c, [[x, 248, 61], [x, 248, 56]], 1.4, '#e8b64a');
  for (const x of [230, 380, 530, 680]) caja(c, x - 6, 238, x + 6, 246, 78, 88, tonos('#2b2b35'));
  // 8) Mesa de audio: los cables por detrás (hasta la pared), los parlantes y la consola
  for (const [p0, p1, p2] of [[[842, 262, 5.8], [884, 236, 5.8], [906, 250, 5.8]], [[842, 286, 5.8], [870, 318, 5.8], [906, 300, 5.8]], [[836, 254, 5.8], [870, 250, 5.8], [880, 226, 5.8]], [[790, 254, 5.8], [800, 236, 5.8], [770, 234, 5.8]]]) linea(c, bezier(p0, p1, p2), 2.4, '#0b0b10');
  for (const x of [776, 824]) {
    caja(c, x, 232, x + 18, 250, 5, 84, tonos('#2a2a33'));
    for (const [z, r] of [[30, 6], [56, 4], [72, 2.6]]) { const [a, b] = P(x + 9, 250.2, z), k = esc(x + 9, 250, z); c.beginPath(); c.ellipse(a, b, r * k, r * k * .62, 0, 0, TAU); c.fillStyle = '#0c0c10'; c.fill(); c.strokeStyle = '#4a4a55'; c.lineWidth = .8 * k; c.stroke(); }
  }
  caja(c, 776, 254, 842, 300, 5, 30, tonos('#3a3a48'));
  piso(c, 781, 258, 837, 296, 30.4, '#121218');
  for (let i = 0; i < 9; i++) linea(c, [[786 + i * 6, 272, 30.6], [786 + i * 6, 290, 30.6]], 1, 'rgba(220,220,235,.55)');
  // 9) La pista ya está; 5) Sector patinadores: tribunas a la izquierda, que suben hacia la pared, y 10) los baños
  const filasIzq = 9, wI = (258 - 98) / filasIzq;
  const filaIzq = (i, y0, y1) => {
    const x1 = 258 - i * wI, x0 = x1 - wI + .8, z = 13 + i * 6, col = tonos(i % 2 ? '#bf94ea' : '#cfa8f2', .04);
    caja(c, x0, y0, x1, y1, 5, z, col);
    for (let y = y0 + 20; y < y1 - 4; y += 20) linea(c, [[x0 + 1, y, z + .2], [x1 - 1, y, z + .2]], 1, 'rgba(90,50,140,.35)');
  };
  for (let i = filasIzq - 1; i >= 5; i--) filaIzq(i, 262, 596);
  caja(c, 98, 600, 169, 810, 5, 64, tonos('#3fc1c9'));
  for (const y of [632, 724]) {
    cara(c, [[169, y, 5], [169, y + 40, 5], [169, y + 40, 42], [169, y, 42]], '#1b5f66');
    const [a, b] = P(169, y + 20, 52), k = esc(169, y + 20, 52);
    c.beginPath(); c.arc(a, b - 4 * k, 2.6 * k, 0, TAU); c.fillStyle = '#fff'; c.fill(); c.fillRect(a - 2.2 * k, b - 1 * k, 4.4 * k, 7 * k);
  }
  for (let i = filasIzq - 1; i >= 5; i--) filaIzq(i, 814, 960);
  for (let i = 4; i >= 0; i--) filaIzq(i, 262, 960);
  linea(c, [[258, 262, 20], [258, 960, 20]], 1.4, 'rgba(255,255,255,.4)');
  // Público: tribunas a la derecha (suben hacia Quintino Bocayuva) y abajo de la pista (suben hacia Constitución)
  const filasDer = 5, wD = (868 - 791) / filasDer;
  for (let i = filasDer - 1; i >= 0; i--) {
    const x0 = 791 + i * wD, x1 = x0 + wD - .8, z = 13 + i * 7;
    caja(c, x0, 318, x1, 1084, 5, z, tonos(i % 2 ? '#4f8ff2' : '#5b9cff', .04));
    for (let y = 338; y < 1080; y += 20) linea(c, [[x0 + 1, y, z + .2], [x1 - 1, y, z + .2]], 1, 'rgba(20,50,120,.35)');
  }
  linea(c, [[791, 318, 20], [791, 960, 20]], 1.4, 'rgba(255,255,255,.4)');
  const filasAbajo = 7, dA = 120 / filasAbajo;
  for (let j = 0; j < filasAbajo; j++) {
    const y0 = 964 + j * dA, y1 = y0 + dA - .8, z = 13 + j * 6;
    caja(c, 197, y0, 791, y1, 5, z, tonos(j % 2 ? '#4f8ff2' : '#5b9cff', .04));
    for (let x = 215; x < 790; x += 20) linea(c, [[x, y0 + 1, z + .2], [x, y1 - 1, z + .2]], 1, 'rgba(20,50,120,.35)');
  }
  // 11) Entrada: el arco de la puerta sobre 33 Orientales, el control de entradas y unas macetas
  caja(c, 78, 1104, 98, 1118, 5, 66, tonos('#e6dcfa')); caja(c, 78, 1222, 98, 1236, 5, 66, tonos('#e6dcfa'));
  linea(c, Array.from({ length: 21 }, (_, i) => { const a = Math.PI * i / 20; return [88, 1170 - 59 * Math.cos(a), 66 + 26 * Math.sin(a)]; }), 4, '#ffc53d');
  caja(c, 196, 1112, 250, 1130, 5, 24, tonos('#efe6ff'));
  for (const [x, y] of [[112, 1100], [112, 1240], [320, 1104]]) { caja(c, x - 7, y - 7, x + 7, y + 7, 5, 16, tonos('#b06a3a')); const [a, b] = P(x, y, 24); c.beginPath(); c.arc(a, b, 10 * esc(x, y, 24), 0, TAU); c.fillStyle = '#2f9a5c'; c.fill(); }
  // 12) Buffet y parrilla: mostrador con toldo a rayas, mesas con sombrilla y la parrilla
  caja(c, 372, 1100, 612, 1122, 5, 30, tonos('#ffc53d', .1));
  for (const x of [374, 610]) linea(c, [[x, 1126, 5], [x, 1126, 52]], 1.6, '#e6e0f5');
  const tiras = 12, tw = 248 / tiras;
  for (let i = 0; i < tiras; i++) cara(c, [[368 + i * tw, 1096, 62], [368 + (i + 1) * tw, 1096, 62], [368 + (i + 1) * tw, 1128, 50], [368 + i * tw, 1128, 50]], i % 2 ? '#fff5e0' : '#ffb020');
  mesaRedonda(c, 398, 1168, true); mesaRedonda(c, 478, 1206, true); mesaRedonda(c, 398, 1226, false);
  caja(c, 560, 1180, 628, 1224, 5, 26, tonos('#3b3b46'));
  const [ga, gb] = P(594, 1202, 26.5), brasa = c.createRadialGradient(ga, gb, 0, ga, gb, 34 * esc(594, 1202, 26));
  brasa.addColorStop(0, '#ffd27a'); brasa.addColorStop(.45, '#ff7a2e'); brasa.addColorStop(1, '#5a1a10');
  piso(c, 564, 1184, 624, 1220, 26.5, brasa);
  for (let x = 568; x < 622; x += 6) linea(c, [[x, 1184, 27], [x, 1220, 27]], .9, 'rgba(30,30,30,.7)');
  // 13) Estacionamiento: tres autos y el portón sobre Quintino Bocayuva
  auto(c, 687, 1106, '#ff4a3d'); auto(c, 737, 1106, '#f2f0f7'); auto(c, 837, 1106, '#5b9cff');
  caja(c, 900, 1136, 916, 1142, 5, 46, tonos('#e6dcfa')); caja(c, 900, 1236, 916, 1242, 5, 46, tonos('#e6dcfa'));
  // La pared de adelante (Constitución) y sus árboles, lo más cerca de todo
  caja(c, 84, 1250, 916, 1260, 5, 30, pared);
  for (const x of [150, 300, 450, 600, 750, 880]) arbol(c, x, 1280);
  // Un velo en los bordes, para que la mirada vaya al centro
  const vel = c.createRadialGradient(SW / 2, SH * .52, SH * .35, SW / 2, SH * .52, SH * .85);
  vel.addColorStop(0, 'rgba(18,11,36,0)'); vel.addColorStop(1, 'rgba(18,11,36,.55)'); c.fillStyle = vel; c.fillRect(0, 0, SW, SH);
}

// ───── Lo que se mueve ─────
let semilla = 7;
const azar = () => (semilla = semilla * 16807 % 2147483647) / 2147483647;
const CAMISAS = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#ffffff', '#cfa8f2', '#ff8fc7', '#1f1a33', '#f2a65a', '#9be7ff', '#e6e0f5', '#663B8F'];
const PIELES = ['#f3c9a6', '#d9a47c', '#a8714f'], PELOS = ['#2b1a12', '#5a3a22', '#c99a5b', '#16161c'];
const TRAJES = ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff', '#cfa8f2'];
const PASO = TACTIL ? 21 : 16;
const gente = [];
// Público (derecha y abajo): u es la posición a lo largo de la U, para la ola
for (let i = 0; i < 5; i++) {
  const x = 791 + (i + .5) * 15.4, z = 13 + i * 7;
  for (let y = 330 + azar() * 6; y < 1076; y += PASO * (.9 + azar() * .3)) if (azar() > .16) gente.push({ x, y, z, u: (y - 318) / 766 * .5, tipo: 0 });
}
for (let j = 0; j < 7; j++) {
  const y = 964 + (j + .5) * 120 / 7, z = 13 + j * 6;
  for (let x = 205 + azar() * 6; x < 786; x += PASO * (.9 + azar() * .3)) if (azar() > .16) gente.push({ x, y, z, u: .5 + (791 - x) / 594 * .5, tipo: 0 });
}
// Patinadoras en su sector (izquierda), con sus trajes de los elementos
for (let i = 0; i < 9; i++) {
  const x = 258 - (i + .5) * 160 / 9, z = 13 + i * 6;
  for (let y = 272 + azar() * 6; y < 954; y += PASO * (.95 + azar() * .35)) {
    if (i >= 5 && y > 590 && y < 818) continue;
    if (azar() > .3) gente.push({ x, y, z, u: 0, tipo: 1 });
  }
}
for (const p of gente) Object.assign(p, { camisa: azar() * (p.tipo ? TRAJES.length : CAMISAS.length) | 0, piel: azar() * 3 | 0, pelo: azar() * 4 | 0, fase: azar() * TAU, flash: azar() < .05, festeja: .9 + azar() * .4 });
// Orden de dibujo: lo de atrás primero (por dónde cae en la pantalla)
gente.forEach(p => { p.sy = P(p.x, p.y, p.z)[1]; }); gente.sort((a, b) => a.sy - b.sy);

// Figuritas ya dibujadas (más liviano que dibujar cada cabeza en cada cuadro); se rehacen si cambia el tamaño
const figuritas = new Map();
let PX = 1, AGRANDA = 1;   // px de canvas por px de escena; en el celu las figuras crecen un poco
function figurita(p, brazos) {
  const clave = `${p.tipo}${p.camisa}${p.piel}${p.pelo}${brazos}`;
  let f = figuritas.get(clave);
  if (f) return f;
  const k = ESC_MEDIA * PX * AGRANDA, W = 18, H = 30;
  f = document.createElement('canvas'); f.width = Math.ceil(W * k); f.height = Math.ceil(H * k);
  const x = f.getContext('2d'); x.scale(k, k); x.translate(W / 2, H - 2);
  const traje = p.tipo ? TRAJES[p.camisa] : CAMISAS[p.camisa];
  if (brazos) { x.strokeStyle = PIELES[p.piel]; x.lineWidth = 1.7; x.lineCap = 'round'; x.beginPath(); x.moveTo(-4, -9); x.lineTo(-7, -21); x.moveTo(4, -9); x.lineTo(7, -21); x.stroke(); }
  x.fillStyle = traje; x.beginPath(); x.ellipse(0, -6, 5.6, 5.4, 0, 0, TAU); x.fill();
  if (p.tipo) { x.fillStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.ellipse(0, -2, 7.2, 2.4, 0, 0, TAU); x.fill(); x.fillStyle = traje; x.beginPath(); x.ellipse(0, -2.4, 6.4, 1.8, 0, 0, TAU); x.fill(); }
  x.fillStyle = PIELES[p.piel]; x.beginPath(); x.arc(0, -14.5, 3.9, 0, TAU); x.fill();
  x.fillStyle = PELOS[p.pelo]; x.beginPath(); x.arc(0, -15, 4.1, Math.PI * 1.05, Math.PI * 1.95); x.fill();
  if (p.tipo) { x.beginPath(); x.arc(0, -19.4, 2.3, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(2.2, -18, .9, 0, TAU); x.fill(); }
  figuritas.set(clave, f);
  return f;
}

// Patinadoras en la pista: recorridos (óvalos, ochos y una que gira en el lugar), cada una con su cinta
const PATINAN = [
  { col: '#ff4a3d', camino: t => [CENTRO[0] + 210 * Math.cos(t * .42), CENTRO[1] + 300 * Math.sin(t * .42)] },
  { col: '#5b9cff', camino: t => [CENTRO[0] + 210 * Math.cos(t * .42 + Math.PI), CENTRO[1] + 300 * Math.sin(t * .42 + Math.PI)] },
  { col: '#ffc53d', camino: t => [CENTRO[0] + 175 * Math.sin(t * .5), CENTRO[1] + 250 * Math.sin(t * .5) * Math.cos(t * .5)] },
  { col: '#4cd98a', camino: t => [CENTRO[0] - 175 * Math.sin(t * .5 + 2), CENTRO[1] + 250 * Math.sin(t * .5 + 2) * Math.cos(t * .5 + 2)] },
  { col: '#cfa8f2', camino: t => [CENTRO[0] + 120 * Math.cos(-t * .7), CENTRO[1] + 170 * Math.sin(-t * .7)] },
  { col: '#ffffff', camino: t => [382 + 26 * Math.cos(t * 2.6), 400 + 20 * Math.sin(t * 2.6)], gira: true },
];
PATINAN.forEach(s => { s.estela = []; });
function patinadora(c, s, t) {
  const [x, y] = s.camino(t), [x2, y2] = s.camino(t + .05);
  s.estela.push([x, y]); if (s.estela.length > 34) s.estela.shift();
  // La cinta: la estela que deja, que se apaga
  c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
  for (let i = 1; i < s.estela.length; i++) {
    const [a, b] = P(s.estela[i - 1][0], s.estela[i - 1][1], 44 + 8 * Math.sin(i * .5 + t * 3)), [a2, b2] = P(s.estela[i][0], s.estela[i][1], 44 + 8 * Math.sin((i + 1) * .5 + t * 3));
    c.globalAlpha = (i / s.estela.length) * .6; c.strokeStyle = s.col; c.lineWidth = 4.5 * esc(x, y) * AGRANDA * (i / s.estela.length); c.beginPath(); c.moveTo(a, b); c.lineTo(a2, b2); c.stroke();
  }
  c.restore();
  const k = esc(x, y) * AGRANDA * 1.7, [a, b] = P(x, y, 5.8);   // más grandes que el público: son las protagonistas
  const [sa, sb] = P(x2, y2, 5.8), dir = Math.atan2(sb - b, sa - a);
  // Sombra
  c.fillStyle = 'rgba(40,20,80,.25)'; c.beginPath(); c.ellipse(a, b, 9 * k, 4 * k, 0, 0, TAU); c.fill();
  c.save(); c.translate(a, b);
  const giro = s.gira ? Math.sin(t * 5) : Math.cos(dir), lado = giro >= 0 ? 1 : -1;
  c.scale(lado * Math.max(.35, Math.abs(giro)) * k, k); c.rotate(-.1 * (s.gira ? 0 : Math.sin(dir)));
  c.strokeStyle = '#2b2140'; c.lineWidth = 2.4; c.lineCap = 'round';
  c.beginPath(); c.moveTo(-1, -16); c.lineTo(-3, 0); c.moveTo(1, -16); c.lineTo(9 + 3 * Math.sin(t * 2), -8); c.stroke();
  c.fillStyle = '#1c1530'; c.fillRect(-5.5, -1.6, 5, 2.4); c.fillRect(8 + 3 * Math.sin(t * 2), -9.6, 4, 2.4);
  c.fillStyle = s.col; c.beginPath(); c.moveTo(-8, -16); c.quadraticCurveTo(0, -12, 8, -16); c.lineTo(3, -24); c.lineTo(-3, -24); c.closePath(); c.fill();
  c.fillStyle = mezcla(s.col, -.15); c.beginPath(); c.ellipse(0, -28, 3.6, 5.6, 0, 0, TAU); c.fill();
  c.strokeStyle = '#f3c9a6'; c.lineWidth = 1.8; c.beginPath();
  const alza = Math.sin(t * 1.3 + s.col.length);
  c.moveTo(-2.5, -31); c.lineTo(-11, -34 - 6 * alza); c.moveTo(2.5, -31); c.lineTo(11, -36 + 5 * alza); c.stroke();
  c.fillStyle = '#f3c9a6'; c.beginPath(); c.arc(0, -37, 3.4, 0, TAU); c.fill();
  c.fillStyle = '#2b1a12'; c.beginPath(); c.arc(0, -37.6, 3.5, Math.PI, 0); c.fill(); c.beginPath(); c.arc(-.5, -41.6, 2, 0, TAU); c.fill();
  c.restore();
}

// Gente que entra por la puerta de 33 Orientales y va a las tribunas o al buffet
const RECORRIDOS = [
  [[70, 1172], [164, 1172], [164, 990], [214, 970]],
  [[70, 1168], [300, 1168], [420, 1146]],
  [[70, 1176], [164, 1176], [164, 1000], [120, 960], [120, 930]],
  [[430, 1146], [250, 1110], [176, 1060], [176, 990]],
];
const caminantes = Array.from({ length: TACTIL ? 5 : 8 }, (_, i) => ({ r: i % RECORRIDOS.length, d: i * 37, v: 36 + (i * 7) % 14, camisa: (i * 5) % CAMISAS.length, piel: i % 3 }));
function enRecorrido(rec, d) {
  for (let i = 1; i < rec.length; i++) {
    const [x0, y0] = rec[i - 1], [x1, y1] = rec[i], l = Math.hypot(x1 - x0, y1 - y0);
    if (d <= l) return [x0 + (x1 - x0) * d / l, y0 + (y1 - y0) * d / l];
    d -= l;
  }
  return null;
}
const largoRecorrido = rec => rec.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - rec[i][0], q[1] - rec[i][1]), 0);

// Lucecitas que titilan: el arco de la entrada, guirnaldas sobre las paredes y el toldo, y la consola
const FOCOS = [];
for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; FOCOS.push([88, 1170 - 59 * Math.cos(a), 66 + 26 * Math.sin(a), '#ffe9a8']); }
for (let y = 130; y < 1100; y += 46) { FOCOS.push([89, y, 40 + 4 * Math.sin(y / 46 * Math.PI), '#ffe9a8']); FOCOS.push([911, y, 40 + 4 * Math.sin(y / 46 * Math.PI), '#ffe9a8']); }
for (let x = 132; x < 880; x += 44) FOCOS.push([x, 89, 40 + 4 * Math.sin(x / 44 * Math.PI), '#ffe9a8']);
for (let x = 372; x <= 612; x += 20) FOCOS.push([x, 1128, 49, '#fff2c4']);
const LEDS = Array.from({ length: 10 }, (_, i) => [786 + i * 5.4, 264, 30.8, ['#4cd98a', '#4cd98a', '#ffc53d', '#ff4a3d'][i % 4]]);
function puntoDeLuz(c, x, y, z, color, r, alfa) {
  const [a, b] = P(x, y, z), k = esc(x, y, z) * r;
  c.globalAlpha = alfa * .35; c.fillStyle = color; c.beginPath(); c.arc(a, b, k * 2.6, 0, TAU); c.fill();
  c.globalAlpha = alfa; c.beginPath(); c.arc(a, b, k, 0, TAU); c.fill();
}

// ───── Resaltar una zona: todo lo demás se oscurece y la zona queda con un borde que late ─────
function cascara(z) {   // la silueta (envolvente convexa) de la caja de la zona
  const [x0, y0, x1, y1, h] = z, pts = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const zz of [0, h]) pts.push(P(x, y, zz));
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const abajo = [], arriba = [];
  for (const p of pts) { while (abajo.length >= 2 && cruz(abajo[abajo.length - 2], abajo[abajo.length - 1], p) <= 0) abajo.pop(); abajo.push(p); }
  for (const p of pts.slice().reverse()) { while (arriba.length >= 2 && cruz(arriba[arriba.length - 2], arriba[arriba.length - 1], p) <= 0) arriba.pop(); arriba.push(p); }
  return abajo.slice(0, -1).concat(arriba.slice(0, -1));
}
REF.forEach(r => { r.cascara = cascara(r.zona); });
let elegida = null, desde = 0;

// ───── Pintar un cuadro ─────
const fondo = document.createElement('canvas');
function pintarCuadro(c, t, conFondo = fondo) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(conFondo, 0, 0);
  c.setTransform(PX, 0, 0, PX, 0, 0);
  // Luces que barren la pista, desde los reflectores del telón
  c.save(); c.globalCompositeOperation = 'lighter';
  [[230, 244, '#ffd27a', .55, 0], [680, 244, '#cfa8f2', .43, 2]].forEach(([fx, fy, col, vel, f]) => {
    const x = CENTRO[0] + 190 * Math.sin(t * vel + f), y = CENTRO[1] + 250 * Math.sin(t * vel * .73 + f + 1);
    const [a, b] = P(x, y, 6), [ra] = P(x + 95, y, 6), [, rb] = P(x, y + 95, 6), [la, lb] = P(fx, fy, 86);
    const r = ra - a, rr = rb - b;
    c.globalAlpha = .14; c.fillStyle = col; c.beginPath(); c.moveTo(la - 4, lb); c.lineTo(a - r, b); c.lineTo(a + r, b); c.lineTo(la + 4, lb); c.closePath(); c.fill();
    const d = c.createRadialGradient(a, b, 0, a, b, r); d.addColorStop(0, col); d.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = .5; c.fillStyle = d; c.save(); c.translate(a, b); c.scale(1, rr / r); c.translate(-a, -b); c.beginPath(); c.arc(a, b, r, 0, TAU); c.fill(); c.restore();
  });
  c.restore();
  // Las patinadoras de la pista, de atrás para adelante
  PATINAN.slice().sort((a, b) => a.camino(t)[1] - b.camino(t)[1]).forEach(s => patinadora(c, s, t));
  // Público y patinadoras sentadas: la ola cada 16 s, flashes de celular y festejos
  const ola = (t % 16) / 4.2;
  for (const p of gente) {
    let sube = 0, brazos = 0;
    if (p.tipo === 0 && ola <= 1.2) { const d = Math.abs(p.u - ola); if (d < .07) { sube = 1 - d / .07; brazos = sube > .4 ? 1 : 0; } }
    if (p.tipo === 1 && Math.sin(t * p.festeja + p.fase) > .985) { sube = .7; brazos = 1; }
    const f = figurita(p, brazos), [a, b] = P(p.x, p.y, p.z + sube * 7), s = esc(p.x, p.y, p.z) / ESC_MEDIA;
    const w = f.width / PX * s, h = f.height / PX * s;
    c.drawImage(f, a - w / 2, b - h, w, h);
    if (p.flash && Math.sin(t * 2.2 + p.fase * 3) > .93) { c.save(); c.globalCompositeOperation = 'lighter'; puntoDeLuz(c, p.x, p.y, p.z + 22, '#ffffff', 1.6, .9); c.restore(); }
  }
  // Gente que entra
  for (const w of caminantes) {
    const rec = RECORRIDOS[w.r], largo = largoRecorrido(rec), d = (t * w.v + w.d) % (largo + 60);
    const q = enRecorrido(rec, d); if (!q) continue;
    const alfa = Math.min(1, d / 20, (largo - d) / 20); if (alfa <= 0) continue;
    const [a, b] = P(q[0], q[1], 5.8), k = esc(q[0], q[1]) * AGRANDA, paso = Math.sin(t * 9 + w.d);
    c.globalAlpha = alfa;
    c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(a, b, 6 * k, 2.6 * k, 0, 0, TAU); c.fill();
    c.strokeStyle = '#2b2140'; c.lineWidth = 2.2 * k; c.lineCap = 'round'; c.beginPath(); c.moveTo(a, b - 12 * k); c.lineTo(a - 3 * paso * k, b); c.moveTo(a, b - 12 * k); c.lineTo(a + 3 * paso * k, b); c.stroke();
    c.fillStyle = CAMISAS[w.camisa]; c.beginPath(); c.ellipse(a, b - 17 * k, 4.6 * k, 6 * k, 0, 0, TAU); c.fill();
    c.fillStyle = PIELES[w.piel]; c.beginPath(); c.arc(a, b - 26 * k, 3.6 * k, 0, TAU); c.fill();
    c.globalAlpha = 1;
  }
  // Humo de la parrilla
  for (let i = 0; i < 7; i++) {
    const v = ((t * .25 + i / 7) % 1), [a, b] = P(594 + v * 30, 1200 - v * 10, 30 + v * 90), r = (8 + v * 26) * esc(594, 1200, 60);
    c.globalAlpha = (1 - v) * .28; c.fillStyle = '#e9e4f2'; c.beginPath(); c.arc(a, b, r, 0, TAU); c.fill();
  }
  c.globalAlpha = 1;
  // Lucecitas
  c.save(); c.globalCompositeOperation = 'lighter';
  FOCOS.forEach(([x, y, z, col], i) => puntoDeLuz(c, x, y, z, col, 2.1, .45 + .4 * (.5 + .5 * Math.sin(t * 2.4 + i * 1.7))));
  LEDS.forEach(([x, y, z, col], i) => puntoDeLuz(c, x, y, z, col, 1.1, Math.sin(t * 6 + i * 2.1) > -.2 ? .95 : .15));
  c.restore();
  // La zona elegida
  if (elegida) {
    const r = elegida, pts = r.cascara, f = Math.min(1, (t - desde) / .35);
    c.save(); c.beginPath(); c.rect(0, 0, SW, SH); pts.forEach(([a, b], i) => i ? c.lineTo(a, b) : c.moveTo(a, b)); c.closePath();
    c.fillStyle = `rgba(14,8,30,${.62 * f})`; c.fill('evenodd');
    c.beginPath(); pts.forEach(([a, b], i) => i ? c.lineTo(a, b) : c.moveTo(a, b)); c.closePath();
    c.strokeStyle = r.c; c.lineWidth = 3; c.setLineDash([10, 7]); c.lineDashOffset = -t * 30; c.shadowColor = r.c; c.shadowBlur = 14 + 8 * Math.sin(t * 4);
    c.globalAlpha = f; c.stroke(); c.restore();
  }
}

// ───── Tamaño, números y lista ─────
function medir() {
  const w = marco.clientWidth; if (!w) return false;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  lienzo.width = Math.round(w * dpr); lienzo.height = Math.round(w * SH / SW * dpr);
  PX = lienzo.width / SW; AGRANDA = Math.min(1.45, Math.max(1, 700 / w));
  fondo.width = lienzo.width; fondo.height = lienzo.height;
  const f = fondo.getContext('2d'); f.setTransform(PX, 0, 0, PX, 0, 0); pintarFondo(f);
  figuritas.clear();
  return true;
}
lienzo.style.aspectRatio = `${SW} / ${SH}`;

const botones = new Map();
function elegir(n) {
  const r = REF.find(x => x.n === n);
  elegida = elegida === r ? null : r; desde = reloj();
  for (const [k, bs] of botones) for (const b of bs) b.setAttribute('aria-pressed', String(elegida?.n === k));
  if (QUIETO || !andando) dibujar();
}
REF.forEach(r => {
  const [a, b] = P(...r.en), num = document.createElement('button');
  num.type = 'button'; num.className = 'croquis-num'; num.style.left = `${a / SW * 100}%`; num.style.top = `${b / SH * 100}%`; num.style.setProperty('--c', r.c);
  num.setAttribute('aria-label', `${r.n}: ${r.nombre}`); num.setAttribute('aria-pressed', 'false');
  num.innerHTML = `${r.n}<span>${r.nombre}</span>`;
  num.addEventListener('click', () => elegir(r.n));
  capaNumeros.append(num);
  const li = document.createElement('li'), bot = document.createElement('button');
  bot.type = 'button'; bot.style.setProperty('--c', r.c); bot.setAttribute('aria-pressed', 'false');
  bot.innerHTML = `<i>${r.n}</i><span>${r.nombre}${r.nota ? `<small>${r.nota}</small>` : ''}</span>`;
  if (r.regla) bot.classList.add('regla');
  bot.addEventListener('click', () => { elegir(r.n); if (elegida) marco.scrollIntoView({ behavior: QUIETO ? 'auto' : 'smooth', block: 'nearest' }); });
  li.append(bot); listaRef.append(li);
  botones.set(r.n, [num, bot]);
});
// Tocar el dibujo también elige: la zona más chica que tenga ese punto
lienzo.addEventListener('click', ev => {
  const caja = lienzo.getBoundingClientRect(), x = (ev.clientX - caja.left) / caja.width * SW, y = (ev.clientY - caja.top) / caja.height * SH;
  const adentro = pts => { let s = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) s = !s; } return s; };
  const area = pts => Math.abs(pts.reduce((s, [a, b], i) => { const [c2, d] = pts[(i + 1) % pts.length]; return s + a * d - b * c2; }, 0));
  const r = REF.filter(r => adentro(r.cascara)).sort((a, b) => area(a.cascara) - area(b.cascara))[0];
  if (r) elegir(r.n);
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
document.fonts?.load('700 20px Poppins').then(repintar, () => {});

// ───── Descargar el croquis como imagen (para mandar por WhatsApp): el dibujo con los números y la lista ─────
const bajar = raiz.querySelector('#croquis-bajar');
bajar?.addEventListener('click', async () => {
  bajar.disabled = true;
  try {
    await document.fonts?.load('800 30px Poppins').catch(() => {});
    const W = 1600, pxAntes = PX, agrAntes = AGRANDA;
    PX = W / SW; AGRANDA = 1; figuritas.clear();
    const esc2 = document.createElement('canvas'); esc2.width = W; esc2.height = Math.round(SH * PX);
    const fe = esc2.getContext('2d'); fe.setTransform(PX, 0, 0, PX, 0, 0); pintarFondo(fe);
    const dib = document.createElement('canvas'); dib.width = W; dib.height = esc2.height;
    const elegAntes = elegida; elegida = null; pintarCuadro(dib.getContext('2d'), T_QUIETO, esc2); elegida = elegAntes;
    PX = pxAntes; AGRANDA = agrAntes; figuritas.clear();
    const cab = 190, filas = Math.ceil(REF.length / 2), alto = cab + dib.height + 60 + filas * 92 + 250 + 70;
    const im = document.createElement('canvas'); im.width = W; im.height = alto;
    const x = im.getContext('2d');
    x.fillStyle = '#120b24'; x.fillRect(0, 0, W, alto);
    ['#ff4a3d', '#ffc53d', '#4cd98a', '#5b9cff'].forEach((col, i) => { x.fillStyle = col; x.fillRect(i * W / 4, 0, W / 4, 10); });
    x.fillStyle = '#cfa8f2'; x.font = '600 26px Poppins, sans-serif'; if ('letterSpacing' in x) x.letterSpacing = '8px'; x.fillText('CROQUIS DEL CLUB', 60, 76);
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.fillStyle = '#ffffff'; x.font = '800 58px Poppins, sans-serif'; x.fillText('El Quinto Elemento · Show ’26', 60, 146);
    x.fillStyle = '#bcb1d6'; x.font = '400 26px Poppins, sans-serif'; x.textAlign = 'right'; x.fillText('Treinta y Tres Orientales 1182 · Boedo', W - 60, 146); x.textAlign = 'left';
    x.drawImage(dib, 0, cab);
    // Los números, encima del dibujo
    for (const r of REF) {
      const [a, b] = P(...r.en), cx = a * W / SW, cy = cab + b * W / SW;
      x.beginPath(); x.arc(cx, cy, 25, 0, TAU); x.fillStyle = r.c; x.fill(); x.lineWidth = 4; x.strokeStyle = '#fff'; x.stroke();
      x.fillStyle = r.regla ? '#fff' : '#1a0f33'; x.font = '800 24px Poppins, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(r.n), cx, cy + 1);
    }
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    // La lista, en dos columnas
    let y0 = cab + dib.height + 60;
    REF.forEach((r, i) => {
      const col = i < filas ? 0 : 1, fila = i % filas, cx = 60 + col * (W - 120) / 2, cy = y0 + fila * 92;
      x.beginPath(); x.arc(cx + 24, cy + 24, 24, 0, TAU); x.fillStyle = r.c; x.fill();
      x.fillStyle = r.regla ? '#fff' : '#1a0f33'; x.font = '800 22px Poppins, sans-serif'; x.textAlign = 'center'; x.fillText(String(r.n), cx + 24, cy + 32); x.textAlign = 'left';
      x.fillStyle = '#f7f2fc'; x.font = '600 28px Poppins, sans-serif'; x.fillText(r.nombre, cx + 66, cy + (r.nota ? 22 : 34));
      if (r.nota) { x.fillStyle = r.regla ? '#ff9b92' : '#bcb1d6'; x.font = '400 22px Poppins, sans-serif'; x.fillText(r.nota, cx + 66, cy + 54); }
    });
    // Las reglas, bien a la vista
    y0 += filas * 92 + 20;
    x.fillStyle = 'rgba(255,74,61,.14)'; x.strokeStyle = 'rgba(255,74,61,.7)'; x.lineWidth = 3;
    x.beginPath(); x.roundRect ? x.roundRect(60, y0, W - 120, 200, 24) : x.rect(60, y0, W - 120, 200); x.fill(); x.stroke();
    x.fillStyle = '#ffb3ab'; x.font = '800 28px Poppins, sans-serif'; x.fillText('⚠ Importante', 90, y0 + 50);
    x.fillStyle = '#f7f2fc'; x.font = '400 25px Poppins, sans-serif';
    REF.filter(r => r.regla).forEach((r, i) => x.fillText(`${r.n} · ${r.nombre}: ${r.nota.charAt(0).toLowerCase() + r.nota.slice(1)}.`, 90, y0 + 98 + i * 38));
    x.fillStyle = '#bcb1d6'; x.font = '400 24px Poppins, sans-serif'; x.fillText('Domingo 13 de diciembre · Puertas 16 h · Show 17 h', 60, alto - 40);
    const blob = await new Promise(ok => im.toBlob(ok, 'image/png'));
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'croquis-el-quinto-elemento.png'; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  } finally { bajar.disabled = false; }
});
})();
