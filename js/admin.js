import { EMAIL_CONTACTO, IVA, RECARGO_EQUIVALENCIA } from './config.js?v=12';
import { configurado, sb, sesion, entrarConEmail, entrarConClave, cambiarClave, salir, listarPrendas, listarCostes, guardarCoste, urlFoto, guardarPrenda, borrarPrenda, cambiarEstado, cambiarVisible, subirFoto, renombrarCategoria } from './db.js?v=12';
import { muestra } from './colores.js?v=12';
import { leerAjustes, guardarAjustes, aplicarFuente, FUENTES } from './ajustes.js?v=12';
import { esc, euros, provisional } from './comun.js?v=12';

const $ = (id) => document.getElementById(id);
const TALLAS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Única'];
const ESTADOS = { disponible: 'Disponible', reservado: 'Reservado', vendido: 'Vendido' };
let prendas = [];
let editando = null;     // prenda que se está editando (o null si es nueva)
let fotos = [];          // rutas de las fotos del formulario
let subiendo = 0;
let costes = {};
let ajustes = null;
let ajustesEd = null;   // copia que se edita en la pestaña Ajustes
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
  if (!$('clave').value) { $('login-msg').textContent = 'Escribe la contraseña, o entra con el enlace al correo.'; return; }
  $('login-msg').textContent = 'Entrando…';
  try { await entrarConClave($('email').value.trim(), $('clave').value, $('recordar').checked); }
  catch (err) { console.error(err); $('login-msg').textContent = 'Correo o contraseña incorrectos.'; }
});
$('login-enlace').addEventListener('click', async () => {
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
    [prendas, costes, ajustes] = await Promise.all([listarPrendas(true), listarCostes(), leerAjustes()]);
    aplicarFuente(ajustes.fuente);
  } catch (err) {
    console.error(err);
    $('resumen').textContent = 'No se ha podido leer la base de datos: ' + (err.message || err.code || err);
    return;
  }
  const n = (e) => prendas.filter((p) => p.estado === e).length;
  const ocultas = prendas.filter((p) => p.visible === false).length;
  $('resumen').textContent = `${prendas.length} prendas · ${prendas.length - ocultas} se muestran · ${ocultas} ocultas · ${n('vendido')} vendidas`;

  $('lista').innerHTML = prendas.length ? prendas.map((p) => `
    <div class="item ${p.estado} ${p.visible === false ? 'escondida' : ''}" data-id="${p.id}">
      <img src="${esc(p.fotos?.length ? urlFoto(p.fotos[0]) : provisional())}" alt="" loading="lazy">
      <div>
        <div class="n">${esc(p.nombre)}${p.novedad ? ' · <small>Novedad</small>' : ''}</div>
        <div class="p">${p.precio != null ? euros(p.precio) : 'Sin precio de venta'}${p.precio_rebaja != null ? ` → <b style="color:#B3261E">rebaja ${euros(p.precio_rebaja)}</b>` : ''} · ${esc(p.categoria || '')} · ${esc((p.colores || []).map((c) => c.nombre).join(', '))}</div>
        ${p.referencia ? `<div class="ref">Ref. ${esc(p.referencia)}<br>${textoCompra(costes[p.referencia]?.precio_compra, p.precio)}</div>` : ''}
        <button class="ojo ${p.visible === false ? '' : 'si'}" data-visible role="switch" aria-checked="${p.visible !== false}"><span class="interruptor"></span>${p.visible === false ? 'No se muestra en la web' : 'Se muestra en la web'}</button>
        <div class="botones">
          ${Object.entries(ESTADOS).map(([k, t]) => `<button data-estado="${k}" class="${p.estado === k ? 'si' : ''}">${t}</button>`).join('')}
          <button data-editar>Editar</button>
          <button data-foto>📷 Foto</button>
        </div>
      </div>
    </div>`).join('') : '<p class="vacio">Aún no hay prendas. Pulsa «Añadir prenda».</p>';
}
$('lista').addEventListener('click', async (e) => {
  const item = e.target.closest('.item'); if (!item) return;
  const p = prendas.find((x) => String(x.id) === item.dataset.id);
  if (e.target.matches('.item > img') && p.fotos?.length) { verFoto(p.fotos[0]); return; }
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.estado) { await cambiarEstado(p.id, b.dataset.estado); cargar(); }
    else if ('visible' in b.dataset) { await cambiarVisible(p.id, p.visible === false); cargar(); }
  } catch (err) { console.error(err); alert('No se ha podido guardar: ' + (err.message || err)); return; }
  if (b.dataset.estado || 'visible' in b.dataset) return;
  else if ('editar' in b.dataset) abrir(p);
  else if ('foto' in b.dataset) { fotoPara = p; $('camara-rapida').click(); }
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
  const cats = [...new Set([...(ajustes?.categorias || []), ...prendas.map((x) => x.categoria).filter(Boolean)])];
  $('sel-cat').innerHTML = cats.map((c) => `<option>${esc(c)}</option>`).join('');
  f.categoria.value = p?.categoria || cats[0] || '';
  f.rebaja.value = p?.precio_rebaja != null ? String(p.precio_rebaja).replace('.', ',') : '';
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
  const i = +d.dataset.i;
  verFoto(fotos[i], () => {
    if (!confirm('¿Quitar esta foto de la prenda?')) return false;
    const [r] = fotos.splice(i, 1);
    colores.forEach((c) => { c.fotos = (c.fotos || []).filter((x) => x !== r); });
    pintarFotos();
    return true;
  });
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
  const rebaja = num(f.rebaja.value);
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
    precio_rebaja: rebaja,
    referencia: f.referencia.value.trim() || null,
    novedad: f.novedad.checked,
    estado: $('estado').querySelector('.si')?.dataset.v || 'disponible',
  };
  if ((precio !== '' && Number.isNaN(datos.precio)) || Number.isNaN(compra) || Number.isNaN(rebaja)) { $('form-msg').textContent = 'Algún precio no es un número.'; return; }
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

