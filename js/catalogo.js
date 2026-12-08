import * as C from './config.js?v=4';
import { listarPrendas, urlFoto, esAdmin, listarCostes } from './db.js?v=4';
import { esc, euros, provisional, ICONOS } from './comun.js?v=4';
import { muestra } from './colores.js?v=4';

const $ = (id) => document.getElementById(id);
let prendas = [];
let filtro = 'Todo';
let costes = null;          // solo se cargan en la vista Dueño
let vista = 'clientes';

// ---------- Textos y contacto desde config.js ----------
$('aviso').textContent = C.AVISO;
$('lema').textContent = C.LEMA;
$('nombre').textContent = $('nombre-pie').textContent = C.NOMBRE_TIENDA;
$('subtitulo').textContent = C.SUBTITULO;
$('direccion').textContent = C.DIRECCION;
$('anio').textContent = new Date().getFullYear();
$('mapa').src = 'https://maps.google.com/maps?q=' + encodeURIComponent(C.DIRECCION) + '&z=16&output=embed';

const enlaces = [
  C.WHATSAPP && { k: 'whatsapp', t: 'WhatsApp', url: `https://wa.me/${C.WHATSAPP}` },
  C.INSTAGRAM && { k: 'instagram', t: 'Instagram', url: `https://instagram.com/${C.INSTAGRAM}` },
  C.EMAIL_CONTACTO && { k: 'email', t: 'Email', url: `mailto:${C.EMAIL_CONTACTO}` },
  { k: 'mapa', t: 'Cómo llegar', url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(C.DIRECCION) },
].filter(Boolean);
$('iconos').innerHTML = enlaces.map((e) => `<a class="icono" href="${e.url}" target="_blank" rel="noopener" aria-label="${e.t}">${ICONOS[e.k]}</a>`).join('');
$('enlaces-pie').innerHTML = enlaces.map((e) => `<a href="${e.url}" target="_blank" rel="noopener">${e.t}</a>`).join('');
$('contacto-visita').innerHTML = `<a class="boton" href="${enlaces.at(-1).url}" target="_blank" rel="noopener">Cómo llegar</a>`;

const fotosDe = (p) => (p.fotos?.length ? p.fotos.map(urlFoto) : [provisional('#C9A9A0', p.categoria)]);
const precioTxt = (p) => (p.precio != null ? euros(p.precio) : 'Consultar precio');

// ---------- Catálogo ----------
async function cargar() {
  try {
    prendas = await listarPrendas();
  } catch (e) {
    console.error(e);
    $('rejilla').innerHTML = '<p class="vacio">No se ha podido cargar la colección. Prueba a recargar la página.</p>';
    return;
  }
  pintarFiltros();
  pintar();
  // Si quien mira es la tienda, aparece el selector Clientes / Dueño.
  if (await esAdmin()) $('selector-vista').classList.remove('oculto');
}

