import { EMAIL_CONTACTO, IVA, RECARGO_EQUIVALENCIA } from './config.js?v=9';
import { configurado, sb, sesion, entrarConEmail, salir, listarPrendas, listarCostes, guardarCoste, urlFoto, guardarPrenda, borrarPrenda, cambiarEstado, cambiarVisible, subirFoto } from './db.js?v=9';
import { muestra } from './colores.js?v=9';
import { esc, euros, provisional } from './comun.js?v=9';

const $ = (id) => document.getElementById(id);
const TALLAS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Única'];
const ESTADOS = { disponible: 'Disponible', reservado: 'Reservado', vendido: 'Vendido' };
let prendas = [];
let editando = null;     // prenda que se está editando (o null si es nueva)
let fotos = [];          // rutas de las fotos del formulario
let subiendo = 0;
let costes = {};
const r2 = (n) => Math.round(n * 100) / 100;
// Precio de compra con IVA y recargo de equivalencia.
const desglose = (base) => { const iva = r2(base * IVA / 100), re = r2(base * RECARGO_EQUIVALENCIA / 100); return { base, iva, re, total: r2(base + iva + re) }; };
function textoCompra(base, venta) {
  if (base == null) return 'Compra —';
  const d = desglose(base);
  return `Precio de compra: <b>${euros(d.base)}</b>`
    + `<br>Con IVA ${IVA}% (${euros(d.iva)}) y RE ${String(RECARGO_EQUIVALENCIA).replace('.', ',')}% (${euros(d.re)}): <b>${euros(d.total)}</b>`
    + (venta != null ? `<br>Precio de venta: <b>${euros(venta)}</b> · ganancia ${euros(r2(venta - d.total))}` : '');
}
let colores = [];        // [{nombre, fotos}] del formulario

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
  try {
    [prendas, costes] = await Promise.all([listarPrendas(true), listarCostes()]);
  } catch (err) {
    console.error(err);
    $('resumen').textContent = 'No se ha podido leer la base de datos: ' + (err.message || err.code || err);
    return;
  }
  const n = (e) => prendas.filter((p) => p.estado === e).length;
  const ocultas = prendas.filter((p) => p.visible === false).length;
  $('resumen').textContent = `${prendas.length} prendas · ${prendas.length - ocultas} se muestran · ${ocultas} ocultas · ${n('vendido')} vendidas`;
  $('cats').innerHTML = [...new Set(['Vestidos', 'Fiesta', 'Jeans', 'Complementos', ...prendas.map((p) => p.categoria).filter(Boolean)])]
    .map((c) => `<option value="${esc(c)}">`).join('');
  $('lista').innerHTML = prendas.length ? prendas.map((p) => `
    <div class="item ${p.estado} ${p.visible === false ? 'escondida' : ''}" data-id="${p.id}">
      <img src="${esc(p.fotos?.length ? urlFoto(p.fotos[0]) : provisional())}" alt="" loading="lazy">
      <div>
        <div class="n">${esc(p.nombre)}${p.novedad ? ' · <small>Novedad</small>' : ''}</div>
        <div class="p">${p.precio != null ? euros(p.precio) : 'Sin precio de venta'} · ${esc(p.categoria || '')} · ${esc((p.colores || []).map((c) => c.nombre).join(', '))}</div>
        ${p.referencia ? `<div class="ref">Ref. ${esc(p.referencia)}<br>${textoCompra(costes[p.referencia]?.precio_compra, p.precio)}</div>` : ''}
        <button class="ojo ${p.visible === false ? '' : 'si'}" data-visible role="switch" aria-checked="${p.visible !== false}"><span class="interruptor"></span>${p.visible === false ? 'No se muestra en la web' : 'Se muestra en la web'}</button>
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
  try {
    if (b.dataset.estado) { await cambiarEstado(p.id, b.dataset.estado); cargar(); }
    else if ('visible' in b.dataset) { await cambiarVisible(p.id, p.visible === false); cargar(); }
  } catch (err) { console.error(err); alert('No se ha podido guardar: ' + (err.message || err)); return; }
  if (b.dataset.estado || 'visible' in b.dataset) return;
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
  f.referencia.value = p?.referencia || '';
  const c = costes[p?.referencia]?.precio_compra;
  f.compra.value = c != null ? String(c).replace('.', ',') : '';
  $('multi-propio').value = '';
  calcular();
  colores = structuredClone(p?.colores || []);
  pintarColores();
  f.descripcion.value = p?.descripcion || '';
  f.novedad.checked = p ? !!p.novedad : true;
  f.nuevo_color.value = '';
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

function calcular() {
  const f = $('form');
  const n = (v) => { const t = v.trim().replace(/[€\s]/g, '').replace(',', '.'); return t === '' || isNaN(t) ? null : Number(t); };
  const compra = n(f.compra.value), venta = n(f.precio.value);
  $('desglose').innerHTML = textoCompra(compra, venta);
  $('multis').classList.toggle('oculto', compra == null);
  if (compra == null) return;
  const coste = desglose(compra).total;
  const propio = n($('multi-propio').value);
  const lista = [...MULTIS, ...(propio && !MULTIS.includes(propio) ? [propio] : [])];
  $('multis-lista').innerHTML = lista.map((m) => {
    const pv = r2(coste * m);
    return `<button type="button" class="multi ${venta === pv ? 'si' : ''}" data-pv="${pv}">
      <span>×${String(m).replace('.', ',')}</span><b>${euros(pv)}</b><small>ganas ${euros(r2(pv - coste))}</small></button>`;
  }).join('');
}
const MULTIS = [1.15, 1.2, 1.5, 1.8, 2, 2.5];
$('multis-lista').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pv]'); if (!b) return;
  $('form').precio.value = String(b.dataset.pv).replace('.', ',');
  calcular();
});
$('multi-propio').addEventListener('input', calcular);
$('form').compra.addEventListener('input', calcular);
$('form').precio.addEventListener('input', calcular);

function pintarColores() {
  $('colores').innerHTML = colores.map((c, i) => `<button type="button" data-i="${i}"><i style="background:${muestra(c.nombre)}"></i>${esc(c.nombre)} ×</button>`).join('') || '<small>Sin colores</small>';
}
$('colores').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]'); if (!b) return;
  const c = colores[+b.dataset.i];
  if (!confirm(`¿Quitar el color ${c.nombre}${c.fotos?.length ? ' y sus fotos' : ''}?`)) return;
  colores.splice(+b.dataset.i, 1);
  fotos = fotos.filter((r) => !(c.fotos || []).includes(r));
  pintarColores(); pintarFotos();
});
$('form').nuevo_color.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const n = e.target.value.trim();
  if (n && !colores.some((c) => c.nombre.toLowerCase() === n.toLowerCase())) colores.push({ nombre: n, fotos: [] });
  e.target.value = ''; pintarColores();
});

function pintarFotos() {
  $('fotos').innerHTML = fotos.map((r, i) => `<div data-i="${i}" style="background-image:url('${esc(urlFoto(r))}')"><span>×</span></div>`).join('')
    + '<div class="subiendo"></div>'.repeat(subiendo);
}
$('fotos').addEventListener('click', (e) => {
  const d = e.target.closest('[data-i]'); if (!d) return;
  if (!confirm('¿Quitar esta foto?')) return;
  const [r] = fotos.splice(+d.dataset.i, 1);
  colores.forEach((c) => { c.fotos = (c.fotos || []).filter((x) => x !== r); });
  pintarFotos();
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
  const num = (v) => { const t = v.trim().replace(/[€\s]/g, '').replace(',', '.'); return t === '' ? null : Number(t); };
  const precio = f.precio.value.trim().replace(/[€\s]/g, '').replace(',', '.');
  const compra = num(f.compra.value);
  const pendiente = f.nuevo_color.value.trim();
  if (pendiente && !colores.some((c) => c.nombre.toLowerCase() === pendiente.toLowerCase())) colores.push({ nombre: pendiente, fotos: [] });
  const tallas = [...$('tallas').querySelectorAll('.si')].map((b) => b.dataset.v)
    .concat(f.otras.value.split(',').map((t) => t.trim()).filter(Boolean));
  const datos = {
    nombre: f.nombre.value.trim(),
    precio: precio === '' ? null : Number(precio),
    categoria: f.categoria.value.trim() || null,
    descripcion: f.descripcion.value.trim() || null,
    tallas, fotos, colores,
    referencia: f.referencia.value.trim() || null,
    novedad: f.novedad.checked,
    estado: $('estado').querySelector('.si')?.dataset.v || 'disponible',
  };
  if ((precio !== '' && Number.isNaN(datos.precio)) || Number.isNaN(compra)) { $('form-msg').textContent = 'Algún precio no es un número.'; return; }
  $('guardar').disabled = true;
  try {
    await guardarPrenda(editando ? { id: editando.id, ...datos } : datos);
    if (datos.referencia && compra !== (costes[datos.referencia]?.precio_compra ?? null)) await guardarCoste(datos.referencia, compra);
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
