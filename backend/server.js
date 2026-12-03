// ───────────────────────────────────────────────────────────────
//  Backend - Venta de entradas con cartelera (galas, peñas, funciones)
//
//  Sale del sistema del Festival del Agricultor (QR + mail + panel + puerta), con:
//   · la ficha del sitio en sitio.json y los eventos de la cartelera en la base (se cargan desde el
//     panel): cada evento con sus tipos de entrada, precio y cupo propios;
//   · cupo por evento y tipo, con bloqueo en la base para que dos compras simultáneas no se pasen;
//   · cada QR vale solo para su evento y entra una vez;
//   · cobro con Chytapay (transferencia, un CVU por compra, conciliación por CUIL). La comisión
//     de José la transfiere Chytapay sola en cada pago (Distribución): acá no se calcula;
//   · venta en puntos físicos (efectivo o transferencia), al mismo precio final que online.
// ───────────────────────────────────────────────────────────────

import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import { randomUUID, randomBytes, createHmac, timingSafeEqual, scryptSync } from 'crypto'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { existsSync, readFileSync } from 'fs'
import QRCode from 'qrcode'
import nodemailer from 'nodemailer'
import { Op, QueryTypes, fn, col } from 'sequelize'
import { sequelize, Orden, Entrada, Usuario, Visita, SinImputar, Evento, Imagen } from './models/index.js'
import { leerSitio, normalizarEvento, dosCuentasDe } from './sitio.js'
import { crearSala, butacasDe, leerButacas, tipoDeButaca, etiquetaButaca, resumenButacas, cupoDeSala, elegirMejores } from './butacas.js'
import { crearApartadas, clienteValido } from './apartadas.js'
import { chytapayConfigurado, chytapayEsProduccion, clavePublicable, crearCobroCheckout, cobroPagado, firmaValida,
  urlAutorizar, canjearCode, guardarVinculo, vinculoActual, vinculos, cuentaDeComercio, asignarSede, sedeConfigurada } from './chytapay.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: join(__dirname, '.env') })
const FRONT = join(__dirname, '..', 'frontend')
// Cada cliente es un TEMA (carpeta temas/<nombre>): su ficha sitio.json, su tema.css (colores) y sus
// assets (logo, fotos). Todos comparten este mismo código; en Render cada servicio lleva su TEMA.
const TEMA = String(process.env.TEMA || 'molde').replace(/[^a-z0-9-]/gi, '')
const TEMA_DIR = join(__dirname, '..', 'temas', TEMA)
const fichaDelTema = join(TEMA_DIR, 'sitio.json')
const { sitio: SITIO, eventos: SEMILLAS } = leerSitio(process.env.SITIO_ARCHIVO || (existsSync(fichaDelTema) ? fichaDelTema : 'sitio.json'))
// Butacas numeradas (Santiago Rítmica en el Paraninfo, 11/11/2026): con "sala" en la ficha, cada entrada es
// una butaca que el público elige en el plano. Sin sala, todo sigue por cantidad, como en las otras galas.
const SALA = crearSala(SITIO.sala)
// Dos cuentas de Chytapay (EPA, 30/11/2026): cada compra online se cobra entera en una de las dos, según el reparto de
// la ficha (`dosCuentas`). REPARTO_CUENTAS en Render lo cambia sin tocar la ficha ("parejo", "primeras:500" o "no").
const DOS_CUENTAS = process.env.REPARTO_CUENTAS ? dosCuentasDe(process.env.REPARTO_CUENTAS) : SITIO.dosCuentas
// No todas las funciones de la sala tienen por qué ser numeradas (sala.funciones; sin la lista, todas). En Rítmica,
// desde el 20/11/2026 solo la de las 16 h (José): a las 18 y a las 21 h se compra por cantidad y la ubicación es por
// orden de llegada. La capacidad de esas funciones sigue siendo la de la sala (sus butacas de cada zona, sin las
// guardadas ni las reservadas): la sala no cambia. SALA_FUNCIONES=* las numera todas (la prueba de las butacas).
const FUNCIONES_NUMERADAS = process.env.SALA_FUNCIONES === '*' ? null : SALA?.funciones ? new Set(SALA.funciones) : null
const usaSala = ev => Boolean(SALA && ev && (!FUNCIONES_NUMERADAS || FUNCIONES_NUMERADAS.has(ev.id)))
const etiquetaDe = id => etiquetaButaca(SALA, id)

const app = express()
app.set('trust proxy', true)
app.disable('x-powered-by')
// Encabezados de seguridad: sin incrustar el sitio en otras páginas (el panel no se puede "disfrazar"),
// sin adivinar tipos de archivo, https obligatorio y la cámara solo para el escáner de la puerta.
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('X-Frame-Options', 'SAMEORIGIN')
  res.set('Content-Security-Policy', "frame-ancestors 'self'")
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()')
  if (req.headers['x-forwarded-proto'] === 'https') res.set('Strict-Transport-Security', 'max-age=15552000')
  next()
})
// Sin PUBLIC_URL, la dirección que da Render (RENDER_EXTERNAL_URL). En Rítmica PUBLIC_URL se cargó sin una letra
// y los avisos de pago y los enlaces de los mails iban a una dirección que no existe (15/11/2026).
if (!process.env.PUBLIC_URL && process.env.RENDER_EXTERNAL_URL) process.env.PUBLIC_URL = process.env.RENDER_EXTERNAL_URL
// La API la usan solo las páginas del propio sitio. Los avisos de Chytapay no mandan "Origin"
// (son de servidor a servidor): no les afecta.
const ORIGENES = [process.env.PUBLIC_URL, process.env.FRONTEND_URL, ...String(process.env.ORIGENES_EXTRA || '').split(',')]
  .map(u => String(u || '').trim().replace(/\/$/, '')).filter(Boolean)
app.use(cors({ origin: (origen, cb) => cb(null, !origen || ORIGENES.includes(origen) || /^http:\/\/localhost(:\d+)?$/.test(origen)) }))
// Cuerpos JSON chicos, salvo la subida de la foto de un evento. Los avisos de Chytapay se firman
// sobre el cuerpo CRUDO: se guarda antes de parsearlo.
const jsonChico = express.json({ limit: '50kb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/webhooks/')) req.cuerpoCrudo = Buffer.from(buf) } })
const jsonGrande = express.json({ limit: '4mb' })
app.use((req, res, next) => (/^\/api\/admin\/eventos\/[^/]+\/imagen$/.test(req.path) ? jsonGrande : jsonChico)(req, res, next))

// ───── Configuración ─────
const PORT = process.env.PORT || 3030
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '')
const FRONTEND_URL = (process.env.FRONTEND_URL || PUBLIC_URL).replace(/\/$/, '')
// OJO: no usar `Number(x) || def`: un 0 explícito (por ejemplo CARGO_PCT=0) caería en el default.
function numEnv(clave, porDefecto) {
  const v = process.env[clave]
  if (v === undefined || String(v).trim() === '') return porDefecto
  const n = Number(v)
  return Number.isFinite(n) ? n : porDefecto
}
const CARGO_PCT = numEnv('CARGO_PCT', 10)              // costo de servicio online (lo paga el comprador, va adentro del precio)
const CARGO_PUNTO_PCT = numEnv('CARGO_PUNTO_PCT', 10)  // en los puntos de venta: mismo precio final que online
const MAX_ENTRADAS = numEnv('MAX_ENTRADAS', 10)
// También es el vencimiento del cobro en Chytapay, que acepta de 3 a 60 minutos. Va el máximo: hay bancos que
// demoran la transferencia (en El Quinto Elemento una llegó a los 34 minutos y, con 30, quedó sin asignar).
// Con butacas numeradas también 60 (José, 19/11/2026). Primero fueron 10 minutos (11/11: nada de butacas reservadas
// sin la plata acreditada), pero en la gala de patín una transferencia tardó cerca de una hora en entrar y con 10 se
// perjudica al que ya pagó. Lo que frena la butaca sin pagar es ahora el tiempo ANTES de ir a pagar (APARTAR_MINUTOS,
// abajo). Si la transferencia llega después de la hora, se emite igual (emitirTardia): con sus butacas si siguen
// libres o, si no, con las mejores que queden juntas.
const RESERVA_MINUTOS = SALA ? Math.min(60, Math.max(10, numEnv('RESERVA_BUTACAS_MINUTOS', 60)))
  : Math.min(60, Math.max(10, numEnv('RESERVA_MINUTOS', 60)))
// Con butacas: la butaca es del primero que la toca en el plano y queda apartada para él este tiempo, mientras
// completa sus datos (José, 19/11/2026: "unos 10 o 15 minutos"). Si no toca «Ir a pagar», se libera.
const APARTAR_MINUTOS = Math.min(30, Math.max(3, numEnv('APARTAR_BUTACAS_MINUTOS', 15)))
const APARTADAS = crearApartadas({ minutos: APARTAR_MINUTOS, maxPorCliente: MAX_ENTRADAS, maxPorIp: numEnv('MAX_APARTADAS_IP', 120) })
setInterval(() => APARTADAS.purgar(), 30000).unref()
const POCAS = numEnv('AVISO_POCAS', 30)                // desde cuántas libres se avisa "quedan pocas" (el cupo nunca se muestra)
const SIN_TOPE = 100000                                 // un cupo así de grande = "sin tope": el panel no muestra barra ni libres
const VENTA_ABIERTA = String(process.env.VENTA_ABIERTA || 'true') !== 'false'   // llave general de la venta online
const ORGANIZACION = ['admin', 'organizador']          // ven resumen, ventas, planilla y cargan la cartelera
// Las cortesías las emite y las ve SOLO la administración (José, 21/11/2026). El organizador, la puerta y la boletería
// no las ven en ningún listado, búsqueda, planilla ni cuenta: ocupan lugar igual, pero a ellos la capacidad les llega
// ya sin esos lugares (como las reservadas) y en el plano son butacas ocupadas, sin nombre. En la puerta, el QR de una
// cortesía vale y se ve como el de cualquier entrada.
// Excepción por gala: con "cortesiasOrganizador": true en su sitio.json, el organizador también las emite y las ve
// (El Quinto Elemento, José 27/11/2026: Flor da las suyas). La puerta y la boletería, nunca.
const ROLES_CORTESIA = SITIO.cortesiasOrganizador ? ['admin', 'organizador'] : ['admin']
const veCortesias = req => ROLES_CORTESIA.includes(req.usuario?.rol)
const sinCortesias = req => ({ [Op.notIn]: veCortesias(req) ? NO_VENTA : [...NO_VENTA, 'cortesia'] })

const EVENTO_MAIL_FROM = process.env.EVENTO_MAIL_FROM || 'entradas@ejemplo.com.ar'
const IS_PROD = process.env.NODE_ENV === 'production'
const QR_SECRET = process.env.QR_SECRET || 'CAMBIAR_ESTE_SECRETO_EN_PRODUCCION'
if (IS_PROD && (QR_SECRET.startsWith('CAMBIAR') || QR_SECRET.length < 24)) {
  console.error('❌ Falta QR_SECRET (o es muy corto): sin eso los QR y las sesiones se podrían falsificar. No arranco.')
  process.exit(1)
}
const SCAN_TOKEN = process.env.SCAN_TOKEN || ''
const NO_VENTA = ['prueba']                 // no ocupan lugar ni son plata
const NO_PLATA = ['prueba', 'cortesia']     // ocupan lugar pero no son venta

// ───── Hora argentina ─────
// Argentina es UTC-3 todo el año y Render corre en UTC.
const HORAS_AR = 3
const aISO = d => d.toISOString().slice(0, 10)
const hoyAR = (d = new Date()) => aISO(new Date(d.getTime() - HORAS_AR * 3600 * 1000))
function comienzoDelDiaArgentino() {
  const aca = new Date(Date.now() - HORAS_AR * 3600 * 1000)
  return new Date(Date.UTC(aca.getUTCFullYear(), aca.getUTCMonth(), aca.getUTCDate(), HORAS_AR, 0, 0))
}
// "La noche" de un evento va del mediodía de su fecha al mediodía siguiente: el ingreso de la
// madrugada sigue contando para esa misma fecha.
const nocheDeHoy = (ahora = new Date()) => aISO(new Date(ahora.getTime() - HORAS_AR * 3600 * 1000 - 12 * 3600 * 1000))
const pesos = n => '$' + Number(n).toLocaleString('es-AR')
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
function cuandoDe(ev) {
  const d = new Date(ev.fecha + 'T12:00:00Z')
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}${ev.hora ? ` · ${ev.hora} h` : ''}`
}
const fechaCorta = ev => ev.fecha.slice(8, 10) + '/' + ev.fecha.slice(5, 7)

// ───── Precios ─────
// El precio de un tipo HOY (hora argentina): la primera etapa que todavía rige, o el precio base.
const precioVigente = (t, dia = hoyAR()) => (t.etapas || []).find(e => dia <= e.hasta)?.precio ?? t.precio
// Lo que paga el público por `cantidad` entradas y cómo se reparte (academia / cargo).
// Con precioIncluyeCargo el total es exacto (precio × cantidad) y el cargo sale de adentro.
function importes(precio, cantidad, pct) {
  if (SITIO.precioIncluyeCargo) {
    const total = precio * cantidad, subtotal = Math.round(total * 100 / (100 + pct))
    return { subtotal, cargo: total - subtotal, total }
  }
  const subtotal = precio * cantidad, cargo = Math.round(subtotal * pct / 100)
  return { subtotal, cargo, total: subtotal + cargo }
}
const finalDe = (precio, pct = CARGO_PCT) => importes(precio, 1, pct).total
// Para la página: el calendario de precios (finales) con la etapa que rige hoy marcada.
function etapasPublicas(t, dia = hoyAR()) {
  if (!t.etapas?.length) return {}
  const hoy = t.etapas.findIndex(e => dia <= e.hasta)
  return { etapas: t.etapas.map((e, i) => ({ hasta: e.hasta, nombre: e.nombre, final: finalDe(e.precio), vigente: i === hoy, paso: hoy === -1 || i < hoy })),
    finalDespues: finalDe(t.precio) }
}

// ───── Cartelera (en memoria; se recarga cada vez que el panel cambia algo) ─────
let EVENTOS = new Map()
async function cargarEventos() {
  const filas = await Evento.findAll({ order: [['fecha', 'ASC'], ['hora', 'ASC']] })
  EVENTOS = new Map(filas.map(f => [f.id, f.get({ plain: true })]))
  _ocCache = { t: 0, v: null }
}
const eventoDe = id => EVENTOS.get(String(id || ''))
const tipoDe = (ev, tipo) => ev?.tipos?.find(t => t.id === String(tipo || ''))
const noPaso = ev => ev.fecha >= nocheDeHoy()   // hasta el mediodía siguiente sigue "vigente"
const enFechaDeVenta = ev => !ev.ventaHasta || hoyAR() <= ev.ventaHasta   // después, solo en puerta
const vendibleOnline = ev => ev && Number(ev.publicado) !== 0 && Number(ev.ventaAbierta) !== 0 && noPaso(ev) && enFechaDeVenta(ev) && ev.tipos.length > 0
// El evento que se controla en la puerta por defecto: el de hoy, o el próximo.
function eventoActual() {
  const lista = [...EVENTOS.values()]
  return lista.find(e => e.fecha === nocheDeHoy()) || lista.find(e => e.fecha >= nocheDeHoy()) || lista[lista.length - 1] || null
}
const nombreDe = o => { const ev = eventoDe(o.evento); return { eventoNombre: ev?.nombre || o.evento, cuando: ev ? cuandoDe(ev) : '', tipoNombre: tipoDe(ev, o.tipo)?.nombre || o.tipo } }

// La portada con los datos del sitio puestos por el servidor: WhatsApp y Google no ejecutan JavaScript,
// así que el título y la descripción de la vista previa tienen que venir ya en el HTML.
const escAttr = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
// Una gala puede traer su PROPIA portada (temas/<tema>/index.html, diseño exclusivo); si no, va la del molde.
// Compra, panel, puerta y mails son siempre los del molde.
const PORTADA_TEMA = join(TEMA_DIR, 'index.html')
const PORTADA = readFileSync(existsSync(PORTADA_TEMA) ? PORTADA_TEMA : join(FRONT, 'index.html'), 'utf8')
  .replaceAll('%%NOMBRE%%', escAttr(SITIO.nombre))
  .replaceAll('%%DESCRIPCION%%', escAttr([SITIO.lema || SITIO.organiza, SITIO.direccion || SITIO.lugar].filter(Boolean).join(' · ') + '. Entradas online con QR al instante.'))
  .replaceAll('%%URL%%', escAttr(FRONTEND_URL))
app.get(['/', '/index.html'], (_req, res) => { res.set('Cache-Control', 'no-cache'); res.type('html').send(PORTADA) })

// Invitación para la familia (EPA, 03/12/2026, idea de una profe): si el tema trae invitacion.html y la ficha
// "invitacion", /invitacion arma la invitación (la patinadora pone a quién invita y su nombre) y
// /invitacion?para=…&de=… es la que abre el familiar. El título de la vista previa de WhatsApp sale ya armado
// ("Hola, Abuela Ana: Sofi te invita…"). No se guarda nada: los nombres viajan solo en el enlace.
const INVITACION_TEMA = join(TEMA_DIR, 'invitacion.html')
const INVITACION = SITIO.invitacion && existsSync(INVITACION_TEMA) ? readFileSync(INVITACION_TEMA, 'utf8').replaceAll('%%URL%%', () => escAttr(FRONTEND_URL)) : null
const nombreInvitacion = (s, max) => String(Array.isArray(s) ? s[0] : s ?? '').replace(/[\u0000-\u001f\u007f<>"`\\{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
if (INVITACION) app.get('/invitacion', (req, res) => {
  const para = nombreInvitacion(req.query.para, 40), de0 = nombreInvitacion(req.query.de, 30)
  const de = de0 && de0[0].toLocaleUpperCase('es') + de0.slice(1)   // "sofi te invita…" → "Sofi te invita…", como en la página
  const titulo = para && de ? SITIO.invitacion.saludo.replaceAll('{para}', () => para).replaceAll('{de}', () => de) : SITIO.invitacion.titulo
  const url = FRONTEND_URL + '/invitacion' + (para && de ? `?para=${encodeURIComponent(para)}&de=${encodeURIComponent(de)}` : '')
  res.set('Cache-Control', 'no-cache')
  res.type('html').send(INVITACION.replaceAll('%%TITULO%%', () => escAttr(titulo)).replaceAll('%%DESCRIPCION%%', () => escAttr(SITIO.invitacion.descripcion)).replaceAll('%%URL_INVITACION%%', () => escAttr(url)))
})

// La página y sus archivos. Las fotos casi no cambian: caché de un día. El HTML, siempre fresco.
// Primero los del tema del cliente (logo, fotos, colores); si no los tiene, los del molde.
const cacheEstatico = { setHeaders(res, ruta) {
  if (/\.(webp|jpg|jpeg|png|mp4|woff2|svg|ico)$/i.test(ruta)) res.set('Cache-Control', 'public, max-age=86400')
  else res.set('Cache-Control', 'no-cache')
} }
app.use('/assets', express.static(join(TEMA_DIR, 'assets'), cacheEstatico))
const TEMA_CSS = join(TEMA_DIR, 'tema.css')
app.get('/tema.css', (_req, res) => { res.set('Cache-Control', 'no-cache'); existsSync(TEMA_CSS) ? res.sendFile(TEMA_CSS) : res.type('css').send('') })
app.use(express.static(FRONT, cacheEstatico))

// ───── Seguridad ─────
// Firma HMAC del contenido del QR: no se puede falsificar sin el secreto.
function firmarQR(base) {
  const sig = createHmac('sha256', QR_SECRET).update(base).digest('hex').slice(0, 16)
  return `${base}::${sig}`
}
function verificarQR(codigo) {
  const parts = String(codigo).split('::')
  if (parts.length < 3) return null
  const sig = parts.pop()
  const base = parts.join('::')
  const esperado = createHmac('sha256', QR_SECRET).update(base).digest('hex').slice(0, 16)
  const a = Buffer.from(sig), b = Buffer.from(esperado)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return base // "ordenId::indice"
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function ipDe(req) {
  const cf = String(req.headers['cf-connecting-ip'] || '').trim()
  if (cf) return cf
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean)
  return xff[xff.length - 1] || req.socket.remoteAddress || 'x'   // el último lo agrega el proxy, no el cliente
}
// Límite simple por IP, en memoria.
function rateLimit({ windowMs, max, msg }) {
  const hits = new Map()
  return (req, res, next) => {
    const ip = ipDe(req), now = Date.now()
    let rec = hits.get(ip)
    if (!rec || now > rec.reset) { rec = { count: 0, reset: now + windowMs }; hits.set(ip, rec) }
    rec.count++
    if (hits.size > 50000) hits.clear()
    if (rec.count > max) return res.status(429).json({ error: msg || 'Demasiadas solicitudes. Probá en un momento.' })
    next()
  }
}

// ───── Sesiones del panel ─────
function hashPassword(password, salt) { return scryptSync(String(password), salt, 64).toString('hex') }
function verifyPassword(password, salt, hash) {
  const a = Buffer.from(hashPassword(password, salt), 'hex'), b = Buffer.from(hash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
// Token firmado (mini-JWT con HMAC), válido 12 h
function firmarToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 12 * 3600 * 1000 })).toString('base64url')
  const sig = createHmac('sha256', QR_SECRET).update(body).digest('base64url').slice(0, 32)
  return `${body}.${sig}`
}
function verificarToken(token) {
  const [body, sig] = String(token || '').split('.')
  if (!body || !sig) return null
  const esperado = createHmac('sha256', QR_SECRET).update(body).digest('base64url').slice(0, 32)
  const a = Buffer.from(sig), b = Buffer.from(esperado)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString())
    if (p.exp && Date.now() > p.exp) return null
    return p
  } catch { return null }
}
const tokenDeReq = req => verificarToken((req.headers.authorization || '').replace(/^Bearer /, ''))
const _activos = new Map()   // usuario → { activo, rol, t }: se consulta la base como mucho una vez por minuto
async function sigueActivo(p) {
  const c = _activos.get(p.usuario)
  if (c && Date.now() - c.t < 60000) return c.activo && c.rol === p.rol
  const u = await Usuario.findOne({ where: { usuario: p.usuario }, attributes: ['activo', 'rol'], raw: true }).catch(() => null)
  const v = { activo: Boolean(u) && Number(u.activo) !== 0, rol: u?.rol, t: Date.now() }   // MySQL lo devuelve como 0/1
  _activos.set(p.usuario, v)
  return v.activo && v.rol === p.rol
}
function requireAuth(roles) {
  return async (req, res, next) => {
    const p = tokenDeReq(req)
    if (!p) return res.status(401).json({ error: 'No autorizado' })
    if (roles && !roles.includes(p.rol)) return res.status(403).json({ error: 'Sin permiso' })
    if (!(await sigueActivo(p))) return res.status(401).json({ error: 'Este acceso está deshabilitado' })
    req.usuario = p
    next()
  }
}

