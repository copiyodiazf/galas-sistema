// Prueba de las DOS cuentas de Chytapay (EPA, 30/11/2026) contra un Chytapay de imitación con dos comercios: conectar
// cada cuenta con su enlace, el reparto "parejo" y "primeras", consultar cada cobro con el acceso de SU cuenta, los
// avisos (pago y plata sin asignar con el comercio), el respaldo si una cuenta pierde el acceso, el panel y que con
// una sola cuenta todo siga como siempre. Levanta sola la imitación (3099) y el servidor (3034) con el tema epa, sobre
// una base LOCAL propia (gala_dos) que borra al empezar.
//   node herramientas/prueba-dos-cuentas.mjs
import http from 'http'
import { spawn, spawnSync } from 'child_process'
import { createHmac } from 'crypto'
import { readFileSync, rmSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..'), back = join(raiz, 'backend')
const require = createRequire(join(back, 'package.json'))
const mysql = require('mysql2/promise')
const env = Object.fromEntries(readFileSync(join(back, '.env'), 'utf8').split(/\r?\n/).map(l => l.match(/^([A-Z_0-9]+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2]]))
if (env.DB_SSL !== 'false' || !/^(localhost|127\.0\.0\.1)$/.test(env.DB_HOST)) { console.log('Esta prueba borra su base: solo corre contra el MySQL local'); process.exit(1) }
const DB = 'gala_dos', PUERTO = 3034, BASE = `http://localhost:${PUERTO}`, SECRETO = env.CHYTAPAY_WEBHOOK_SECRET
const espera = ms => new Promise(r => setTimeout(r, ms))

// ═══ Base propia, con un admin ═══
const cx = await mysql.createConnection({ host: env.DB_HOST, port: Number(env.DB_PORT) || 3306, user: env.DB_USER, password: env.DB_PASSWORD })
await cx.query(`DROP DATABASE IF EXISTS \`${DB}\``); await cx.query(`CREATE DATABASE \`${DB}\` CHARACTER SET utf8mb4`)
const consulta = async (sql, p) => (await cx.query(sql.replaceAll('§', `\`${DB}\``), p))[0]
const archivoClaves = 'usuarios-panel-dos.txt'
rmSync(join(back, archivoClaves), { force: true })
spawnSync(process.execPath, ['crear-usuarios.mjs', 'admin:jose'], { cwd: back, env: { ...process.env, DB_NAME: DB, USUARIOS_ARCHIVO: archivoClaves }, stdio: 'ignore' })
const claveAdmin = readFileSync(join(back, archivoClaves), 'utf8').split('\n').find(l => l.startsWith('admin\t')).split('\t')[2].trim()

// ═══ Chytapay de imitación con dos comercios ═══
const COMERCIOS = {
  uno: { merchantUserId: 'm-uno', email: 'uno@falsa.com', fantasyName: 'EPA Uno', accountHolderName: 'Titular Uno', accountHolderTaxId: '27111111111' },
  dos: { merchantUserId: 'm-dos', email: 'dos@falsa.com', fantasyName: 'EPA Dos', accountHolderName: 'Titular Dos', accountHolderTaxId: '27222222222' },
}
const falso = { cobros: { uno: new Map(), dos: new Map() }, sedes: {}, revocados: new Set(), vencidos: new Set(), n: 0, refrescos: { uno: 0, dos: 0 } }
const leer = req => new Promise(ok => { let b = ''; req.on('data', d => b += d); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}) } catch { ok({}) } }) })
const responder = (res, status, cuerpo) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(cuerpo === undefined ? '' : JSON.stringify(cuerpo)) }
const imitacion = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), cuerpo = ['POST', 'PUT'].includes(req.method) ? await leer(req) : {}
  const token = String(req.headers.authorization || '').replace(/^Bearer /, '')
  const credsOk = cuerpo.clientId === 'cli_prueba' && cuerpo.clientSecret === 'sec_prueba'
  if (url.pathname === '/integration/oauth2/token') {
    const quien = { 'codigo-uno': 'uno', 'codigo-dos': 'dos' }[cuerpo.code]
    if (!credsOk || cuerpo.grantType !== 'authorization_code' || !quien) return responder(res, 400, { code: 'InvalidGrantError' })
    return responder(res, 200, { idToken: `${quien}-0`, refreshToken: `rt-${quien}`, tokenType: 'Bearer', expiresIn: 3600 })
  }
  if (url.pathname === '/integration/oauth2/refresh') {
    const quien = { 'rt-uno': 'uno', 'rt-dos': 'dos' }[cuerpo.refreshToken]
    if (!credsOk || !quien || falso.revocados.has(quien)) return responder(res, 400, { code: 'InvalidGrantError' })
    return responder(res, 200, { idToken: `${quien}-${++falso.refrescos[quien]}`, tokenType: 'Bearer', expiresIn: 3600 })
  }
  const quien = token.match(/^(uno|dos)-\d+$/)?.[1]
  if (!quien || falso.vencidos.has(token)) return responder(res, 401)
  if (url.pathname === '/me') return responder(res, 200, { ...COMERCIOS[quien], integration: { name: 'Prueba' }, linkedAt: new Date().toISOString() })
  if (url.pathname === '/my-integration/tenant' && req.method === 'PUT') { falso.sedes[quien] = cuerpo.tenantKey; return responder(res, 200, { tenantKey: cuerpo.tenantKey }) }
  const suyos = falso.cobros[quien]
  if (url.pathname === '/payment-request' && req.method === 'POST') {
    if (suyos.has(cuerpo.referenceId)) return responder(res, 409, { error: 'ReferenceIdAlreadyExists' })
    const c = { paymentRequestId: `pr-${quien}-${++falso.n}`, type: cuerpo.type, referenceId: cuerpo.referenceId, amount: cuerpo.amount, state: 'pending', paidAmount: 0 }
    suyos.set(cuerpo.referenceId, c)
    return responder(res, 201, c)
  }
  const m = url.pathname.match(/^\/payment-request\/(.+)$/)
  // Un comercio NO ve los cobros del otro: 404 (así se nota si se consulta con la cuenta equivocada).
  if (m && req.method === 'GET') { const c = suyos.get(decodeURIComponent(m[1])); return c ? responder(res, 200, c) : responder(res, 404, { message: 'Payment request not found' }) }
  responder(res, 404, { message: 'no existe en la imitación' })
})
await new Promise(ok => imitacion.listen(3099, ok))
const deQuien = ref => falso.cobros.uno.has(ref) ? 'uno' : falso.cobros.dos.has(ref) ? 'dos' : null
const pagar = ref => { const c = falso.cobros[deQuien(ref)].get(ref); c.state = 'total_payment'; c.paidAmount = c.amount }

