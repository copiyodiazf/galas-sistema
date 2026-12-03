// Ficha del sitio (sitio.json o el archivo de SITIO_ARCHIVO): datos del lugar u organizador y las fechas
// iniciales de la cartelera. Las fechas viven en la base (tabla eventos): las de la ficha se cargan una
// sola vez, si todavía no existen; las nuevas se cargan desde el panel.
// Si la ficha está mal, el servidor no arranca: mejor eso que vender con un precio equivocado.
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join, isAbsolute } from 'path'

const aqui = dirname(fileURLToPath(import.meta.url))
const limpio = (s, max = 200) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, max)
// MySQL devuelve los sí/no como 0/1; el panel, como true/false. Sin dato = sí.
const apagado = v => v === false || v === 0 || v === '0' || v === 'false'

export function slug(texto) {
  return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
}

// Valida y normaliza un evento (de la ficha o del panel). Devuelve { evento } o { error }.
export function normalizarEvento(d, { idFijo } = {}) {
  const nombre = limpio(d.nombre, 120)
  if (nombre.length < 3) return { error: 'Falta el nombre del evento' }
  const fecha = String(d.fecha || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || isNaN(new Date(fecha + 'T12:00:00Z'))) return { error: 'La fecha va como AAAA-MM-DD' }
  const hora = limpio(d.hora, 10)
  if (hora && !/^\d{1,2}:\d{2}$/.test(hora)) return { error: 'La hora va como 21:30' }
  const artistas = (Array.isArray(d.artistas) ? d.artistas : String(d.artistas || '').split(/\n|,/)).map(a => limpio(a, 80)).filter(Boolean).slice(0, 20)
  // Un evento puede publicarse SIN tipos de entrada todavía (precio a confirmar): se ve en la cartelera
  // como "Entradas muy pronto" y no se puede comprar hasta que se le cargue al menos un tipo.
  const tiposEntrada = Array.isArray(d.tipos) ? d.tipos : []
  const tipos = [], vistos = new Set()
  for (const t of tiposEntrada.slice(0, 10)) {
    const tn = limpio(t.nombre, 60)
    const id = slug(t.id || tn).slice(0, 40)
    if (!id || !tn) return { error: 'Cada tipo de entrada necesita un nombre' }
    if (vistos.has(id)) return { error: `El tipo "${tn}" está repetido` }
    vistos.add(id)
    const precio = Math.round(Number(t.precio)), cupo = Math.round(Number(t.cupo))
    if (!(precio > 0)) return { error: `"${tn}": falta el precio` }
    if (!(cupo > 0)) return { error: `"${tn}": falta la capacidad (cupo)` }
    // Etapas de precio ("hasta el 30/11, $20.000"): rigen hasta el final de su día "hasta", en orden.
    // Después de la última vale `precio` (por ejemplo, el precio en puerta).
    const etapas = []
    for (const e of (Array.isArray(t.etapas) ? t.etapas : []).slice(0, 6)) {
      const hasta = String(e.hasta || '').slice(0, 10), p = Math.round(Number(e.precio))
      if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta) || isNaN(new Date(hasta + 'T12:00:00Z'))) return { error: `"${tn}": cada etapa necesita su fecha "hasta" (AAAA-MM-DD)` }
      if (!(p > 0)) return { error: `"${tn}": a la etapa hasta ${hasta} le falta el precio` }
      if (etapas.length && hasta <= etapas[etapas.length - 1].hasta) return { error: `"${tn}": las etapas van en orden de fecha` }
      etapas.push({ hasta, precio: p, nombre: limpio(e.nombre, 40) || null })
    }
    tipos.push({ id, nombre: tn, corto: limpio(t.corto || tn, 24), detalle: limpio(t.detalle, 80), precio, cupo, ...(etapas.length ? { etapas } : {}) })
  }
  // Último día de venta ONLINE (incluido). Sin dato, se vende online hasta la noche del evento.
  const ventaHasta = String(d.ventaHasta || '').slice(0, 10)
  if (ventaHasta && (!/^\d{4}-\d{2}-\d{2}$/.test(ventaHasta) || ventaHasta > fecha)) return { error: 'El último día de venta online va como AAAA-MM-DD y no puede ser después del evento' }
  const externoUrl = limpio(d.externoUrl, 300)
  if (externoUrl && !/^https:\/\/[^\s<>"']+$/i.test(externoUrl)) return { error: 'El enlace de la otra ticketera tiene que empezar con https://' }
  const externoTexto = limpio(d.externoTexto, 80), externoPrecio = limpio(d.externoPrecio, 80)
  if ((externoUrl || externoTexto || externoPrecio) && tipos.length) return { error: 'Una fecha que vende otra ticketera no lleva entradas propias: sacá los tipos de entrada o los datos de la otra ticketera' }
  const id = idFijo || slug(d.id || `${fecha}-${nombre}`)
  if (!/^[a-z0-9-]{3,60}$/.test(id)) return { error: 'No se pudo armar el identificador del evento' }
  return {
    evento: {
      id, nombre, subtitulo: limpio(d.subtitulo, 160) || null, fecha, hora: hora || null, puertas: limpio(d.puertas, 40) || null,
      artistas, descripcion: String(d.descripcion ?? '').trim().slice(0, 3000) || null, imagen: limpio(d.imagen, 200) || null, tipos,
      nota: limpio(d.nota, 120) || null, externoUrl: externoUrl || null, externoTexto: externoTexto || null, externoPrecio: externoPrecio || null,
      publicado: !apagado(d.publicado), ventaAbierta: !apagado(d.ventaAbierta), ventaHasta: ventaHasta || null,
    },
  }
}

// Colores del mail de las entradas (opcional, por tema). Lo que falta o no es un #rrggbb queda con los del molde.
const HEX = /^#[0-9a-f]{6}$/i
const colorDe = (x, porDefecto) => HEX.test(String(x || '')) ? String(x) : porDefecto
function coloresMail(m = {}) {
  return {
    encabezado: colorDe(m.encabezado, '#141022'),    // fondo de la cabecera (con el logo)
    sobrecabeza: colorDe(m.sobrecabeza, '#e7c27d'),  // el nombre del sitio, arriba del evento
    acento: colorDe(m.acento, '#e7c27d'),            // botones
    acentoTexto: colorDe(m.acentoTexto, '#1d1830'),  // texto de los botones
    titulos: colorDe(m.titulos, '#8a6a2a'),          // rótulos sobre blanco ("Cómo entrar", el de cada QR)
    franja: (Array.isArray(m.franja) ? m.franja : []).filter(c => HEX.test(String(c))).slice(0, 6),   // franja de colores bajo la cabecera
  }
}

// Archivos de la galería y del video de portada: dentro de assets/ del tema, o un https:// completo.
const RUTA = /^(assets\/[\w\-./]+|https:\/\/[^\s"'<>]+)$/
const rutaArchivo = x => { const r = String(x || '').trim(); return RUTA.test(r) && !r.includes('..') ? r.slice(0, 300) : '' }
function galeriaDe(g) {
  if (!g) return null
  const items = (Array.isArray(g) ? g : g.items || []).slice(0, 30)
    .map(i => ({ foto: rutaArchivo(i.foto), mini: rutaArchivo(i.mini) || null, video: rutaArchivo(i.video) || null, alt: limpio(i.alt, 140) })).filter(i => i.foto)
  // pasarela: las fotos corren en una tira y los videos van aparte, con su título (tituloVideos)
  return items.length ? { titulo: limpio(g.titulo, 80) || 'Galería', texto: limpio(g.texto, 300), items,
    pasarela: g.pasarela === true, tituloVideos: limpio(g.tituloVideos, 80) } : null
}

// Confeti de la compra confirmada (Rítmica, 13/11/2026): { "<id del evento>": ["#rrggbb", …], "*": [...] }
// o directamente una lista de colores para todos. Sin colores válidos, no hay confeti.
function festejoDe(f) {
  if (!f) return null
  const colores = x => (Array.isArray(x) ? x : []).filter(c => HEX.test(String(c))).slice(0, 8)
  const mapa = Array.isArray(f) ? { '*': colores(f) } : Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k, colores(v)]))
  for (const k of Object.keys(mapa)) if (!mapa[k].length) delete mapa[k]
  return Object.keys(mapa).length ? mapa : null
}