// ───── QR e imágenes ─────
const QR_COLOR = { dark: '#111111', light: '#ffffff' }   // casi negro: lo leen bien hasta las cámaras malas
const urlQR = codigo => `/qr?c=${encodeURIComponent(codigo)}`
// La imagen se arma al vuelo desde el código firmado: el disco de Render se borra en cada deploy.
app.get('/qr', async (req, res) => {
  try {
    const codigo = String(req.query.c || '')
    if (!verificarQR(codigo)) return res.status(400).send('QR inválido')
    const png = await QRCode.toBuffer(codigo, { width: 440, margin: 2, color: QR_COLOR })
    res.set('Content-Type', 'image/png')
    res.set('Cache-Control', 'public, max-age=86400')
    res.send(png)
  } catch (e) {
    console.error('❌ Error generando QR al vuelo:', e?.message || e)
    res.status(500).send('Error generando QR')
  }
})
// Fotos de la cartelera (subidas desde el panel). Cada subida tiene id nuevo: se pueden cachear para siempre.
app.get('/img/:id', async (req, res) => {
  try {
    const im = await Imagen.findByPk(Number(req.params.id) || 0)
    if (!im) return res.sendStatus(404)
    res.set('Content-Type', im.tipo)
    res.set('Cache-Control', 'public, max-age=31536000, immutable')
    res.send(im.datos)
  } catch { res.sendStatus(500) }
})

// ═══════════════════════════════════════════════════════════════
//  CUPO (por evento y tipo de entrada)
//  Ocupan lugar las entradas pagadas (también las cortesías) y las compras
//  empezadas hace menos de RESERVA_MINUTOS, que todavía pueden pagarse.
// ═══════════════════════════════════════════════════════════════
async function ocupacion(eventoId, transaction) {
  const ev = eventoDe(eventoId)
  const corte = new Date(Date.now() - RESERVA_MINUTOS * 60 * 1000)
  const filas = await Orden.findAll({
    attributes: ['tipo', 'estado', 'metodo', [fn('SUM', col('cantidad')), 'cant']],
    where: {
      evento: eventoId, metodo: { [Op.notIn]: NO_VENTA },
      [Op.or]: [{ estado: 'pagada' }, { estado: 'pendiente', createdAt: { [Op.gte]: corte } }, ...(usaSala(ev) ? [RETENIDAS] : [])],
    },
    group: ['tipo', 'estado', 'metodo'], raw: true, transaction,
  })
  // Con sala, la capacidad de cada tipo son sus butacas (sin las que se guardó el organizador), no el cupo cargado.
  // También en las funciones que no son numeradas: la sala es la misma (en Rítmica, a las 21 h, sin las 28 reservadas).
  const deSala = SALA && ev ? cupoDeSala(SALA, ev) : null
  // Las cortesías ocupan lugar pero NO son venta (José, 19/11/2026): van aparte de las vendidas.
  const oc = Object.fromEntries((ev?.tipos || []).map(t => [t.id, { vendidas: 0, cortesias: 0, reservadas: 0, cupo: deSala ? (deSala[t.id] || 0) : t.cupo, libres: 0 }]))
  for (const f of filas) if (oc[f.tipo]) oc[f.tipo][f.estado !== 'pagada' ? 'reservadas' : f.metodo === 'cortesia' ? 'cortesias' : 'vendidas'] += Number(f.cant)
  for (const t of Object.values(oc)) t.libres = Math.max(0, t.cupo - t.vendidas - t.cortesias - t.reservadas)
  return oc
}

// RETENIDAS (con butacas, José, 19/11/2026): la compra online que llegó a la pantalla de pago (tiene su cobro: el papá
// ya recibió el CVU) guarda sus butacas aunque se le venza la hora sin que llegue la transferencia. Un banco que
// demora no es culpa del papá, y si las butacas se soltaban solas perdía las que eligió. Quedan así hasta que:
// llega el pago (se emite con esas mismas), la organización revisa el caso y las libera desde el panel, o la misma
// persona vuelve a comprar y elige otras. Las que nunca llegaron al cobro no guardan nada después de la hora.
const RETENIDAS = { metodo: 'chytapay', butacas: { [Op.ne]: null }, paymentId: { [Op.ne]: null }, estado: { [Op.in]: ['pendiente', 'abandonada'] }, liberadaEn: null }
const retenida = o => Boolean(SALA && o.butacas && o.metodo === 'chytapay' && o.paymentId && ['pendiente', 'abandonada'].includes(o.estado) && !o.liberadaEn)
const aTiempo = (o, corte = new Date(Date.now() - RESERVA_MINUTOS * 60000)) => o.estado === 'pendiente' && new Date(o.createdAt) >= corte

// Butacas que no se pueden vender: las de compras pagadas (también cortesías y puntos de venta), las de compras
// empezadas que todavía están a tiempo de pagarse y las retenidas. Las devueltas y las liberadas quedan libres.
// excepto: una compra que no cuenta (la que se está confirmando). deLaPersona: { dni, email } cuyas compras
// online sin pagar tampoco cuentan (vuelve a elegir: las que tenía se liberan al crear la nueva).
async function butacasTomadas(eventoId, { transaction, excepto, deLaPersona } = {}) {
  const corte = new Date(Date.now() - RESERVA_MINUTOS * 60 * 1000)
  const filas = await Orden.findAll({
    attributes: ['id', 'butacas', 'estado', 'metodo', 'nombre', 'dni', 'email', 'vendedor', 'createdAt', 'paymentId', 'liberadaEn'],
    where: { evento: eventoId, butacas: { [Op.ne]: null }, metodo: { [Op.notIn]: NO_VENTA },
      [Op.or]: [{ estado: 'pagada' }, { estado: 'pendiente', createdAt: { [Op.gte]: corte } }, ...(SALA ? [RETENIDAS] : [])] },
    raw: true, transaction,
  })
  const m = new Map()
  for (const o of filas) {
    if (o.id === excepto) continue
    if (deLaPersona && o.estado !== 'pagada' && o.metodo === 'chytapay' && o.dni === deLaPersona.dni && o.email === deLaPersona.email) continue
    for (const b of butacasDe(o)) m.set(b, o)
  }
  return m
}

// Revisa (con el bloqueo tomado) que las butacas pedidas estén libres y las aparta para esta compra.
// cortesia: puede usar las que el organizador se guardó (dejan de estar guardadas). reemplazar: la misma
// persona vuelve a elegir; sus compras online sin pagar de este evento se dan por abandonadas.
// cliente: el navegador que compra; las que él apartó al tocarlas son suyas, las que apartaron los demás no se
// pueden comprar (tampoco desde la boletería ni como cortesía: sin cliente, cualquier apartada está ocupada).
async function apartarButacas(ev, datos, { cortesia = false, reemplazar = false, cliente = null } = {}, transaction) {
  const pedidas = butacasDe(datos)
  const persona = reemplazar ? { dni: datos.dni, email: datos.email } : null
  const tomadas = await butacasTomadas(ev.id, { transaction, deLaPersona: persona })
  const bloq = new Set(ev.bloqueadas || []), resv = new Set(ev.reservadas || [])   // las reservadas, ni como cortesía
  const ajenas = new Set(APARTADAS.deOtros(ev.id, cliente))
  const ocupadas = pedidas.filter(b => tomadas.has(b) || resv.has(b) || ajenas.has(b) || (!cortesia && bloq.has(b)))
  if (ocupadas.length) {
    const quien = ocupadas.length === 1 ? `La butaca ${etiquetaDe(ocupadas[0])} ya no está libre` : `Las butacas ${resumenButacas(SALA, ocupadas)} ya no están libres`
    // `sala`: todo lo que no está libre en este momento, para que la compra repinte el plano entero y no se vuelva a
    // elegir algo que ya se fue (en la apertura de la venta el plano de cada uno queda viejo en segundos).
    return { status: 409, error: `${quien}: alguien la${ocupadas.length === 1 ? '' : 's'} eligió recién. Elegí otra${ocupadas.length === 1 ? '' : 's'}.`, ocupadas,
      sala: [...new Set([...tomadas.keys(), ...resv, ...ajenas, ...(cortesia ? [] : bloq)])] }
  }
  if (persona) {
    // También las retenidas: es la misma persona eligiendo otras (si las quería, elegía esas mismas).
    const [n] = await Orden.update({ estado: 'abandonada', liberadaEn: new Date(), liberadaPor: 'comprador' }, { transaction, where: { evento: ev.id, metodo: 'chytapay',
      estado: { [Op.in]: ['pendiente', 'abandonada'] }, liberadaEn: null, dni: persona.dni, email: persona.email, butacas: { [Op.ne]: null } } })
    if (n) console.log(`🔁 ${persona.email} volvió a elegir butacas: ${n} compra(s) sin pagar liberada(s)`)
  }
  const usadas = pedidas.filter(b => bloq.has(b))
  if (usadas.length) {
    const fila = await Evento.findByPk(ev.id, { transaction })
    fila.bloqueadas = (fila.bloqueadas || []).filter(b => !usadas.includes(b))
    await fila.save({ transaction })
    ev.bloqueadas = fila.bloqueadas   // la cartelera en memoria también (se recarga entera al terminar)
  }
  return {}
}

// Una compra a la vez por función cuenta el cupo (o mira las butacas) y crea la orden: se traba la fila del evento
// con FOR UPDATE y la traba dura hasta que la transacción se confirma. Antes era GET_LOCK y se soltaba en el
// `finally`, ANTES del commit: la compra siguiente miraba la sala sin ver la recién guardada y podía tomar la misma
// butaca (o pasar el cupo). La prueba de carga del 13/11/2026 (herramientas/prueba-carga.mjs) lo encontró: 2 butacas
// dobles con 300 compras a la vez. Por función, además, las de las 16, 18 y 21 h no se esperan entre sí.
// Va primero en la transacción: el resto de las lecturas (la "foto" de REPEATABLE READ) se hace ya con la traba.
async function conCupo(eventoId, trabajo) {
  return sequelize.transaction(async transaction => {
    await sequelize.query('SELECT id FROM eventos WHERE id = ? FOR UPDATE', { replacements: [eventoId], type: QueryTypes.SELECT, transaction })
    return trabajo(transaction)
  })
}
// Valida evento, tipo y cantidad, y crea la orden si hay lugar. Devuelve { orden } o { error, status }.
async function crearOrdenConCupo(datos, opciones = {}) {
  const r = await conCupo(datos.evento, async transaction => {
    const ev = eventoDe(datos.evento)
    // Con sala, lo que manda es que cada butaca esté libre (es el cupo, butaca por butaca).
    if (usaSala(ev)) {
      if (butacasDe(datos).length !== datos.cantidad) return { status: 400, error: 'Elegí las butacas en el plano.' }
      const r = await apartarButacas(ev, datos, opciones, transaction)
      if (r.error) return r
      const orden = await Orden.create(datos, { transaction })
      return { orden }
    }
    const oc = await ocupacion(datos.evento, transaction)
    const libres = oc[datos.tipo]?.libres ?? 0
    if (libres < datos.cantidad) {
      const que = tipoDe(eventoDe(datos.evento), datos.tipo)?.nombre.toLowerCase() || 'entradas'
      return { status: 409, error: libres > 0 ? `Quedan ${libres} (${que}).` : `Se agotaron (${que}).` }
    }
    const orden = await Orden.create(datos, { transaction })
    return { orden }
  })
  // El plano público se vuelve a armar recién con la compra ya confirmada (si no, podía guardarse 3 s sin ella).
  if (r.orden || r.ocupadas) sinCacheSala(datos.evento)
  return r
}
// online: el evento tiene que estar publicado y con venta abierta. Punto de venta y cortesías: alcanza
// con que no haya pasado (en la boletería se vende aunque online esté cerrado).
function validarCompra(body, { maximo = MAX_ENTRADAS, online = true } = {}) {
  const ev = eventoDe(body.evento)
  if (!ev) return { error: 'Elegí la fecha.' }
  if (online ? !vendibleOnline(ev) : !noPaso(ev)) return { error: 'La venta para esa fecha no está abierta.' }
  // Con sala, lo que se compra son las butacas elegidas: la cantidad y el tipo salen de ellas.
  let butacas = null
  if (usaSala(ev)) {
    const r = butacasPedidas(ev, body.butacas, maximo)
    if (r.error) return r
    butacas = r.butacas
    body = { ...body, tipo: r.tipo, cantidad: butacas.length }
  }
  const t = tipoDe(ev, body.tipo)
  if (!t) return { error: 'Elegí el tipo de entrada.' }
  const cantidad = parseInt(body.cantidad, 10)
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > maximo) return { error: `La cantidad va de 1 a ${maximo}.` }
  const nombre = String(body.nombre || '').trim().replace(/\s+/g, ' ')
  const email = String(body.email || '').trim().toLowerCase()
  const dni = String(body.dni || '').replace(/\D/g, '')
  if (nombre.length < 3) return { error: 'Falta tu nombre y apellido.' }
  if (nombre.length > 80 || !/^[\p{L}][\p{L}\p{M} '’.-]*$/u.test(nombre)) return { error: 'Revisá el nombre: solo letras y espacios.' }
  if (email.length > 120 || !/^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]{2,}$/.test(email)) return { error: 'Revisá el email: ahí te llegan las entradas.' }
  if (dni.length < 7 || dni.length > 9) return { error: 'Revisá el DNI (solo números).' }
  // De qué patinadora son familia (si la ficha lo pide): obligatorio en la compra online; en la boletería, si lo cargan.
  const campo = SITIO.familiaDe
  const familiaDe = campo ? String(body.familiaDe || '').trim().replace(/\s+/g, ' ').replace(/[<>"`]/g, '').slice(0, 120) : ''
  if (campo && online && campo.obligatorio && familiaDe.length < 2) return { error: `Completá: ${campo.etiqueta}` }
  return { evento: ev.id, tipo: t.id, cantidad, nombre, email, dni, precio: precioVigente(t), ...(familiaDe ? { familiaDe } : {}), ...(butacas ? { butacas: butacas.join(',') } : {}) }
}
// Las butacas que pide la página o el panel: que existan, que no se repitan y que sean todas del mismo tipo
// (una compra es de un solo tipo de entrada: las de otra zona, con otro precio, se compran aparte).
function butacasPedidas(ev, crudas, maximo) {
  if (!ev.tipos?.length) return { error: 'Esta fecha todavía no tiene entradas a la venta.' }
  const butacas = leerButacas(crudas, SALA)
  if (!butacas) return { error: 'Alguna de las butacas elegidas no existe. Volvé a elegirlas en el plano.' }
  if (!butacas.length) return { error: 'Elegí tus butacas en el plano.' }
  if (butacas.length > maximo) return { error: `Podés elegir hasta ${maximo} butacas por compra.` }
  const tipos = new Set(butacas.map(b => tipoDeButaca(SALA, ev, b)))
  if (tipos.size > 1) return { error: 'Elegiste butacas de zonas con distinto precio: compralas por separado.' }
  return { butacas, tipo: [...tipos][0] }
}

// ═══════════════════════════════════════════════════════════════
//  EMAIL
// ═══════════════════════════════════════════════════════════════
let _transporter = null
async function getTransporter() {
  if (_transporter) return _transporter
  if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
    _transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
      tls: { rejectUnauthorized: false },
    })
    console.log(`📮 Email: Gmail (${process.env.EMAIL_USER})`)
  } else {
    // Sin credenciales: Ethereal (solo vista previa, no llega a ninguna bandeja)
    const cuenta = await nodemailer.createTestAccount()
    _transporter = nodemailer.createTransport({ host: 'smtp.ethereal.email', port: 587, secure: false, auth: { user: cuenta.user, pass: cuenta.pass } })
    console.log('📮 Email: Ethereal (vista previa)')
  }
  return _transporter
}
const remitente = () => `"${SITIO.nombre.replace(/"/g, '')}" <${process.env.EMAIL_USER || EVENTO_MAIL_FROM}>`
const LOGO_MAIL = existsSync(join(TEMA_DIR, 'assets', 'mail-logo.png')) ? join(TEMA_DIR, 'assets', 'mail-logo.png') : join(FRONT, 'assets', 'mail-logo.png')
const primerNombre = n => escapeHtml(String(n || '').split(' ')[0])
const cuantasEntradas = (orden) => orden.cantidad === 1 ? '1 entrada' : `${orden.cantidad} entradas`