// ---------- Ver foto en grande ----------
let alQuitar = null, fotoVisor = null;
function verFoto(ruta, quitar) {
  fotoVisor = ruta; alQuitar = quitar || null;
  $('visor-img').src = urlFoto(ruta);
  $('visor-quitar').classList.toggle('oculto', !quitar);
  pintarBotonPortada();
  $('visor').classList.remove('oculto');
}
function pintarBotonPortada() {
  const esta = (ajustes?.portada || []).includes(fotoVisor);
  $('visor-portada').textContent = esta ? '☆ Quitar de la portada' : '★ Poner en portada';
}
$('visor-cerrar').addEventListener('click', () => $('visor').classList.add('oculto'));
$('visor').addEventListener('click', (e) => { if (e.target.id === 'visor') $('visor').classList.add('oculto'); });
$('visor-quitar').addEventListener('click', () => { if (alQuitar?.()) $('visor').classList.add('oculto'); });
$('visor-portada').addEventListener('click', async () => {
  const port = [...(ajustes.portada || [])];
  const i = port.indexOf(fotoVisor);
  if (i >= 0) port.splice(i, 1);
  else { if (port.length >= 4) { alert('La portada ya tiene 4 fotos. Quita una en Ajustes de la web.'); return; } port.push(fotoVisor); }
  try { await guardarAjustes({ ...ajustes, portada: port }); ajustes.portada = port; pintarBotonPortada(); }
  catch (err) { alert('No se ha podido guardar: ' + (err.message || err)); }
});

// ---------- Pestañas ----------
$('pestanas').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  $('pestanas').querySelectorAll('button').forEach((x) => x.classList.toggle('si', x === b));
  $('p-prendas').classList.toggle('oculto', b.dataset.p !== 'prendas');
  $('p-ajustes').classList.toggle('oculto', b.dataset.p !== 'ajustes');
  if (b.dataset.p === 'ajustes') abrirAjustes();
});