// Cronograma del show (EPA, 27/11/2026): bloques por hora, cada uno con sus números. Lo muestra la página y va en el
// mail de bienvenida. { "titulo", "bloques": [{ "hora": "20:00", "numeros": [{ "n": 1, "titulo": "El gran show",
// "grupo": "Avanzado", "sede": "Sarmiento" }] }] }. Un número sin "n" (el saludo final) va sin numerar.
// Un bloque con "puertas": true es la apertura de puertas (01/12/2026): la página lo dibuja con una puerta y el mail
// de bienvenida no lo lleva (llega cuando ya entraron).
function cronogramaDe(c) {
  if (!c || !Array.isArray(c.bloques) || !c.bloques.length) return null
  const bloques = []
  for (const b of c.bloques.slice(0, 20)) {
    const hora = limpio(b.hora, 10)
    if (!/^\d{1,2}:\d{2}$/.test(hora)) throw new Error(`sitio.json, cronograma: la hora "${b.hora}" va como 20:30`)
    const numeros = (Array.isArray(b.numeros) ? b.numeros : []).slice(0, 12).map(x => ({
      n: Number.isInteger(x.n) && x.n > 0 ? x.n : null, titulo: limpio(x.titulo, 80), grupo: limpio(x.grupo, 60) || null, sede: limpio(x.sede, 60) || null,
    })).filter(x => x.titulo)
    if (!numeros.length) throw new Error(`sitio.json, cronograma: el bloque de las ${hora} no tiene números`)
    bloques.push({ hora, ...(b.puertas === true ? { puertas: true } : {}), numeros })
  }
  return { titulo: limpio(c.titulo, 80) || 'Cronograma del show', bloques }
}