const MC = SITIO.mail   // colores del mail del tema (sitio.json → "mail")
const botonMail = `background:${MC.acento};color:${MC.acentoTexto};text-decoration:none;`
function encabezadoMail(ev) {
  const logo = existsSync(LOGO_MAIL) ? `<img src="cid:logo" width="110" height="110" alt="" style="display:block;margin:0 auto 10px;border-radius:50%;">` : ''
  // La franja va en celdas con fondo (no con degradé): así se ve igual en Gmail, Outlook y el celular.
  const franja = MC.franja.length ? `
      <tr><td style="padding:0;font-size:0;line-height:0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        ${MC.franja.map(c => `<td height="6" style="height:6px;background:${c};font-size:0;line-height:0;">&nbsp;</td>`).join('')}
      </tr></table></td></tr>` : ''
  return `
      <tr><td align="center" style="background:${MC.encabezado};padding:26px 20px 22px;">
        ${logo}
        <div style="font:800 13px/1.4 Arial,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:${MC.sobrecabeza};">${escapeHtml(SITIO.nombre)}</div>
        <div style="font:700 20px/1.3 Arial,sans-serif;color:#ffffff;margin-top:6px;">${escapeHtml(ev?.nombre || '')}</div>
        <div style="font:400 14px/1.5 Arial,sans-serif;color:#d9d3e8;margin-top:4px;">${escapeHtml(ev ? cuandoDe(ev) : '')}</div>
      </td></tr>${franja}`
}
const adjuntoLogo = () => existsSync(LOGO_MAIL) ? [{ filename: 'logo.png', path: LOGO_MAIL, cid: 'logo' }] : []

// Mail para el que quedó a mitad de camino. Se manda UNA sola vez por persona.
async function enviarMailPendiente(orden) {
  const t = await getTransporter()
  const ev = eventoDe(orden.evento)
  // Con butacas retenidas, el botón lleva a la compra con esas butacas elegidas como suyas.
  const guardadas = retenida(orden)
  const ayuda = SITIO.ayudaWhatsapp ? `
        <div style="background:#f4f1f8;border-radius:12px;padding:16px;text-align:center;margin-top:18px;">
          <p style="margin:0 0 10px;font-size:14px;">¿Preferís que te demos una mano?</p>
          <a href="https://wa.me/${SITIO.ayudaWhatsapp}?text=${encodeURIComponent(`Hola, empecé a comprar entradas para ${ev?.nombre || SITIO.nombre} a nombre de ${orden.nombre} y quiero consultar por el pago.`)}"
             style="background:#25D366;color:#fff;text-decoration:none;font-weight:700;padding:11px 26px;border-radius:24px;display:inline-block;font-size:14px;">Escribinos por WhatsApp</a>
        </div>` : ''
  await t.sendMail({
    from: remitente(), to: orden.email,
    subject: `Tus entradas para ${ev?.nombre || SITIO.nombre}: todavía no nos llegó el pago`,
    attachments: adjuntoLogo(),
    html: `
  <div style="background:#f1eef5;padding:22px 12px;font-family:Arial,sans-serif;color:#1d1830;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden;">
      ${encabezadoMail(ev)}
      <tr><td style="padding:26px;">
        <p style="font-size:16px;margin:0 0 12px;">Hola ${primerNombre(orden.nombre)}:</p>
        <p style="font-size:15px;line-height:1.6;margin:0 0 14px;">Empezaste a comprar <b>${cuantasEntradas(orden)}</b> y todavía no nos llegó la transferencia.${guardadas ? ` Tus butacas (<b>${escapeHtml(resumenButacas(SALA, butacasDe(orden)))}</b>) <b>siguen guardadas a tu nombre</b>.` : ''}</p>
        <div style="background:#f4f1f8;border-radius:12px;padding:14px 16px;margin:0 0 14px;">
          <p style="font-size:15px;line-height:1.6;margin:0;"><b>¿Ya transferiste?</b> No lo hagas de nuevo. A veces el banco demora la transferencia: apenas se acredite, te mandamos las entradas a este correo. Si pasa más de una hora y no te llegaron, escribinos y lo ubicamos.</p>
        </div>
        <p style="font-size:15px;line-height:1.6;margin:0;"><b>¿No llegaste a pagar?</b> Podés retomar la compra${guardadas ? ' con esas mismas butacas (poné el mismo email y DNI)' : ''}. Se paga por transferencia desde la app de tu banco o de tu billetera: <b>transferí desde una cuenta a tu nombre</b>, con el DNI que pusiste en la compra.</p>
        <div style="text-align:center;margin:24px 0 4px;">
          <a href="${FRONTEND_URL}/comprar?evento=${encodeURIComponent(orden.evento)}${guardadas ? `&orden=${encodeURIComponent(orden.id)}&butacas=${encodeURIComponent(orden.butacas)}` : ''}" style="${botonMail}font-weight:800;padding:14px 32px;border-radius:30px;display:inline-block;">Retomar mi compra</a>
        </div>${ayuda}
        <p style="font-size:12px;color:#7d7590;margin:22px 0 0;text-align:center;">Si ya te llegaron las entradas, ignorá este mensaje.</p>
      </td></tr>
    </table>
  </div>`,
  })
  console.log(`✉️ Recordatorio enviado a ${orden.email} (${cuantasEntradas(orden)})`)
}