// ═══ El servidor de la gala ═══
let servidor = null
async function levantar(extra = {}) {
  if (servidor) { servidor.kill(); await new Promise(r => servidor.once('exit', r)) }
  servidor = spawn(process.execPath, ['server.js'], { cwd: back, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TEMA: 'epa', DB_NAME: DB, PORT: String(PUERTO),
    PUBLIC_URL: BASE, CHYTAPAY_SIMULADO: 'false', CHYTAPAY_CLIENT_ID: 'cli_prueba', CHYTAPAY_CLIENT_SECRET: 'sec_prueba', CHYTAPAY_PK: 'pk_test_prueba',
    CHYTAPAY_API_URL: 'http://localhost:3099', CHYTAPAY_AUTH_URL: 'http://localhost:3099', CHYTAPAY_SEDE: 'epa', VENTA_ABIERTA: 'true',
    REPESCA_MINUTOS: '0', RECUPERO_MINUTOS: '0', EMAIL_USER: '', EMAIL_PASS: '', REPARTO_CUENTAS: '', ...extra } })
  let log = ''
  servidor.stdout.on('data', d => { log += d }); servidor.stderr.on('data', d => { log += d })
  for (let i = 0; i < 60 && !/Base MySQL conectada/.test(log); i++) await espera(250)
  if (!/Base MySQL conectada/.test(log)) { console.log(log); throw new Error('el servidor no arrancó') }
  servidor.log = () => log
}

