import { EMAIL_CONTACTO } from './config.js?v=1';
import { configurado, sb, sesion, entrarConEmail, salir, listarPrendas, urlFoto, guardarPrenda, borrarPrenda, cambiarEstado, subirFoto } from './db.js?v=1';
import { esc, euros, provisional } from './comun.js?v=1';

const $ = (id) => document.getElementById(id);
const TALLAS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Única'];
const ESTADOS = { disponible: 'Disponible', reservado: 'Reservado', vendido: 'Vendido' };
let prendas = [];
let editando = null;     // prenda que se está editando (o null si es nueva)
let fotos = [];          // rutas de las fotos del formulario
let subiendo = 0;

// ---------- Acceso ----------
async function iniciar() {
  $('email').value = EMAIL_CONTACTO;
  if (!configurado) {
    $('login').classList.remove('oculto');
    $('login').querySelector('form').classList.add('oculto');
    $('login-msg').textContent = 'Falta conectar la base de datos: rellena js/config.js (mira el README).';
    return;
  }
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('error')) {
    $('login-msg').textContent = 'Ese enlace ha caducado o ya se usó. Pide otro y ábrelo en este mismo móvil.';
    history.replaceState(null, '', location.pathname);
  }
  let dentro = false;
  const mostrar = (s) => {
    if (s && !dentro) { dentro = true; $('login').classList.add('oculto'); $('app').classList.remove('oculto'); cargar(); }
    else if (!s && !dentro) { $('login').classList.remove('oculto'); }
  };
  sb.auth.onAuthStateChange((e, s) => { if (s) mostrar(s); else if (e === 'SIGNED_OUT') location.reload(); });
  mostrar(await sesion());
}
$('login').querySelector('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-msg').textContent = 'Enviando…';
  try {
    await entrarConEmail($('email').value.trim());
    $('login-msg').textContent = 'Listo. Abre tu correo y pulsa el enlace (en este mismo móvil).';
  } catch (err) {
    $('login-msg').textContent = 'No se ha podido enviar. Comprueba que el correo es el de la tienda.';
    console.error(err);
  }
});
$('salir').addEventListener('click', () => salir());

// ---------- Lista ----------
async function cargar() {
  prendas = await listarPrendas();
  const n = (e) => prendas.filter((p) => p.estado === e).length;
  $('resumen').textContent = `${prendas.length} prendas · ${n('disponible')} disponibles · ${n('reservado')} reservadas · ${n('vendido')} vendidas`;
  $('cats').innerHTML = [...new Set(['Vestidos', 'Fiesta', 'Jeans', 'Complementos', ...prendas.map((p) => p.categoria).filter(Boolean)])]
    .map((c) => `<option value="${esc(c)}">`).join('');
  $('lista').innerHTML = prendas.length ? prendas.map((p) => `
    <div class="item ${p.estado}" data-id="${p.id}">
      <img src="${esc(p.fotos?.length ? urlFoto(p.fotos[0]) : provisional())}" alt="" loading="lazy">
      <div>
        <div class="n">${esc(p.nombre)}${p.novedad ? ' · <small>Novedad</small>' : ''}</div>
        <div class="p">${euros(p.precio)} · ${esc(p.categoria || '')} · ${esc((p.tallas || []).join(', '))}</div>
        <div class="botones">
          ${Object.entries(ESTADOS).map(([k, t]) => `<button data-estado="${k}" class="${p.estado === k ? 'si' : ''}">${t}</button>`).join('')}
          <button data-editar>Editar</button>
        </div>
      </div>
    </div>`).join('') : '<p class="vacio">Aún no hay prendas. Pulsa «Añadir prenda».</p>';
}
$('lista').addEventListener('click', async (e) => {
  const item = e.target.closest('.item'); if (!item) return;
  const p = prendas.find((x) => String(x.id) === item.dataset.id);
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.estado) { await cambiarEstado(p.id, b.dataset.estado); cargar(); }
  else if ('editar' in b.dataset) abrir(p);
});

// ---------- Formulario ----------
$('nueva').addEventListener('click', () => abrir(null));
$('cancelar').addEventListener('click', () => $('dlg').close());