// Mail con las entradas. Los QR van adjuntos (cid): muchos correos bloquean imágenes externas.
async function enviarMailEntradas(orden, entradas) {
  const t = await getTransporter()
  const ev = eventoDe(orden.evento)
  const tipo = tipoDe(ev, orden.tipo) || { nombre: orden.tipo }
  const attachments = []
  for (const [i, e] of entradas.entries()) {
    attachments.push({ filename: `entrada-${i + 1}.png`, content: await QRCode.toBuffer(e.codigo, { width: 480, margin: 2, color: QR_COLOR }), cid: `qr${i}` })
  }
  attachments.push(...adjuntoLogo())
  const nombreEv = ev?.nombre || orden.evento, cuando = ev ? cuandoDe(ev) : ''
  const invitacion = orden.metodo === 'cortesia'   // cortesía: el mail no habla de "compra"

  const qrsHtml = entradas.map((e, i) => `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
          <tr><td align="center" style="background:#ffffff;border:3px solid ${MC.franja.length ? MC.franja[i % MC.franja.length] : '#1d1830'};border-radius:14px;padding:18px 14px;">
            <div style="font:800 13px/1.3 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:${MC.titulos};">${escapeHtml(nombreEv)} · ${ev ? fechaCorta(ev) : ''}</div>
            <div style="font:700 13px/1.3 Arial,sans-serif;color:#3a334d;margin-top:4px;">${escapeHtml(tipo.nombre)} · ${i + 1} de ${orden.cantidad}</div>
            ${e.butaca ? `<div style="font:800 20px/1.3 Arial,sans-serif;color:#1d1830;margin-top:8px;">${escapeHtml(etiquetaDe(e.butaca))}</div>` : ''}
            <img src="cid:qr${i}" width="240" height="240" alt="Código QR de la entrada ${i + 1}" style="display:block;margin:12px auto 8px;">
            <div style="font:400 10px/1.4 Consolas,monospace;color:#9a9a9a;word-break:break-all;max-width:320px;margin:auto;">${escapeHtml(e.codigo)}</div>
          </td></tr>
        </table>`).join('')
  const puertas = ev?.puertas ? `<br>Apertura de puertas: <b>${escapeHtml(ev.puertas)}</b>` : ''
  // La hora de puertas también en "Cómo entrar" (EPA, José 01/12/2026: que quede claro que se abren a las 19 h)
  const showHora = ev?.hora ? ev.hora.replace(/:00$/, '') + ' h' : ''
  const puertasLi = ev?.puertas ? `<li>Las puertas se abren a las <b>${escapeHtml(ev.puertas)}</b>${showHora ? ` y el show empieza a las <b>${escapeHtml(showHora)}</b>` : ''}.</li>` : ''
  const artistas = ev?.artistas?.length ? `<br>${escapeHtml(ev.artistas.join(' · '))}` : ''
  const sus = entradas.map(e => e.butaca).filter(Boolean)
  // En una función de la sala que no es numerada, se dice que la ubicación es por orden de llegada (si no, el papá
  // busca su butaca en el mail).
  const butacasTxt = sus.length ? resumenButacas(SALA, sus) : SALA && ev && !usaSala(ev) ? 'Ubicación por orden de llegada' : ''
  // Pagó cuando sus butacas ya se habían vendido (la transferencia llegó tarde): se le dieron otras.
  const cambiadas = orden._butacasAntes ? `Tu pago llegó cuando las butacas que habías elegido (${resumenButacas(SALA, orden._butacasAntes.split(','))}) ya no estaban libres: te asignamos las mejores que quedaban.` : ''

  const html = `
  <div style="background:#f1eef5;padding:22px 12px;font-family:Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden;">
      ${encabezadoMail(ev)}
      <tr><td style="padding:26px 26px 6px;">
        <div style="font:800 20px/1.3 Arial,sans-serif;color:#1d1830;">${invitacion ? '¡Hola' : '¡Listo'}, ${primerNombre(orden.nombre)}!</div>
        <p style="font:400 15px/1.6 Arial,sans-serif;color:#3a334d;margin:10px 0 0;">${invitacion ? `${escapeHtml(SITIO.organiza || SITIO.nombre)} te invita.` : 'Tu compra se confirmó.'} Abajo ${orden.cantidad > 1 ? `están tus <b>${cuantasEntradas(orden)}</b>, cada una con su QR` : `está tu <b>entrada</b> con su QR`}. Cada QR sirve para entrar <b>una vez</b>, solo el <b>${escapeHtml(cuando)}</b>.</p>
        ${cambiadas ? `<p style="font:700 14px/1.6 Arial,sans-serif;color:#8a2a2a;margin:10px 0 0;">${escapeHtml(cambiadas)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:16px 26px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1f8;border-radius:12px;">
          <tr><td style="padding:14px 18px;font:400 14px/1.8 Arial,sans-serif;color:#3a334d;">
            <b>${escapeHtml(nombreEv)}</b> · ${escapeHtml(cuando)}${artistas}<br>
            <b>${escapeHtml(tipo.nombre)}</b>${butacasTxt ? ` · <b>${escapeHtml(butacasTxt)}</b>` : ''}<br>
            ${escapeHtml(SITIO.lugar)}${SITIO.direccion ? '<br>' + escapeHtml(SITIO.direccion) : ''}${puertas}
          </td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:22px 26px 0;">${qrsHtml}</td></tr>
      <tr><td style="padding:4px 26px 0;">
        <div style="font:800 12px/1.2 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:${MC.titulos};margin-bottom:8px;">Cómo entrar</div>
        <ul style="font:400 14px/1.7 Arial,sans-serif;color:#3a334d;margin:0;padding-left:20px;">
          ${puertasLi}
          <li>Mostrá el QR en la puerta, desde el celular o impreso. <b>Hacele una captura</b>: en el lugar puede no haber señal.</li>
          <li>Cada persona necesita su propio QR.</li>
          <li>Si se te pierde este mail, entrá a <b>Mis entradas</b> con tu email y tu DNI.</li>
        </ul>
      </td></tr>
      <tr><td align="center" style="padding:22px 26px 6px;">
        <a href="${FRONTEND_URL}/mis-entradas" style="display:inline-block;${botonMail}font:800 15px/1 Arial,sans-serif;padding:14px 30px;border-radius:999px;">Ver mis entradas</a>
      </td></tr>
      <tr><td align="center" style="padding:18px 26px 26px;">
        <div style="font:400 12px/1.6 Arial,sans-serif;color:#7d7590;">${escapeHtml(SITIO.nombre)}${SITIO.lema ? ' · ' + escapeHtml(SITIO.lema) : ''}<br>N° de compra: ${escapeHtml(orden.id)}</div>
      </td></tr>
    </table>
  </div>`

  const texto = `${invitacion ? '¡Hola' : '¡Listo'}, ${String(orden.nombre || '').split(' ')[0]}!

${invitacion ? `${SITIO.organiza || SITIO.nombre} te invita` : 'Tu compra se confirmó'}: ${cuantasEntradas(orden)} · ${tipo.nombre}.${butacasTxt ? `\n${sus.length ? 'Butacas: ' : ''}${butacasTxt}` : ''}${cambiadas ? `\n${cambiadas}` : ''}
${nombreEv} · ${cuando}
${SITIO.lugar}${SITIO.direccion ? ' · ' + SITIO.direccion : ''}${ev?.puertas ? `\nApertura de puertas: ${ev.puertas}` : ''}

Los QR van adjuntos a este mail. Mostralos en la puerta desde el celular o impresos. Cada QR sirve una sola vez, solo esa fecha.
Si no ves las imágenes, entrá a ${FRONTEND_URL}/mis-entradas con tu email y tu DNI.

N° de compra: ${orden.id}`

  const info = await t.sendMail({
    from: remitente(), to: orden.email,
    subject: invitacion ? `Tu invitación para ${nombreEv} (${ev ? fechaCorta(ev) : ''})`
      : orden.cantidad > 1 ? `Tus ${cuantasEntradas(orden)} para ${nombreEv} (${ev ? fechaCorta(ev) : ''})` : `Tu entrada para ${nombreEv} (${ev ? fechaCorta(ev) : ''})`,
    text: texto, html, attachments,
  })
  const vista = nodemailer.getTestMessageUrl(info)
  console.log(vista ? `📧 Mail (vista previa): ${vista}` : `📧 Mail enviado a ${orden.email}`)
  return vista || null
}

// ═══════════════════════════════════════════════════════════════
//  MAIL DE BIENVENIDA del día del show (EPA, 27/11/2026): cuando en la puerta escanean la primera entrada de una
//  compra, al comprador le llega un saludo con su nombre, unas palabras del show y el cronograma (sitio.json →
//  "bienvenida" y "cronograma"). Sin "bienvenida" en la ficha, no se manda nada.
// ═══════════════════════════════════════════════════════════════
// El primer nombre como se escribe ("MARÍA JOSÉ" o "maría" → "María"): el mail lo saluda por su nombre.
function nombreLindo(n) {
  const p = String(n || '').trim().split(/\s+/)[0] || ''
  return p === p.toUpperCase() || p === p.toLowerCase() ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p
}
function cronogramaMailHtml() {
  const c = SITIO.cronograma
  if (!c) return ''
  // El saludo final (un solo "número" sin numerar) va con su hora en el color de los títulos: cierra el cronograma.
  // La apertura de puertas no va: el mail llega cuando ya entraron.
  const bloques = c.bloques.filter(b => !b.puertas).map(b => { const final = b.numeros.length === 1 && !b.numeros[0].n; return `
        <tr><td style="padding:0 0 10px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f4fb;border-radius:12px;">
            <tr>
              <td width="74" valign="top" style="padding:14px 0 12px 12px;">
                <div style="background:${final ? MC.titulos : MC.acento};color:${final ? '#ffffff' : MC.acentoTexto};font:800 14px/1 Arial,sans-serif;padding:8px 0;border-radius:999px;text-align:center;">${escapeHtml(b.hora)}</div>
              </td>
              <td valign="top" style="padding:10px 14px 8px 12px;">
                ${b.numeros.map(x => `<div style="padding:4px 0 6px;">
                  <div style="font:700 15px/1.35 Arial,sans-serif;color:#1d1830;">${x.n ? `<span style="color:${MC.titulos};">${x.n}.</span> ` : ''}${escapeHtml(x.titulo)}</div>
                  ${x.grupo || x.sede ? `<div style="font:400 13px/1.4 Arial,sans-serif;color:#6f6886;">${escapeHtml([x.grupo, x.sede].filter(Boolean).join(' · '))}</div>` : ''}
                </div>`).join('')}
              </td>
            </tr>
          </table>
        </td></tr>` }).join('')
  return `
      <tr><td style="padding:22px 26px 0;">
        <div style="font:800 12px/1.2 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:${MC.titulos};margin-bottom:10px;">${escapeHtml(c.titulo)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${bloques}</table>
      </td></tr>`
}
const cronogramaMailTexto = () => !SITIO.cronograma ? '' : `${SITIO.cronograma.titulo.toUpperCase()}\n` + SITIO.cronograma.bloques.filter(b => !b.puertas).map(b =>
  b.numeros.map(x => `${b.hora} · ${x.n ? x.n + '. ' : ''}${x.titulo}${x.grupo || x.sede ? ` (${[x.grupo, x.sede].filter(Boolean).join(' · ')})` : ''}`).join('\n')).join('\n')

// El croquis del lugar (sitio.json → "croquis"): la imagen va adjunta en línea y lleva a la sección animada de la página
const CROQUIS_MAIL = SITIO.croquis && existsSync(join(TEMA_DIR, SITIO.croquis.imagen)) ? join(TEMA_DIR, SITIO.croquis.imagen) : null
if (SITIO.croquis && !CROQUIS_MAIL) console.warn(`⚠️ sitio.json, croquis: no está la imagen ${SITIO.croquis.imagen} (el mail sale sin croquis)`)
function croquisMailHtml() {
  if (!CROQUIS_MAIL) return ''
  const c = SITIO.croquis, url = `${FRONTEND_URL}/#croquis`
  return `
      <tr><td style="padding:12px 26px 0;">
        <div style="font:800 12px/1.2 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:${MC.titulos};margin-bottom:8px;">${escapeHtml(c.titulo)}</div>
        ${c.texto ? `<p style="font:400 14px/1.55 Arial,sans-serif;color:#3a334d;margin:0 0 10px;">${escapeHtml(c.texto)}</p>` : ''}
        <a href="${url}" style="text-decoration:none;"><img src="cid:croquis" width="528" alt="${escapeHtml(c.titulo)}" style="display:block;width:100%;max-width:528px;height:auto;border:0;border-radius:12px;"></a>
        ${c.enlace ? `<p style="margin:8px 0 0;font:700 13px/1.4 Arial,sans-serif;"><a href="${url}" style="color:${MC.acento};text-decoration:none;">${escapeHtml(c.enlace)} →</a></p>` : ''}
      </td></tr>`
}

async function enviarMailBienvenida(orden) {
  const b = SITIO.bienvenida
  const t = await getTransporter()
  const ev = eventoDe(orden.evento)
  const nombre = nombreLindo(orden.nombre)
  // Los adornos de la ficha en los colores del logo: ✦ dorado y ♥ rosa (como texto, no emoji: se ven en cualquier correo)
  const adornar = s => s.replace(/✦/g, '<span style="color:#f0b429;">✦</span>').replace(/♥︎?/g, `<span style="color:${MC.acento};">♥︎</span>`)
  const conNombre = s => adornar(escapeHtml(s).replaceAll('{nombre}', escapeHtml(nombre)))
  const despues = [
    b.cierre && `<p style="font:400 15px/1.65 Arial,sans-serif;color:#3a334d;margin:0;">${conNombre(b.cierre)}</p>`,
    b.remate && `<p style="font:800 21px/1.35 Arial,sans-serif;color:${MC.titulos};margin:16px 0 0;">${conNombre(b.remate)}</p>`,
    b.firma && `<p style="font:400 15px/1.55 Arial,sans-serif;color:#3a334d;margin:16px 0 0;">${b.firma.map(conNombre).join('<br>')}</p>`,
    b.despedida && `<p style="font:italic 700 15px/1.5 Georgia,'Times New Roman',serif;color:${MC.acento};margin:18px 0 0;padding-top:14px;border-top:1px solid #ece7f3;">${conNombre(b.despedida)}</p>`,
  ].filter(Boolean).join('')
  const instagram = SITIO.instagram ? `
      <tr><td align="center" style="padding:20px 26px 0;">
        <a href="https://www.instagram.com/${encodeURIComponent(SITIO.instagram)}/" style="display:inline-block;${botonMail}font:800 14px/1 Arial,sans-serif;padding:13px 26px;border-radius:999px;">Compartí la noche en Instagram</a>
      </td></tr>` : ''
  const html = `
  <div style="background:#f1eef5;padding:22px 12px;font-family:Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:auto;background:#ffffff;border-radius:16px;overflow:hidden;">
      ${encabezadoMail(ev)}
      <tr><td style="padding:26px 26px 0;">
        <div style="font:800 24px/1.3 Arial,sans-serif;color:#1d1830;">${conNombre(b.titulo)}</div>
        ${b.parrafos.map(p => `<p style="font:400 15px/1.65 Arial,sans-serif;color:#3a334d;margin:12px 0 0;">${conNombre(p)}</p>`).join('')}
      </td></tr>
      ${cronogramaMailHtml()}
      ${croquisMailHtml()}
      ${despues ? `<tr><td style="padding:12px 26px 0;">${despues}</td></tr>` : ''}
      ${instagram}
      <tr><td align="center" style="padding:22px 26px 26px;">
        <div style="font:400 12px/1.6 Arial,sans-serif;color:#7d7590;">${escapeHtml(SITIO.nombre)}${SITIO.lema ? ' · ' + escapeHtml(SITIO.lema) : ''}</div>
      </td></tr>
    </table>
  </div>`
  const conNombreTxt = s => s.replaceAll('{nombre}', nombre)
  const croquisTxt = CROQUIS_MAIL ? `${SITIO.croquis.titulo.toUpperCase()}\n${SITIO.croquis.texto ? SITIO.croquis.texto + '\n' : ''}${FRONTEND_URL}/#croquis` : ''
  const texto = [b.titulo, ...b.parrafos, cronogramaMailTexto(), croquisTxt, b.cierre, b.remate, b.firma?.join('\n'), b.despedida]
    .filter(Boolean).map(conNombreTxt).join('\n\n')
  const adjuntos = [...adjuntoLogo(), ...(CROQUIS_MAIL ? [{ filename: 'croquis.jpg', path: CROQUIS_MAIL, cid: 'croquis' }] : [])]
  const info = await t.sendMail({ from: remitente(), to: orden.email, subject: conNombreTxt(b.asunto), text: texto, html, attachments: adjuntos })
  const vista = nodemailer.getTestMessageUrl(info)
  console.log(vista ? `💌 Bienvenida (vista previa): ${vista}` : `💌 Bienvenida enviada a ${orden.email}`)
}

// La manda el que logra marcar la compra (atómico): con cuatro QR escaneados a la vez, sale una sola. Va en segundo
// plano, así la puerta no espera al correo. Si el envío falla, se desmarca y sale con la próxima entrada que pase.
async function darBienvenida(orden) {
  if (!SITIO.bienvenida || !orden?.email) return
  try {
    const [marcada] = await Orden.update({ bienvenidaEn: new Date() }, { where: { id: orden.id, bienvenidaEn: null } })
    if (!marcada) return
    try { await enviarMailBienvenida(orden) } catch (e) {
      await Orden.update({ bienvenidaEn: null }, { where: { id: orden.id } }).catch(() => {})
      throw e
    }
  } catch (e) {
    console.error(`⚠️ No se pudo mandar la bienvenida de ${orden.id}:`, e?.message || e)
  }
}

// ═══════════════════════════════════════════════════════════════
//  EMITIR LAS ENTRADAS de una orden ya pagada (un QR por entrada)
// ═══════════════════════════════════════════════════════════════
async function emitirEntradas(orden, { mandarMail = true } = {}) {
  const filas = [], sus = butacasDe(orden)
  for (let i = 1; i <= orden.cantidad; i++) {
    const base = `${orden.id}::${i}`
    filas.push({ orden_id: orden.id, evento: orden.evento, indice: i, tipo: orden.tipo, butaca: sus[i - 1] || null, codigo: firmarQR(base), base })
  }
  await Entrada.bulkCreate(filas, { ignoreDuplicates: true })
  const entradas = await Entrada.findAll({ where: { orden_id: orden.id }, order: [['indice', 'ASC']] })
  let vista = null
  if (mandarMail) {
    try { vista = await enviarMailEntradas(orden, entradas) }
    catch (e) { console.error(`⚠️ Orden ${orden.id}: se emitió pero falló el mail:`, e?.message || e) }
  }
  return { entradas, vista }
}

// Idempotencia ATÓMICA: solo el primero que pasa la orden a "pagada" emite las entradas
// (si llegan el aviso y la consulta de la página juntos, no se emite dos veces).
async function confirmarYEmitir(orden, extra = {}) {
  const campos = { estado: 'pagada', pagadaEn: new Date(), medioPago: extra.medioPago || 'transferencia',
    ...(extra.pagador ? { pagador: String(extra.pagador).slice(0, 120) } : {}) }
  const sinEmitir = { id: orden.id, estado: { [Op.in]: ['pendiente', 'abandonada'] } }
  let antes = null
  if (orden.butacas && SALA) {
    // Con butacas: con el bloqueo tomado, que sigan siendo suyas. Si el pago llegó tarde y ya se vendieron,
    // se le dan las mejores que queden juntas; si no queda ninguna, no se emite y lo decide la academia.
    const r = await conCupo(orden.evento, async transaction => {
      const ev = eventoDe(orden.evento)
      const tomadas = await butacasTomadas(orden.evento, { transaction, excepto: orden.id })
      const bloq = new Set([...(ev?.bloqueadas || []), ...(ev?.reservadas || [])])
      const mias = butacasDe(orden)
      // Las que alguien está eligiendo en el plano (apartadas al tocarlas): las suyas se las queda el que ya pagó y
      // al otro se le sacan; las nuevas, si hacen falta, se buscan entre las que nadie está eligiendo.
      const eligiendo = new Set(APARTADAS.todas(orden.evento))
      if (mias.some(b => tomadas.has(b) || bloq.has(b))) {
        const nuevas = ev && elegirMejores(SALA, ev, orden.tipo, mias.length, id => !tomadas.has(id) && !bloq.has(id) && !eligiendo.has(id))
        if (!nuevas) return { sinLugar: true }
        antes = orden.butacas
        campos.butacas = nuevas.join(',')
      }
      const [n] = await Orden.update(campos, { where: sinEmitir, transaction })
      if (n) APARTADAS.quitar(orden.evento, butacasDe({ butacas: campos.butacas || orden.butacas }))
      return { n }
    })
    sinCacheSala(orden.evento)
    if (r.sinLugar) {
      console.log(`⚠️ Orden ${orden.id}: pagó pero ya no quedan butacas de ${orden.tipo}. Lo decide la academia (devolver o ubicar a mano).`)
      await SinImputar.create({ avisoId: `sin_butacas_${orden.id}`, motivo: 'sin_butacas', monto: orden.total, pagador: extra.pagador || null,
        orden_id: orden.id, fecha: new Date() }).catch(() => {})   // una sola vez: la repesca vuelve a pasar cada 2 minutos
      return false
    }
    if (!r.n) return false
    await SinImputar.update({ resuelto: true }, { where: { avisoId: `sin_butacas_${orden.id}` } }).catch(() => {})
    if (antes) console.log(`🔀 Orden ${orden.id}: sus butacas (${antes}) ya no estaban libres → ${campos.butacas}`)
  } else {
    const [afectadas] = await Orden.update(campos, { where: sinEmitir })
    if (!afectadas) return false
  }
  Object.assign(orden, campos)
  if (antes) orden._butacasAntes = antes
  const { entradas } = await emitirEntradas(orden)
  console.log(`✅ Orden ${orden.id} PAGADA → ${entradas.length} QR (${orden.evento} · ${orden.tipo}) + mail a ${orden.email}`)
  return true
}

// ═══════════════════════════════════════════════════════════════
//  1) COMPRA ONLINE: crear la orden y el cobro de checkout en Chytapay
// ═══════════════════════════════════════════════════════════════
// Compras sin pagar que todavía guardan lugar: como mucho MAX_PENDIENTES por DNI o email y
// MAX_PENDIENTES_IP por conexión (en los celulares muchos comparten IP: el tope por IP es más alto).
const MAX_PENDIENTES = numEnv('MAX_PENDIENTES', 2)
const MAX_PENDIENTES_IP = numEnv('MAX_PENDIENTES_IP', 8)
const pendientesPorIp = new Map()   // ip → [{ id, t }]
async function demasiadasPendientes(v, ip) {
  const corte = new Date(Date.now() - RESERVA_MINUTOS * 60 * 1000)
  // Con butacas, las suyas sin pagar de esta misma fecha no cuentan: al elegir otras, se liberan.
  const mias = await Orden.count({ where: { estado: 'pendiente', metodo: 'chytapay', createdAt: { [Op.gte]: corte },
    [Op.or]: [{ dni: v.dni }, { email: v.email }], ...(v.butacas ? { evento: { [Op.ne]: v.evento } } : {}) } })
  if (mias >= MAX_PENDIENTES) return `Ya tenés ${mias} compras empezadas sin pagar. Para retomar una, pedí la misma cantidad de entradas y tocá «Ir a pagar» de nuevo; si no, esperá ${RESERVA_MINUTOS} minutos.`
  if (pendientesPorIp.size > 50000) pendientesPorIp.clear()   // nunca crece sin límite
  const lista = (pendientesPorIp.get(ip) || []).filter(x => x.t > corte.getTime())
  pendientesPorIp.set(ip, lista)
  if (lista.length >= MAX_PENDIENTES_IP) {
    const siguen = await Orden.count({ where: { id: lista.map(x => x.id), estado: 'pendiente' } })
    if (siguen >= MAX_PENDIENTES_IP) return 'Hay demasiadas compras sin terminar desde esta conexión. Probá de nuevo en unos minutos.'
  }
  return null
}
// La misma compra de la misma persona (DNI y email), todavía pendiente y con tiempo para pagar: se
// retoma ese cobro en vez de crear otro. Pasa cuando la pantalla de pago no abrió y vuelve a tocar
// "Ir a pagar": antes quedaba frenada por el tope de compras sin pagar.
const RETOMAR_MINIMO = Math.min(5, Math.floor(RESERVA_MINUTOS / 3))   // minutos que le tienen que quedar al cobro para retomarlo (3 con butacas)
const compraParaRetomar = v => Orden.findOne({ where: { estado: 'pendiente', metodo: 'chytapay', paymentId: { [Op.ne]: null },
  createdAt: { [Op.gte]: new Date(Date.now() - (RESERVA_MINUTOS - RETOMAR_MINIMO) * 60000) },
  evento: v.evento, tipo: v.tipo, cantidad: v.cantidad, dni: v.dni, email: v.email, butacas: v.butacas || null }, order: [['createdAt', 'DESC']] })

// En qué cuenta de Chytapay se cobra una compra nueva: la lista en orden de preferencia (la segunda queda de
// respaldo si la primera no tiene acceso). Con una sola cuenta, siempre la 1. Con dos conectadas, según el reparto:
// "parejo" = la que lleva menos ENTRADAS (empate: la 1; así se van alternando; José, 01/12/2026); "primeras" = la 1
// hasta llenar sus N entradas, después la 2. Cuentan las pagadas y las que se están pagando: en una apertura, con
// muchas compras a la vez, se van alternando.
async function cuentasParaCobro(v) {
  if (!DOS_CUENTAS) return [1]
  const conectadas = (await vinculos()).map(x => x.id).filter(id => id === 1 || id === 2)
  if (conectadas.length < 2) return conectadas.length ? conectadas : [1]
  const filas = await Orden.findAll({ where: { metodo: 'chytapay', [Op.or]: [{ estado: 'pagada' },
    { estado: 'pendiente', createdAt: { [Op.gte]: new Date(Date.now() - RESERVA_MINUTOS * 60000) } }] },
    attributes: ['cuenta', [fn('SUM', col('total')), 'plata'], [fn('SUM', col('cantidad')), 'entradas']], group: ['cuenta'], raw: true })
  const de = c => filas.filter(f => (Number(f.cuenta) || 1) === c).reduce((a, f) => ({ plata: a.plata + Number(f.plata || 0), entradas: a.entradas + Number(f.entradas || 0) }), { plata: 0, entradas: 0 })
  const [uno, dos] = [de(1), de(2)]
  const primera = DOS_CUENTAS.reparto === 'primeras' ? (uno.entradas + v.cantidad <= DOS_CUENTAS.entradas ? 1 : 2) : (dos.entradas < uno.entradas ? 2 : 1)
  return primera === 1 ? [1, 2] : [2, 1]
}

// Por conexión (IP): en los datos móviles muchas familias salen por la MISMA IP (CGNAT), y en la apertura de una venta
// con butacas todas compran a la vez. Se suben desde Render sin tocar el código (MAX_COMPRAS_IP_MINUTO, MAX_SALA_IP_MINUTO).
// El plano: 300 por minuto (antes 120). Con las butacas apartadas al tocarlas, la compra lo pide cada 8 s para que se
// vea enseguida lo que eligen los demás, y sale de la memoria: no le cuesta nada a la base.
const COMPRAS_IP_MINUTO = numEnv('MAX_COMPRAS_IP_MINUTO', 30), SALA_IP_MINUTO = numEnv('MAX_SALA_IP_MINUTO', 300)
app.post('/api/orders', rateLimit({ windowMs: 60000, max: COMPRAS_IP_MINUTO }), async (req, res) => {
  try {
    if (!VENTA_ABIERTA) return res.status(403).json({ error: 'La venta online todavía no está abierta.' })
    if (!chytapayConfigurado()) return res.status(503).json({ error: 'El cobro online no está disponible en este momento.' })
    const v = validarCompra(req.body || {})
    if (v.error) return res.status(400).json({ error: v.error })
    const cliente = clienteValido(req.body?.cliente)
    const previa = await compraParaRetomar(v)
    if (previa) {
      // Retoma la misma compra: si corrigió de qué patinadora son familia, se guarda lo último que escribió
      if (v.familiaDe && v.familiaDe !== previa.familiaDe) await previa.update({ familiaDe: v.familiaDe })
      const minutos = Math.max(1, Math.floor((new Date(previa.createdAt).getTime() + RESERVA_MINUTOS * 60000 - Date.now()) / 60000))
      if (cliente) APARTADAS.soltarTodas(v.evento, cliente)
      console.log(`🔁 Compra retomada: ${previa.id} · ${pesos(previa.total)}`)
      return res.json({ orderId: previa.id, pago: { paymentId: previa.paymentId, pk: clavePublicable(), minutos }, total: previa.total, retomada: true })
    }
    const ip = ipDe(req)
    const freno = await demasiadasPendientes(v, ip)
    if (freno) return res.status(429).json({ error: freno })

    const id = 'orden_' + randomUUID()
    const { subtotal, cargo, total } = importes(v.precio, v.cantidad, CARGO_PCT)
    const { precio, ...datos } = v
    const cuentas = await cuentasParaCobro(v)
    const r = await crearOrdenConCupo({ id, ...datos, metodo: 'chytapay', subtotal, cargo, total, estado: 'pendiente', ...(DOS_CUENTAS ? { cuenta: cuentas[0] } : {}) },
      { reemplazar: true, cliente })
    if (r.error) return res.status(r.status).json({ error: r.error, ...(r.ocupadas ? { ocupadas: r.ocupadas, sala: r.sala } : {}) })
    pendientesPorIp.get(ip)?.push({ id, t: Date.now() }) ?? pendientesPorIp.set(ip, [{ id, t: Date.now() }])

    // Si Chytapay falla, la orden se borra: si no, guardaría lugar en el cupo sin poder pagarse.
    // El comprador ve un solo precio: una sola descripción con el total, sin el costo de servicio aparte.
    const ev = eventoDe(v.evento)
    const etiqueta = `${v.cantidad} × ${tipoDe(ev, v.tipo).nombre}${v.butacas ? ` (${resumenButacas(SALA, v.butacas.split(','))})` : ''} · ${ev.nombre} ${fechaCorta(ev)}`.slice(0, 200)
    // Con dos cuentas, si la elegida no tiene acceso (la desvincularon, no renueva el token) se cobra en la otra.
    // Solo en ese caso: si el pedido llegó a Chytapay y falló, no se prueba en la otra (podría quedar un cobro en cada una).
    let cobro, cuenta = cuentas[0]
    for (const c of cuentas) {
      try {
        cobro = await crearCobroCheckout({ referenceId: id, amount: total, description: etiqueta, cuenta: c,
          expiresInMinutes: RESERVA_MINUTOS, metadata: { orden: id, evento: ev.id }, webhookUrl: `${PUBLIC_URL}/api/webhooks/chytapay` })
        cuenta = c
        break
      } catch (e) {
        if (!e.sinToken || c === cuentas[cuentas.length - 1]) {
          await Orden.destroy({ where: { id, estado: 'pendiente' } }).catch(() => {})
          throw e
        }
        console.error(`⚠️ Cuenta ${c} de Chytapay sin acceso (${e?.message || e}): la compra se cobra en la otra`)
      }
    }
    await Orden.update({ paymentId: cobro.paymentRequestId, ...(DOS_CUENTAS ? { cuenta } : {}) }, { where: { id } })
    // Desde acá las cuida la compra (la hora para transferir): lo apartado al tocarlas se suelta. Recién ahora, con
    // el cobro creado: si Chytapay fallaba, la compra se borraba y las butacas tenían que seguir siendo suyas.
    if (cliente) APARTADAS.soltarTodas(v.evento, cliente)
    console.log(`🧾 Orden creada: ${id} · ${etiqueta} · ${pesos(total)}`)
    // El paymentRequestId es sensible (con la clave pública alcanza para leer el cobro): va solo a esta respuesta.
    res.json({ orderId: id, pago: { paymentId: cobro.paymentRequestId, pk: clavePublicable(), minutos: RESERVA_MINUTOS }, total })
  } catch (e) {
    console.error('❌ Error creando orden:', e?.message || e)
    res.status(500).json({ error: 'No se pudo iniciar la compra. Probá de nuevo en un momento.' })
  }
})

// ═══════════════════════════════════════════════════════════════
//  2) CHYTAPAY: avisos firmados + consulta del cobro
// ═══════════════════════════════════════════════════════════════
async function verificarYEmitir(orden) {
  if (orden.estado === 'pagada') return true
  if (orden.metodo !== 'chytapay') return false
  const r = await cobroPagado(orden.id, orden.total, Number(orden.cuenta) || 1)
  if (!r.ok) return false
  await confirmarYEmitir(orden, { pagador: r.cobro?.reconciledPayerName })
  return true
}

// Transferencia que llegó después de vencer el cobro (el banco la demoró): Chytapay no la asigna y avisa
// "sin asignar". Se emite sola si es inequívoca: es de una compra nuestra sin pagar, por el total, desde una
// cuenta con el mismo DNI de la compra (el CUIL lo lleva adentro) y todavía hay lugar. Si no, la decide la
// academia. Igual conviene que la asigne en Chytapay (así se registra y se distribuye la comisión): ese aviso
// no emite dos veces porque la compra ya está pagada, y marca la fila como resuelta.
async function emitirTardia(d, fila) {
  const ref = String(d.paymentRequest?.referenceId || '')
  if (d.reason !== 'expired' || !ref) return false
  const orden = await Orden.findByPk(ref)
  if (!orden || orden.metodo !== 'chytapay' || !['pendiente', 'abandonada'].includes(orden.estado)) return false
  const dni = String(orden.dni || '').replace(/\D/g, '').padStart(8, '0')
  const cuil = String(d.payerCuil ?? '').replace(/\D/g, '')
  if (cuil.length !== 11 || cuil.slice(2, 10) !== dni) return false
  if (!(Number(d.amount) + 1 >= Number(orden.total))) return false
  // Con butacas, el lugar lo mira confirmarYEmitir butaca por butaca (las retenidas son suyas: con el cupo contado
  // por tipo, en una sala llena parecía que no había lugar ni para ella misma).
  if (!(SALA && orden.butacas)) {
    const oc = await ocupacion(orden.evento)
    if ((oc[orden.tipo]?.libres ?? 0) < orden.cantidad) return false
  }
  if (!await confirmarYEmitir(orden, { pagador: d.payerName })) return false
  await fila?.update({ emitida: true }).catch(() => {})
  console.log(`✅ Orden ${orden.id}: la transferencia llegó tarde pero es del mismo DNI y por el total → emitida sola`)
  return true
}

const _avisosVistos = new Set()   // X-Chytapay-Webhook-Id ya procesados (los reintentos traen el mismo)
const limiteAvisos = rateLimit({ windowMs: 60000, max: 600 })
app.post('/api/webhooks/chytapay', limiteAvisos, async (req, res) => {
  // Prueba al registrar la URL en el Portal: responder 2xx y no procesar.
  if (String(req.headers['x-chytapay-webhook-test'] || '') === 'true') return res.sendStatus(200)
  if (!firmaValida(req.cuerpoCrudo, req.headers['x-chytapay-signature'])) {
    console.log('⚠️ Aviso de Chytapay con firma inválida o vencida: rechazado')
    return res.sendStatus(401)   // si fuera de verdad de Chytapay, lo reintenta
  }
  const avisoId = String(req.headers['x-chytapay-webhook-id'] || '')
  if (avisoId && _avisosVistos.has(avisoId)) return res.sendStatus(200)
  res.sendStatus(200)   // responder en menos de 5 s; procesar después
  if (avisoId) { _avisosVistos.add(avisoId); if (_avisosVistos.size > 20000) _avisosVistos.clear() }
  const d = req.body || {}
  try {
    if (d.event === 'payment_request.payment_received') {
      const orden = d.referenceId ? await Orden.findByPk(d.referenceId) : null
      if (!orden) return console.log(`⚠️ Aviso de pago sin orden (${d.referenceId})`)
      if (d.stateType !== 'total_payment') return console.log(`ℹ️ Orden ${orden.id}: pago parcial ${d.paidAmount} de ${orden.total}`)
      if (Number(d.paidAmount) + 1 < orden.total) return console.log(`⚠️ Orden ${orden.id}: dice pagada pero pagó ${d.paidAmount} de ${orden.total}`)
      await confirmarYEmitir(orden, { pagador: d.reconciledPayerName })
      // Si era una transferencia tardía que la academia acaba de asignar en Chytapay, ya no queda pendiente.
      await SinImputar.update({ resuelto: true }, { where: { orden_id: orden.id, motivo: 'expired', resuelto: false } })
    } else if (d.event === 'payment_request.expired') {
      const [n] = await Orden.update({ estado: 'abandonada' }, { where: { id: String(d.referenceId || ''), estado: 'pendiente' } })
      if (n) console.log(`⌛ Orden ${d.referenceId}: venció sin pagar`)
    } else if (d.event === 'payment.unmatched') {
      // Plata que entró a la cuenta del organizador y no se pudo asignar a una compra (pagó otra
      // persona, pagó tarde o pagó dos veces). Se registra para que la asigne a mano.
      // Con sedes, cada gala recibe solo los de su academia: si llega uno de otra sede, no es nuestro.
      if (d.tenantKey && sedeConfigurada() && d.tenantKey !== sedeConfigurada()) return console.log(`ℹ️ Pago sin imputar de otra sede (${d.tenantKey}): ignorado`)
      // Con dos cuentas, a cuál entró la plata (el aviso trae el comercio): ahí la tiene que asignar la academia.
      const cuenta = DOS_CUENTAS ? await cuentaDeComercio(d.merchantUserId) : null
      const fila = await SinImputar.create({ avisoId: avisoId || null, motivo: d.reason, monto: d.amount, pagador: d.payerName,
        pagadorCuil: d.payerCuil != null ? String(d.payerCuil) : null, orden_id: d.paymentRequest?.referenceId || null,
        fecha: d.operationDate ? new Date(d.operationDate) : new Date(), ...(cuenta ? { cuenta } : {}) }).catch(e => { if (!/unique/i.test(e?.name || '')) throw e })
      console.log(`⚠️ Pago SIN IMPUTAR: ${pesos(d.amount)} de ${d.payerName || 'desconocido'} (${d.reason})${cuenta ? ` · cuenta ${cuenta}` : ''}`)
      await emitirTardia(d, fila)
    } else if (d.event === 'refund.succeeded') {
      const ref = d.paymentRequest?.referenceId || d.referenceId
      const [n] = ref ? await Orden.update({ estado: 'reversada' }, { where: { id: ref, estado: 'pagada' } }) : [0]
      console.log(n ? `🚫 Orden ${ref} REVERSADA (devolución)` : `ℹ️ Devolución sin orden pagada asociada (${ref})`)
    } else {
      console.log(`ℹ️ Aviso de Chytapay sin manejar: ${d.event}`)
    }
  } catch (e) {
    console.error('❌ Error procesando aviso de Chytapay:', e?.message || e)
  }
})

// Simular el pago de una orden (solo pruebas locales; en producción no existe).
app.post('/api/dev/confirmar/:orden', async (req, res) => {
  if (IS_PROD) return res.sendStatus(404)
  try {
    const orden = await Orden.findByPk(req.params.orden)
    if (!orden) return res.status(404).json({ error: 'Orden no encontrada' })
    await confirmarYEmitir(orden, { pagador: 'Pago simulado' })
    res.json({ ok: true, estado: orden.estado })
  } catch (e) {
    console.error('❌ Error confirmando:', e?.message || e)
    res.status(500).json({ error: 'No se pudo confirmar' })
  }
})

// Estado de una orden al terminar el pago. Es también la red de seguridad si el aviso no llegó.
const _ultimaConsulta = new Map()   // orden → momento de la última consulta a Chytapay (no más de una cada 4 s)
app.post('/api/orders/:id/confirmar', rateLimit({ windowMs: 60000, max: 120 }), async (req, res) => {
  try {
    const orden = await Orden.findByPk(req.params.id)
    if (!orden) return res.status(404).json({ error: 'Orden no encontrada' })
    if (orden.estado !== 'pagada' && Date.now() - (_ultimaConsulta.get(orden.id) || 0) > 4000) {
      _ultimaConsulta.set(orden.id, Date.now())
      if (_ultimaConsulta.size > 20000) _ultimaConsulta.clear()
      await verificarYEmitir(orden).catch(e => console.error('❌ Verificando al terminar el pago:', e?.message || e))
    }
    const entradas = orden.estado === 'pagada' ? await Entrada.findAll({ where: { orden_id: orden.id }, order: [['indice', 'ASC']] }) : []
    res.json({
      id: orden.id, nombre: String(orden.nombre).split(' ')[0], email: orden.email,
      evento: orden.evento, tipo: orden.tipo, ...nombreDe(orden), cantidad: orden.cantidad, estado: orden.estado,
      qrs: entradas.map(e => ({ url: urlQR(e.codigo), indice: e.indice, butaca: e.butaca ? etiquetaDe(e.butaca) : null })),
    })
  } catch (e) {
    console.error('❌ Error confirmando la orden:', e?.message || e)
    res.status(500).json({ error: 'No se pudo verificar el pago' })
  }
})

// Traza de la pantalla de pago (la manda comprar.html): un paso por llamada, con la hora argentina.
// La primera línea lleva el navegador. Solo compras online de las últimas 2 horas y hasta ~12.000 letras.
app.post('/api/orders/:id/traza', rateLimit({ windowMs: 60000, max: 60 }), async (req, res) => {
  res.sendStatus(204)
  try {
    const paso = String(req.body?.paso || '').replace(/[\u0000-\u001f|]/g, ' ').trim().slice(0, 200)
    const orden = paso && await Orden.findByPk(String(req.params.id).slice(0, 60), { attributes: ['id', 'metodo', 'createdAt', 'traza'] })
    if (!orden || orden.metodo !== 'chytapay' || Date.now() - new Date(orden.createdAt).getTime() > 2 * 3600e3) return
    if ((orden.traza || '').length > 12000) return
    const linea = `${new Date(Date.now() - 3 * 3600e3).toISOString().slice(11, 19)} ${paso}`
    const ua = String(req.headers['user-agent'] || '?').replace(/[\u0000-\u001f|]/g, ' ').slice(0, 250)
    // Se arma en la base: los pasos llegan casi juntos y ninguno pisa al otro (ni se repite el navegador).
    const e = x => sequelize.escape(x)
    await Orden.update({ traza: sequelize.literal(`IF(traza IS NULL OR traza = '', ${e(`[${ua}] ${linea}`)}, CONCAT(traza, ${e(' | ' + linea)}))`) },
      { where: { id: orden.id } })
  } catch (e) { console.error('⚠️ Traza de pago:', e?.message || e) }
})

// "Mis entradas": recuperar las entradas pagadas con email + DNI.
app.post('/api/mis-entradas', rateLimit({ windowMs: 60000, max: 20, msg: 'Demasiados intentos. Esperá un minuto.' }), async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase()
  const dni = String(req.body?.dni || '').replace(/\D/g, '')
  if (!email || !dni) return res.status(400).json({ error: 'Faltan el email y el DNI' })
  try {
    const ordenes = await Orden.findAll({
      where: { estado: 'pagada', email, dni },
      include: [{ model: Entrada, as: 'qrs' }],
      order: [['createdAt', 'DESC'], [{ model: Entrada, as: 'qrs' }, 'indice', 'ASC']],
    })
    res.json({
      ordenes: ordenes.map(o => ({
        id: o.id, fecha: o.createdAt, evento: o.evento, tipo: o.tipo, ...nombreDe(o), cantidad: o.cantidad,
        qrs: o.qrs.map(q => ({ url: urlQR(q.codigo), indice: q.indice, usado: q.usado, butaca: q.butaca ? etiquetaDe(q.butaca) : null })),
      })),
    })
  } catch (e) {
    console.error('❌ Error en mis-entradas:', e?.message || e)
    res.status(500).json({ error: 'No se pudieron buscar las entradas' })
  }
})

// ═══════════════════════════════════════════════════════════════
//  3) PUERTA: validar un QR (firma + su evento + un solo ingreso)
//  La puerta controla UN evento (por defecto el de hoy). Si además eligió un tipo, los otros no pasan.
// ═══════════════════════════════════════════════════════════════
app.post('/api/validar', rateLimit({ windowMs: 60000, max: 1500 }), async (req, res) => {
  const p = tokenDeReq(req)
  const okAuth = (p && ['control', 'admin', 'organizador'].includes(p.rol) && await sigueActivo(p)) || (SCAN_TOKEN && req.headers['x-scan-token'] === SCAN_TOKEN)
  if (!okAuth) return res.status(401).json({ ok: false, error: 'No autorizado' })
  const { codigo } = req.body || {}
  const ev = eventoDe(req.body?.evento) || eventoActual()
  const filtro = tipoDe(ev, req.body?.tipo) ? req.body.tipo : null
  if (!codigo) return res.status(400).json({ ok: false, error: 'Falta el código' })
  if (!ev) return res.status(400).json({ ok: false, estado: 'sin_evento', msg: 'Elegí qué evento estás controlando' })

  const base = verificarQR(codigo)
  if (!base) return res.json({ ok: false, estado: 'invalido', msg: 'QR inválido o adulterado' })
  try {
    const [ordenId] = base.split('::')
    const orden = await Orden.findByPk(ordenId)
    if (orden?.estado === 'reversada') return res.json({ ok: false, estado: 'reversada', nombre: orden.nombre, msg: 'PAGO DEVUELTO: entrada anulada' })
    if (!orden || orden.estado !== 'pagada') return res.json({ ok: false, estado: 'no_pagada', msg: 'Entrada no válida o no pagada' })
    const entrada = await Entrada.findOne({ where: { base } })
    if (!entrada) return res.json({ ok: false, estado: 'invalido', msg: 'El QR no corresponde a la compra' })
    const suEv = eventoDe(entrada.evento)
    const tipo = tipoDe(suEv, entrada.tipo) || { nombre: entrada.tipo, corto: entrada.tipo }
    if (entrada.evento !== ev.id) {
      // Varias funciones el mismo día (Rítmica: 16, 18 y 21 h): "hoy no vale" confundiría, sí es de hoy.
      const mismoDia = suEv && suEv.fecha === ev.fecha
      return res.json({ ok: false, estado: 'otro_evento', nombre: orden.nombre, tipo: tipo.nombre,
        msg: !suEv ? 'Es para otra fecha: hoy no vale'
          : mismoDia ? `Es para ${suEv.nombre}${suEv.hora ? ` de las ${suEv.hora} h` : ''}: no es esta función`
          : `Es para ${suEv.nombre} (${fechaCorta(suEv)}): hoy no vale` })
    }
    if (filtro && entrada.tipo !== filtro) {
      return res.json({ ok: false, estado: 'otro_tipo', nombre: orden.nombre, tipo: tipo.nombre, msg: `Es una entrada de ${tipo.corto.toUpperCase()}: acá no vale` })
    }
    // Marcado ATÓMICO: solo pasa si todavía no había entrado.
    const [afectadas] = await Entrada.update({ usado: true, usadoEn: new Date() }, { where: { id: entrada.id, usado: false } })
    const ingresadas = await Entrada.count({ where: { orden_id: orden.id, usado: true } })
    // La butaca va en grande en la puerta: el acomodador la lee y le indica a dónde ir.
    const extra = { nombre: orden.nombre, tipo: tipo.nombre, cantidad: orden.cantidad, ingresadas, prueba: orden.metodo === 'prueba',
      ...(entrada.butaca ? { butaca: etiquetaDe(entrada.butaca) } : {}) }
    if (!afectadas) {
      const ya = await Entrada.findByPk(entrada.id)
      return res.json({ ok: false, estado: 'usado', msg: 'Ya ingresó', cuando: ya?.usadoEn, ...extra })
    }
    darBienvenida(orden)   // sin esperar: el mail del día del show (si la ficha lo tiene), una vez por compra
    return res.json({ ok: true, estado: 'valido', msg: orden.metodo === 'prueba' ? 'PRUEBA · Ingreso OK' : 'Ingreso OK', ...extra })
  } catch (e) {
    console.error('❌ Error validando:', e?.message || e)
    return res.status(500).json({ ok: false, error: 'Error al validar' })
  }
})

// ═══════════════════════════════════════════════════════════════
//  4) PANEL
// ═══════════════════════════════════════════════════════════════
app.post('/api/admin/login', rateLimit({ windowMs: 60000, max: 10, msg: 'Demasiados intentos. Esperá un minuto.' }), async (req, res) => {
  try {
    const { usuario, password } = req.body || {}
    if (!usuario || !password) return res.status(400).json({ error: 'Faltan usuario y clave' })
    const u = await Usuario.findOne({ where: { usuario: String(usuario).trim().toLowerCase() } })
    if (!u || !verifyPassword(password, u.salt, u.hash)) return res.status(401).json({ error: 'Usuario o clave incorrectos' })
    if (Number(u.activo) === 0) return res.status(403).json({ error: 'Este acceso está deshabilitado' })
    res.json({ token: firmarToken({ usuario: u.usuario, rol: u.rol }), rol: u.rol, usuario: u.usuario, nombre: u.nombre })
  } catch (e) {
    console.error('❌ Error en login:', e?.message || e)
    res.status(500).json({ error: 'Error al iniciar sesión' })
  }
})

// Contador de visitas a la página (público; nunca rompe la carga)
const _visitas = new Map()
app.post('/api/visita', rateLimit({ windowMs: 60000, max: 10 }), async (req, res) => {
  const ip = ipDe(req), ahora = Date.now()
  if (_visitas.get(ip) > ahora - 6 * 3600 * 1000) return res.json({ ok: true })
  _visitas.set(ip, ahora)
  if (_visitas.size > 50000) _visitas.clear()
  try { await Visita.create({ ip }); res.json({ ok: true }) } catch { res.json({ ok: false }) }
})

const filaOrden = (o, ingresos = {}) => {
  const ev = eventoDe(o.evento)
  return {
    id: o.id, metodo: o.metodo, vendedor: o.vendedor, cobro: o.cobro, evento: o.evento, eventoNombre: ev?.nombre || o.evento,
    eventoFecha: ev?.fecha || '', tipo: o.tipo, tipoNombre: tipoDe(ev, o.tipo)?.corto || o.tipo,
    nombre: o.nombre, email: o.email, dni: o.dni, cantidad: o.cantidad, familiaDe: o.familiaDe || null,
    butacas: o.butacas ? resumenButacas(SALA, butacasDe(o)) : null,
    subtotal: o.subtotal, cargo: o.cargo, total: o.total, estado: o.estado,
    fecha: o.pagadaEn || o.createdAt, creada: o.createdAt, medioPago: o.medioPago, pagador: o.pagador,
    operacion: o.paymentId || null,   // el cobro en Chytapay: para cruzarlo con la cuenta del organizador
    cuenta: DOS_CUENTAS && o.metodo === 'chytapay' ? Number(o.cuenta) || 1 : null,   // con dos cuentas: en cuál se cobró
    ingresadas: ingresos[o.id] || 0,
  }
}
// Cómo se ve una compra en el panel: pagada, pagando ahora (dentro de la reserva), vencida con las butacas
// guardadas (retenida, para revisar), no pagó, devuelta o cortesía.
function estadoVista(o, corte = new Date(Date.now() - RESERVA_MINUTOS * 60000)) {
  if (o.estado === 'reversada') return 'devuelta'
  if (o.estado === 'pagada') return o.metodo === 'cortesia' ? 'cortesia' : 'pagada'
  if (aTiempo(o, corte)) return 'pagando'
  return retenida(o) ? 'retenida' : 'sinpagar'
}
async function ingresosDe(ids) {
  const r = {}
  if (!ids.length) return r
  const filas = await Entrada.findAll({ where: { orden_id: ids, usado: true }, attributes: ['orden_id', [fn('COUNT', col('id')), 'n']], group: ['orden_id'], raw: true })
  for (const f of filas) r[f.orden_id] = Number(f.n)
  return r
}

// Resumen de UN evento (por defecto el de hoy o el próximo), más la lista de eventos para elegir
app.get('/api/admin/resumen', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const ev = eventoDe(req.query.evento) || eventoActual()
    const lista = [...EVENTOS.values()].map(e => ({ id: e.id, nombre: e.nombre, fecha: e.fecha, cuando: cuandoDe(e) }))
    if (!ev) return res.json({ eventos: lista, evento: null })
    const oc = await ocupacion(ev.id)
    const ocultar = !veCortesias(req)
    const pagadas = { evento: ev.id, estado: 'pagada', metodo: { [Op.notIn]: NO_PLATA } }
    const totales = await Orden.findOne({ where: pagadas, raw: true,
      attributes: [[fn('COUNT', col('id')), 'ordenes'], [fn('SUM', col('cantidad')), 'entradas'], [fn('SUM', col('subtotal')), 'recaudado'], [fn('SUM', col('total')), 'cobrado'], [fn('SUM', col('cargo')), 'cargo']] })
    // Por día (hora argentina) y por precio por entrada (= etapa): para cruzar con la cuenta de Chytapay.
    const nombrePrecio = {}
    for (const t of ev.tipos) {
      nombrePrecio[finalDe(t.precio)] ??= t.etapas?.length ? 'Después de las etapas' : t.nombre
      for (const e of t.etapas || []) nombrePrecio[finalDe(e.precio)] = e.nombre || `Hasta el ${e.hasta.slice(8, 10)}/${e.hasta.slice(5, 7)}`
    }
    const porDia = {}, porPrecio = {}
    for (const o of await Orden.findAll({ where: pagadas, raw: true, attributes: ['pagadaEn', 'createdAt', 'cantidad', 'subtotal', 'total'] })) {
      const dia = hoyAR(new Date(o.pagadaEn || o.createdAt)), unidad = Math.round(o.total / o.cantidad)
      const d = porDia[dia] ??= { dia, compras: 0, entradas: 0, cobrado: 0, paraOrganizador: 0 }
      d.compras++; d.entradas += o.cantidad; d.cobrado += o.total; d.paraOrganizador += o.subtotal
      const p = porPrecio[unidad] ??= { precio: unidad, nombre: nombrePrecio[unidad] || null, entradas: 0, cobrado: 0, paraOrganizador: 0 }
      p.entradas += o.cantidad; p.cobrado += o.total; p.paraOrganizador += o.subtotal
    }
    // Las que no se pagaron a tiempo: con butacas guardadas (a revisar) o sin nada guardado.
    const vencidas = await Orden.findAll({ where: { evento: ev.id, metodo: 'chytapay', estado: { [Op.in]: ['pendiente', 'abandonada'] },
      createdAt: { [Op.lt]: new Date(Date.now() - RESERVA_MINUTOS * 60000) } }, attributes: ['estado', 'metodo', 'butacas', 'paymentId', 'liberadaEn', 'createdAt'], raw: true })
    const retenidas = vencidas.filter(retenida).length, intentos = vencidas.length - retenidas
    const online = await Orden.findOne({ where: { ...pagadas, metodo: 'chytapay' }, raw: true,
      attributes: [[fn('COUNT', col('id')), 'operaciones'], [fn('SUM', col('cantidad')), 'entradas'], [fn('SUM', col('total')), 'importe']] })
    const porPuntoFilas = await Orden.findAll({ where: { ...pagadas, metodo: 'punto' }, raw: true, group: ['vendedor'],
      attributes: ['vendedor', [fn('COUNT', col('id')), 'operaciones'], [fn('SUM', col('cantidad')), 'entradas'], [fn('SUM', col('subtotal')), 'subtotal'], [fn('SUM', col('cargo')), 'cargo'], [fn('SUM', col('total')), 'total']] })
    const cortesias = await Orden.sum('cantidad', { where: { evento: ev.id, estado: 'pagada', metodo: 'cortesia' } }) || 0
    // Con dos cuentas de Chytapay: lo cobrado en cada una, para cruzarlo con sus movimientos.
    let porCuenta = null
    if (DOS_CUENTAS) {
      const nombres = Object.fromEntries((await vinculos()).map(x => [x.id, x.fantasia || x.nombre || '']))
      const filas = await Orden.findAll({ where: { ...pagadas, metodo: 'chytapay' }, raw: true, group: ['cuenta'],
        attributes: ['cuenta', [fn('COUNT', col('id')), 'compras'], [fn('SUM', col('cantidad')), 'entradas'], [fn('SUM', col('total')), 'cobrado'], [fn('SUM', col('subtotal')), 'paraOrganizador']] })
      porCuenta = [1, 2].map(c => {
        const de = filas.filter(f => (Number(f.cuenta) || 1) === c)
        const suma = k => de.reduce((a, f) => a + Number(f[k] || 0), 0)
        return { cuenta: c, nombre: nombres[c] || null, compras: suma('compras'), entradas: suma('entradas'), cobrado: suma('cobrado'), paraOrganizador: suma('paraOrganizador') }
      })
    }
    const pendientes = await Orden.count({ where: { evento: ev.id, estado: 'pendiente', metodo: 'chytapay', createdAt: { [Op.gte]: new Date(Date.now() - RESERVA_MINUTOS * 60000) } } })
    // Sin ver las cortesías, tampoco cuenta quiénes entraron con una.
    const idsCortesia = ocultar ? (await Orden.findAll({ where: { evento: ev.id, metodo: 'cortesia' }, attributes: ['id'], raw: true })).map(o => o.id) : []
    const ingresosPorTipo = Object.fromEntries((await Entrada.findAll({ where: { evento: ev.id, usado: true, ...(idsCortesia.length ? { orden_id: { [Op.notIn]: idsCortesia } } : {}) },
      attributes: ['tipo', [fn('COUNT', col('id')), 'n']], group: ['tipo'], raw: true })).map(f => [f.tipo, Number(f.n)]))
    const sinImputar = await SinImputar.count({ where: { resuelto: false } })
    const inicioHoy = comienzoDelDiaArgentino()
    const ultimas = await Orden.findAll({ where: { evento: ev.id, estado: { [Op.in]: ['pagada', 'reversada'] }, metodo: sinCortesias(req) }, order: [['updatedAt', 'DESC']], limit: 200 })
    const ing = await ingresosDe(ultimas.map(o => o.id))
    res.json({
      eventos: lista,
      evento: { id: ev.id, nombre: ev.nombre, cuando: cuandoDe(ev), publicado: Boolean(Number(ev.publicado)), ventaAbierta: vendibleOnline(ev) },
      // Sin ver las cortesías, la capacidad llega sin sus lugares: los libres son los mismos.
      tipos: Object.fromEntries(Object.entries(oc).map(([k, t]) => [k, { ...t, ...(ocultar ? { cupo: t.cupo - t.cortesias, cortesias: 0 } : {}),
        nombre: tipoDe(ev, k)?.nombre || k, ingresaron: ingresosPorTipo[k] || 0, sinTope: t.cupo >= SIN_TOPE }])),
      cortesias: ocultar ? 0 : cortesias, pendientes, sinImputar, intentos, retenidas, porCuenta,
      ordenes: Number(totales?.ordenes || 0), entradas: Number(totales?.entradas || 0),
      recaudado: Number(totales?.recaudado || 0), cobrado: Number(totales?.cobrado || 0), cargo: Number(totales?.cargo || 0),
      porDia: Object.values(porDia).sort((a, b) => b.dia.localeCompare(a.dia)),
      porPrecio: Object.values(porPrecio).sort((a, b) => a.precio - b.precio),
      online: { operaciones: Number(online?.operaciones || 0), entradas: Number(online?.entradas || 0), importe: Number(online?.importe || 0) },
      porPunto: porPuntoFilas.map(f => ({ vendedor: f.vendedor, operaciones: Number(f.operaciones), entradas: Number(f.entradas), subtotal: Number(f.subtotal), cargo: Number(f.cargo), total: Number(f.total) })),
      visitas: { total: await Visita.count(), hoy: await Visita.count({ where: { createdAt: { [Op.gte]: inicioHoy } } }) },
      ventaGeneral: VENTA_ABIERTA, sandbox: !chytapayEsProduccion(),
      ultimas: ultimas.map(o => filaOrden(o, ing)),
    })
  } catch (e) {
    console.error('❌ Error en resumen:', e?.message || e)
    res.status(500).json({ error: 'Error al armar el resumen' })
  }
})

