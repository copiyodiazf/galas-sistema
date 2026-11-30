// Crea el servicio de Render de una gala en la cuenta de los eventos, con sus variables, copiando la configuración de
// otro que ya anda (región, plan, repo galas-web, raíz backend, npm ci / node server.js, sin Auto-Deploy).
// La clave de API la guarda José en C:\galas-sistema\.render-key-galas (git la ignora); nunca se muestra ningún valor.
//   node herramientas/crear-servicio-render.mjs show-epa render-env-epa.txt                → muestra qué haría
//   node herramientas/crear-servicio-render.mjs show-epa render-env-epa.txt --crear        → lo crea y arranca el deploy
//   (--copiar-de <servicio>: de cuál copia la configuración; por defecto galas-santiago-ritmica)
import { readFileSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const [nombre, archivoEnv] = process.argv.slice(2).filter(a => !a.startsWith('--'))
const i = process.argv.indexOf('--copiar-de'), modelo = i > 0 ? process.argv[i + 1] : 'galas-santiago-ritmica'
const crear = process.argv.includes('--crear')
if (!nombre || !archivoEnv) { console.log('Uso: node herramientas/crear-servicio-render.mjs <nombre> <render-env-x.txt> [--crear]'); process.exit(1) }
const archivoClave = join(raiz, '.render-key-galas')
if (!existsSync(archivoClave)) { console.log('Falta la clave de API de Render en .render-key-galas'); process.exit(1) }
const CLAVE = readFileSync(archivoClave, 'utf8').trim()

const api = async (ruta, opciones = {}) => {
  const r = await fetch('https://api.render.com/v1' + ruta, { ...opciones,
    headers: { Authorization: `Bearer ${CLAVE}`, Accept: 'application/json', 'Content-Type': 'application/json' } })
  const texto = await r.text()
  if (!r.ok) throw new Error(`${opciones.method || 'GET'} ${ruta}: ${r.status} ${texto.slice(0, 300)}`)
  return texto ? JSON.parse(texto) : null
}

const env = readFileSync(join(raiz, archivoEnv), 'utf8').split(/\r?\n/).map(l => l.match(/^([A-Z_0-9]+)=(.*)$/)).filter(Boolean)
  .map(([, key, value]) => ({ key, value }))
const url = env.find(v => v.key === 'PUBLIC_URL')?.value
if (url && url !== `https://${nombre}.onrender.com`) { console.log(`PUBLIC_URL (${url}) no coincide con el nombre ${nombre}`); process.exit(1) }

const todos = await api('/services?limit=100')
const servicios = todos.map(x => x.service)
if (servicios.some(s => s.name === nombre)) { console.log(`Ya existe un servicio "${nombre}" en esta cuenta: no se crea otro`); process.exit(1) }
const base = servicios.find(s => s.name === modelo)
if (!base) { console.log(`No encuentro "${modelo}" para copiar su configuración. Hay: ${servicios.map(s => s.name).join(', ')}`); process.exit(1) }
const d = base.serviceDetails, esp = d.envSpecificDetails || {}
const pedido = {
  type: 'web_service', name: nombre, ownerId: base.ownerId, repo: base.repo, branch: base.branch, rootDir: base.rootDir,
  autoDeploy: 'no', envVars: env,
  serviceDetails: { runtime: d.runtime || d.env || 'node', plan: d.plan, region: d.region, numInstances: 1,
    envSpecificDetails: { buildCommand: esp.buildCommand, startCommand: esp.startCommand },
    ...(d.healthCheckPath ? { healthCheckPath: d.healthCheckPath } : {}) },
}
console.log(`Copia de ${modelo}: repo ${pedido.repo} (${pedido.branch}), raíz ${pedido.rootDir}, ${pedido.serviceDetails.runtime}, plan ${d.plan}, región ${d.region},`,
  `build "${esp.buildCommand}", start "${esp.startCommand}", Auto-Deploy no`)
console.log(`Variables (${env.length}): ${env.map(v => v.key).join(' ')}`)
if (!crear) { console.log('Sin --crear: no se creó nada'); process.exit(0) }
const r = await api('/services', { method: 'POST', body: JSON.stringify(pedido) })
console.log(`Creado ${r.service.name} (${r.service.id}) → ${r.service.serviceDetails?.url}${r.deployId ? ` · deploy ${r.deployId} en marcha` : ''}`)