function pintarFiltros() {
  const cats = ['Todo', ...new Set(prendas.map((p) => p.categoria).filter(Boolean))];
  $('filtros').innerHTML = cats.map((c) => `<button class="${c === filtro ? 'activo' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
}
$('filtros').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  filtro = b.dataset.c; pintarFiltros(); pintar();
});

function datosDueno(p, largo = false) {
  if (vista !== 'dueno') return '';
  const c = costes?.[p.referencia] || {};
  const margen = p.precio != null && c.precio_compra != null ? p.precio - c.precio_compra : null;
  return `<div class="dueno">
    <span>Ref. <b>${esc(p.referencia || '—')}</b></span>
    <span>Compra <b>${c.precio_compra != null ? euros(c.precio_compra) : '—'}</b></span>
    ${margen != null ? `<span>Margen <b>${euros(margen)}</b></span>` : ''}
    ${largo && c.descripcion_proveedor ? `<span>Proveedor: ${esc(c.descripcion_proveedor)} · ${esc(c.tallaje || '')}</span>` : ''}
  </div>`;
}

const bolitas = (p) => (p.colores?.length > 1 || (p.colores?.length === 1)
  ? `<div class="bolitas">${p.colores.map((c) => `<i title="${esc(c.nombre)}" style="background:${muestra(c.nombre)}"></i>`).join('')}</div>` : '');

function pintar() {
  const lista = prendas.filter((p) => filtro === 'Todo' || p.categoria === filtro)
    .sort((a, b) => (a.estado === 'vendido') - (b.estado === 'vendido'));
  if (!lista.length) { $('rejilla').innerHTML = '<p class="vacio">Pronto habrá novedades aquí.</p>'; return; }
  $('rejilla').innerHTML = lista.map((p) => {
    const f = fotosDe(p);
    const etiqueta = p.estado === 'vendido' ? '<span class="etiqueta">Agotado</span>'
      : p.estado === 'reservado' ? '<span class="etiqueta">Reservado</span>'
      : p.novedad ? '<span class="etiqueta nueva">Nuevo</span>' : '';
    return `<button class="prenda ${p.estado}" data-id="${esc(p.id ?? p.referencia)}">
      <div class="foto"><img src="${esc(f[0])}" alt="${esc(p.nombre)}" loading="lazy">${f[1] ? `<img src="${esc(f[1])}" alt="" loading="lazy">` : ''}${etiqueta}</div>
      <div class="info"><div class="nombre">${esc(p.nombre)}</div><div class="precio">${precioTxt(p)}</div>
      ${bolitas(p)}${datosDueno(p)}</div>
    </button>`;
  }).join('');
}

// ---------- Vista Clientes / Dueño ----------
$('selector-vista').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  vista = b.dataset.v;
  $('selector-vista').querySelectorAll('button').forEach((x) => x.classList.toggle('activo', x === b));
  document.body.classList.toggle('modo-dueno', vista === 'dueno');
  if (vista === 'dueno' && !costes) costes = await listarCostes();
  pintar();
});

// ---------- Ficha ----------
const clave = (p) => String(p.id ?? p.referencia);
$('rejilla').addEventListener('click', (e) => {
  const b = e.target.closest('.prenda'); if (b) abrir(prendas.find((p) => clave(p) === b.dataset.id));
});

function abrir(p, colorSel) {
  if (!p) return;
  const col = p.colores?.find((c) => c.nombre === colorSel);
  const fotos = col?.fotos?.length ? col.fotos.map(urlFoto) : fotosDe(p);
  const detalle = `${p.nombre}${col ? ` en color ${col.nombre}` : ''}`;
  const consulta = `Hola, me interesa «${detalle}»${p.referencia ? ` (ref. ${p.referencia})` : ''} que he visto en la web. ¿Lo tenéis en mi talla?`;
  const botones = [];
  if (C.WHATSAPP) botones.push(`<a class="boton" target="_blank" rel="noopener" href="https://wa.me/${C.WHATSAPP}?text=${encodeURIComponent(consulta)}">Pedir por WhatsApp</a>`);
  if (C.INSTAGRAM) botones.push(`<a class="boton ${botones.length ? 'borde' : ''}" target="_blank" rel="noopener" href="https://ig.me/m/${C.INSTAGRAM}">Escríbenos por Instagram</a>`);
  if (C.EMAIL_CONTACTO) botones.push(`<a class="boton borde" href="mailto:${C.EMAIL_CONTACTO}?subject=${encodeURIComponent(detalle)}&body=${encodeURIComponent(consulta)}">Preguntar por email</a>`);
  const estado = p.estado === 'vendido' ? 'Esta pieza está agotada. Escríbenos y te enseñamos algo parecido.'
    : p.estado === 'reservado' ? 'Ahora mismo está reservada.' : '';

  $('ficha').innerHTML = `
    <div class="galeria">${fotos.map((f) => `<img src="${esc(f)}" alt="${esc(p.nombre)}">`).join('')}</div>
    <div class="datos">
      <button class="cerrar" aria-label="Cerrar">×</button>
      <div class="cat">${esc(p.categoria || '')}</div>
      <h2>${esc(p.nombre)}</h2>
      <div class="precio">${precioTxt(p)}</div>
      ${datosDueno(p, true)}
      ${estado ? `<div class="estado">${estado}</div>` : ''}
      ${p.descripcion ? `<p class="desc">${esc(p.descripcion)}</p>` : ''}
      ${p.colores?.length ? `<div class="lbl">Color${col ? `: <b>${esc(col.nombre)}</b>` : ''}</div>
        <div class="colores">${p.colores.map((c) => `<button data-color="${esc(c.nombre)}" class="${c === col ? 'si' : ''}" title="${esc(c.nombre)}"><i style="background:${muestra(c.nombre)}"></i>${esc(c.nombre)}</button>`).join('')}</div>` : ''}
      ${p.tallas?.length ? `<div class="lbl">Tallas</div><div class="tallas">${p.tallas.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      ${botones.join('')}
      <p class="nota">Recogida en tienda: ${esc(C.DIRECCION)}.<br>Te lo guardamos para que vengas a probártelo.</p>
    </div>`;
  $('ficha').onclick = (e) => { const b = e.target.closest('[data-color]'); if (b) abrir(p, b.dataset.color); };
  $('ficha-fondo').classList.remove('oculto');
  document.body.style.overflow = 'hidden';
}
function cerrar() { $('ficha-fondo').classList.add('oculto'); document.body.style.overflow = ''; }
$('ficha-fondo').addEventListener('click', (e) => { if (e.target.id === 'ficha-fondo' || e.target.closest('.cerrar')) cerrar(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });

cargar();