// Operaciones de UN evento, para controlar la venta: todas las compras con su estado (pagada, pagando
// ahora, no pagó, devuelta, cortesía) y cuántas hay de cada una.
app.get('/api/admin/operaciones', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const ev = eventoDe(req.query.evento) || eventoActual()
    if (!ev) return res.json({ ordenes: [], cuentas: {} })
    const filtro = String(req.query.estado || 'pagada')
    const todas = await Orden.findAll({ where: { evento: ev.id, metodo: sinCortesias(req) }, order: [['createdAt', 'DESC']], limit: 3000 })
    const corte = new Date(Date.now() - RESERVA_MINUTOS * 60000)
    const cuentas = { pagada: 0, pagando: 0, retenida: 0, sinpagar: 0, devuelta: 0, cortesia: 0 }
    const elegidas = []
    for (const o of todas) {
      const e = estadoVista(o, corte)
      cuentas[e]++
      if (filtro === 'todas' || filtro === e) elegidas.push({ o, e })
    }
    const ing = await ingresosDe(elegidas.filter(x => x.o.estado === 'pagada').map(x => x.o.id))
    res.json({ evento: ev.id, filtro, cuentas, ordenes: elegidas.map(({ o, e }) => ({ ...filaOrden(o, ing), estadoVista: e })) })
  } catch (e) {
    console.error('❌ Error listando operaciones:', e?.message || e)
    res.status(500).json({ error: 'No se pudieron traer las operaciones' })
  }
})