// Campo "de qué patinadora son familia" en la compra (EPA, 03/12/2026: las profes quieren saber de dónde viene cada
// compra). { "etiqueta": "¿De qué patinadora son familiares?", "ayuda": "…", "ejemplo": "Ej.: Sofía Pérez",
// "obligatorio": true, "columna": "Patinadora" } — "columna" es como se llama en el panel y en la planilla.
// Sin etiqueta, la compra no lo pide.
function familiaDeCampo(f) {
  const etiqueta = limpio(f?.etiqueta, 80)
  if (!etiqueta) return null
  return { etiqueta, ayuda: limpio(f.ayuda, 200) || null, ejemplo: limpio(f.ejemplo, 60) || null, obligatorio: f.obligatorio !== false, columna: limpio(f.columna, 30) || 'Familia de' }
}

// Invitación para la familia (EPA, 03/12/2026, idea de una profe): con "invitacion" en la ficha y la página
// temas/<tema>/invitacion.html, /invitacion arma la invitación y /invitacion?para=…&de=… es la que abre el familiar.
// { "titulo": "Invitá a tu familia…", "saludo": "Hola, {para}: {de} te invita…", "descripcion": "…" } — "saludo" y
// "descripcion" son la vista previa de WhatsApp del enlace. Sin saludo, no hay invitación.
function invitacionDe(i) {
  const saludo = limpio(i?.saludo, 140)
  if (!saludo) return null
  return { titulo: limpio(i.titulo, 100) || 'Invitá a tu familia', saludo, descripcion: limpio(i.descripcion, 240) }
}

// Croquis del lugar (EPA, 27/11/2026): la imagen va en el mail de bienvenida, después del cronograma, y lleva a la
// sección #croquis de la página (donde está animado). { "titulo", "texto", "imagen": "assets/croquis/croquis-mail.jpg" }
// La imagen, JPG o PNG (Outlook no muestra WebP) y dentro de la carpeta del tema.
function croquisDe(c) {
  if (!c?.imagen) return null
  const imagen = limpio(c.imagen, 200)
  if (!/^assets\/[\w/.-]+\.(jpe?g|png)$/i.test(imagen) || imagen.includes('..')) throw new Error(`sitio.json, croquis: la imagen "${c.imagen}" va como assets/croquis/croquis.jpg (JPG o PNG)`)
  return { titulo: limpio(c.titulo, 80) || 'Croquis del lugar', texto: limpio(c.texto, 300) || null, imagen, enlace: limpio(c.enlace, 80) || null }
}

// Mail de bienvenida (EPA, 27/11/2026): le llega al comprador cuando en la puerta escanean la primera entrada de su
// compra, con su nombre, unas palabras del show y el cronograma. Sin "bienvenida" en la ficha no se manda nada.
// En el asunto y en los párrafos, {nombre} es el primer nombre del comprador. Después del cronograma: "cierre" (un
// párrafo), "remate" (una frase grande), "firma" (una línea o varias: ["Con cariño,", "Equipo EPA ♥"]) y "despedida"
// (la frase de la escuela, al pie). En el mail, ✦ sale dorado y ♥ rosa.
function bienvenidaDe(b) {
  if (!b || !Array.isArray(b.parrafos) || !b.parrafos.length) return null
  const firma = (Array.isArray(b.firma) ? b.firma : [b.firma]).map(l => limpio(l, 120)).filter(Boolean).slice(0, 4)
  return {
    asunto: limpio(b.asunto, 140) || '¡Te damos la bienvenida, {nombre}!',
    titulo: limpio(b.titulo, 100) || '¡Hola, {nombre}!',
    parrafos: b.parrafos.map(p => limpio(p, 700)).filter(Boolean).slice(0, 5),
    cierre: limpio(b.cierre, 300) || null,
    remate: limpio(b.remate, 120) || null,
    firma: firma.length ? firma : null,
    despedida: limpio(b.despedida, 160) || null,
  }
}

