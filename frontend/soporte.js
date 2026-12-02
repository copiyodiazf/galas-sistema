// Botón de soporte por WhatsApp, fijo abajo a la derecha en TODAS las pantallas del público (compra, pago, Mis
// entradas), para que la ayuda esté siempre a mano justo donde aparecen las dudas: al pagar (EPA, José 02/12/2026).
// Solo si la ficha lo pide (sitio.json → "soporteWhatsapp": true) y tiene número (ayudaWhatsapp). La portada de EPA
// tiene el suyo (#wa-flota): ahí no se agrega otro.
fetch('/api/config').then(r => r.json()).then(c => {
  const s = c.sitio || {};
  if (!s.soporteWhatsapp || !s.ayudaWhatsapp || document.getElementById('wa-flota')) return;
  const texto = `Hola, tengo una consulta sobre las entradas de ${s.nombre || 'la gala'}.`;
  const estilo = document.createElement('style');
  estilo.textContent = `
.wa-soporte{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:50;display:flex;align-items:center;gap:10px;
  text-decoration:none;color:#fff;font-family:inherit;}
.wa-soporte .wa-i{flex:none;width:56px;height:56px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 30%,#5ef08f,#25d366 55%,#128c4a);
  box-shadow:0 0 0 4px rgba(10,8,30,.55),0 12px 28px -8px rgba(37,211,102,.8);transition:transform .25s;}
.wa-soporte .wa-i svg{width:29px;height:29px;}
.wa-soporte:hover .wa-i{transform:scale(1.06);}
.wa-soporte:focus-visible{outline:none;} .wa-soporte:focus-visible .wa-i{outline:3px solid #fff;outline-offset:4px;}
.wa-soporte .wa-t{padding:8px 14px;border-radius:16px;background:rgba(10,8,30,.86);border:1.5px solid rgba(255,255,255,.18);font-weight:800;font-size:13px;line-height:1.2;
  white-space:nowrap;text-align:right;box-shadow:0 12px 28px -12px rgba(0,0,0,.7);}
.wa-soporte .wa-t small{display:block;font-size:11.5px;font-weight:700;color:#7ff0a8;}
@media (max-width:899px){ .wa-soporte .wa-t{display:none;} }
/* Que lo último de la pantalla (el botón de pagar, el pie) se pueda subir por encima del botón */
body{padding-bottom:max(84px,calc(70px + env(safe-area-inset-bottom)));}`;
  document.head.appendChild(estilo);
  const a = document.createElement('a');
  a.className = 'wa-soporte'; a.id = 'wa-soporte'; a.target = '_blank'; a.rel = 'noopener';
  a.href = `https://wa.me/${encodeURIComponent(s.ayudaWhatsapp)}?text=${encodeURIComponent(texto)}`;
  a.setAttribute('aria-label', 'Ayuda por WhatsApp con las entradas');
  a.innerHTML = `<span class="wa-t" aria-hidden="true">¿Necesitás ayuda?<small>Escribinos por WhatsApp</small></span>
<span class="wa-i" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg></span>`;
  document.body.appendChild(a);
}).catch(() => {});