// Buscar compradores (todo el staff, en todos los eventos): por DNI, email, nombre o número de compra
app.get('/api/admin/buscar', requireAuth(['admin', 'control', 'venta', 'organizador']), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim()
    if (q.length < 3) return res.json({ ordenes: [] })
    const like = { [Op.like]: `%${q}%` }
    const donde = /^\d{6,9}$/.test(q) ? { dni: q } : { [Op.or]: [{ email: like }, { nombre: like }, { id: like }, ...(SITIO.familiaDe ? [{ familiaDe: like }] : [])] }
    const ordenes = await Orden.findAll({ where: { ...donde, estado: { [Op.in]: ['pagada', 'reversada'] }, metodo: sinCortesias(req) }, order: [['createdAt', 'DESC']], limit: 40 })
    const ing = await ingresosDe(ordenes.map(o => o.id))
    res.json({ ordenes: ordenes.map(o => filaOrden(o, ing)) })
  } catch (e) {
    console.error('❌ Error buscando:', e?.message || e)
    res.status(500).json({ error: 'No se pudo buscar' })
  }
})

// Planilla con las ventas (de un evento o de todos)
app.get('/api/admin/exportar', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const ev = eventoDe(req.query.evento)
    const ordenes = await Orden.findAll({ where: { estado: 'pagada', metodo: sinCortesias(req), ...(ev ? { evento: ev.id } : {}) }, order: [['pagadaEn', 'ASC']] })
    const ing = await ingresosDe(ordenes.map(o => o.id))
    const cols = ['id', 'fecha', 'eventoFecha', 'eventoNombre', 'tipoNombre', 'cantidad', ...(SALA ? ['butacas'] : []), 'nombre', 'email', 'dni', ...(SITIO.familiaDe ? ['familiaDe'] : []), 'metodo', 'vendedor', 'cobro', 'pagador', 'operacion', ...(DOS_CUENTAS ? ['cuenta'] : []), 'subtotal', 'cargo', 'total', 'ingresadas']
    const celda = v => `"${String(v ?? '').replace(/"/g, '""')}"`
    const filas = ordenes.map(o => { const f = filaOrden(o, ing); f.fecha = new Date(f.fecha).toISOString(); return cols.map(c => celda(f[c])).join(';') })
    res.set('Content-Type', 'text/csv; charset=utf-8')
    res.set('Content-Disposition', `attachment; filename="ventas${ev ? '-' + ev.id : ''}.csv"`)
    res.send('﻿' + [cols.join(';'), ...filas].join('\n'))
  } catch (e) {
    console.error('❌ Error exportando:', e?.message || e)
    res.status(500).json({ error: 'No se pudo exportar' })
  }
})

// ── Cartelera: el organizador y el admin cargan y editan los eventos ──
// Las cortesías van aparte: no son venta (José, 19/11/2026).
async function vendidasPorEvento() {
  const filas = await Orden.findAll({ where: { estado: 'pagada', metodo: { [Op.notIn]: NO_VENTA } }, raw: true, group: ['evento', 'tipo', 'metodo'],
    attributes: ['evento', 'tipo', 'metodo', [fn('SUM', col('cantidad')), 'cant'], [fn('SUM', col('subtotal')), 'recaudado']] })
  const r = {}
  for (const f of filas) {
    const e = r[f.evento] || (r[f.evento] = { entradas: 0, cortesias: 0, recaudado: 0, porTipo: {} })
    if (f.metodo === 'cortesia') { e.cortesias += Number(f.cant); continue }
    e.entradas += Number(f.cant); e.recaudado += Number(f.recaudado || 0); e.porTipo[f.tipo] = (e.porTipo[f.tipo] || 0) + Number(f.cant)
  }
  return r
}
app.get('/api/admin/eventos', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const v = await vendidasPorEvento(), ver = veCortesias(req)
    // Las reservadas no viajan al panel (ver el modelo Evento).
    res.json({ eventos: [...EVENTOS.values()].map(({ reservadas: _r, ...e }) => ({ ...e, cuando: cuandoDe(e), pasado: !noPaso(e), vendible: vendibleOnline(e),
      vendidas: v[e.id]?.entradas || 0, cortesias: ver ? v[e.id]?.cortesias || 0 : 0, recaudado: v[e.id]?.recaudado || 0, porTipo: v[e.id]?.porTipo || {} })) })
  } catch (e) {
    console.error('❌ Error listando eventos:', e?.message || e)
    res.status(500).json({ error: 'No se pudo armar la cartelera' })
  }
})
app.post('/api/admin/eventos', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const r = normalizarEvento(req.body || {})
    if (r.error) return res.status(400).json({ error: r.error })
    let id = r.evento.id, n = 2
    while (EVENTOS.has(id) || await Evento.findByPk(id)) id = `${r.evento.id.slice(0, 56)}-${n++}`
    await Evento.create({ ...r.evento, id })
    await cargarEventos()
    console.log(`🗓️ Evento creado: ${id} (por ${req.usuario.usuario})`)
    res.json({ ok: true, id })
  } catch (e) {
    console.error('❌ Error creando evento:', e?.message || e)
    res.status(500).json({ error: 'No se pudo crear el evento' })
  }
})
app.put('/api/admin/eventos/:id', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const actual = eventoDe(req.params.id)
    if (!actual) return res.status(404).json({ error: 'Evento no encontrado' })
    // El panel no edita las etapas de precio: si un tipo no las manda, conserva las que ya tenía.
    const cuerpo = { ...(req.body || {}) }
    if (Array.isArray(cuerpo.tipos)) cuerpo.tipos = cuerpo.tipos.map(t => (t && t.etapas === undefined && tipoDe(actual, t.id)?.etapas) ? { ...t, etapas: tipoDe(actual, t.id).etapas } : t)
    const r = normalizarEvento({ ...actual, ...cuerpo }, { idFijo: actual.id })
    if (r.error) return res.status(400).json({ error: r.error })
    // No se puede sacar un tipo que ya vendió ni bajar el cupo por debajo de lo vendido y reservado.
    const oc = await ocupacion(actual.id)
    for (const [tipo, t] of Object.entries(oc)) {
      const nuevo = r.evento.tipos.find(x => x.id === tipo)
      const usadas = t.vendidas + t.cortesias + t.reservadas
      if (!nuevo && usadas > 0) return res.status(400).json({ error: `"${tipoDe(actual, tipo)?.nombre}" ya tiene ${usadas} entradas: no se puede sacar` })
      if (nuevo && nuevo.cupo < usadas && !SALA) return res.status(400).json({ error: `"${nuevo.nombre}": la capacidad no puede ser menor que las ${usadas} ya vendidas, de cortesía o reservadas` })
    }
    // Por la instancia (no Evento.update) para que artistas y tipos pasen por el setter que los guarda como JSON.
    const fila = await Evento.findByPk(actual.id)
    fila.set(r.evento)
    await fila.save()
    await cargarEventos()
    console.log(`🗓️ Evento editado: ${actual.id} (por ${req.usuario.usuario})`)
    res.json({ ok: true, id: actual.id })
  } catch (e) {
    console.error('❌ Error editando evento:', e?.message || e)
    res.status(500).json({ error: 'No se pudo guardar el evento' })
  }
})
app.delete('/api/admin/eventos/:id', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const ev = eventoDe(req.params.id)
    if (!ev) return res.status(404).json({ error: 'Evento no encontrado' })
    if (await Orden.count({ where: { evento: ev.id } })) return res.status(400).json({ error: 'Ese evento ya tiene compras: no se puede borrar. Despublicalo.' })
    await Evento.destroy({ where: { id: ev.id } })
    await cargarEventos()
    res.json({ ok: true })
  } catch (e) {
    console.error('❌ Error borrando evento:', e?.message || e)
    res.status(500).json({ error: 'No se pudo borrar' })
  }
})
// La foto llega achicada por el panel, en base64. Se aceptan JPG, PNG y WEBP de hasta 2,5 MB.
app.post('/api/admin/eventos/:id/imagen', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const ev = eventoDe(req.params.id)
    if (!ev) return res.status(404).json({ error: 'Evento no encontrado' })
    const tipo = String(req.body?.tipo || '')
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(tipo)) return res.status(400).json({ error: 'La foto tiene que ser JPG, PNG o WEBP' })
    const datos = Buffer.from(String(req.body?.datos || ''), 'base64')
    const firma = datos.subarray(0, 12).toString('hex')
    const esImagen = firma.startsWith('ffd8ff') || firma.startsWith('89504e47') || (firma.startsWith('52494646') && datos.subarray(8, 12).toString() === 'WEBP')
    if (!esImagen) return res.status(400).json({ error: 'El archivo no es una imagen válida' })
    if (datos.length > 2.5 * 1024 * 1024) return res.status(400).json({ error: 'La foto es muy pesada (máximo 2,5 MB)' })
    const im = await Imagen.create({ tipo, datos })
    await Evento.update({ imagen: `/img/${im.id}` }, { where: { id: ev.id } })
    await cargarEventos()
    res.json({ ok: true, imagen: `/img/${im.id}` })
  } catch (e) {
    console.error('❌ Error subiendo la foto:', e?.message || e)
    res.status(500).json({ error: 'No se pudo subir la foto' })
  }
})

// Transferencias sin asignar a una compra (el organizador las asigna desde su cuenta de Chytapay)
app.get('/api/admin/sin-imputar', requireAuth(ORGANIZACION), async (_req, res) => {
  try {
    const filas = await SinImputar.findAll({ order: [['createdAt', 'DESC']], limit: 100, raw: true })
    res.json({ pagos: filas.map(f => ({ id: f.id, motivo: f.motivo, monto: Number(f.monto), pagador: f.pagador, orden: f.orden_id, fecha: f.fecha,
      resuelto: Boolean(Number(f.resuelto)), emitida: Boolean(Number(f.emitida)), cuenta: f.cuenta || null })) })
  } catch (e) {
    console.error('❌ Error en sin-imputar:', e?.message || e)
    res.status(500).json({ error: 'No se pudo armar la lista' })
  }
})
app.post('/api/admin/sin-imputar/:id/resuelto', requireAuth(['admin']), async (req, res) => {
  const [n] = await SinImputar.update({ resuelto: true }, { where: { id: Number(req.params.id) || 0 } }).catch(() => [0])
  res.json({ ok: Boolean(n) })
})

// Entrada de PRUEBA: QR real para probar los escáneres; no cuenta en ventas ni ocupa lugar.
app.post('/api/admin/entrada-prueba', requireAuth(['admin']), async (req, res) => {
  try {
    const ev = eventoDe(req.body?.evento) || eventoActual()
    if (!ev || !ev.tipos.length) return res.status(400).json({ error: 'Elegí un evento con tipos de entrada' })
    const tipo = tipoDe(ev, req.body?.tipo)?.id || ev.tipos[0].id
    const cantidad = Math.min(Math.max(parseInt(req.body?.cantidad, 10) || 1, 1), 5)
    const orden = await Orden.create({ id: 'orden_' + randomUUID(), evento: ev.id, tipo, nombre: 'ENTRADA DE PRUEBA', email: 'prueba@evento.local', dni: '0',
      metodo: 'prueba', cantidad, subtotal: 0, cargo: 0, total: 0, estado: 'pagada', pagadaEn: new Date() })
    const { entradas } = await emitirEntradas(orden, { mandarMail: false })
    res.json({ ok: true, ordenId: orden.id, evento: ev.id, tipo, qrs: entradas.map(e => ({ indice: e.indice, url: urlQR(e.codigo) })) })
  } catch (e) {
    console.error('❌ Error en entrada de prueba:', e?.message || e)
    res.status(500).json({ error: 'No se pudo generar la prueba' })
  }
})

// CORTESÍA (la administración y, si la gala lo habilita, el organizador: ver veCortesias): QR real que se manda por
// mail. Ocupa lugar pero no es venta.
app.post('/api/admin/entrada-cortesia', requireAuth(ROLES_CORTESIA), async (req, res) => {
  try {
    const nombre = String(req.body?.nombre || '').trim() || 'Invitación'
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!/^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]{2,}$/.test(email)) return res.status(400).json({ error: 'Falta el email de la persona invitada' })
    const ev = eventoDe(req.body?.evento)
    if (!ev || !noPaso(ev)) return res.status(400).json({ error: 'Elegí un evento que no haya pasado' })
    // Con sala, la cortesía lleva sus butacas (pueden ser de las que el organizador se guardó).
    let tipo = tipoDe(ev, req.body?.tipo)?.id, cantidad = Math.min(Math.max(parseInt(req.body?.cantidad, 10) || 1, 1), 20), butacas = null
    if (usaSala(ev)) {
      const b = butacasPedidas(ev, req.body?.butacas, 20)
      if (b.error) return res.status(400).json({ error: b.error })
      tipo = b.tipo; cantidad = b.butacas.length; butacas = b.butacas.join(',')
    }
    if (!tipo) return res.status(400).json({ error: 'Elegí el tipo de entrada' })
    const r = await crearOrdenConCupo({ id: 'orden_' + randomUUID(), evento: ev.id, tipo, nombre, email, dni: String(req.body?.dni || '').replace(/\D/g, '') || null,
      metodo: 'cortesia', vendedor: req.usuario.usuario, cantidad, butacas, subtotal: 0, cargo: 0, total: 0, estado: 'pagada', pagadaEn: new Date() }, { cortesia: true })
    if (r.error) return res.status(r.status).json({ error: r.error, ...(r.ocupadas ? { ocupadas: r.ocupadas, sala: r.sala } : {}) })
    await emitirEntradas(r.orden)
    console.log(`🎫 Cortesía: ${cantidad} ${ev.id}/${tipo} → ${email} (por ${req.usuario.usuario})`)
    res.json({ ok: true, ordenId: r.orden.id, cantidad, email })
  } catch (e) {
    console.error('❌ Error emitiendo cortesía:', e?.message || e)
    res.status(500).json({ error: 'No se pudo emitir la cortesía' })
  }
})