// ---------- Ajustes de la web ----------
let renombres = [];   // [antes, después] pendientes de guardar
function abrirAjustes() {
  ajustesEd = structuredClone(ajustes);
  const usadas = prendas.map((p) => p.categoria).filter(Boolean);
  ajustesEd.categorias = [...new Set([...(ajustesEd.categorias || []), ...usadas])];
  renombres = [];
  $('aj-titulo').value = ajustesEd.titulo || '';
  $('aj-msg').textContent = '';
  pintarAjustes();
}
function pintarAjustes() {
  $('fuentes').innerHTML = Object.entries(FUENTES).map(([k, f]) => `
    <button type="button" class="fuente ${ajustesEd.fuente === k ? 'si' : ''}" data-f="${k}">
      <span class="t" style="font-family:'${f.titulos}'">Jaque_line</span><span class="x" style="font-family:'${f.texto}'">${f.nombre} · ${f.titulos}</span></button>`).join('');
  $('aj-portada').innerHTML = (ajustesEd.portada || []).map((r, i) => `<div style="background-image:url('${esc(urlFoto(r))}')">
    ${i ? `<button class="izq" data-izq="${i}" title="Mover a la izquierda">←</button>` : ''}<button class="quitar" data-quitar="${i}" title="Quitar">×</button></div>`).join('')
    || '<p class="ayuda">Sin fotos: se verá un fondo rosa.</p>';
  const cuenta = (c) => prendas.filter((p) => p.categoria === c).length;
  $('aj-cats').innerHTML = ajustesEd.categorias.map((c, i) => `<div class="cat">
    <input value="${esc(c)}" data-i="${i}"><span>${cuenta(c)} prendas</span>
    <button type="button" data-sube="${i}" ${i ? '' : 'disabled'}>↑</button><button type="button" data-baja="${i}" ${i < ajustesEd.categorias.length - 1 ? '' : 'disabled'}>↓</button>
    <button type="button" data-borra="${i}">×</button></div>`).join('');
}
// Cargar las 4 fuentes para que se vea el ejemplo
['clasica', 'moderna', 'romantica'].forEach((k) => {
  const l = document.createElement('link'); l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${FUENTES[k].url}&display=swap`; document.head.append(l);
});
$('fuentes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]'); if (!b) return;
  ajustesEd.fuente = b.dataset.f; aplicarFuente(b.dataset.f); pintarAjustes();
});
$('aj-portada').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const p = ajustesEd.portada;
  if (b.dataset.quitar) p.splice(+b.dataset.quitar, 1);
  else if (b.dataset.izq) { const i = +b.dataset.izq; [p[i - 1], p[i]] = [p[i], p[i - 1]]; }
  pintarAjustes();
});
$('aj-cats').addEventListener('change', (e) => {
  const inp = e.target.closest('input[data-i]'); if (!inp) return;
  const i = +inp.dataset.i, antes = ajustesEd.categorias[i], despues = inp.value.trim();
  if (!despues || despues === antes) { inp.value = antes; return; }
  renombres.push([antes, despues]); ajustesEd.categorias[i] = despues;
  prendas.forEach((p) => { if (p.categoria === antes) p.categoria = despues; });
  pintarAjustes();
});
$('aj-cats').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const c = ajustesEd.categorias;
  if (b.dataset.sube) { const i = +b.dataset.sube; [c[i - 1], c[i]] = [c[i], c[i - 1]]; }
  else if (b.dataset.baja) { const i = +b.dataset.baja; [c[i + 1], c[i]] = [c[i], c[i + 1]]; }
  else if (b.dataset.borra) {
    const i = +b.dataset.borra, n = prendas.filter((p) => p.categoria === c[i]).length;
    if (n) { alert(`«${c[i]}» tiene ${n} prendas. Cámbialas antes de categoría o renombra esta.`); return; }
    c.splice(i, 1);
  }
  pintarAjustes();
});
$('aj-cat-anadir').addEventListener('click', () => {
  const n = $('aj-cat-nueva').value.trim();
  if (n && !ajustesEd.categorias.some((c) => c.toLowerCase() === n.toLowerCase())) ajustesEd.categorias.push(n);
  $('aj-cat-nueva').value = ''; pintarAjustes();
});
$('aj-guardar').addEventListener('click', async () => {
  $('aj-msg').textContent = 'Guardando…';
  try {
    for (const [a, d] of renombres) await renombrarCategoria(a, d);
    ajustesEd.titulo = $('aj-titulo').value.trim() || null;
    await guardarAjustes(ajustesEd);
    ajustes = ajustesEd; renombres = [];
    $('aj-msg').textContent = 'Guardado. Recarga la web para verlo.';
    cargar();
  } catch (err) { console.error(err); $('aj-msg').textContent = 'No se ha podido guardar: ' + (err.message || err); }
});

// ---------- Foto rápida: hace la foto y la añade a la prenda sin abrir el formulario ----------
let fotoPara = null;
$('camara-rapida').addEventListener('change', async (e) => {
  const archivo = e.target.files[0]; e.target.value = '';
  if (!archivo || !fotoPara) return;
  const p = fotoPara; fotoPara = null;
  $('resumen').textContent = `Subiendo foto de «${p.nombre}»…`;
  try {
    const ruta = await subirFoto(archivo);
    await guardarPrenda({ id: p.id, fotos: [ruta, ...(p.fotos || [])] });
    $('resumen').textContent = 'Foto añadida. Es la primera de la prenda.';
    cargar();
  } catch (err) { console.error(err); $('resumen').textContent = 'No se ha podido subir la foto: ' + (err.message || err); }
});

// ---------- Contraseña ----------
$('clave-guardar').addEventListener('click', async () => {
  const a = $('clave-nueva').value, b = $('clave-nueva2').value;
  if (a.length < 8) { $('clave-msg').textContent = 'Mínimo 8 caracteres.'; return; }
  if (a !== b) { $('clave-msg').textContent = 'Las dos no coinciden.'; return; }
  try {
    await cambiarClave(a);
    $('clave-nueva').value = $('clave-nueva2').value = '';
    $('clave-msg').textContent = 'Contraseña guardada. A partir de ahora entra con ella.';
  } catch (err) { console.error(err); $('clave-msg').textContent = 'No se ha podido guardar: ' + (err.message || err); }
});

iniciar();