// Sala con butacas numeradas (opcional: sin "sala", la venta es por cantidad, como siempre).
// Cada fila: { "fila": "1", "asientos": 22 } o, si tiene huecos (una cabina, un pasillo),
// { "fila": "13", "bloques": [9, { "hueco": "Cabina", "ancho": 8 }, 9] }. Los bloques van desde el lado del
// asiento 1 y los números corren de corrido por toda la fila, saltando los huecos.
// "asiento1": de qué lado del plano (con el escenario arriba) está el asiento 1 de cada fila.
// "tipo" de una fila: el id del tipo de entrada de esas butacas, si la sala tiene zonas con precio distinto;
// sin tipo (o si el evento no tiene ese tipo), la butaca es del primer tipo del evento.
// El id de cada butaca es "fila-número" ("13-10"): va en la compra, en la entrada y en el mail.
function salaDe(s) {
  if (!s || !Array.isArray(s.filas) || !s.filas.length) return null
  const filas = [], vistas = new Set()
  for (const f of s.filas.slice(0, 80)) {
    const fila = limpio(f.fila, 6)
    if (!/^[A-Za-z0-9]{1,6}$/.test(fila)) throw new Error(`sitio.json, sala: la fila "${f.fila}" tiene que ser un número o letras`)
    if (vistas.has(fila)) throw new Error(`sitio.json, sala: la fila ${fila} está repetida`)
    vistas.add(fila)
    const crudos = Array.isArray(f.bloques) ? f.bloques : [f.asientos]
    const bloques = []
    let asientos = 0
    for (const b of crudos) {
      if (typeof b === 'number' || /^\d+$/.test(String(b ?? ''))) {
        const n = Math.round(Number(b))
        if (!(n > 0 && n <= 200)) throw new Error(`sitio.json, sala: la fila ${fila} tiene una cantidad de asientos inválida`)
        bloques.push({ desde: asientos + 1, hasta: asientos + n })
        asientos += n
      } else if (b && typeof b === 'object') {
        bloques.push({ hueco: true, texto: limpio(b.hueco, 40), ancho: Math.min(40, Math.max(1, Math.round(Number(b.ancho) || 1))) })
      } else throw new Error(`sitio.json, sala: la fila ${fila} tiene un bloque que no se entiende`)
    }
    if (!asientos) throw new Error(`sitio.json, sala: la fila ${fila} no tiene asientos`)
    filas.push({ fila, zona: limpio(f.zona, 24) || null, tipo: slug(f.tipo || '') || null, asientos, bloques })
  }
  return {
    nombre: limpio(s.nombre, 80) || null,
    escenario: limpio(s.escenario, 40) || 'Escenario',
    asiento1: s.asiento1 === 'izquierda' ? 'izquierda' : 'derecha',
    nota: limpio(s.nota, 300) || null,
    // Las funciones con butacas numeradas (ids de evento). Sin la lista, todas. Las demás de la misma sala se venden
    // por cantidad y la ubicación es por orden de llegada (Rítmica, 20/11/2026: solo la de las 16 h es numerada).
    funciones: Array.isArray(s.funciones) ? s.funciones.map(x => limpio(x, 60)).filter(Boolean) : null,
    filas,
    total: filas.reduce((a, f) => a + f.asientos, 0),
  }
}

// Cómo se reparten las compras entre las dos cuentas:
//   { "reparto": "parejo" } (o "parejo")             → cada compra va a la que lleva menos entradas (empate: la 1).
//   { "reparto": "primeras", "entradas": 500 } (o "primeras:500") → las primeras 500 entradas a la cuenta 1, el resto a la 2.
// Cuentan las pagadas y las que se están pagando (para que una apertura con muchas compras a la vez no cargue todo en una).
// "no" o nada = una sola cuenta. Lo que no se entiende queda en "parejo" (mejor repartir que mandar todo a una).
export function dosCuentasDe(x) {
  if (x == null || x === false || x === '' || x === 'no') return null
  const txt = typeof x === 'string' ? x.trim().toLowerCase() : ''
  const m = txt.match(/^primeras[:\s]*(\d+)$/)
  const n = m ? Number(m[1]) : Number(x?.entradas)
  if ((m || x?.reparto === 'primeras') && Number.isInteger(n) && n > 0) return { reparto: 'primeras', entradas: n }
  return { reparto: 'parejo' }
}