// VENTA EN UN PUNTO FÍSICO (vendedor o admin): el público paga en efectivo o por
// transferencia al vendedor, el QR sale en pantalla y se manda al mail.
app.post('/api/admin/venta-punto', requireAuth(['venta', 'admin']), async (req, res) => {
  try {
    const v = validarCompra(req.body || {}, { maximo: 20, online: false })
    if (v.error) return res.status(400).json({ error: v.error })
    const cobro = req.body?.cobro === 'transferencia' ? 'transferencia' : 'efectivo'
    const { subtotal, cargo, total } = importes(v.precio, v.cantidad, CARGO_PUNTO_PCT)
    const { precio, ...datos } = v
    const r = await crearOrdenConCupo({ id: 'orden_' + randomUUID(), ...datos, metodo: 'punto', vendedor: req.usuario.usuario, cobro,
      subtotal, cargo, total, estado: 'pagada', pagadaEn: new Date() })
    if (r.error) return res.status(r.status).json({ error: r.error, ...(r.ocupadas ? { ocupadas: r.ocupadas, sala: r.sala } : {}) })
    const { entradas } = await emitirEntradas(r.orden)
    console.log(`💵 Venta en punto (${req.usuario.usuario}, ${cobro}): ${v.cantidad} ${v.evento}/${v.tipo}${v.butacas ? ` [${v.butacas}]` : ''} → ${v.email} · ${pesos(total)}`)
    res.json({ ok: true, ordenId: r.orden.id, total, qrs: entradas.map(e => ({ indice: e.indice, url: urlQR(e.codigo), butaca: e.butaca ? etiquetaDe(e.butaca) : null })) })
  } catch (e) {
    console.error('❌ Error en venta en punto:', e?.message || e)
    res.status(500).json({ error: 'No se pudo registrar la venta' })
  }
})

// Liquidación del vendedor: lo que cobró y lo que tiene que rendir.
app.get('/api/admin/mis-ventas', requireAuth(['venta', 'admin']), async (req, res) => {
  try {
    const ordenes = await Orden.findAll({ where: { estado: 'pagada', metodo: 'punto', vendedor: req.usuario.usuario }, order: [['createdAt', 'DESC']] })
    const suma = k => ordenes.reduce((s, o) => s + Number(o[k]), 0)
    res.json({
      totales: { ventas: ordenes.length, entradas: suma('cantidad'), cobrado: suma('total'), paraOrganizador: suma('subtotal'), costoServicio: suma('cargo'),
        efectivo: ordenes.filter(o => o.cobro === 'efectivo').reduce((s, o) => s + o.total, 0),
        transferencia: ordenes.filter(o => o.cobro === 'transferencia').reduce((s, o) => s + o.total, 0) },
      ordenes: ordenes.map(o => filaOrden(o)),
    })
  } catch (e) {
    console.error('❌ Error en mis-ventas:', e?.message || e)
    res.status(500).json({ error: 'No se pudo armar la liquidación' })
  }
})

// QR de una orden en pantalla (staff)
app.get('/api/admin/orden/:id/qrs', requireAuth(['admin', 'control', 'venta', 'organizador']), async (req, res) => {
  try {
    const orden = await Orden.findByPk(req.params.id)
    if (!orden || (orden.metodo === 'cortesia' && !veCortesias(req))) return res.status(404).json({ error: 'Orden no encontrada' })
    if (req.usuario.rol === 'venta' && orden.vendedor !== req.usuario.usuario) return res.status(403).json({ error: 'Sin permiso' })
    const entradas = await Entrada.findAll({ where: { orden_id: orden.id }, order: [['indice', 'ASC']] })
    res.json({ ok: true, nombre: orden.nombre, email: orden.email, dni: orden.dni, evento: orden.evento, ...nombreDe(orden), cantidad: orden.cantidad,
      qrs: entradas.map(e => ({ indice: e.indice, url: urlQR(e.codigo), usado: e.usado, butaca: e.butaca ? etiquetaDe(e.butaca) : null })) })
  } catch (e) {
    console.error('❌ Error trayendo los QR:', e?.message || e)
    res.status(500).json({ error: 'No se pudieron traer los QR' })
  }
})

// Reenviar las entradas a otro email (para quien escribió mal el suyo)
app.post('/api/admin/orden/:id/reenviar', requireAuth(['admin', 'venta', 'organizador']), async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (email.length > 120 || !/^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]{2,}$/.test(email)) return res.status(400).json({ error: 'Email inválido' })
    const orden = await Orden.findByPk(req.params.id)
    if (!orden || orden.estado !== 'pagada' || (orden.metodo === 'cortesia' && !veCortesias(req))) return res.status(404).json({ error: 'Orden no encontrada o sin pagar' })
    if (req.usuario.rol === 'venta' && orden.vendedor !== req.usuario.usuario) return res.status(403).json({ error: 'Solo podés reenviar tus propias ventas' })
    const entradas = await Entrada.findAll({ where: { orden_id: orden.id }, order: [['indice', 'ASC']] })
    if (!entradas.length) return res.status(404).json({ error: 'La orden no tiene entradas emitidas' })
    await orden.update({ email })
    await enviarMailEntradas(orden, entradas)
    console.log(`📧 Reenvío: orden ${orden.id} → ${email} (por ${req.usuario.usuario})`)
    res.json({ ok: true, email, cantidad: entradas.length })
  } catch (e) {
    console.error('❌ Error reenviando:', e?.message || e)
    res.status(500).json({ error: 'No se pudo reenviar' })
  }
})

// Marcar el ingreso de toda una orden sin escanear (por ejemplo si el celular no prende)
app.post('/api/admin/orden/:id/ingresar', requireAuth(['admin', 'control', 'organizador']), async (req, res) => {
  try {
    const orden = await Orden.findByPk(req.params.id)
    if (!orden || orden.estado !== 'pagada') return res.status(400).json({ error: 'La orden no está pagada' })
    const ev = eventoDe(req.body?.evento) || eventoActual()
    if (ev && orden.evento !== ev.id) return res.status(400).json({ error: `Son entradas para ${eventoDe(orden.evento)?.nombre || 'otra fecha'}: hoy no valen` })
    const [marcadas] = await Entrada.update({ usado: true, usadoEn: new Date() }, { where: { orden_id: orden.id, usado: false } })
    console.log(`🚪 Ingreso manual ${orden.id}: ${marcadas} (por ${req.usuario.usuario})`)
    if (marcadas) darBienvenida(orden)
    res.json({ ok: true, marcadas, total: orden.cantidad, nombre: orden.nombre })
  } catch (e) {
    console.error('❌ Error en ingreso manual:', e?.message || e)
    res.status(500).json({ error: 'No se pudo marcar el ingreso' })
  }
})

// Repesca a pedido ("pagué y no me llegó")
app.post('/api/admin/repescar', requireAuth(['admin']), async (_req, res) => {
  try {
    const antes = await Orden.count({ where: { estado: { [Op.in]: ['pendiente', 'abandonada'] }, metodo: 'chytapay' } })
    const emitidas = await repescarPagos()
    res.json({ ok: true, revisadas: antes, emitidas })
  } catch (e) {
    console.error('❌ Error en la repesca manual:', e?.message || e)
    res.status(500).json({ error: 'No se pudo revisar' })
  }
})

// ── Conectar la cuenta de Chytapay del organizador (solo admin) ──
// El admin genera el enlace y se lo manda al organizador por WhatsApp; lo abre cuando puede, entra con su
// usuario de Chytapay, ve la comisión y autoriza. Chytapay lo manda de vuelta a /chytapay/vuelta.
// El enlace dura HORAS_ENLACE y sigue sirviendo aunque el servidor se reinicie (un deploy): el "state" va
// firmado, no guardado en memoria. El "code" de Chytapay sirve una sola vez: repetir la vuelta no conecta dos veces.
const HORAS_ENLACE = 72
const firmaState = cuerpo => createHmac('sha256', QR_SECRET).update('chytapay-state:' + cuerpo).digest('base64url').slice(0, 32)
// El enlace dice para cuál de las cuentas es (1 o 2): va firmado adentro del state.
function nuevoState(cuenta = 1) {
  const cuerpo = Buffer.from(JSON.stringify({ exp: Date.now() + HORAS_ENLACE * 3600000, n: randomBytes(9).toString('base64url'), ...(cuenta !== 1 ? { c: cuenta } : {}) })).toString('base64url')
  return `${cuerpo}.${firmaState(cuerpo)}`
}
// Devuelve lo que lleva adentro (con la cuenta) si la firma es buena y no venció; si no, null.
function stateVigente(state) {
  const [cuerpo, firma] = String(state || '').split('.')
  if (!cuerpo || !firma) return null
  const a = Buffer.from(firma), b = Buffer.from(firmaState(cuerpo))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try { const d = JSON.parse(Buffer.from(cuerpo, 'base64url').toString()); return d.exp > Date.now() ? { cuenta: d.c === 2 ? 2 : 1 } : null } catch { return null }
}
const datosVinculo = v => ({ cuenta: v.id, nombre: v.nombre, fantasia: v.fantasia, cuit: v.cuit, email: v.email, conectadoEn: v.conectadoEn })
app.get('/api/admin/chytapay', requireAuth(['admin']), async (_req, res) => {
  try {
    const todas = await vinculos()
    const v = todas.find(x => x.id === 1)
    // Con dos cuentas, lo cobrado en cada una (todas las fechas) y cómo se reparten las compras.
    let cobrado = null
    if (DOS_CUENTAS) {
      const filas = await Orden.findAll({ where: { estado: 'pagada', metodo: 'chytapay' }, raw: true, group: ['cuenta'],
        attributes: ['cuenta', [fn('SUM', col('cantidad')), 'entradas'], [fn('SUM', col('total')), 'cobrado']] })
      cobrado = [1, 2].map(c => filas.filter(f => (Number(f.cuenta) || 1) === c).reduce((a, f) => ({ cuenta: c, entradas: a.entradas + Number(f.entradas || 0), cobrado: a.cobrado + Number(f.cobrado || 0) }), { cuenta: c, entradas: 0, cobrado: 0 }))
    }
    res.json({ configurado: chytapayConfigurado(), produccion: chytapayEsProduccion(), sede: sedeConfigurada() || null,
      vinculo: v ? datosVinculo(v) : null, dosCuentas: DOS_CUENTAS || null, cuentas: todas.map(datosVinculo), cobrado })
  } catch (e) {
    res.status(500).json({ error: 'No se pudo consultar la conexión' })
  }
})
app.post('/api/admin/chytapay/conectar', requireAuth(['admin']), (req, res) => {
  if (!process.env.CHYTAPAY_CLIENT_ID || !process.env.CHYTAPAY_CLIENT_SECRET) return res.status(400).json({ error: 'Faltan CHYTAPAY_CLIENT_ID y CHYTAPAY_CLIENT_SECRET en el servidor' })
  const cuenta = Number(req.body?.cuenta) === 2 ? 2 : 1
  if (cuenta === 2 && !DOS_CUENTAS) return res.status(400).json({ error: 'Esta gala cobra en una sola cuenta' })
  res.json({ url: urlAutorizar(nuevoState(cuenta)), horas: HORAS_ENLACE, cuenta })
})
app.get('/chytapay/vuelta', rateLimit({ windowMs: 60000, max: 20 }), async (req, res) => {
  const state = String(req.query.state || ''), code = String(req.query.code || '')
  const datos = stateVigente(state)
  if (!datos) return res.redirect('/admin?chytapay=vencido')
  if (!code) return res.redirect('/admin?chytapay=cancelado')
  const cual = DOS_CUENTAS ? `&cuenta=${datos.cuenta}` : ''
  try {
    const tokens = await canjearCode(code)
    const v = await guardarVinculo(tokens, datos.cuenta)
    console.log(`🔗 Chytapay conectado${DOS_CUENTAS ? ` (cuenta ${datos.cuenta})` : ''}: ${v.nombre} (${v.cuit})`)
    // La cuenta queda conectada aunque falle la sede: se reintenta desde Herramientas.
    let sede = ''
    if (sedeConfigurada()) {
      try { await asignarSede(tokens.idToken); sede = '&sede=ok'; console.log(`🏠 Cuenta asignada a la sede "${sedeConfigurada()}"`) }
      catch (e) { sede = '&sede=error'; console.error('❌ Sede de Chytapay:', e?.message || e) }
    }
    res.redirect('/admin?chytapay=ok' + cual + sede)
  } catch (e) {
    console.error('❌ Error conectando Chytapay:', e?.message || e)
    res.redirect(`/admin?chytapay=${e?.mismaCuenta ? 'misma' : 'error'}${cual}`)
  }
})
// Reasignar las cuentas conectadas a la sede de esta gala (si la sede se creó después de conectar).
app.post('/api/admin/chytapay/sede', requireAuth(['admin']), async (_req, res) => {
  try {
    if (!sedeConfigurada()) return res.status(400).json({ error: 'Falta CHYTAPAY_SEDE en el servidor (la key de la sede de esta gala)' })
    const todas = await vinculos()
    if (!todas.length) return res.status(400).json({ error: 'Primero conectá la cuenta de Chytapay de la academia' })
    for (const v of todas) await asignarSede(null, v.id)
    res.json({ ok: true, sede: sedeConfigurada(), cuentas: todas.length })
  } catch (e) {
    console.error('❌ Sede de Chytapay:', e?.message || e)
    res.status(500).json({ error: e?.message || 'No se pudo asignar la sede' })
  }
})

// ═══════════════════════════════════════════════════════════════
//  BUTACAS: el plano con lo ocupado (público) y el plano del panel
// ═══════════════════════════════════════════════════════════════
// Para la compra: qué butacas no se pueden elegir. No dice por qué (vendida, pagándose o guardada por el
// organizador) ni de quién. "orden" = la compra sin pagar de este navegador: sus butacas se muestran libres
// para él, así puede volver a pagarlas o cambiarlas (el número de compra no se adivina).
// Lo vendido y pagándose sale de la base cada 3 s como mucho (en la apertura lo piden cientos de familias). Cada
// compra nueva borra la copia y le sube el número a la función: una lectura que había empezado antes de esa compra
// no se guarda (si no, durante 3 s el plano la mostraba libre y alguien la podía apartar al tocarla).
const _salaCache = new Map(), _salaGen = new Map()   // evento → { t, tomadas } · evento → número de cambios
async function tomadasEnCache(evId) {
  const c = _salaCache.get(evId)
  if (c && Date.now() - c.t <= 3000) return c.tomadas
  let tomadas
  for (let i = 0; i < 3; i++) {
    const g = _salaGen.get(evId) || 0
    tomadas = await butacasTomadas(evId)
    if ((_salaGen.get(evId) || 0) === g) { _salaCache.set(evId, { t: Date.now(), tomadas }); break }
  }
  return tomadas
}
const sinCacheSala = id => { _salaCache.delete(id); _salaGen.set(id, (_salaGen.get(id) || 0) + 1) }

// El plano como lo ve un navegador: lo ocupado (sin decir por qué) y lo que él tiene apartado, con los segundos que
// le quedan para ir a pagar. orden = su compra sin pagar: esas butacas le salen libres.
async function salaPara(ev, { cliente = null, orden = '' } = {}) {
  const tomadas = await tomadasEnCache(ev.id)
  const ocupadas = [...tomadas].filter(([, o]) => !(orden && o.id === orden && o.estado !== 'pagada')).map(([id]) => id)
  const mia = APARTADAS.de(ev.id, cliente)
  return {
    ocupadas: [...new Set([...ocupadas, ...(ev.bloqueadas || []), ...(ev.reservadas || []), ...APARTADAS.deOtros(ev.id, cliente)])],
    mias: mia?.butacas || [], quedan: mia ? Math.max(0, Math.round((mia.hasta - Date.now()) / 1000)) : null,
  }
}
app.get('/api/sala', rateLimit({ windowMs: 60000, max: SALA_IP_MINUTO }), async (req, res) => {
  const ev = eventoDe(req.query.evento)
  if (!usaSala(ev) || !Number(ev.publicado)) return res.status(404).json({ error: 'Esta fecha no tiene butacas numeradas' })
  try {
    res.set('Cache-Control', 'no-store')
    res.json(await salaPara(ev, { cliente: clienteValido(req.query.cliente), orden: String(req.query.orden || '').slice(0, 60) }))
  } catch (e) {
    console.error('❌ Error armando la sala:', e?.message || e)
    res.status(500).json({ error: 'No se pudo cargar el plano' })
  }
})

// Tocar una butaca la aparta para ese navegador (y tocarla de nuevo la suelta). Cada respuesta trae el plano de este
// momento, así en la apertura el que está eligiendo ve enseguida lo que se ocupó. Nada de esto pasa por la base.
const TOQUES_IP_MINUTO = numEnv('MAX_TOQUES_IP_MINUTO', 300)
app.post('/api/sala/apartar', rateLimit({ windowMs: 60000, max: TOQUES_IP_MINUTO }), async (req, res) => {
  const ev = eventoDe(req.body?.evento)
  if (!usaSala(ev) || !Number(ev.publicado)) return res.status(404).json({ error: 'Esta fecha no tiene butacas numeradas' })
  if (!VENTA_ABIERTA || !chytapayConfigurado() || !vendibleOnline(ev)) return res.status(403).json({ error: 'La venta online no está abierta.' })
  const cliente = clienteValido(req.body?.cliente)
  const butaca = leerButacas([req.body?.butaca], SALA)?.[0]
  if (!cliente || !butaca) return res.status(400).json({ error: 'Esa butaca no existe. Recargá la página.' })
  const orden = String(req.body?.orden || '').slice(0, 60)
  try {
    if (req.body?.soltar === true) {
      APARTADAS.soltar(ev.id, cliente, butaca)
      return res.json({ ok: true, ...(await salaPara(ev, { cliente, orden })) })
    }
    const tomadas = await tomadasEnCache(ev.id)
    // Desde acá hasta apartarla no hay ningún await: nadie más puede tocarla en el medio.
    const t = tomadas.get(butaca)
    const vendida = t && !(orden && t.id === orden && t.estado !== 'pagada')
    const r = vendida || (ev.bloqueadas || []).includes(butaca) || (ev.reservadas || []).includes(butaca) ? { error: 'ocupada' }
      : APARTADAS.apartar(ev.id, cliente, butaca, ipDe(req))
    if (r.error === 'tope_ip') return res.status(429).json({ error: 'Hay demasiadas butacas apartadas desde esta conexión. Probá en unos minutos o con otra conexión (wifi o datos).' })
    const sala = await salaPara(ev, { cliente, orden })
    if (r.error === 'tope') return res.status(409).json({ error: `Podés elegir hasta ${MAX_ENTRADAS} butacas por compra.`, ...sala })
    if (r.error) return res.status(409).json({ error: `La butaca ${etiquetaDe(butaca)} ya la eligió otra persona. Elegí otra.`, ...sala })
    res.json({ ok: true, ...sala })
  } catch (e) {
    console.error('❌ Error apartando una butaca:', e?.message || e)
    res.status(500).json({ error: 'No se pudo apartar la butaca. Probá de nuevo.' })
  }
})
// Al cerrar o dejar la página de compra se sueltan sus butacas (si no, quedarían apartadas hasta que venza el tiempo).
app.post('/api/sala/soltar', rateLimit({ windowMs: 60000, max: TOQUES_IP_MINUTO }), (req, res) => {
  const ev = eventoDe(req.body?.evento), cliente = clienteValido(req.body?.cliente)
  if (ev && cliente) APARTADAS.soltarTodas(ev.id, cliente)
  res.json({ ok: true })
})