// ═══ Prueba ═══
let fallas = 0, n = 0
const ok = (cond, txt) => { console.log(`${cond ? '✓' : '✗'} ${txt}`); if (!cond) fallas++ }
async function api(ruta, { metodo = 'GET', cuerpo, token, crudo } = {}) {
  const r = await fetch(BASE + ruta, { method: metodo, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${++n % 250}`,
    ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: crudo ?? (cuerpo ? JSON.stringify(cuerpo) : undefined) })
  const t = await r.text(); let d; try { d = JSON.parse(t) } catch { d = t }
  return { status: r.status, d, location: r.headers.get('location') }
}
const aviso = (cuerpo, id) => {
  const crudo = JSON.stringify(cuerpo), t = Math.floor(Date.now() / 1000)
  const firma = createHmac('sha256', SECRETO).update(`${t}.`).update(crudo).digest('hex')
  return fetch(BASE + '/api/webhooks/chytapay', { method: 'POST', body: crudo, headers: { 'Content-Type': 'application/json', 'X-Chytapay-Signature': `t=${t},v1=${firma}`, 'X-Chytapay-Webhook-Id': id } })
}
let dni = 40000000
const comprar = (cantidad = 2) => { const d = String(++dni); return api('/api/orders', { metodo: 'POST', cuerpo: { evento: EV, tipo: 'general', cantidad, nombre: 'Ana Prueba', email: `c${d}@ejemplo.com`, dni: d } }) }
const cuentaDe = async id => (await consulta('SELECT cuenta FROM §.ordenes WHERE id = ?', [id]))[0]?.cuenta ?? null
const conectar = async (token, cuenta, codigo) => {
  const d = (await api('/api/admin/chytapay/conectar', { metodo: 'POST', token, cuerpo: { cuenta } })).d
  return (await api(`/chytapay/vuelta?code=${codigo}&state=${encodeURIComponent(new URL(d.url).searchParams.get('state'))}`)).location
}

let EV
try {
  await levantar()
  EV = (await api('/api/config')).d.eventos[0].id
  const admin = (await api('/api/admin/login', { metodo: 'POST', cuerpo: { usuario: 'jose', password: claveAdmin } })).d.token
  ok(Boolean(admin), 'el admin entra al panel')

  // ── Conexión de las dos cuentas ──
  let est = (await api('/api/admin/chytapay', { token: admin })).d
  ok(est.dosCuentas?.reparto === 'parejo' && est.cuentas.length === 0, 'la ficha de EPA pide dos cuentas con reparto parejo; al empezar no hay ninguna conectada')
  ok((await api('/api/admin/config', { token: admin })).d.dosCuentas === true, 'el panel sabe que la gala cobra en dos cuentas')
  ok(/dos cuentas de Chytapay \(parejas\)/.test(servidor.log()), 'el servidor lo dice al arrancar')
  ok(await conectar(admin, 1, 'codigo-uno') === '/admin?chytapay=ok&cuenta=1&sede=ok' && falso.sedes.uno === 'epa', 'cuenta 1 conectada con su enlace y asignada a la sede epa')
  const o0 = await comprar()
  ok(o0.status === 200 && await cuentaDe(o0.d.orderId) === 1 && deQuien(o0.d.orderId) === 'uno', 'con una sola conectada, la compra se cobra en esa (cuenta 1)')
  ok(await conectar(admin, 2, 'codigo-uno') === '/admin?chytapay=misma&cuenta=2', 'la MISMA cuenta de Chytapay no puede quedar como cuenta 2')
  ok((await api('/api/admin/chytapay', { token: admin })).d.cuentas.length === 1, '…y la cuenta 1 sigue siendo la única conectada')
  ok(await conectar(admin, 2, 'codigo-dos') === '/admin?chytapay=ok&cuenta=2&sede=ok' && falso.sedes.dos === 'epa', 'cuenta 2 conectada con su enlace y asignada a la misma sede')
  est = (await api('/api/admin/chytapay', { token: admin })).d
  ok(est.cuentas.map(c => `${c.cuenta}:${c.nombre}:${c.cuit}`).join(' ') === '1:Titular Uno:27111111111 2:Titular Dos:27222222222', 'el panel muestra las dos cuentas con titular y CUIT')
  const filas = await consulta('SELECT id, refreshCifrado FROM §.chytapay_vinculo ORDER BY id')
  ok(filas.length === 2 && filas.every(f => !/rt-/.test(f.refreshCifrado)), 'los dos accesos quedan CIFRADOS en la base')

  // ── Reparto parejo ──
  const oA = await comprar(), oB = await comprar(), oC = await comprar()
  const cuentas = [await cuentaDe(oA.d.orderId), await cuentaDe(oB.d.orderId), await cuentaDe(oC.d.orderId)]
  ok(cuentas.join(',') === '2,1,2', `parejo: la que lleva menos entradas va primero (2, 1, 2): dio ${cuentas.join(',')}`)
  ok([oA, oC].every(o => deQuien(o.d.orderId) === 'dos' && o.d.pago.paymentId.startsWith('pr-dos')) && deQuien(oB.d.orderId) === 'uno', 'cada cobro se creó en el comercio que corresponde')

  // ── Pagos: cada cobro se consulta con su cuenta ──
  pagar(oA.d.orderId)
  const rA = (await api(`/api/orders/${oA.d.orderId}/confirmar`, { metodo: 'POST' })).d
  ok(rA.estado === 'pagada' && rA.qrs?.length === 2, 'un cobro de la cuenta 2 se consulta con el acceso de la cuenta 2 y se emite')
  pagar(oB.d.orderId)
  await aviso({ event: 'payment_request.payment_received', referenceId: oB.d.orderId, stateType: 'total_payment', paidAmount: 22000, requestedAmount: 22000, reconciledPayerName: 'Ana Prueba' }, 'av-1')
  await espera(800)
  ok((await consulta('SELECT estado FROM §.ordenes WHERE id = ?', [oB.d.orderId]))[0].estado === 'pagada', 'el aviso de pago (sin comercio) emite por el número de compra, sea de la cuenta que sea')

  // ── Plata sin asignar: a qué cuenta entró ──
  await aviso({ event: 'payment.unmatched', reason: 'no_cuil_match', amount: 11000, payerName: 'Otro Pagador', payerCuil: 20111111112, merchantUserId: 'm-dos', tenantKey: 'epa', operationDate: new Date().toISOString() }, 'av-2')
  await aviso({ event: 'payment.unmatched', reason: 'no_cuil_match', amount: 5000, payerName: 'De Otra Gala', merchantUserId: 'm-xx', tenantKey: 'otra-sede' }, 'av-3')
  await espera(800)
  const si = (await api('/api/admin/sin-imputar', { token: admin })).d.pagos
  ok(si.length === 1 && si[0].cuenta === 2 && si[0].monto === 11000, 'la transferencia sin asignar dice a qué cuenta entró (la 2); la de otra sede se ignora')

  // ── Panel ──
  const res = (await api(`/api/admin/resumen?evento=${encodeURIComponent(EV)}`, { token: admin })).d
  ok(JSON.stringify(res.porCuenta?.map(c => [c.cuenta, c.nombre, c.compras, c.entradas, c.cobrado, c.paraOrganizador])) === JSON.stringify([[1, 'EPA Uno', 1, 2, 22000, 20000], [2, 'EPA Dos', 1, 2, 22000, 20000]]),
    'el resumen trae lo cobrado en cada cuenta (pagadas)')
  const ops = (await api(`/api/admin/operaciones?evento=${encodeURIComponent(EV)}&estado=todas`, { token: admin })).d.ordenes
  ok(ops.length === 4 && ops.every(o => [1, 2].includes(o.cuenta)), 'Operaciones muestra la cuenta de cada compra')
  const csv = await (await fetch(BASE + '/api/admin/exportar', { headers: { Authorization: 'Bearer ' + admin } })).text()
  ok(/;"?cuenta"?;/.test(csv.split('\n')[0]) && csv.split('\n').length === 3, 'la planilla lleva la columna cuenta')
  est = (await api('/api/admin/chytapay', { token: admin })).d
  ok(est.cobrado?.map(c => c.cobrado).join(',') === '22000,22000', 'Herramientas muestra lo cobrado en cada cuenta')

  // ── Respaldo: la cuenta que toca perdió el acceso ──
  const oD = await comprar()   // 1 y 2 empatadas (44.000 cada una) → la 1; después le toca a la 2
  ok(await cuentaDe(oD.d.orderId) === 1, 'empate: va a la cuenta 1')
  falso.revocados.add('dos'); falso.vencidos.add(`dos-${falso.refrescos.dos}`); falso.vencidos.add('dos-0')
  const oE = await comprar()
  ok(oE.status === 200 && await cuentaDe(oE.d.orderId) === 1 && deQuien(oE.d.orderId) === 'uno', 'le tocaba a la 2, que perdió el acceso: la compra se cobra en la 1 y no se pierde')
  ok(/Cuenta 2 de Chytapay sin acceso/.test(servidor.log()), 'queda anotado en el registro del servidor')
  falso.revocados.delete('dos')
  const oF = await comprar()
  ok(await cuentaDe(oF.d.orderId) === 2 && deQuien(oF.d.orderId) === 'dos', 'cuando la 2 vuelve a renovar, sigue repartiendo')

  // ── Reparto "primeras N" (REPARTO_CUENTAS en Render) ──
  const en1 = Number((await consulta("SELECT SUM(cantidad) n FROM §.ordenes WHERE metodo = 'chytapay' AND cuenta = 1"))[0].n)
  await levantar({ REPARTO_CUENTAS: `primeras:${en1 + 3}` })
  est = (await api('/api/admin/chytapay', { token: admin })).d
  ok(est.dosCuentas?.reparto === 'primeras' && est.dosCuentas.entradas === en1 + 3, `REPARTO_CUENTAS=primeras:${en1 + 3} cambia el reparto sin tocar la ficha`)
  const p1 = await comprar(2), p2 = await comprar(2), p3 = await comprar(1)
  const ps = [await cuentaDe(p1.d.orderId), await cuentaDe(p2.d.orderId), await cuentaDe(p3.d.orderId)]
  ok(ps.join(',') === '1,2,1', `primeras: la 1 hasta llenar sus ${en1 + 3} entradas (2 entran, 2 no, 1 sí): dio ${ps.join(',')}`)

  // ── Una sola cuenta: como siempre ──
  await levantar({ REPARTO_CUENTAS: 'no' })
  est = (await api('/api/admin/chytapay', { token: admin })).d
  ok(est.dosCuentas === null && est.vinculo?.cuenta === 1, 'sin dos cuentas, el panel muestra solo la cuenta conectada (la 1)')
  ok((await api('/api/admin/chytapay/conectar', { metodo: 'POST', token: admin, cuerpo: { cuenta: 2 } })).status === 400, 'y no da enlace para una cuenta 2')
  const s1 = await comprar()
  ok(s1.status === 200 && await cuentaDe(s1.d.orderId) === null && deQuien(s1.d.orderId) === 'uno', 'la compra se cobra en la cuenta 1 y no anota cuenta (como antes)')
  const ops2 = (await api(`/api/admin/operaciones?evento=${encodeURIComponent(EV)}&estado=todas`, { token: admin })).d.ordenes
  ok(ops2.every(o => o.cuenta === null), 'Operaciones no muestra cuentas')
  pagar(s1.d.orderId)
  ok((await api(`/api/orders/${s1.d.orderId}/confirmar`, { metodo: 'POST' })).d.estado === 'pagada', 'y el pago se confirma como siempre')
} catch (e) {
  console.log('✗ se cortó:', e?.message || e); fallas++
} finally {
  servidor?.kill(); imitacion.close(); await cx.end()
  rmSync(join(back, archivoClaves), { force: true })
}
console.log(fallas ? `\n${fallas} prueba(s) fallaron` : '\nTodo bien')
process.exit(fallas ? 1 : 0)