export function leerSitio(archivo = process.env.SITIO_ARCHIVO || 'sitio.json') {
  const ruta = isAbsolute(archivo) ? archivo : join(aqui, archivo)
  const s = JSON.parse(readFileSync(ruta, 'utf8'))
  if (!limpio(s.nombre)) throw new Error('sitio.json: falta el nombre')
  if (!limpio(s.lugar)) throw new Error('sitio.json: falta el lugar')
  const eventos = []
  for (const e of s.eventos || []) {
    const r = normalizarEvento(e)
    if (r.error) throw new Error(`sitio.json, evento "${e.nombre || '?'}": ${r.error}`)
    eventos.push(r.evento)
  }
  return {
    sitio: {
      nombre: limpio(s.nombre, 80), lema: limpio(s.lema, 120), organiza: limpio(s.organiza, 120), lugar: limpio(s.lugar, 120),
      direccion: limpio(s.direccion, 160), ciudad: limpio(s.ciudad, 80), instagram: limpio(s.instagram, 80).replace(/^@/, ''),
      ayudaWhatsapp: String(s.ayudaWhatsapp || '').replace(/\D/g, ''), menores: limpio(s.menores, 200),
      // true = botón de WhatsApp fijo en las pantallas de compra, pago y Mis entradas (frontend/soporte.js; EPA, 02/12/2026)
      soporteWhatsapp: s.soporteWhatsapp === true,
      familiaDe: familiaDeCampo(s.familiaDe),
      invitacion: invitacionDe(s.invitacion),
      // "gala" = un solo evento: la portada lo muestra en grande. "cartelera" = lista de fechas.
      modo: s.modo === 'gala' ? 'gala' : 'cartelera',
      // true = los precios de la ficha son lo que PAGA el público, con el cargo adentro (la academia
      // recibe precio / 1,10). false (el de siempre) = son lo que recibe la academia y el cargo va encima.
      precioIncluyeCargo: s.precioIncluyeCargo === true,
      // true = la página muestra el precio del organizador "+ costo de servicio" y la compra desglosa
      // entradas, servicio y total (Patio de Oli, 09/11). Sin eso, un solo precio final en todos lados.
      desgloseServicio: s.desgloseServicio === true && s.precioIncluyeCargo !== true,
      // true = el organizador también emite y ve las cortesías (El Quinto Elemento, José 27/11/2026). Sin eso, como
      // desde el 21/11: son solo de la administración.
      cortesiasOrganizador: s.cortesiasOrganizador === true,
      // Dos cuentas de Chytapay (EPA, 30/11/2026): cada compra online se cobra ENTERA en una de las dos. Sin esto, una.
      dosCuentas: dosCuentasDe(s.dosCuentas),
      mail: coloresMail(s.mail || {}),
      // Secciones opcionales de la página: quiénes somos y el llamado a feriantes/emprendedores.
      sobre: s.sobre?.titulo ? { titulo: limpio(s.sobre.titulo, 80), parrafos: (s.sobre.parrafos || []).map(p => limpio(p, 600)).filter(Boolean).slice(0, 6) } : null,
      facebook: /^https:\/\//.test(s.facebook || '') ? limpio(s.facebook, 200) : '',
      // "Lo que se vive": 3 o 4 tarjetas cortas con un ícono (emoji), título y texto.
      destacados: (s.destacados || []).slice(0, 6).map(d => ({ icono: limpio(d.icono, 8), titulo: limpio(d.titulo, 60), texto: limpio(d.texto, 220) })).filter(d => d.titulo),
      // Galería: { titulo, texto, items: [{ foto, video?, alt }] }. "foto" es la imagen (o el cuadro del video).
      galeria: galeriaDe(s.galeria),
      // Video de fondo de la portada, mudo y en loop (mp4 liviano, sin sonido). La foto portada.webp queda debajo.
      portadaVideo: rutaArchivo(s.portadaVideo),
      // Opcional: versión vertical del video para celulares (si no está, el celular usa portadaVideo recortado).
      portadaVideoMovil: rutaArchivo(s.portadaVideoMovil),
      sala: salaDe(s.sala),
      // Confeti al confirmarse la compra (opcional): colores por id de evento y "*" para los demás.
      festejo: festejoDe(s.festejo),
      cronograma: cronogramaDe(s.cronograma),
      croquis: croquisDe(s.croquis),
      bienvenida: bienvenidaDe(s.bienvenida),
      feriantes: s.feriantes?.whatsapp ? { titulo: limpio(s.feriantes.titulo || 'Feriantes y emprendedores', 80), texto: limpio(s.feriantes.texto, 600),
        whatsapp: String(s.feriantes.whatsapp).replace(/\D/g, ''), mensaje: limpio(s.feriantes.mensaje, 200) } : null,
    },
    eventos,
  }
}
