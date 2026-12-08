import * as C from './config.js?v=1';
import { listarPrendas, urlFoto, configurado } from './db.js?v=1';
import { esc, euros, provisional, ICONOS } from './comun.js?v=1';

const $ = (id) => document.getElementById(id);
let prendas = [];
let filtro = 'Todo';

// ---------- Textos y contacto desde config.js ----------
$('aviso').textContent = C.AVISO;
$('lema').textContent = C.LEMA;
$('nombre').textContent = $('nombre-pie').textContent = C.NOMBRE_TIENDA;
$('subtitulo').textContent = C.SUBTITULO;
$('direccion').textContent = C.DIRECCION;
$('anio').textContent = new Date().getFullYear();
$('mapa').src = 'https://maps.google.com/maps?q=' + encodeURIComponent(C.DIRECCION) + '&z=16&output=embed';

const enlaces = [
  C.INSTAGRAM && { k: 'instagram', t: 'Instagram', url: `https://instagram.com/${C.INSTAGRAM}` },
  C.WHATSAPP && { k: 'whatsapp', t: 'WhatsApp', url: `https://wa.me/${C.WHATSAPP}` },
  C.EMAIL_CONTACTO && { k: 'email', t: 'Email', url: `mailto:${C.EMAIL_CONTACTO}` },
  { k: 'mapa', t: 'Cómo llegar', url: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(C.DIRECCION) },
].filter(Boolean);
$('iconos').innerHTML = enlaces.map((e) => `<a class="icono" href="${e.url}" target="_blank" rel="noopener" aria-label="${e.t}">${ICONOS[e.k]}</a>`).join('');
$('enlaces-pie').innerHTML = enlaces.map((e) => `<a href="${e.url}" target="_blank" rel="noopener">${e.t}</a>`).join('');
$('contacto-visita').innerHTML = `<a class="boton" href="${enlaces.at(-1).url}" target="_blank" rel="noopener">Cómo llegar</a>`;

// ---------- Fotos ----------
const fotosDe = (p) => (p.fotos?.length ? p.fotos.map(urlFoto) : [provisional(p.color, p.categoria)]);

// ---------- Catálogo ----------
async function cargar() {
  try {
    prendas = await listarPrendas();
  } catch (e) {
    console.error(e);
    $('rejilla').innerHTML = '<p class="vacio">No se ha podido cargar la colección. Prueba a recargar la página.</p>';
    return;
  }
  // Portada: la foto de la primera prenda marcada como novedad (si tiene foto).
  const portada = prendas.find((p) => p.novedad && p.fotos?.length) || prendas.find((p) => p.fotos?.length);
  if (portada) $('portada').insertAdjacentHTML('afterbegin', `<img src="${esc(urlFoto(portada.fotos[0]))}" alt="">`);
  pintarFiltros();
  pintar();
  if (!configurado) console.info('Modo ejemplo: rellena js/config.js con los datos de Supabase.');
}

function pintarFiltros() {
  const cats = ['Todo', 'Novedades', ...new Set(prendas.map((p) => p.categoria).filter(Boolean))];
  $('filtros').innerHTML = cats.map((c) => `<button class="${c === filtro ? 'activo' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
}
$('filtros').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  filtro = b.dataset.c; pintarFiltros(); pintar();
});

function pintar() {
  const lista = prendas.filter((p) => filtro === 'Todo' || (filtro === 'Novedades' ? p.novedad : p.categoria === filtro))
    // Lo vendido, al final
    .sort((a, b) => (a.estado === 'vendido') - (b.estado === 'vendido'));
  if (!lista.length) { $('rejilla').innerHTML = '<p class="vacio">Pronto habrá novedades aquí.</p>'; return; }
  $('rejilla').innerHTML = lista.map((p) => {
    const f = fotosDe(p);
    const etiqueta = p.estado === 'vendido' ? '<span class="etiqueta">Agotado</span>'
      : p.estado === 'reservado' ? '<span class="etiqueta">Reservado</span>'
      : p.novedad ? '<span class="etiqueta nueva">Nuevo</span>' : '';
    return `<button class="prenda ${p.estado}" data-id="${esc(p.id)}">
      <div class="foto"><img src="${esc(f[0])}" alt="${esc(p.nombre)}" loading="lazy">${f[1] ? `<img src="${esc(f[1])}" alt="" loading="lazy">` : ''}${etiqueta}</div>
      <div class="info"><div class="nombre">${esc(p.nombre)}</div><div class="precio">${euros(p.precio)}</div>
      ${p.tallas?.length ? `<div class="tallas">${p.tallas.map(esc).join(' · ')}</div>` : ''}</div>
    </button>`;
  }).join('');
}

// ---------- Ficha ----------
$('rejilla').addEventListener('click', (e) => {
  const b = e.target.closest('.prenda'); if (b) abrir(prendas.find((p) => String(p.id) === b.dataset.id));
});

function abrir(p) {
  if (!p) return;
  const consulta = `Hola, me interesa «${p.nombre}» (${euros(p.precio)}) que he visto en la web. ¿Lo tenéis en mi talla?`;
  const botones = [];
  if (C.WHATSAPP) botones.push(`<a class="boton" target="_blank" rel="noopener" href="https://wa.me/${C.WHATSAPP}?text=${encodeURIComponent(consulta)}">Pedir por WhatsApp</a>`);
  if (C.INSTAGRAM) botones.push(`<a class="boton ${botones.length ? 'borde' : ''}" target="_blank" rel="noopener" href="https://ig.me/m/${C.INSTAGRAM}">Escríbenos por Instagram</a>`);
  if (C.EMAIL_CONTACTO) botones.push(`<a class="boton borde" href="mailto:${C.EMAIL_CONTACTO}?subject=${encodeURIComponent(p.nombre)}&body=${encodeURIComponent(consulta)}">Preguntar por email</a>`);
  const estado = p.estado === 'vendido' ? 'Esta pieza está agotada. Escríbenos y te avisamos si vuelve o te enseñamos algo parecido.'
    : p.estado === 'reservado' ? 'Ahora mismo está reservada.' : '';

  $('ficha').innerHTML = `
    <div class="galeria">${fotosDe(p).map((f) => `<img src="${esc(f)}" alt="${esc(p.nombre)}">`).join('')}</div>
    <div class="datos">
      <button class="cerrar" aria-label="Cerrar">×</button>
      <div class="cat">${esc(p.categoria || '')}</div>
      <h2>${esc(p.nombre)}</h2>
      <div class="precio">${euros(p.precio)}</div>
      ${estado ? `<div class="estado">${estado}</div>` : ''}
      ${p.descripcion ? `<p class="desc">${esc(p.descripcion)}</p>` : ''}
      ${p.tallas?.length ? `<div class="lbl">Tallas</div><div class="tallas">${p.tallas.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      ${botones.join('')}
      <p class="nota">Recogida en tienda: ${esc(C.DIRECCION)}.<br>Te lo guardamos para que vengas a probártelo.</p>
    </div>`;
  $('ficha-fondo').classList.remove('oculto');
  document.body.style.overflow = 'hidden';
}
function cerrar() { $('ficha-fondo').classList.add('oculto'); document.body.style.overflow = ''; }
$('ficha-fondo').addEventListener('click', (e) => { if (e.target.id === 'ficha-fondo' || e.target.closest('.cerrar')) cerrar(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });

cargar();