function abrir(p) {
  editando = p;
  const f = $('form');
  f.reset();
  $('form-titulo').textContent = p ? 'Editar prenda' : 'Nueva prenda';
  $('borrar').classList.toggle('oculto', !p);
  $('form-msg').textContent = '';
  f.nombre.value = p?.nombre || '';
  f.precio.value = p?.precio != null ? String(p.precio).replace('.', ',') : '';
  f.categoria.value = p?.categoria || '';
  f.descripcion.value = p?.descripcion || '';
  f.novedad.checked = p ? !!p.novedad : true;
  const tallas = p?.tallas || [];
  $('tallas').innerHTML = TALLAS.map((t) => `<button type="button" data-v="${t}" class="${tallas.includes(t) ? 'si' : ''}">${t}</button>`).join('');
  f.otras.value = tallas.filter((t) => !TALLAS.includes(t)).join(', ');
  marcarEstado(p?.estado || 'disponible');
  fotos = [...(p?.fotos || [])];
  pintarFotos();
  $('dlg').showModal();
}
const marcarEstado = (v) => $('estado').querySelectorAll('button').forEach((b) => b.classList.toggle('si', b.dataset.v === v));
$('estado').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) marcarEstado(b.dataset.v); });
$('tallas').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) b.classList.toggle('si'); });

function pintarFotos() {
  $('fotos').innerHTML = fotos.map((r, i) => `<div data-i="${i}" style="background-image:url('${esc(urlFoto(r))}')"><span>×</span></div>`).join('')
    + '<div class="subiendo"></div>'.repeat(subiendo);
}
$('fotos').addEventListener('click', (e) => {
  const d = e.target.closest('[data-i]'); if (!d) return;
  if (confirm('¿Quitar esta foto?')) { fotos.splice(+d.dataset.i, 1); pintarFotos(); }
});
$('archivos').addEventListener('change', async (e) => {
  const archivos = [...e.target.files]; e.target.value = '';
  subiendo += archivos.length; pintarFotos();
  $('form-msg').textContent = 'Subiendo fotos…';
  for (const a of archivos) {
    try { fotos.push(await subirFoto(a)); }
    catch (err) { console.error(err); $('form-msg').textContent = 'Una foto no se ha podido subir. Vuelve a intentarlo.'; }
    subiendo--; pintarFotos();
  }
  if (!subiendo && $('form-msg').textContent === 'Subiendo fotos…') $('form-msg').textContent = '';
});

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (subiendo) { $('form-msg').textContent = 'Espera a que terminen de subir las fotos.'; return; }
  const f = e.target;
  const precio = f.precio.value.trim().replace(/[€\s]/g, '').replace(',', '.');
  const tallas = [...$('tallas').querySelectorAll('.si')].map((b) => b.dataset.v)
    .concat(f.otras.value.split(',').map((t) => t.trim()).filter(Boolean));
  const datos = {
    nombre: f.nombre.value.trim(),
    precio: precio === '' ? null : Number(precio),
    categoria: f.categoria.value.trim() || null,
    descripcion: f.descripcion.value.trim() || null,
    tallas, fotos,
    novedad: f.novedad.checked,
    estado: $('estado').querySelector('.si')?.dataset.v || 'disponible',
  };
  if (precio !== '' && Number.isNaN(datos.precio)) { $('form-msg').textContent = 'El precio no es un número.'; return; }
  $('guardar').disabled = true;
  try {
    await guardarPrenda(editando ? { id: editando.id, ...datos } : datos);
    $('dlg').close(); cargar();
  } catch (err) {
    console.error(err); $('form-msg').textContent = 'No se ha podido guardar. Revisa la conexión y vuelve a intentarlo.';
  } finally { $('guardar').disabled = false; }
});

$('borrar').addEventListener('click', async () => {
  if (!editando || !confirm(`¿Borrar «${editando.nombre}» y sus fotos? No se puede deshacer.`)) return;
  await borrarPrenda(editando); $('dlg').close(); cargar();
});

iniciar();
