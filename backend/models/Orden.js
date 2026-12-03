import { DataTypes } from 'sequelize'
import { sequelize } from '../database.js'

// Una orden de compra: siempre de UN evento y UN tipo de entrada de ese evento, y de 1 a
// MAX_ENTRADAS unidades. Así la compra es corta y el cupo se cuenta fácil.
const Orden = sequelize.define('Orden', {
  id:        { type: DataTypes.STRING, primaryKey: true },   // 'orden_<uuid>' = referenceId del cobro en Chytapay
  evento:    { type: DataTypes.STRING(60), allowNull: false },   // id del evento de la cartelera
  tipo:      { type: DataTypes.STRING(40), allowNull: false },   // id del tipo de entrada dentro del evento
  nombre:    { type: DataTypes.STRING, allowNull: false },
  email:     { type: DataTypes.STRING, allowNull: false },
  dni:       { type: DataTypes.STRING, allowNull: true },
  // De qué patinadora (alumna) es familia el que compra, si la ficha pide el dato (sitio.json → "familiaDe"; EPA,
  // 03/12/2026: las profes quieren saber de dónde viene cada compra). Texto libre, como lo escribe la familia.
  familiaDe: { type: DataTypes.STRING(120), allowNull: true },
  // chytapay = online · punto = venta física (la carga un vendedor, al mismo precio final)
  // cortesia / prueba = no son venta
  metodo:    { type: DataTypes.STRING, defaultValue: 'chytapay' },
  vendedor:  { type: DataTypes.STRING, allowNull: true },    // usuario del punto de venta
  cobro:     { type: DataTypes.STRING, allowNull: true },    // en el punto: efectivo o transferencia
  cantidad:  { type: DataTypes.INTEGER, allowNull: false },
  // Gala con butacas numeradas: las de esta compra, separadas por coma ("5-11,5-12"). Una por entrada.
  butacas:   { type: DataTypes.TEXT, allowNull: true },
  subtotal:  { type: DataTypes.INTEGER, allowNull: false },  // entradas por su valor (lo de la academia)
  cargo:     { type: DataTypes.INTEGER, allowNull: false },  // costo de servicio
  total:     { type: DataTypes.INTEGER, allowNull: false },
  // 'reversada' = la plata se devolvió: la entrada deja de servir en la puerta.
  // 'abandonada' = venció sin pagar; si después entra el pago (la academia lo imputa a mano), se emite igual.
  estado:    { type: DataTypes.ENUM('pendiente', 'pagada', 'reversada', 'abandonada'), defaultValue: 'pendiente' },
  paymentId: { type: DataTypes.STRING, allowNull: true },    // paymentRequestId de Chytapay
  // En qué cuenta de Chytapay se creó el cobro (1 o 2), solo en las galas con dos cuentas (EPA, 30/11/2026).
  // Vacío = la cuenta 1: las consultas del cobro se hacen con el acceso de esa cuenta.
  cuenta:    { type: DataTypes.INTEGER, allowNull: true },
  medioPago: { type: DataTypes.STRING, allowNull: true },
  pagador:   { type: DataTypes.STRING, allowNull: true },    // titular de la cuenta que transfirió (lo informa Chytapay)
  pagadaEn:  { type: DataTypes.DATE, allowNull: true },
  avisadoEn: { type: DataTypes.DATE, allowNull: true },      // recordatorio por compra a medio camino
  // Mail de bienvenida del día del show (si la ficha lo tiene): se marca al escanear la primera entrada de la compra,
  // y solo el que logra marcarlo lo manda (una familia de cuatro recibe uno, no cuatro).
  bienvenidaEn: { type: DataTypes.DATE, allowNull: true },
  // Con butacas, una compra online que venció sin pagar NO suelta sus butacas sola (José, 19/11/2026: un banco que
  // demora no es culpa del papá): quedan guardadas hasta que la organización las libera desde el panel, o hasta que
  // la misma persona elige otras. liberadaEn/liberadaPor dicen cuándo y quién ('comprador' si eligió otras). Va en
  // columnas aparte y no como otro estado: el estado es un ENUM y cambiarlo en una base ya creada pide tocarla a mano.
  liberadaEn:  { type: DataTypes.DATE, allowNull: true },
  liberadaPor: { type: DataTypes.STRING(60), allowNull: true },
  // Qué pasó con la pantalla de pago en el celular del comprador: navegador, pasos del checkout y
  // pedidos a Chytapay con su demora. Sin datos personales. Sirve para saber dónde se traba el que no paga.
  traza:     { type: DataTypes.TEXT, allowNull: true },
}, {
  tableName: 'ordenes',
  timestamps: true,
  indexes: [{ fields: ['evento', 'estado'] }, { fields: ['estado', 'createdAt'] }, { fields: ['email'] }, { fields: ['dni'] }, { fields: ['vendedor'] }],
})

export default Orden