// Para el panel: el estado de cada butaca ocupada. La organización ve de quién es; la boletería, solo si está libre.
app.get('/api/admin/sala', requireAuth(['admin', 'organizador', 'venta', 'control']), async (req, res) => {
  try {
    const ev = eventoDe(req.query.evento) || eventoActual()
    if (!usaSala(ev)) return res.json({ sala: null })
    const veQuien = ORGANIZACION.includes(req.usuario.rol) || req.usuario.rol === 'control'
    const tomadas = await butacasTomadas(ev.id)
    const ingresos = veQuien ? new Set((await Entrada.findAll({ where: { evento: ev.id, usado: true, butaca: { [Op.ne]: null } }, attributes: ['butaca'], raw: true })).map(e => e.butaca)) : new Set()
    const butacas = {}, ver = veCortesias(req)
    let ocultas = 0
    for (const [id, o] of tomadas) {
      if (!ver && o.metodo === 'cortesia') { butacas[id] = { estado: 'ocupada' }; ocultas++; continue }
      const estado = o.estado === 'pagada' ? (o.metodo === 'cortesia' ? 'cortesia' : 'vendida') : aTiempo(o) ? 'pagando' : 'retenida'
      butacas[id] = veQuien ? { estado, orden: o.id, nombre: o.nombre, metodo: o.metodo, vendedor: o.vendedor, entro: ingresos.has(id) } : { estado }
    }
    // Las reservadas (invitaciones de la organización) se ven ocupadas, sin nombre ni motivo, y no se cuentan: la sala
    // de esa función tiene esas butacas menos. Van antes que las guardadas: si una estuviera en las dos, no se nombra.
    const resv = (ev.reservadas || []).filter(id => !butacas[id])
    for (const id of resv) butacas[id] = { estado: 'ocupada' }
    for (const id of ev.bloqueadas || []) if (!butacas[id]) butacas[id] = { estado: 'bloqueada' }
    // Las que alguien tocó en la web y todavía no fue a pagar: ni la boletería ni las cortesías pueden usarlas.
    for (const id of APARTADAS.todas(ev.id)) if (!butacas[id]) butacas[id] = { estado: 'eligiendo' }
    const total = SALA.total - resv.length - ocultas
    const cuentas = { libres: total, vendida: 0, pagando: 0, retenida: 0, eligiendo: 0, cortesia: 0, bloqueada: 0 }
    for (const b of Object.values(butacas)) if (b.estado !== 'ocupada') { cuentas[b.estado]++; cuentas.libres-- }
    res.json({ evento: ev.id, butacas, cuentas, total })
  } catch (e) {
    console.error('❌ Error en la sala del panel:', e?.message || e)
    res.status(500).json({ error: 'No se pudo cargar el plano' })
  }
})

// Liberar las butacas de una compra vencida sin pago (retenida): la organización revisó el caso y decide soltarlas.
// Antes se pregunta a Chytapay si la plata entró (si entró, se emite en vez de liberar) y se mira que no haya una
// transferencia de esta compra esperando en "sin asignar". Si el pago llega después de liberarlas, se emite igual:
// con esas butacas si siguen libres o con las mejores que queden.
app.post('/api/admin/orden/:id/liberar', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const orden = await Orden.findByPk(String(req.params.id))
    if (!orden || !retenida(orden)) return res.status(404).json({ error: 'Esa compra no tiene butacas guardadas para liberar.' })
    if (aTiempo(orden)) return res.status(409).json({ error: 'Todavía está dentro de la hora para transferir: esperá a que venza.' })
    if (await SinImputar.count({ where: { orden_id: orden.id, resuelto: false } }))
      return res.status(409).json({ error: 'Llegó una transferencia de esta compra que no se pudo asignar sola: revisala en Herramientas → "Transferencias sin asignar" antes de liberar.' })
    let pagada
    try { pagada = await verificarYEmitir(orden) } catch (e) {
      console.error(`⚠️ Liberar ${orden.id}: Chytapay no contestó:`, e?.message || e)
      return res.status(503).json({ error: 'No pudimos preguntarle a Chytapay si esta compra se pagó. Probá de nuevo en un rato.' })
    }
    if (pagada) return res.json({ ok: true, emitida: true })
    const [n] = await Orden.update({ estado: 'abandonada', liberadaEn: new Date(), liberadaPor: String(req.usuario.usuario).slice(0, 60) },
      { where: { id: orden.id, estado: { [Op.in]: ['pendiente', 'abandonada'] }, liberadaEn: null } })
    if (!n) return res.status(409).json({ error: 'La compra cambió recién (¿se pagó?). Actualizá la pantalla.' })
    sinCacheSala(orden.evento)
    console.log(`🔓 Butacas liberadas (${orden.butacas}) de la compra ${orden.id} por ${req.usuario.usuario}`)
    res.json({ ok: true, butacas: resumenButacas(SALA, butacasDe(orden)) })
  } catch (e) {
    console.error('❌ Error liberando butacas:', e?.message || e)
    res.status(500).json({ error: 'No se pudieron liberar las butacas' })
  }
})

// Guardar (bloquear) o largar butacas: las guardadas no salen a la venta; se dan como cortesía.
app.post('/api/admin/sala/bloquear', requireAuth(ORGANIZACION), async (req, res) => {
  try {
    const ev = eventoDe(req.body?.evento)
    if (!usaSala(ev)) return res.status(400).json({ error: 'Esta fecha no tiene butacas numeradas' })
    const lista = leerButacas(req.body?.butacas, SALA)
    if (!lista?.length) return res.status(400).json({ error: 'Elegí las butacas en el plano' })
    const bloquear = req.body?.bloquear !== false
    const r = await conCupo(ev.id, async transaction => {
      const fila = await Evento.findByPk(ev.id, { transaction })
      const actuales = new Set(fila.bloqueadas || [])
      if (bloquear) {
        const tomadas = await butacasTomadas(ev.id, { transaction })
        const resv = new Set(fila.reservadas || []), eligiendo = new Set(APARTADAS.todas(ev.id))
        const ocupadas = lista.filter(b => tomadas.has(b) || resv.has(b) || eligiendo.has(b))
        if (ocupadas.length) return { error: `No se pueden guardar: ${resumenButacas(SALA, ocupadas)} ya ${ocupadas.length === 1 ? 'está vendida, pagándose o la está eligiendo alguien en la web' : 'están vendidas, pagándose o las está eligiendo alguien en la web'}.` }
        lista.forEach(b => actuales.add(b))
      } else lista.forEach(b => actuales.delete(b))
      fila.bloqueadas = [...actuales]
      await fila.save({ transaction })
      return { n: actuales.size }
    })
    if (r.error) return res.status(409).json({ error: r.error })
    await cargarEventos(); sinCacheSala(ev.id)
    console.log(`🔒 Butacas ${bloquear ? 'guardadas' : 'liberadas'} (${lista.join(',')}) por ${req.usuario.usuario}: quedan ${r.n} guardadas`)
    res.json({ ok: true, bloqueadas: r.n })
  } catch (e) {
    console.error('❌ Error guardando butacas:', e?.message || e)
    res.status(500).json({ error: 'No se pudo guardar' })
  }
})

// ═══════════════════════════════════════════════════════════════
//  5) CONFIG PÚBLICA para la página y la compra
//  Los precios salen de acá y NO se escriben a mano en el HTML: si no, la página
//  muestra un total y el cobro es por otro. El cupo NUNCA se manda: solo "pocas" o "agotado".
// ═══════════════════════════════════════════════════════════════
let _ocCache = { t: 0, v: null }   // la página la pide en cada visita: 20 s de caché alcanzan
async function estadosDeTipos() {
  if (_ocCache.v && Date.now() - _ocCache.t < 20000) return _ocCache.v
  const v = {}
  for (const ev of EVENTOS.values()) {
    if (!Number(ev.publicado) || !noPaso(ev)) continue
    const oc = await ocupacion(ev.id)
    // "Quedan pocas" también según el tamaño del tipo: con 30 de tope, la zona verde de Rítmica (16 lugares) decía
    // "quedan pocas" sin haber vendido ninguna, y en las funciones por cantidad se ve en la tarjeta (20/11/2026).
    v[ev.id] = Object.fromEntries(Object.entries(oc).map(([k, t]) => [k, t.libres <= 0 ? 'agotado' : t.libres <= Math.min(POCAS, Math.ceil(t.cupo / 4)) ? 'pocas' : 'disponible']))
  }
  _ocCache = { t: Date.now(), v }
  return v
}
app.get('/api/config', async (_req, res) => {
  let estados = {}
  try { estados = await estadosDeTipos() } catch { /* sin base, se muestra disponible: la compra igual controla el cupo */ }
  res.set('Cache-Control', 'no-cache')
  const online = VENTA_ABIERTA && chytapayConfigurado()
  res.json({
    ventaAbierta: online, maxEntradas: MAX_ENTRADAS, cargoPct: CARGO_PCT, cargoPuntoPct: CARGO_PUNTO_PCT, reservaMinutos: RESERVA_MINUTOS,
    ...(SALA ? { apartarMinutos: APARTAR_MINUTOS } : {}),
    sitio: SITIO,
    eventos: [...EVENTOS.values()].filter(e => Number(e.publicado) && noPaso(e)).map(e => ({
      id: e.id, nombre: e.nombre, subtitulo: e.subtitulo, fecha: e.fecha, hora: e.hora, cuando: cuandoDe(e), puertas: e.puertas,
      artistas: e.artistas, descripcion: e.descripcion, imagen: e.imagen, nota: e.nota, vendible: online && vendibleOnline(e),
      ventaHasta: e.ventaHasta || null, ...(SALA ? { numerada: usaSala(e) } : {}),
      externo: e.externoUrl || e.externoPrecio || e.externoTexto ? { url: e.externoUrl, texto: e.externoTexto, precio: e.externoPrecio } : null,
      // final = lo que paga hoy el público. etapas = el calendario de precios (finales), para mostrarlo;
      // finalDespues = el precio cuando terminan las etapas (por ejemplo, en puerta).
      tipos: Object.fromEntries(e.tipos.map(t => [t.id, { nombre: t.nombre, corto: t.corto, detalle: t.detalle, precio: precioVigente(t),
        final: finalDe(precioVigente(t)), estado: estados[e.id]?.[t.id] || 'disponible', ...etapasPublicas(t) }])),
    })),
    sandbox: !chytapayEsProduccion(),
  })
})
// Para el panel: todos los eventos (también los no publicados) con sus tipos, para la puerta,
// la boletería y las cortesías.
app.get('/api/admin/config', requireAuth(['admin', 'control', 'venta', 'organizador']), (req, res) => {
  res.json({ cargoPuntoPct: CARGO_PUNTO_PCT, actual: eventoActual()?.id || null, sandbox: !chytapayEsProduccion(), precioIncluyeCargo: SITIO.precioIncluyeCargo, modo: SITIO.modo,
    sala: SITIO.sala || null, cortesias: veCortesias(req),   // si este usuario emite y ve las cortesías
    dosCuentas: Boolean(DOS_CUENTAS),
    familiaDe: SITIO.familiaDe ? SITIO.familiaDe.columna : null,   // la columna "Patinadora" en Operaciones
    // unidadPunto: lo que cobra la boletería por entrada hoy (mismo cálculo que el servidor).
    eventos: [...EVENTOS.values()].map(e => ({ id: e.id, nombre: e.nombre, fecha: e.fecha, cuando: cuandoDe(e), pasado: !noPaso(e), ...(SALA ? { numerada: usaSala(e) } : {}),
      tipos: e.tipos.map(t => ({ ...t, unidadPunto: finalDe(precioVigente(t), CARGO_PUNTO_PCT) })) })) })
})

// Direcciones cortas (se dictan por teléfono sin decir "punto html")
for (const p of ['comprar', 'admin', 'mis-entradas', 'pago-exitoso', 'pago-pendiente', 'pago-fallido']) {
  app.get('/' + p, (_req, res) => res.sendFile(join(FRONT, p + '.html')))
}
app.get('/panel', (_req, res) => res.redirect('/admin'))
app.get('/puerta', (_req, res) => res.redirect('/admin'))
app.get('/entradas', (_req, res) => res.redirect('/mis-entradas'))
app.get('/health', (_req, res) => res.send(`Backend ${SITIO.nombre} ✅`))

// Levantar el server YA, sin esperar la base (Render necesita que responda rápido)
app.listen(PORT, () => {
  console.log(`🚀 ${SITIO.nombre} (tema ${TEMA}): puerto ${PORT}`)
  if (!chytapayConfigurado()) console.warn('⚠️ Faltan datos de Chytapay (CHYTAPAY_*): la venta online queda cerrada')
  console.log(`💳 Chytapay [${chytapayEsProduccion() ? 'PRODUCCIÓN' : 'sandbox'}] · cargo ${CARGO_PCT}% online, ${CARGO_PUNTO_PCT}% en puntos · reserva ${RESERVA_MINUTOS} min${SALA ? ` · butacas apartadas ${APARTAR_MINUTOS} min al tocarlas · numeradas: ${FUNCIONES_NUMERADAS ? [...FUNCIONES_NUMERADAS].join(', ') || 'ninguna' : 'todas'}` : ''} ${DOS_CUENTAS ? ` · dos cuentas de Chytapay (${DOS_CUENTAS.reparto === 'primeras' ? `las primeras ${DOS_CUENTAS.entradas} entradas a la 1` : 'parejas'})` : ''} · venta ${VENTA_ABIERTA ? 'ABIERTA' : 'cerrada'}`)
})

// ═══════════════════════════════════════════════════════════════
//  REPESCA DE PAGOS: pregunta a Chytapay por las órdenes pendientes
//  (el comprador cerró la pestaña o el aviso no llegó). Una compra vencida que el organizador
//  después imputa a mano también se emite.
// ═══════════════════════════════════════════════════════════════
const REPESCA_MINUTOS = numEnv('REPESCA_MINUTOS', 2)
const REPESCA_HORAS = numEnv('REPESCA_HORAS', 24)
const REPESCA_MAX = numEnv('REPESCA_MAX', 30)
let repescaCorriendo = false
async function repescarPagos() {
  if (repescaCorriendo || !chytapayConfigurado()) return 0
  repescaCorriendo = true
  let emitidas = 0
  try {
    const pendientes = await Orden.findAll({
      where: { estado: { [Op.in]: ['pendiente', 'abandonada'] }, metodo: 'chytapay', createdAt: { [Op.gte]: new Date(Date.now() - REPESCA_HORAS * 3600 * 1000) } },
      order: [['updatedAt', 'ASC']], limit: REPESCA_MAX,
    })
    for (const orden of pendientes) {
      try { if (await verificarYEmitir(orden)) emitidas++ } catch (e) { console.error(`⚠️ Repesca ${orden.id}:`, e?.message || e) }
      // Se toca updatedAt para que la próxima pasada empiece por otras (rota entre todas las pendientes).
      if (orden.estado !== 'pagada') await Orden.update({ avisadoEn: orden.avisadoEn }, { where: { id: orden.id } }).catch(() => {})
    }
    if (emitidas) console.log(`✅ Repesca: ${emitidas} de ${pendientes.length} pendientes se emitieron.`)
  } catch (e) {
    console.error('⚠️ Error en la repesca:', e?.message || e)
  } finally {
    repescaCorriendo = false
  }
  return emitidas
}

// ═══════════════════════════════════════════════════════════════
//  RECUPERO DE COMPRAS A MEDIO CAMINO: un mail, una sola vez, ofreciendo ayuda.
// ═══════════════════════════════════════════════════════════════
// Siempre después de que vence el cobro: antes, el comprador todavía puede estar transfiriendo (0 = apagado).
const RECUPERO_MINUTOS = numEnv('RECUPERO_MINUTOS', RESERVA_MINUTOS + 15) > 0 ? Math.max(RESERVA_MINUTOS + 5, numEnv('RECUPERO_MINUTOS', RESERVA_MINUTOS + 15)) : 0
const RECUPERO_HORAS = numEnv('RECUPERO_HORAS', 48)
let recuperoCorriendo = false
async function recuperarPendientes() {
  if (recuperoCorriendo) return
  recuperoCorriendo = true
  try {
    const ahora = Date.now()
    const candidatas = await Orden.findAll({
      where: { estado: { [Op.in]: ['pendiente', 'abandonada'] }, avisadoEn: null, metodo: 'chytapay',
        createdAt: { [Op.lte]: new Date(ahora - RECUPERO_MINUTOS * 60000), [Op.gte]: new Date(ahora - RECUPERO_HORAS * 3600000) } },
      order: [['createdAt', 'ASC']], limit: 20,
    })
    const yaEscritos = new Set()
    for (const orden of candidatas) {
      const mail = String(orden.email || '').toLowerCase()
      const compro = await Orden.count({ where: { email: orden.email, evento: orden.evento, estado: 'pagada' } })
      const ev = eventoDe(orden.evento)
      if (!compro && ev && vendibleOnline(ev) && mail.includes('@') && !yaEscritos.has(mail)) {
        try { await enviarMailPendiente(orden); yaEscritos.add(mail) } catch (e) { console.error(`⚠️ No se pudo escribir a ${orden.email}:`, e?.message || e) }
      }
      await orden.update({ avisadoEn: new Date() })   // se marca igual: nunca dos veces
    }
  } catch (e) {
    console.error('⚠️ Error en el recupero:', e?.message || e)
  } finally {
    recuperoCorriendo = false
  }
}

// sync() crea las tablas que faltan pero no les agrega columnas nuevas: esto suma las que falten
// (cuando el sistema crece y una base ya existe). Nunca borra ni cambia columnas.
async function completarColumnas() {
  const qi = sequelize.getQueryInterface()
  for (const modelo of [Evento, Orden, Entrada, SinImputar]) {
    const tabla = modelo.getTableName()
    const hay = await qi.describeTable(tabla)
    for (const [nombre, attr] of Object.entries(modelo.getAttributes())) {
      const columna = attr.field || nombre
      if (!hay[columna]) { await qi.addColumn(tabla, columna, { type: attr.type, allowNull: true }); console.log(`🧩 Columna nueva: ${tabla}.${columna}`) }
    }
  }
}

// Las fechas de la ficha se cargan una sola vez: si ya existen en la base, manda la base (el panel).
async function sembrarEventos() {
  for (const e of SEMILLAS) {
    if (!(await Evento.findByPk(e.id))) { await Evento.create(e); console.log(`🗓️ Evento de la ficha cargado: ${e.id}`) }
  }
}

// Conectar la base en segundo plano y crear las tablas si no existen
sequelize.authenticate()
  .then(() => sequelize.sync())
  .then(completarColumnas)
  .then(sembrarEventos)
  .then(cargarEventos)
  .then(() => {
    console.log(`🗄️  Base MySQL conectada · ${EVENTOS.size} evento(s) en la cartelera`)
    if (REPESCA_MINUTOS > 0) { setInterval(repescarPagos, REPESCA_MINUTOS * 60000); setTimeout(repescarPagos, 20000) }
    if (RECUPERO_MINUTOS > 0) { setInterval(recuperarPendientes, 5 * 60000); setTimeout(recuperarPendientes, 90000) }
  })
  .catch(e => {
    console.error('❌ No se pudo conectar a la base:', e?.message || e)
    console.error('   Revisá DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME y la lista de IPs permitidas de Aiven')
  })

// Que un error async no tumbe el proceso
process.on('unhandledRejection', e => console.error('⚠️ unhandledRejection:', e?.message || e))
process.on('uncaughtException', e => console.error('⚠️ uncaughtException:', e?.message || e))
