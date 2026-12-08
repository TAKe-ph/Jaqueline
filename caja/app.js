// Caja registradora de Jaque_line.
// Todo se guarda primero en este portátil (funciona sin internet) y se sube a Supabase cuando hay conexión.
import { muestra } from '../js/colores.js?v=10';
import { SUPABASE_URL, SUPABASE_KEY, IVA, RECARGO_EQUIVALENCIA, NOMBRE_TIENDA, DIRECCION, INSTAGRAM, WHATSAPP } from '../js/config.js?v=10';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const euros = (n) => r2(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => crypto.randomUUID();
const hoy = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const hora = (f) => new Date(f).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const fechaLarga = (f) => new Date(f).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// Aviso abajo en la pantalla. Si se pasa «deshacer», sale un botón para dar marcha atrás (sin preguntas antes).
function aviso(texto, deshacer) {
  const a = $('#aviso'); a.textContent = texto; a.classList.remove('oculto');
  if (deshacer) {
    const b = Object.assign(document.createElement('button'), { textContent: 'Deshacer', className: 'deshacer' });
    b.onclick = () => { a.classList.add('oculto'); deshacer(); };
    a.append(' ', b);
  }
  clearTimeout(aviso.t); aviso.t = setTimeout(() => a.classList.add('oculto'), deshacer ? 6000 : 3000);
}

// ---------- Almacén local (IndexedDB) ----------
const idb = new Promise((ok, mal) => {
  const r = indexedDB.open('caja-jaqueline', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
});
async function leer(clave, porDefecto) {
  const db = await idb;
  return new Promise((ok) => {
    const r = db.transaction('kv').objectStore('kv').get(clave);
    r.onsuccess = () => ok(r.result ?? porDefecto); r.onerror = () => ok(porDefecto);
  });
}
async function guardar(clave, valor) {
  const db = await idb;
  return new Promise((ok, mal) => {
    const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(valor, clave);
    t.oncomplete = ok; t.onerror = () => mal(t.error);
  });
}

// Estado en memoria
const E = {
  prendas: [],      // copia de la tabla prendas
  stockServ: {},    // { prenda_id: { variante: cantidad } } según Supabase
  ventas: [],       // ventas (las de este portátil y las últimas del servidor)
  cola: [],         // cambios pendientes de subir: { tabla, op: 'upsert'|'update', fila|id+cambios }
  contador: {},     // { '2026': 12 }
  ticket: null,     // diseño del ticket
  carrito: [],      // líneas del ticket en curso
  dispositivo: '',
};

const TICKET_INICIAL = {
  logo: '', logoAncho: 60,
  titulo: NOMBRE_TIENDA,
  cabecera: ['Women collection', DIRECCION, 'NIF: ', WHATSAPP ? 'Tel. ' + WHATSAPP.replace(/^34/, '') : '', INSTAGRAM ? 'Instagram @' + INSTAGRAM : ''].filter((x) => x !== '').join('\n'),
  pie: '¡Gracias por tu compra!\nCambios en 15 días con este ticket.\nNo se devuelve dinero.',
  papel: 58, anchoImpresion: 44, margenIzq: 3, letra: 11, prefijo: 'T', copias: 1,
  version: 4, negrita: true, multiplicadores: '1,15 1,25 1,5 2 2,5', descuentos: '10 15 20 30 70', desgloseIva: true, verReferencia: true, agotarWeb: true,
};

// ---------- Supabase ----------
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
let sesionActiva = null;
sb.auth.onAuthStateChange((_ev, s) => { sesionActiva = s; pintarCuenta(); if (s) sincronizar(); });

// ---------- Prendas y stock ----------
const precioDe = (p) => (p.precio_rebaja != null && p.precio_rebaja !== '' ? Number(p.precio_rebaja) : Number(p.precio || 0));
const urlFoto = (ruta) => !ruta ? '' : /^(https?:|data:)/.test(ruta) ? ruta
  : ruta.startsWith('img/') ? '../' + ruta
  : `${SUPABASE_URL}/storage/v1/object/public/fotos/${ruta}`;
function variantesDe(p) {
  const tallas = p.tallas?.length ? p.tallas : [''];
  const colores = (p.colores || []).map((c) => c.nombre).filter(Boolean);
  const lista = [];
  for (const t of tallas) for (const c of (colores.length ? colores : [''])) lista.push([t, c].filter(Boolean).join(' · '));
  for (const v of Object.keys(stockDe(p.id))) if (!lista.includes(v)) lista.push(v);
  return lista;
}
// Stock = lo que dice Supabase + los movimientos que aún no se han subido.
function stockDe(id) {
  const s = { ...(E.stockServ[id] || {}) };
  for (const c of E.cola) if (c.tabla === 'movimientos_stock' && c.fila.prenda_id === id && !c.subido)
    s[c.fila.variante] = (s[c.fila.variante] || 0) + c.fila.cantidad;
  return s;
}
const stockTotal = (id) => Object.values(stockDe(id)).reduce((a, b) => a + b, 0);
const tieneStock = (id) => Object.keys(stockDe(id)).length > 0;

function movimiento(prenda_id, variante, cantidad, motivo, venta_id = null) {
  return { tabla: 'movimientos_stock', op: 'upsert', fila: { id: uuid(), prenda_id, variante, cantidad, motivo, venta_id, fecha: new Date().toISOString() } };
}
// Cambia «disponible/vendido» en la web según el stock.
function revisarAgotado(id) {
  if (!E.ticket.agotarWeb || !tieneStock(id)) return [];
  const p = E.prendas.find((x) => x.id === id); if (!p) return [];
  const total = stockTotal(id);
  const estado = total <= 0 ? 'vendido' : p.estado === 'vendido' ? 'disponible' : null;
  if (!estado || estado === p.estado) return [];
  p.estado = estado;
  return [{ tabla: 'prendas', op: 'update', id, cambios: { estado } }];
}

async function encolar(cambios) {
  E.cola.push(...cambios);
  await guardar('cola', E.cola);
  await guardar('prendas', E.prendas);
  pintarEstado();
  sincronizar();
}

// ---------- Sincronización ----------
let sincronizando = false;
async function sincronizar() {
  if (sincronizando || !navigator.onLine || !sesionActiva) { pintarEstado(); return; }
  sincronizando = true; pintarEstado();
  try {
    // 1) Subir lo pendiente, en orden.
    while (E.cola.length) {
      const c = E.cola[0];
      const q = c.op === 'update' ? sb.from(c.tabla).update(c.cambios).eq('id', c.id)
        : sb.from(c.tabla).upsert(c.fila, { onConflict: 'id' });
      const { error } = await q;
      if (error) throw error;
      E.cola.shift();
      await guardar('cola', E.cola);
    }
    // 2) Bajar prendas, stock y ventas recientes.
    const desde = new Date(Date.now() - 120 * 864e5).toISOString();
    const [pr, st, ve] = await Promise.all([
      sb.from('prendas').select('*').order('orden').order('created_at', { ascending: false }),
      sb.from('stock_actual').select('*'),
      sb.from('ventas').select('*').gte('fecha', desde).order('fecha', { ascending: false }),
    ]);
    for (const r of [pr, st, ve]) if (r.error) throw r.error;
    E.prendas = pr.data; E.ejemplo = false;
    E.stockServ = {};
    for (const s of st.data) (E.stockServ[s.prenda_id] ||= {})[s.variante] = s.cantidad;
    const locales = new Map(E.ventas.map((v) => [v.id, v]));
    for (const v of ve.data) locales.set(v.id, { ...v, total: Number(v.total) });
    E.ventas = [...locales.values()].filter((v) => !v.prueba && (v.fecha >= desde || v.pendiente)).sort((a, b) => b.fecha.localeCompare(a.fecha));
    for (const v of E.ventas) v.pendiente = false;
    // Que el nº de ticket no se repita aunque se reinstale la caja.
    for (const v of ve.data) {
      const m = /(\d{4})-(\d+)$/.exec(v.numero || '');
      if (m) E.contador[m[1]] = Math.max(E.contador[m[1]] || 0, Number(m[2]));
    }
    await Promise.all([guardar('prendas', E.prendas), guardar('stockServ', E.stockServ), guardar('ventas', E.ventas), guardar('contador', E.contador)]);
    await sincronizarReservas();
    guardarFotosSinInternet();
    E.ultimaSync = new Date(); await guardar('ultimaSync', E.ultimaSync);
    E.errorSync = '';
  } catch (e) {
    console.error(e); E.errorSync = e.message || String(e);
  } finally {
    sincronizando = false; pintarTodo();
  }
}
function pintarEstado() {
  const b = $('#estado-sync'), n = E.cola.length;
  b.className = 'estado';
  if (!navigator.onLine) { b.textContent = n ? `Sin internet · ${n} por subir` : 'Sin internet'; if (n) b.classList.add('pend'); }
  else if (!sesionActiva) { b.textContent = E.ejemplo ? 'Modo prueba · entrar' : 'Sin cuenta · entrar'; b.classList.add('pend'); }
  else if (sincronizando) b.textContent = 'Sincronizando…';
  else if (E.errorSync) { b.textContent = '⚠ Error al subir'; b.classList.add('pend'); b.title = E.errorSync; }
  else if (n) { b.textContent = `${n} por subir`; b.classList.add('pend'); }
  else { b.textContent = '✓ Al día'; b.classList.add('ok'); b.title = E.ultimaSync ? 'Última vez: ' + fechaLarga(E.ultimaSync) : ''; }
}
$('#estado-sync').onclick = () => { if (!sesionActiva) return irA('ajustes'); sincronizar(); };
addEventListener('online', sincronizar);
addEventListener('offline', pintarEstado);
setInterval(sincronizar, 5 * 60 * 1000);

// ---------- Navegación ----------
function irA(vista) {
  $$('.barra nav button').forEach((b) => b.classList.toggle('si', b.dataset.vista === vista));
  $$('.vista').forEach((v) => v.classList.toggle('oculto', v.id !== vista));
  pintarTodo();
  if (vista === 'vender') $('#buscar').focus();
}
$$('.barra nav button').forEach((b) => (b.onclick = () => irA(b.dataset.vista)));
const vistaActual = () => $('.barra nav button.si').dataset.vista;
function pintarTodo() {
  pintarEstado();
  ({ vender: pintarVender, inventario: pintarInventario, ventas: pintarVentas, reservas: pintarReservas, catalogo: pintarCatalogo, ajustes: pintarAjustes })[vistaActual()]();
}

// ---------- VENDER ----------
let categoria = '';
const coincide = (p, q) => !q || [p.nombre, p.referencia, p.categoria].some((x) => (x || '').toLowerCase().includes(q));
function pintarVender() {
  const cats = [...new Set(E.prendas.map((p) => p.categoria).filter(Boolean))];
  $('#cats').innerHTML = ['', ...cats].map((c) => `<button data-c="${esc(c)}" class="${c === categoria ? 'si' : ''}">${esc(c || 'Todo')}</button>`).join('');
  $$('#cats button').forEach((b) => (b.onclick = () => { categoria = b.dataset.c; pintarVender(); }));
  const q = $('#buscar').value.trim().toLowerCase();
  const lista = E.prendas.filter((p) => coincide(p, q) && (!categoria || p.categoria === categoria));
  $('#rejilla').innerHTML = lista.map((p) => {
    const foto = urlFoto(p.fotos?.[0] || p.colores?.[0]?.fotos?.[0]);
    const st = tieneStock(p.id) ? stockTotal(p.id) : null;
    const rebaja = p.precio_rebaja != null && p.precio_rebaja !== '';
    return `<button class="prod" data-id="${p.id}">
      <div class="foto" style="${foto ? `background-image:url('${esc(foto)}')` : ''}">${foto ? '' : 'JL'}</div>
      <div class="info"><div class="n">${esc(p.nombre)}</div>
      <div class="p">${rebaja ? `<s>${euros(p.precio)}</s>` : ''}${euros(precioDe(p))}</div>
      <div class="s ${st !== null && st <= 0 ? 'cero' : ''}">${esc(p.referencia || '')}${st !== null ? ` · ${st} en stock` : ''}</div></div>
    </button>`;
  }).join('') || '<p class="nota">No hay prendas. Entra con la cuenta de la tienda en ⚙️ Ajustes para cargarlas.</p>';
  $$('#rejilla .prod').forEach((b) => (b.onclick = () => elegirPrenda(E.prendas.find((p) => p.id === b.dataset.id))));
  pintarCarrito();
}
$('#buscar').oninput = pintarVender;
// Lector de códigos: al pulsar Enter, si la referencia coincide exacta, se añade.
$('#buscar').onkeydown = (e) => {
  if (e.key !== 'Enter') return;
  const q = e.target.value.trim().toLowerCase();
  const p = E.prendas.find((x) => (x.referencia || '').toLowerCase() === q)
    || (E.prendas.filter((x) => coincide(x, q)).length === 1 && E.prendas.find((x) => coincide(x, q)));
  if (p) { elegirPrenda(p); e.target.value = ''; pintarVender(); }
};

function elegirPrenda(p) {
  const vars = variantesDe(p);
  if (vars.length <= 1) return anadir(p, vars[0] || '');
  const st = stockDe(p.id), hay = tieneStock(p.id);
  $('#var-titulo').textContent = p.nombre;
  $('#var-opciones').innerHTML = vars.map((v) => `<button value="${esc(v)}" class="${hay && !(st[v] > 0) ? 'cero' : ''}">${esc(v)}${hay ? `<small>${st[v] || 0} uds.</small>` : ''}</button>`).join('');
  const d = $('#dlg-variante');
  d.onclose = () => { if (d.returnValue) anadir(p, d.returnValue); };
  d.returnValue = ''; d.showModal();
}
function anadir(p, variante) {
  const l = E.carrito.find((x) => x.prenda_id === p.id && x.variante === variante && !x.descuento);
  if (l) l.cantidad++;
  else E.carrito.push({ prenda_id: p.id, familia: p.categoria || 'Otros', nombre: p.nombre, referencia: p.referencia || '', variante, cantidad: 1, precio: precioDe(p), descuento: 0 });
  if (tieneStock(p.id) && (stockDe(p.id)[variante] || 0) <= 0) aviso('Ojo: según el inventario no queda stock de esta talla');
  guardar('carrito', E.carrito); pintarCarrito();
}
const importeLinea = (l) => r2(l.precio * l.cantidad * (1 - (l.descuento || 0) / 100));
function totales(lineas, descTotal) {
  const bruto = r2(lineas.reduce((a, l) => a + importeLinea(l), 0));
  const descuento = r2(bruto * (descTotal || 0) / 100);
  return { bruto, descuento, total: r2(bruto - descuento) };
}
function pintarCarrito() {
  $('#lineas').innerHTML = E.carrito.map((l, i) => `<div class="linea">
    <div class="n" data-i="${i}">${esc(l.nombre)}<small>${esc([l.variante, l.referencia, euros(l.precio)].filter(Boolean).join(' · '))}</small>
      ${l.descuento ? `<span class="dto">Antes <s>${euros(l.precio * l.cantidad)}</s> · −${String(l.descuento).replace('.', ',')} % · Ahora ${euros(importeLinea(l))}</span>` : ''}</div>
    <div class="imp">${l.descuento ? `<s class="antes">${euros(l.precio * l.cantidad)}</s>` : ''}${euros(importeLinea(l))}</div>
    <div class="cant"><button data-i="${i}" data-d="-1">−</button><b>${l.cantidad}</b><button data-i="${i}" data-d="1">＋</button></div>
  </div>`).join('');
  $$('#lineas .cant button').forEach((b) => (b.onclick = () => {
    const l = E.carrito[b.dataset.i]; l.cantidad += Number(b.dataset.d);
    if (l.cantidad <= 0) E.carrito.splice(b.dataset.i, 1);
    guardar('carrito', E.carrito); pintarCarrito();
  }));
  $$('#lineas .n').forEach((n) => (n.onclick = () => editarLinea(Number(n.dataset.i))));
  $('#total').textContent = euros(totales(E.carrito, Number($('#desc-total').value)).total);
}
$('#desc-total').oninput = pintarCarrito;
$('#vaciar').onclick = () => {
  if (!E.carrito.length) return;
  const antes = E.carrito, dto = $('#desc-total').value;
  E.carrito = []; $('#desc-total').value = 0; guardar('carrito', []); pintarCarrito();
  aviso('Ticket vaciado', () => { E.carrito = antes; $('#desc-total').value = dto; guardar('carrito', antes); pintarCarrito(); });
};
// Calculadora: coste (+ IVA y recargo de equivalencia) × multiplicador = precio de venta.
const numero = (s) => Number(String(s).replace(',', '.'));
const multiplicadores = () => String(E.ticket.multiplicadores || '').split(/[\s;]+/).map(numero).filter((x) => x > 0);
let multElegido = null, familiaActual = null;
function costeTotal() {
  const f = $('#form-libre'), c = numero(f.coste.value) || 0;
  return f.conImpuestos.checked ? r2(c * (1 + (IVA + RECARGO_EQUIVALENCIA) / 100)) : r2(c);
}
function pintarCalc() {
  const f = $('#form-libre'), ct = costeTotal(), precio = numero(f.precio.value) || 0;
  $('#mults').innerHTML = multiplicadores().map((m) => `<button type="button" data-m="${m}" class="${m === multElegido ? 'si' : ''}">×${String(m).replace('.', ',')}${ct ? `<small> ${euros(ct * m)}</small>` : ''}</button>`).join('')
    + `<label class="mult-libre">× <input id="mult-libre" type="text" inputmode="decimal" placeholder="otro" value="${multElegido && !multiplicadores().includes(multElegido) ? String(multElegido).replace('.', ',') : ''}"></label>`;
  $$('#mults button').forEach((b) => (b.onclick = () => aplicarMult(Number(b.dataset.m))));
  const libre = $('#mult-libre');
  libre.oninput = () => { const m = numero(libre.value); if (m > 0) { multElegido = m; f.precio.value = fmt(costeTotal() * m); infoCalc(); } };
  infoCalc();
}
function infoCalc() {
  const f = $('#form-libre'), ct = costeTotal(), precio = numero(f.precio.value) || 0;
  $('#calc-info').innerHTML = !ct ? 'Escribe lo que te costó para calcular el precio, o pon el precio directamente.'
    : `Coste${f.conImpuestos.checked ? ` con IVA ${IVA}% + RE ${String(RECARGO_EQUIVALENCIA).replace('.', ',')}%` : ''}: <b>${euros(ct)}</b>`
      + (precio ? ` · Ganas <b>${euros(precio - ct)}</b> (×${(precio / ct).toFixed(2).replace('.', ',')})` : '');
}
function aplicarMult(m) { multElegido = m; $('#form-libre').precio.value = fmt(costeTotal() * m); pintarCalc(); }
$('#form-libre').coste.oninput = $('#form-libre').conImpuestos.onchange = () => {
  if (multElegido && costeTotal()) $('#form-libre').precio.value = fmt(costeTotal() * multElegido);
  pintarCalc();
};
$('#form-libre').precio.oninput = () => { infoCalc(); pintarDescuentos($('#form-libre')); };

// ---------- Teclado numérico en pantalla (para usar con el ratón) y descuentos rápidos ----------
const fmt = (n) => String(r2(n)).replace('.', ',');
for (const form of [$('#form-libre'), $('#form-linea'), $('#form-reserva')]) {
  form.objetivo = form.precio;
  form.addEventListener('focusin', (e) => { if (e.target.matches('input[inputmode]')) form.objetivo = e.target; });
  $$('.teclado button[type=button]', form).forEach((b) => {
    b.onmousedown = (e) => e.preventDefault(); // que el cursor no salga del recuadro
    b.onclick = () => {
      const inp = form.objetivo, t = b.dataset.t;
      if (t === 'borrar') inp.value = inp.value.slice(0, -1);
      else if (t === 'limpiar') inp.value = '';
      else if (b.textContent === ',') { if (inp.inputMode === 'decimal' && !/[.,]/.test(inp.value)) inp.value = (inp.value || '0') + ','; }
      else inp.value += b.textContent;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    };
  });
  form.addEventListener('input', () => pintarDescuentos(form));
}
const listaDescuentos = () => String(E.ticket.descuentos || '').split(/[\s;]+/).map(numero).filter((x) => x > 0 && x <= 100);
function pintarDescuentos(form) {
  if (!$('.descs', form)) return;
  const cont = $('.descs', form), dto = form.dto || 0, lista = listaDescuentos();
  cont.innerHTML = `<button type="button" data-d="0" class="${!dto ? 'si' : ''}">Sin dto.</button>`
    + lista.map((d) => `<button type="button" data-d="${d}" class="${d === dto ? 'si' : ''}">−${fmt(d)} %</button>`).join('')
    + `<label class="mult-libre">− <input class="dto-libre" inputmode="decimal" placeholder="otro" value="${dto && !lista.includes(dto) ? fmt(dto) : ''}"> %</label>`;
  $$('button', cont).forEach((b) => { b.onmousedown = (e) => e.preventDefault(); b.onclick = () => { form.dto = Number(b.dataset.d); pintarDescuentos(form); }; });
  const libre = $('.dto-libre', cont);
  libre.oninput = (e) => { e.stopPropagation(); form.dto = Math.min(100, Math.max(0, numero(libre.value) || 0)); finalDe(form); $$('button', cont).forEach((b) => b.classList.toggle('si', Number(b.dataset.d) === form.dto)); };
  finalDe(form);
}
function finalDe(form) {
  const precio = numero(form.precio.value) || 0, cant = Math.max(1, numero(form.cantidad.value) || 1), dto = form.dto || 0;
  const total = r2(precio * cant * (1 - dto / 100));
  $('.final', form).innerHTML = !precio ? '' : dto
    ? `Precio final: <b>${euros(total)}</b> <s>${euros(precio * cant)}</s> · ahorra ${euros(precio * cant - total)}`
    : `Total: <b>${euros(total)}</b>`;
}

function pedirPrecio(nombre = 'Artículo', icono = '') {
  const d = $('#dlg-libre'), f = $('#form-libre');
  f.reset(); f.nombre.value = nombre; multElegido = null; familiaActual = icono ? nombre : null; f.dto = 0; f.objetivo = f.precio; pintarCalc(); pintarDescuentos(f);
  $('#libre-titulo').textContent = icono ? `${icono} ${nombre}` : 'Artículo libre';
  d.returnValue = ''; d.showModal(); f.precio.focus();
}
$('#libre').onclick = () => pedirPrecio();

// ---------- Botones rápidos (chaquetas, jerseys…): sin precio fijo ----------
// Cada botón: { icono, nombre }. Un grupo (p. ej. Bisutería) lleva esGrupo: true y sus botones llevan grupo: 'Bisutería'.
const RAPIDOS_INICIALES = [
  { icono: '👗', nombre: 'Vestidos' }, { icono: '👚', nombre: 'Blusas' }, { icono: '👘', nombre: 'Conjuntos' },
  { icono: '🧥', nombre: 'Chaquetas' }, { icono: '🧶', nombre: 'Jerseys' }, { icono: '👖', nombre: 'Pantalones' },
  { icono: '💍', nombre: 'Bisutería', esGrupo: true },
  { icono: '💎', nombre: 'Pendientes', grupo: 'Bisutería' }, { icono: '📿', nombre: 'Collares', grupo: 'Bisutería' },
  { icono: '🪢', nombre: 'Cinturones', grupo: 'Bisutería' }, { icono: '✨', nombre: 'Bisutería varia', grupo: 'Bisutería' },
  { icono: '🎀', nombre: 'Corsets' }, { icono: '🏃‍♀️', nombre: 'Ropa de deporte' }, { icono: '🏷️', nombre: 'Rebajas' },
];
const grupos = () => E.rapidos.filter((r) => r.esGrupo).map((r) => r.nombre);
const esPrincipal = (r) => !r.grupo || !grupos().includes(r.grupo);
function pintarRapidos() {
  $('#rapidos-venta').innerHTML = E.rapidos.map((r, i) => esPrincipal(r)
    ? `<button data-i="${i}" class="${r.esGrupo ? 'grupo' : ''}"><span>${esc(r.icono)}</span>${esc(r.nombre)}${r.esGrupo ? ' ›' : ''}</button>` : '').join('');
  $$('#rapidos-venta button').forEach((b) => (b.onclick = () => {
    const r = E.rapidos[b.dataset.i];
    if (!r.esGrupo) return pedirPrecio(r.nombre, r.icono);
    // Grupo: elegir qué es (pendiente, collar…)
    const hijos = E.rapidos.filter((x) => x.grupo === r.nombre && !x.esGrupo);
    $('#var-titulo').textContent = `${r.icono} ${r.nombre}`;
    $('#var-opciones').innerHTML = hijos.map((h) => `<button value="${esc(h.nombre)}" class="opcion-grande"><span>${esc(h.icono)}</span>${esc(h.nombre)}</button>`).join('')
      || '<p class="nota">Este grupo está vacío. Añade botones dentro desde ⚙️ Ajustes.</p>';
    const d = $('#dlg-variante');
    d.onclose = () => { const h = hijos.find((x) => x.nombre === d.returnValue); if (h) pedirPrecio(h.nombre, h.icono); };
    d.returnValue = ''; d.showModal();
  }));
}
function pintarListaRapidos() {
  const gs = grupos();
  $('#lista-rapidos').innerHTML = E.rapidos.map((r, i) => `<div class="rapido-ed ${r.esGrupo ? 'es-grupo' : esPrincipal(r) ? '' : 'dentro'}" data-i="${i}">
    <input class="ico" value="${esc(r.icono)}" data-k="icono" maxlength="4"><input value="${esc(r.nombre)}" data-k="nombre">
    ${r.esGrupo ? '<span class="donde">Grupo</span>' : `<select data-k="grupo" class="donde"><option value="">Principal</option>${gs.map((g) => `<option ${r.grupo === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>`}
    <button data-m="-1" title="Subir">▲</button><button data-m="1" title="Bajar">▼</button><button data-m="x" title="Quitar" class="rojo">✕</button></div>`).join('');
  $$('#lista-rapidos input, #lista-rapidos select').forEach((inp) => (inp.oninput = () => {
    const r = E.rapidos[inp.parentElement.dataset.i], k = inp.dataset.k;
    if (k === 'nombre' && r.esGrupo) for (const x of E.rapidos) if (x.grupo === r.nombre) x.grupo = inp.value; // renombrar grupo
    r[k] = inp.value;
    guardarRapidos(k === 'grupo');
  }));
  $$('#lista-rapidos button').forEach((b) => (b.onclick = () => {
    const i = Number(b.parentElement.dataset.i), m = b.dataset.m;
    if (m === 'x') {
      const [quitado] = E.rapidos.splice(i, 1);
      const sueltos = quitado.esGrupo ? E.rapidos.filter((x) => x.grupo === quitado.nombre) : [];
      aviso(sueltos.length ? `Quitado el grupo «${quitado.nombre}»: sus botones pasan a la principal` : `Quitado «${quitado.nombre}»`, () => { E.rapidos.splice(i, 0, quitado); guardarRapidos(true); });
    } else { const j = i + Number(m); if (j < 0 || j >= E.rapidos.length) return; [E.rapidos[i], E.rapidos[j]] = [E.rapidos[j], E.rapidos[i]]; }
    guardarRapidos(true);
  }));
}
function guardarRapidos(repintar) { guardar('rapidos', E.rapidos); pintarRapidos(); if (repintar) pintarListaRapidos(); }
$('#nuevo-rapido').onclick = () => { E.rapidos.push({ icono: '🛍️', nombre: 'Nuevo' }); guardarRapidos(true); $('#lista-rapidos .rapido-ed:last-child input:not(.ico)').select(); };
$('#nuevo-grupo').onclick = () => { E.rapidos.push({ icono: '📁', nombre: 'Nuevo grupo', esGrupo: true }); guardarRapidos(true); $('#lista-rapidos .rapido-ed:last-child input:not(.ico)').select(); };
$('#dlg-libre').onclose = () => {
  if ($('#dlg-libre').returnValue !== 'ok') return;
  const f = $('#form-libre');
  if (!(numero(f.precio.value) > 0)) return aviso('Falta el precio');
  E.carrito.push({ prenda_id: null, nombre: f.nombre.value.trim() || 'Artículo', referencia: '', variante: '', cantidad: Math.max(1, Math.round(numero(f.cantidad.value)) || 1), precio: r2(numero(f.precio.value)), descuento: f.dto || 0, familia: familiaActual || 'Otros', ...(costeTotal() ? { coste: costeTotal() } : {}) });
  guardar('carrito', E.carrito); pintarCarrito();
};
function editarLinea(i) {
  const l = E.carrito[i], f = $('#form-linea'), d = $('#dlg-linea');
  $('#linea-titulo').textContent = l.nombre + (l.variante ? ' · ' + l.variante : '');
  f.precio.value = fmt(l.precio); f.cantidad.value = l.cantidad; f.dto = l.descuento || 0; f.objetivo = f.precio; pintarDescuentos(f);
  d.onclose = () => {
    if (d.returnValue === 'quitar') E.carrito.splice(i, 1);
    if (d.returnValue === 'ok') { l.precio = r2(numero(f.precio.value)); l.cantidad = Math.max(1, Math.round(numero(f.cantidad.value)) || 1); l.descuento = f.dto || 0; }
    guardar('carrito', E.carrito); pintarCarrito();
  };
  d.returnValue = ''; d.showModal();
}

// Cobrar
let metodo = 'efectivo';
$('#cobrar').onclick = () => {
  if (!E.carrito.length) return aviso('El ticket está vacío');
  const { total } = totales(E.carrito, Number($('#desc-total').value));
  $('#cobrar-total').textContent = euros(total);
  elegirMetodo('efectivo');
  $('#entregado').value = '';
  const billetes = [...new Set([total, Math.ceil(total / 5) * 5, Math.ceil(total / 10) * 10, Math.ceil(total / 20) * 20, Math.ceil(total / 50) * 50, 100, 200])].filter((x) => x >= total).slice(0, 6);
  $('#rapidos').innerHTML = billetes.map((b) => `<button type="button" data-v="${b}">${b === total ? 'Justo' : euros(b)}</button>`).join('');
  $$('#rapidos button').forEach((b) => (b.onclick = () => { $('#entregado').value = b.dataset.v; calcularCambio(); }));
  calcularCambio();
  $('#imprimir-ok').checked = E.ticket.copias > 0;
  const d = $('#dlg-cobrar'); d.returnValue = ''; d.showModal(); $('#entregado').focus();
};
function elegirMetodo(m) {
  metodo = m;
  $$('.metodos button').forEach((b) => b.classList.toggle('si', b.dataset.metodo === m));
  $('#efectivo').classList.toggle('oculto', m !== 'efectivo');
}
$$('.metodos button').forEach((b) => (b.onclick = () => elegirMetodo(b.dataset.metodo)));
function calcularCambio() {
  const { total } = totales(E.carrito, Number($('#desc-total').value));
  const ent = Number($('#entregado').value);
  $('#cambio').textContent = euros(ent > total ? ent - total : 0);
}
$('#entregado').oninput = calcularCambio;
$('#dlg-cobrar').onclose = async () => {
  if ($('#dlg-cobrar').returnValue !== 'ok') return;
  const descTotal = Number($('#desc-total').value) || 0;
  const { total, descuento } = totales(E.carrito, descTotal);
  const ent = metodo === 'efectivo' && $('#entregado').value !== '' ? r2($('#entregado').value) : null;
  if (ent !== null && ent < total) { aviso('Lo entregado es menos que el total'); return $('#dlg-cobrar').showModal(); }
  const anio = String(new Date().getFullYear());
  E.contador[anio] = (E.contador[anio] || 0) + 1;
  const venta = {
    id: uuid(), numero: `${E.ticket.prefijo || 'T'}-${anio}-${String(E.contador[anio]).padStart(6, '0')}`,
    fecha: new Date().toISOString(), lineas: E.carrito.map((l) => ({ ...l, importe: importeLinea(l) })),
    total, descuento, descuento_pct: descTotal, metodo_pago: metodo, entregado: ent, cambio: ent !== null ? r2(ent - total) : null,
    anulada: false, dispositivo: E.dispositivo,
  };
  const { descuento_pct, ...fila } = venta;
  const cambios = [{ tabla: 'ventas', op: 'upsert', fila }];
  for (const l of venta.lineas) if (l.prenda_id && tieneStockOConocida(l.prenda_id)) cambios.push(movimiento(l.prenda_id, l.variante, -l.cantidad, 'venta', venta.id));
  if (E.ejemplo) { venta.prueba = true; venta.numero = 'PRUEBA'; E.contador[anio]--; cambios.length = 0; }
  E.ventas.unshift({ ...venta, pendiente: !E.ejemplo });
  await guardar('ventas', E.ventas); await guardar('contador', E.contador);
  E.cola.push(...cambios);
  const extra = [...new Set(venta.lineas.map((l) => l.prenda_id).filter(Boolean))].flatMap(revisarAgotado);
  E.carrito = []; $('#desc-total').value = 0; await guardar('carrito', []);
  await encolar(extra);
  pintarVender();
  if ($('#imprimir-ok').checked) imprimir(Array(Math.max(1, E.ticket.copias)).fill(htmlTicket(venta)));
  aviso(`Venta ${venta.numero} guardada${venta.cambio ? ' · Cambio ' + euros(venta.cambio) : ''}`);
};
// Las prendas del catálogo siempre descuentan stock (si aún no tenían, queda en negativo y se ve).
const tieneStockOConocida = (id) => !E.ejemplo && E.prendas.some((p) => p.id === id);
const soloConCuenta = () => { if (!E.ejemplo) return false; aviso('Primero entra con la cuenta de la tienda (⚙️ Ajustes) para cargar tus prendas'); return true; };

// ---------- TICKET ----------
function aplicarPapel(t = E.ticket) {
  // Ancho que de verdad imprime la térmica (se ajusta en ⚙️ Ajustes).
  document.documentElement.style.setProperty('--papel', `${t.anchoImpresion || (t.papel == 58 ? 44 : 70)}mm`);
  document.documentElement.style.setProperty('--margen', `${t.margenIzq || 0}mm`);
  document.documentElement.style.setProperty('--letra', `${t.letra}px`);
}
function cabeceraTicket(t) {
  return `${t.logo ? `<img src="${t.logo}" style="width:${t.logoAncho}%">` : ''}
    ${t.titulo ? `<div class="tit">${esc(t.titulo)}</div>` : ''}
    ${t.cabecera ? `<div class="pre">${esc(t.cabecera)}</div>` : ''}`;
}
function htmlTicket(v, t = E.ticket) {
  const filas = v.lineas.map((l) => `<tr><td>${l.cantidad} x ${esc(l.nombre)}${l.variante ? ` <span class="sub">(${esc(l.variante)})</span>` : ''}
      ${t.verReferencia && l.referencia ? `<div class="sub">Ref. ${esc(l.referencia)}</div>` : ''}
      ${l.cantidad > 1 ? `<div class="sub">  ${euros(l.precio)} c/u</div>` : ''}
      ${l.descuento ? `<div class="sub">Antes ${euros(l.precio * l.cantidad)}</div><div class="sub">Descuento −${String(l.descuento).replace('.', ',')} % (−${euros(l.precio * l.cantidad - (l.importe ?? importeLinea(l)))})</div><div class="sub">Ahora ${euros(l.importe ?? importeLinea(l))}</div>` : ''}</td>
    <td class="d">${euros(l.importe ?? importeLinea(l))}</td></tr>`).join('');
  const base = r2(v.total / (1 + IVA / 100)), iva = r2(v.total - base);
  const metodo = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', bizum: 'Bizum' }[v.metodo_pago] || v.metodo_pago;
  return `<div class="ticket${E.ticket.negrita ? ' negrita' : ''}">${cabeceraTicket(t)}<hr>
    <div>Ticket nº ${esc(v.numero)}</div><div>Fecha: ${fechaLarga(v.fecha)}</div>
    ${v.anulada ? '<div class="c grande">*** ANULADA ***</div>' : ''}${v.prueba ? '<div class="c grande">*** PRUEBA ***</div>' : ''}<hr>
    <table>${filas}</table><hr>
    <table>
      ${v.descuento ? `<tr><td>Subtotal</td><td class="d">${euros(v.total + Number(v.descuento))}</td></tr><tr><td>Descuento</td><td class="d">−${euros(v.descuento)}</td></tr>` : ''}
      <tr class="grande"><td>TOTAL</td><td class="d">${euros(v.total)}</td></tr>
      ${t.desgloseIva ? `<tr class="sub"><td>Base imponible</td><td class="d">${euros(base)}</td></tr><tr class="sub"><td>IVA ${IVA}%</td><td class="d">${euros(iva)}</td></tr>` : '<tr class="sub"><td>IVA incluido</td><td></td></tr>'}
      <tr><td>Pago: ${esc(metodo)}</td><td class="d">${v.entregado != null ? euros(v.entregado) : ''}</td></tr>
      ${v.cambio ? `<tr><td>Cambio</td><td class="d">${euros(v.cambio)}</td></tr>` : ''}
    </table><hr>
    ${bloqueReserva(v)}
    ${t.pie ? `<div class="pre">${esc(t.pie)}</div>` : ''}</div>`;
}
// En tickets de reservas: precio de la prenda, lo pagado y lo que falta por pagar.
function bloqueReserva(v) {
  return v.lineas.filter((l) => l.reserva_id).map((l) => {
    const r = E.reservas.find((x) => x.id === l.reserva_id);
    const precio = l.resPrecio ?? r?.precio, importe = l.importe ?? importeLinea(l);
    if (precio == null) return '';
    const ps = l.resPrendas || (r ? prendasDe(r) : []);
    const pagado = l.resPagado ?? (/^Señal/.test(l.nombre) ? importe : precio), falta = r2(Math.max(0, precio - pagado));
    return `<table>
      ${conDetalle(ps) ? `<tr><td colspan="2"><b>RESERVA</b></td></tr>${ps.map((p) => `<tr><td>${esc(p.producto)}${p.descuento ? `<div class="sub">Antes ${euros(p.precio)} −${fmt(p.descuento)} %</div>` : ''}</td><td class="d">${euros(finalP(p))}</td></tr>`).join('')}
      <tr><td><b>Total</b></td><td class="d"><b>${euros(precio)}</b></td></tr>`
    : `<tr><td colspan="2"><b>RESERVA${r?.producto ? ': ' + esc(r.producto) : ''}</b></td></tr>
      <tr><td>Precio</td><td class="d">${euros(precio)}</td></tr>`}
      ${pagado - importe > 0.004 ? `<tr><td>Pagado antes</td><td class="d">${euros(pagado - importe)}</td></tr>` : ''}
      <tr><td>Paga hoy</td><td class="d">${euros(importe)}</td></tr>
      ${falta > 0 ? `<tr><td colspan="2"><b>PENDIENTE DE PAGO</b></td></tr><tr class="grande"><td></td><td class="d">${euros(falta)}</td></tr>` : '<tr><td colspan="2"><b>Pagada del todo</b></td></tr>'}
    </table><hr>`;
  }).join('');
}
function imprimir(paginas) {
  aplicarPapel();
  $('#impresion').innerHTML = paginas.map((p, i) => `<div class="${i < paginas.length - 1 ? 'salto' : ''}">${p}</div>`).join('');
  const imgs = $$('#impresion img');
  Promise.all(imgs.map((i) => i.complete ? 0 : new Promise((ok) => { i.onload = i.onerror = ok; }))).then(() => setTimeout(() => window.print(), 50));
}

// ---------- INVENTARIO ----------
function pintarInventario() {
  const q = $('#buscar-inv').value.trim().toLowerCase(), solo = $('#solo-stock').checked;
  const lista = E.prendas.filter((p) => coincide(p, q) && (!solo || stockTotal(p.id) > 0));
  let uds = 0, valor = 0;
  for (const p of E.prendas) { const n = Math.max(0, stockTotal(p.id)); uds += n; valor += n * precioDe(p); }
  $('#resumen-inv').textContent = `${E.prendas.length} prendas · ${uds} unidades en tienda · valor de venta ${euros(valor)}`;
  $('#lista-inv').innerHTML = lista.map((p) => {
    const st = stockDe(p.id), total = stockTotal(p.id), foto = urlFoto(p.fotos?.[0] || p.colores?.[0]?.fotos?.[0]);
    const detalle = Object.entries(st).filter(([, n]) => n).map(([v, n]) => `${v || 'Única'}: ${n}`).join(' · ');
    return `<button class="fila-inv" data-id="${p.id}">
      <div class="foto" style="${foto ? `background-image:url('${esc(foto)}')` : ''}"></div>
      <div><b>${esc(p.nombre)}</b><div class="vars">${esc(p.referencia || '')} ${p.visible === false ? '· oculta en la web' : ''} ${p.estado === 'vendido' ? '· Agotado en la web' : ''}</div>
        <div class="vars">${esc(detalle || 'Sin stock apuntado')}</div></div>
      <div>${euros(precioDe(p))}</div>
      <div class="num ${total <= 0 ? 'cero' : ''}">${total}</div></button>`;
  }).join('') || '<p class="nota">Nada por aquí.</p>';
  $$('#lista-inv .fila-inv').forEach((b) => (b.onclick = () => editarStock(E.prendas.find((p) => p.id === b.dataset.id))));
}
$('#buscar-inv').oninput = pintarInventario;
$('#solo-stock').onchange = pintarInventario;

function editarStock(p) {
  if (soloConCuenta()) return;
  const st = stockDe(p.id), vars = variantesDe(p);
  $('#stock-titulo').textContent = p.nombre;
  $('#stock-variantes').innerHTML = vars.map((v) => `<div class="variante" data-v="${esc(v)}">
    <span>${esc(v || 'Talla única')}</span><button type="button" data-d="-1">−</button>
    <input type="number" value="${st[v] || 0}" data-antes="${st[v] || 0}"><button type="button" data-d="1">＋</button></div>`).join('');
  $$('#stock-variantes .variante button').forEach((b) => (b.onclick = () => {
    const i = $('input', b.parentElement); i.value = Number(i.value || 0) + Number(b.dataset.d);
  }));
  const d = $('#dlg-stock');
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    const cambios = [];
    for (const fila of $$('#stock-variantes .variante')) {
      const i = $('input', fila), dif = Number(i.value || 0) - Number(i.dataset.antes);
      if (dif) cambios.push(movimiento(p.id, fila.dataset.v, dif, dif > 0 ? 'entrada' : 'ajuste'));
    }
    if (!cambios.length) return;
    E.cola.push(...cambios);
    await encolar(revisarAgotado(p.id));
    pintarInventario(); aviso('Stock guardado');
  };
  d.returnValue = ''; d.showModal();
}

$('#nueva-prenda').onclick = () => {
  if (soloConCuenta()) return;
  $('#form-prenda').reset();
  $('#lista-cats').innerHTML = [...new Set(E.prendas.map((p) => p.categoria).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
  const d = $('#dlg-prenda'); d.returnValue = ''; d.showModal();
};
$('#dlg-prenda').onclose = async () => {
  if ($('#dlg-prenda').returnValue !== 'ok') return;
  const f = $('#form-prenda'), lista = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  const p = {
    id: uuid(), nombre: f.nombre.value.trim(), referencia: f.referencia.value.trim() || null, precio: r2(f.precio.value),
    categoria: f.categoria.value.trim() || null, tallas: lista(f.tallas.value),
    colores: lista(f.colores.value).map((nombre) => ({ nombre, fotos: [] })), visible: false, estado: 'disponible',
  };
  E.prendas.unshift(p);
  await encolar([{ tabla: 'prendas', op: 'upsert', fila: p }]);
  pintarInventario(); editarStock(p);
};

// ---------- VENTAS ----------
$('#dia').value = hoy();
$('#dia').onchange = pintarVentas;
const moverDia = (n) => { const d = new Date($('#dia').value + 'T12:00'); d.setDate(d.getDate() + n); $('#dia').value = hoy(d); pintarVentas(); };
$('#dia-ant').onclick = () => moverDia(-1);
$('#dia-sig').onclick = () => moverDia(1);
const ventasDelDia = () => E.ventas.filter((v) => hoy(new Date(v.fecha)) === $('#dia').value);
function resumen(ventas) {
  const r = { total: 0, efectivo: 0, tarjeta: 0, bizum: 0, tickets: 0, prendas: 0 };
  for (const v of ventas) if (!v.anulada) {
    r.total += v.total; r[v.metodo_pago] = (r[v.metodo_pago] || 0) + v.total; r.tickets++;
    r.prendas += v.lineas.reduce((a, l) => a + l.cantidad, 0);
  }
  return r;
}
// ----- Gráficos: por día (semana o mes) y por familias -----
let periodo = 'semana';
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const fechaDe = (s) => new Date(s + 'T12:00');
function diasDelPeriodo() {
  const d = fechaDe($('#dia').value), dias = [];
  if (periodo === 'semana') {
    const lunes = new Date(d); lunes.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    for (let i = 0; i < 7; i++) { const x = new Date(lunes); x.setDate(lunes.getDate() + i); dias.push(x); }
  } else {
    const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    for (let i = 1; i <= n; i++) dias.push(new Date(d.getFullYear(), d.getMonth(), i, 12));
  }
  return dias;
}
function familiaDe(l) {
  if (l.familia) return l.familia;
  const p = l.prenda_id && E.prendas.find((x) => x.id === l.prenda_id);
  if (p?.categoria) return p.categoria;
  return E.rapidos.find((r) => r.nombre === l.nombre)?.nombre || 'Otros';
}
// En modo prueba (sin entrar con la cuenta) las ventas de prueba también cuentan en gráficos y cierre.
const cuenta = (v) => !v.prueba || E.ejemplo;
function pintarGraficos() {
  const dias = diasDelPeriodo(), claves = dias.map((d) => hoy(d));
  const porDia = Object.fromEntries(claves.map((k) => [k, 0])), fam = {};
  for (const v of E.ventas) {
    if (v.anulada || !cuenta(v)) continue;
    const k = hoy(new Date(v.fecha)); if (!(k in porDia)) continue;
    porDia[k] += v.total;
    const bruto = v.lineas.reduce((a, l) => a + (l.importe ?? importeLinea(l)), 0) || 1;
    for (const l of v.lineas) { const f = familiaDe(l); fam[f] = (fam[f] || 0) + (l.importe ?? importeLinea(l)) * v.total / bruto; }
  }
  const total = Object.values(porDia).reduce((a, b) => a + b, 0);
  const d0 = dias[0], d1 = dias[dias.length - 1];
  $('#per-titulo').textContent = periodo === 'semana'
    ? `${d0.getDate()} ${d0.toLocaleDateString('es-ES', { month: 'short' })} – ${d1.getDate()} ${d1.toLocaleDateString('es-ES', { month: 'short' })}`
    : d0.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
  $('#per-total').textContent = '· ' + euros(total);
  const max = Math.max(...Object.values(porDia), 1), sel = $('#dia').value;
  const iMax = total ? claves.reduce((a, k, i) => (porDia[k] > porDia[claves[a]] ? i : a), 0) : -1;
  $('#graf-dias').innerHTML = claves.map((k, i) => {
    const d = dias[i], etiqueta = periodo === 'semana' ? `${DIAS[i]}<br>${d.getDate()}` : (d.getDate() === 1 || d.getDate() % 5 === 0 ? d.getDate() : '');
    return `<button class="col ${k === sel ? 'sel' : ''}" data-k="${k}" data-tip="${d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}: ${euros(porDia[k])}">
      <span class="valor">${i === iMax ? euros(porDia[k]) : ''}</span>
      <span class="palo" style="height:${porDia[k] ? Math.max(3, Math.round(porDia[k] / max * 160)) : 0}px"></span>
      <span class="eti">${etiqueta}</span></button>`;
  }).join('');
  $('#graf-dias').style.setProperty('--cols', claves.length);
  $$('#graf-dias .col').forEach((b) => (b.onclick = () => { $('#dia').value = b.dataset.k; pintarVentas(); }));
  const filas = Object.entries(fam).sort((a, b) => b[1] - a[1]), fmax = filas[0]?.[1] || 1;
  $('#graf-familias').innerHTML = filas.map(([f, n]) => `<div class="fam" data-tip="${esc(f)}: ${euros(n)} (${Math.round(n / total * 100)} %)">
    <span class="n">${esc(f)}</span><span class="pista"><span class="palo" style="width:${n / fmax * 100}%"></span></span><span class="v">${euros(n)}</span></div>`).join('')
    || '<p class="nota">Sin ventas en este periodo.</p>';
  activarTips();
}
function activarTips() {
  const tip = $('#tip');
  $$('[data-tip]').forEach((el) => {
    el.onmouseenter = () => { tip.textContent = el.dataset.tip; tip.classList.remove('oculto'); };
    el.onmousemove = (e) => { tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY - 34 + 'px'; };
    el.onmouseleave = () => tip.classList.add('oculto');
  });
}
$$('#periodo button').forEach((b) => (b.onclick = () => { periodo = b.dataset.p; $$('#periodo button').forEach((x) => x.classList.toggle('si', x === b)); pintarVentas(); }));
const moverPeriodo = (n) => { const d = fechaDe($('#dia').value); if (periodo === 'semana') d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n, 1); $('#dia').value = hoy(d); pintarVentas(); };
$('#per-ant').onclick = () => moverPeriodo(-1);
$('#per-sig').onclick = () => moverPeriodo(1);

function pintarVentas() {
  pintarGraficos(); pintarCierres();
  const vs = ventasDelDia(), r = resumen(vs);
  $('#resumen-dia').innerHTML = `<div><span>Total</span><b>${euros(r.total)}</b></div>
    <div><span>Efectivo</span><b>${euros(r.efectivo)}</b></div><div><span>Tarjeta</span><b>${euros(r.tarjeta)}</b></div>
    <div><span>Bizum</span><b>${euros(r.bizum)}</b></div><div><span>Tickets · prendas</span><b>${r.tickets} · ${r.prendas}</b></div>`;
  $('#lista-ventas').innerHTML = vs.map((v) => `<button class="fila-venta ${v.anulada ? 'anulada' : ''}" data-id="${v.id}">
    <b>${hora(v.fecha)}</b>
    <div>${esc(v.numero)} ${v.pendiente ? '<span class="pendiente">sin subir</span>' : ''}<div class="nota">${esc(v.lineas.map((l) => l.nombre).join(', '))}</div></div>
    <span>${esc(v.metodo_pago)}</span><span class="imp">${euros(v.total)}</span></button>`).join('') || '<p class="nota">No hay ventas este día.</p>';
  $$('#lista-ventas .fila-venta').forEach((b) => (b.onclick = () => verVenta(E.ventas.find((v) => v.id === b.dataset.id))));
}
function verVenta(v) {
  aplicarPapel();
  $('#venta-ticket').innerHTML = htmlTicket(v);
  $('#reimprimir').onclick = () => imprimir([htmlTicket(v)]);
  $('#anular').classList.toggle('oculto', v.anulada);
  $('#anular').onclick = async () => {
    v.anulada = true;
    const { pendiente, descuento_pct, ...fila } = v;
    const cambios = [{ tabla: 'ventas', op: 'upsert', fila }];
    for (const l of v.lineas) if (l.prenda_id && tieneStockOConocida(l.prenda_id)) cambios.push(movimiento(l.prenda_id, l.variante, l.cantidad, 'anulacion', v.id));
    E.cola.push(...cambios);
    await guardar('ventas', E.ventas);
    await encolar([...new Set(v.lineas.map((l) => l.prenda_id).filter(Boolean))].flatMap(revisarAgotado));
    $('#dlg-venta').close(); pintarVentas(); aviso('Venta anulada');
  };
  $('#dlg-venta').showModal();
}
// ----- Cierre de caja: resumen en pantalla, se guarda en el portátil; imprimir es opcional y corto -----
function datosCierre(dia) {
  const vs = E.ventas.filter((v) => hoy(new Date(v.fecha)) === dia && cuenta(v)), r = resumen(vs), fam = {};
  for (const v of vs) if (!v.anulada) {
    const bruto = v.lineas.reduce((a, l) => a + (l.importe ?? importeLinea(l)), 0) || 1;
    for (const l of v.lineas) { const f = familiaDe(l); fam[f] = r2((fam[f] || 0) + (l.importe ?? importeLinea(l)) * v.total / bruto); }
  }
  return { dia, guardado: new Date().toISOString(), ...r, total: r2(r.total), anuladas: vs.filter((v) => v.anulada).length,
    familias: Object.entries(fam).sort((a, b) => b[1] - a[1]) };
}
const diaLargo = (dia) => fechaDe(dia).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
function verCierre(c) {
  $('#cierre-titulo').textContent = 'Cierre · ' + diaLargo(c.dia);
  $('#cierre-cuerpo').innerHTML = `<div class="tarjetas mini">
      <div><span>Total</span><b>${euros(c.total)}</b></div><div><span>Efectivo</span><b>${euros(c.efectivo)}</b></div>
      <div><span>Tarjeta</span><b>${euros(c.tarjeta)}</b></div><div><span>Bizum</span><b>${euros(c.bizum)}</b></div></div>
    ${E.ejemplo ? '<p class="nota">⚠ Modo prueba: estás sin entrar con la cuenta de la tienda, así que estas ventas no se suben a la web.</p>' : ''}
    <p>${c.tickets} tickets · ${c.prendas} prendas${c.anuladas ? ` · ${c.anuladas} anuladas` : ''}</p>
    ${c.familias.length ? `<h3>Por familias</h3><table class="tabla">${c.familias.map(([f, n]) => `<tr><td>${esc(f)}</td><td>${euros(n)}</td></tr>`).join('')}</table>` : ''}
    <p class="nota">${E.cierres.some((x) => x.dia === c.dia && x.guardado === c.guardado) ? 'Guardado el ' + fechaLarga(c.guardado) : 'Aún no está guardado.'}</p>`;
  $('#guardar-cierre').onclick = async () => {
    const nuevo = datosCierre(c.dia);
    E.cierres = [nuevo, ...E.cierres.filter((x) => x.dia !== c.dia)].sort((a, b) => b.dia.localeCompare(a.dia));
    await guardar('cierres', E.cierres); pintarCierres(); $('#dlg-cierre').close(); aviso(`✔ Cierre guardado: ${euros(nuevo.total)}. Lo tienes abajo en «Cierres guardados».`);
  };
  $('#imprimir-cierre').onclick = () => imprimir([`<div class="ticket${E.ticket.negrita ? ' negrita' : ''}">
    <div class="c">CIERRE DE CAJA</div><div class="c">${fechaDe(c.dia).toLocaleDateString('es-ES')}</div><hr>
    <table><tr class="grande"><td>TOTAL</td><td class="d">${euros(c.total)}</td></tr></table></div>`]);
  if (!$('#dlg-cierre').open) $('#dlg-cierre').showModal();
}
$('#cierre').onclick = () => verCierre(datosCierre($('#dia').value));
function pintarCierres() {
  $('#lista-cierres').innerHTML = E.cierres.length ? '<h3>Cierres guardados</h3>' + E.cierres.slice(0, 60).map((c) => `<button class="fila-cierre" data-dia="${c.dia}">
    <span>${esc(diaLargo(c.dia))}</span><span class="nota">${c.tickets} tickets</span><b>${euros(c.total)}</b></button>`).join('') : '';
  $$('#lista-cierres .fila-cierre').forEach((b) => (b.onclick = () => verCierre(E.cierres.find((c) => c.dia === b.dataset.dia))));
}

// ---------- RESERVAS ----------
// Se guardan en el portátil y se suben a Supabase (tabla «reservas») cuando hay internet.
let filtroRes = 'activa';
const pendienteDe = (r) => r2(Math.max(0, (r.precio || 0) - (r.entregado || 0)));
async function sincronizarReservas() {
  try {
    for (const r of E.reservas.filter((x) => x.pendiente)) {
      const { pendiente, ...fila } = r;
      if (E.sinColPrendas) delete fila.prendas;
      let { error } = await sb.from('reservas').upsert(fila, { onConflict: 'id' });
      if (error && /prendas/.test(error.message || '')) { // aún no se ha añadido la columna «prendas» en Supabase
        E.sinColPrendas = true; delete fila.prendas;
        ({ error } = await sb.from('reservas').upsert(fila, { onConflict: 'id' }));
      }
      if (error) throw error;
      r.pendiente = false;
    }
    const { data, error } = await sb.from('reservas').select('*').order('fecha', { ascending: false });
    if (error) throw error;
    const locales = new Map(E.reservas.map((r) => [r.id, r]));
    for (const r of data) if (!locales.get(r.id)?.pendiente) locales.set(r.id, { ...r, prendas: r.prendas ?? locales.get(r.id)?.prendas, precio: Number(r.precio), entregado: Number(r.entregado) });
    E.reservas = [...locales.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));
    E.errorReservas = '';
  } catch (e) { console.warn('Reservas sin subir:', e.message); E.errorReservas = e.message; }
  await guardar('reservas', E.reservas);
}
async function guardarReserva(r) {
  r.actualizado = new Date().toISOString(); r.pendiente = true;
  E.reservas = [r, ...E.reservas.filter((x) => x.id !== r.id)].sort((a, b) => b.fecha.localeCompare(a.fecha));
  await guardar('reservas', E.reservas); pintarReservas(); sincronizar();
}
function pintarReservas() {
  const q = $('#buscar-res').value.trim().toLowerCase();
  const lista = E.reservas.filter((r) => (!filtroRes || r.estado === filtroRes)
    && (!q || [r.nombre, r.telefono, r.producto, r.descripcion].some((x) => (x || '').toLowerCase().includes(q))));
  const activas = E.reservas.filter((r) => r.estado === 'activa');
  $('#resumen-res').textContent = `${activas.length} reservas activas · pendiente de cobrar ${euros(activas.reduce((a, r) => a + pendienteDe(r), 0))}`
    + (E.errorReservas && /reservas/.test(E.errorReservas) ? ' · ⚠ falta crear la tabla de reservas en Supabase (se guardan en este portátil)' : '');
  const tel = (t) => (t || '').replace(/[^\d+]/g, '');
  $('#lista-res').innerHTML = lista.map((r) => `<div class="reserva ${r.estado}">
    <div class="r-cab"><b>${esc(r.nombre)}</b>${r.telefono ? ` · <a href="https://wa.me/${tel(r.telefono).replace(/^\+/, '').replace(/^(?=[67])/, '34')}" target="_blank">${esc(r.telefono)}</a>` : ''}
      <span class="nota">${new Date(r.fecha).toLocaleDateString('es-ES')}</span>${r.pendiente ? '<span class="pendiente">sin subir</span>' : ''}
      ${r.estado !== 'activa' ? `<span class="etiqueta">${r.estado === 'recogida' ? 'Recogida' : 'Cancelada'}</span>` : ''}</div>
    ${conDetalle(prendasDe(r)) ? `<ul class="r-prod r-lista">${prendasDe(r).map((p) => `<li><span>${esc(p.producto)}${p.descuento ? ` <small class="nota">(−${fmt(p.descuento)} %)</small>` : ''}</span><span>${p.descuento ? `<s>${euros(p.precio)}</s> ` : ''}${euros(finalP(p))}</span></li>`).join('')}</ul>` : `<div class="r-prod">${esc(r.producto)}</div>`}
    ${r.descripcion ? `<div class="nota">${esc(r.descripcion)}</div>` : ''}
    <div class="r-dinero"><span>${conDetalle(prendasDe(r)) ? 'Total' : 'Precio'} <b>${euros(r.precio)}</b></span><span>Ha dejado <b>${euros(r.entregado)}</b></span><span class="falta">Falta <b>${euros(pendienteDe(r))}</b></span></div>
    <div class="r-botones">
      ${r.estado === 'activa' ? `<button class="prim" data-a="recoger" data-id="${r.id}">✔ Recoger y cobrar ${euros(pendienteDe(r))}</button>` : ''}
      <button class="sec" data-a="editar" data-id="${r.id}">Editar</button>
      ${r.estado === 'activa' ? `<button class="sec rojo" data-a="cancelar" data-id="${r.id}">Cancelar reserva</button>` : `<button class="sec" data-a="reabrir" data-id="${r.id}">Volver a activa</button>`}
    </div></div>`).join('') || '<p class="nota">No hay reservas aquí.</p>';
  $$('#lista-res button[data-a]').forEach((b) => (b.onclick = () => accionReserva(b.dataset.a, E.reservas.find((r) => r.id === b.dataset.id))));
}
async function accionReserva(a, r) {
  if (a === 'editar') return editarReserva(r);
  if (a === 'cancelar') { r.estado = 'cancelada'; await guardarReserva(r); return aviso(`Reserva de ${r.nombre} cancelada`, () => { r.estado = 'activa'; guardarReserva(r); }); }
  if (a === 'reabrir') { r.estado = 'activa'; return guardarReserva(r); }
  if (a === 'recoger') {
    const falta = pendienteDe(r);
    r.estado = 'recogida'; r.recogida = new Date().toISOString(); await guardarReserva(r);
    if (falta > 0) {
      E.carrito.push({ prenda_id: null, nombre: `Reserva ${r.nombre}: ${r.producto}`, referencia: '', variante: r.entregado ? `ya dejó ${euros(r.entregado)}` : '', cantidad: 1, precio: falta, descuento: 0, familia: 'Reservas', reserva_id: r.id, resPrecio: r.precio, resPagado: r.precio, resPrendas: prendasDe(r) });
      await guardar('carrito', E.carrito); irA('vender'); $('#cobrar').click();
    } else aviso('Reserva recogida');
  }
}
function editarReserva(r) {
  const f = $('#form-reserva'), d = $('#dlg-reserva'), nueva = !r;
  f.reset();
  $('#res-titulo').textContent = nueva ? 'Nueva reserva' : 'Editar reserva';
  $('#res-cobrar-senal').classList.toggle('oculto', !nueva);
  $('#lista-productos').innerHTML = [...E.prendas.map((p) => `${p.nombre}${p.referencia ? ' ' + p.referencia : ''}`), ...E.rapidos.map((x) => x.nombre)]
    .map((n) => `<option value="${esc(n)}">`).join('');
  if (r) for (const k of ['nombre', 'telefono', 'descripcion']) f[k].value = r[k] || '';
  if (r) f.entregado.value = r.entregado ? fmt(r.entregado) : '';
  $('#res-prendas').innerHTML = '';
  for (const p of r ? prendasDe(r) : [{}]) filaPrenda(p);
  f.objetivo = $('#res-prendas .rp-precio'); pendienteForm();
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    const prendas = prendasForm();
    const datos = { producto: prendas.map((p) => p.producto).join(' + '), precio: r2(prendas.reduce((a, p) => a + finalP(p), 0)), prendas, entregado: r2(numero(f.entregado.value) || 0),
      nombre: f.nombre.value.trim(), telefono: f.telefono.value.trim(), descripcion: f.descripcion.value.trim() || null };
    const res = r ? Object.assign(r, datos) : { id: uuid(), fecha: new Date().toISOString(), estado: 'activa', ...datos };
    await guardarReserva(res);
    if (nueva && f.cobrarSenal.checked && res.entregado > 0) {
      E.carrito.push({ prenda_id: null, nombre: `Señal reserva ${res.nombre}: ${res.producto}`, referencia: '', variante: '', cantidad: 1, precio: res.entregado, descuento: 0, familia: 'Reservas', reserva_id: res.id, resPrecio: res.precio, resPagado: res.entregado, resPrendas: prendasDe(res) });
      await guardar('carrito', E.carrito); irA('vender'); $('#cobrar').click();
    } else aviso('Reserva guardada');
  };
  d.returnValue = ''; d.showModal(); $('#res-prendas .rp-prod').focus();
}
function pendienteForm() {
  const f = $('#form-reserva'), ps = prendasForm(), p = r2(ps.reduce((a, x) => a + finalP(x), 0)), e = numero(f.entregado.value) || 0;
  $('#res-pendiente').innerHTML = p ? `${conDetalle(ps) ? `Total${ps.length > 1 ? ` ${ps.length} prendas` : ''}: <b>${euros(p)}</b> · ` : ''}Le falta por pagar: <b>${euros(Math.max(0, p - e))}</b>` : '';
}
$('#form-reserva').addEventListener('input', pendienteForm);
// Varias prendas en una misma reserva: cada una en su fila con su precio.
const prendasDe = (r) => (r.prendas?.length ? r.prendas : [{ producto: r.producto, precio: r.precio }]);
const finalP = (p) => p.final ?? p.precio;
const conDetalle = (ps) => ps.length > 1 || ps.some((p) => p.descuento);
const dtosReserva = () => String(E.ticket.descuentosReserva || '5 10 20 30').split(/[\s;]+/).map(numero).filter((x) => x > 0 && x <= 100);
const prendasForm = () => $$('#res-prendas .res-prenda').map((d) => {
  const precio = r2(numero($('.rp-precio', d).value) || 0), descuento = d.dto || 0;
  return { producto: $('.rp-prod', d).value.trim(), precio, ...(descuento ? { descuento } : {}), final: r2(precio * (1 - descuento / 100)) };
}).filter((p) => p.producto || p.precio);
function pintarDtoFila(d) {
  const dto = d.dto || 0, lista = dtosReserva(), cont = $('.rp-dtos', d);
  const precio = numero($('.rp-precio', d).value) || 0, fin = r2(precio * (1 - dto / 100));
  cont.innerHTML = `<button type="button" data-d="0" class="${!dto ? 'si' : ''}">Sin dto.</button>`
    + lista.map((x) => `<button type="button" data-d="${x}" class="${x === dto ? 'si' : ''}">−${fmt(x)} %</button>`).join('')
    + `<label class="mult-libre">− <input class="dto-libre" inputmode="decimal" placeholder="otro" value="${dto && !lista.includes(dto) ? fmt(dto) : ''}"> %</label>`
    + `<span class="rp-final">${dto && precio ? `<s>${euros(precio)}</s> → <b>${euros(fin)}</b>` : ''}</span>`;
  $$('button', cont).forEach((b) => { b.onmousedown = (e) => e.preventDefault(); b.onclick = () => { d.dto = Number(b.dataset.d); pintarDtoFila(d); pendienteForm(); }; });
  const libre = $('.dto-libre', cont);
  libre.oninput = (e) => { e.stopPropagation(); d.dto = Math.min(100, Math.max(0, numero(libre.value) || 0));
    $$('button', cont).forEach((b) => b.classList.toggle('si', Number(b.dataset.d) === d.dto));
    const p = numero($('.rp-precio', d).value) || 0; $('.rp-final', cont).innerHTML = d.dto && p ? `<s>${euros(p)}</s> → <b>${euros(r2(p * (1 - d.dto / 100)))}</b>` : ''; pendienteForm(); };
}
function filaPrenda(p = {}) {
  const d = document.createElement('div'); d.className = 'res-prenda';
  d.innerHTML = `<input class="rp-prod" list="lista-productos" required autocomplete="off" placeholder="p. ej. Vestido largo 2701E, talla 40">
    <input class="rp-precio precio-grande" inputmode="decimal" autocomplete="off" required placeholder="0,00">
    <button type="button" class="rp-quitar" title="Quitar esta prenda">✕</button>
    <div class="chips rp-dtos"></div>`;
  $('.rp-prod', d).value = p.producto || ''; $('.rp-precio', d).value = p.precio ? fmt(p.precio) : ''; d.dto = p.descuento || 0;
  $('.rp-precio', d).addEventListener('input', () => pintarDtoFila(d)); pintarDtoFila(d);
  $('.rp-quitar', d).onclick = () => {
    if ($$('#res-prendas .res-prenda').length > 1) d.remove(); else { $('.rp-prod', d).value = ''; $('.rp-precio', d).value = ''; d.dto = 0; pintarDtoFila(d); }
    $('#form-reserva').objetivo = $('#res-prendas .rp-precio'); pendienteForm();
  };
  $('#res-prendas').append(d); return d;
}
$('#res-mas').onclick = () => { const d = filaPrenda(); $('#form-reserva').objetivo = $('.rp-precio', d); $('.rp-prod', d).focus(); };
$('#nueva-reserva').onclick = () => editarReserva(null);
$('#buscar-res').oninput = pintarReservas;
$$('#filtro-res button').forEach((b) => (b.onclick = () => { filtroRes = b.dataset.f; $$('#filtro-res button').forEach((x) => x.classList.toggle('si', x === b)); pintarReservas(); }));

// ---------- CATÁLOGO (para enseñar a las clientas, también sin internet) ----------
let catCat = '';
const fotosDe = (p) => [...new Set([...(p.fotos || []), ...(p.colores || []).flatMap((c) => c.fotos || [])])];
const prendasCatalogo = () => E.prendas.filter((p) => p.visible !== false && fotosDe(p).length);
function pintarCatalogo() {
  const lista0 = prendasCatalogo(), cats = [...new Set(lista0.map((p) => p.categoria).filter(Boolean))];
  $('#cats-cat').innerHTML = ['', ...cats].map((c) => `<button data-c="${esc(c)}" class="${c === catCat ? 'si' : ''}">${esc(c || 'Todo')}</button>`).join('');
  $$('#cats-cat button').forEach((b) => (b.onclick = () => { catCat = b.dataset.c; pintarCatalogo(); }));
  const q = $('#buscar-cat').value.trim().toLowerCase();
  const lista = lista0.filter((p) => (!catCat || p.categoria === catCat) && coincide(p, q));
  $('#rejilla-cat').innerHTML = lista.map((p) => {
    const foto = urlFoto(p.colores?.[0]?.fotos?.[0] || p.fotos?.[0]);
    const rebaja = p.precio_rebaja != null && p.precio_rebaja !== '';
    return `<button class="tarjeta-cat ${p.estado === 'vendido' ? 'agotado' : ''}" data-id="${p.id}">
      <div class="foto" style="background-image:url('${esc(foto)}')">${p.estado === 'vendido' ? '<span class="sello">Agotado</span>' : p.novedad ? '<span class="sello claro">Nuevo</span>' : ''}</div>
      <div class="info"><div class="n">${esc(p.nombre)}</div>
        ${p.colores?.length ? `<div class="bolitas">${p.colores.map((c) => `<i title="${esc(c.nombre)}" style="background:${muestra(c.nombre)}"></i>`).join('')}</div>` : ''}
        ${E.verPrecios ? `<div class="p">${rebaja ? `<s>${euros(p.precio)}</s>` : ''}${euros(precioDe(p))}</div>` : ''}</div></button>`;
  }).join('') || '<p class="nota">No hay prendas con fotos todavía.</p>';
  $$('#rejilla-cat .tarjeta-cat').forEach((b) => (b.onclick = () => verFicha(E.prendas.find((p) => p.id === b.dataset.id))));
  pintarEstadoFotos();
}
function verFicha(p, colorSel) {
  const col = p.colores?.find((c) => c.nombre === colorSel) || p.colores?.[0];
  const fotos = (col?.fotos?.length ? col.fotos : fotosDe(p)).map(urlFoto);
  $('#ficha-foto').src = fotos[0] || '';
  $('#ficha-miniaturas').innerHTML = fotos.length > 1 ? fotos.map((f, i) => `<img src="${esc(f)}" data-i="${i}" class="${i ? '' : 'si'}">`).join('') : '';
  $$('#ficha-miniaturas img').forEach((im) => (im.onclick = () => { $('#ficha-foto').src = im.src; $$('#ficha-miniaturas img').forEach((x) => x.classList.toggle('si', x === im)); }));
  $('#ficha-nombre').textContent = p.nombre;
  $('#ficha-ref').textContent = [p.categoria, p.referencia ? 'Ref. ' + p.referencia : ''].filter(Boolean).join(' · ');
  const rebaja = p.precio_rebaja != null && p.precio_rebaja !== '';
  $('#ficha-precio').innerHTML = E.verPrecios ? `${rebaja ? `<s>${euros(p.precio)}</s> ` : ''}${euros(precioDe(p))}` : '';
  $('#ficha-colores').innerHTML = p.colores?.length ? `<div class="lbl">Color: <b>${esc(col.nombre)}</b></div><div class="colores-ficha">${p.colores.map((c) =>
    `<button type="button" data-c="${esc(c.nombre)}" class="${c === col ? 'si' : ''}"><i style="background:${muestra(c.nombre)}"></i>${esc(c.nombre)}</button>`).join('')}</div>` : '';
  $$('#ficha-colores button').forEach((b) => (b.onclick = () => verFicha(p, b.dataset.c)));
  $('#ficha-tallas').innerHTML = p.tallas?.length ? `<div class="lbl">Tallas</div><div class="chips">${p.tallas.map((t) => `<span class="talla">${esc(t)}</span>`).join('')}</div>` : '';
  $('#ficha-desc').textContent = p.descripcion || '';
  if (!$('#dlg-prenda-cat').open) $('#dlg-prenda-cat').showModal();
}
$('#buscar-cat').oninput = pintarCatalogo;
$('#ver-precios').onchange = (e) => { E.verPrecios = e.target.checked; guardar('verPrecios', E.verPrecios); pintarCatalogo(); };
// Descarga todas las fotos una vez (con internet) para que el catálogo se vea sin conexión.
let fotosEstado = '';
async function guardarFotosSinInternet() {
  if (!navigator.onLine || !('caches' in window) || guardarFotosSinInternet.activo) return;
  guardarFotosSinInternet.activo = true;
  try {
    const cache = await caches.open('caja-fotos');
    const urls = [...new Set(prendasCatalogo().flatMap(fotosDe).map((f) => new URL(urlFoto(f), location.href).href))];
    let hechas = 0;
    for (const u of urls) {
      if (!(await cache.match(u))) { try { const r = await fetch(u); if (r.ok) await cache.put(u, r); } catch {} }
      hechas++; if (hechas % 10 === 0 || hechas === urls.length) { fotosEstado = `Fotos guardadas para usar sin internet: ${hechas} de ${urls.length}`; pintarEstadoFotos(); }
    }
    fotosEstado = urls.length ? `✓ Las ${urls.length} fotos del catálogo están guardadas en este portátil (se ven sin internet).` : '';
  } finally { guardarFotosSinInternet.activo = false; pintarEstadoFotos(); }
}
function pintarEstadoFotos() { if ($('#estado-fotos')) $('#estado-fotos').textContent = fotosEstado; }

// ---------- AJUSTES ----------
const formT = $('#form-ticket');
function pintarAjustes() {
  const t = E.ticket;
  for (const el of formT.elements) if (el.name && el.name in t) {
    if (el.type === 'checkbox') el.checked = !!t[el.name]; else el.value = t[el.name];
  }
  pintarPrevia(); pintarCuenta(); pintarListaRapidos();
}
function pintarPrevia() {
  aplicarPapel();
  $('#previa').innerHTML = htmlTicket(ventaEjemplo());
}
const ventaEjemplo = () => ({
  numero: `${E.ticket.prefijo || 'T'}-${new Date().getFullYear()}-000123`, fecha: new Date().toISOString(),
  lineas: [{ nombre: 'Vestido largo de muselina', referencia: '2701E', variante: '40 · Aceite', cantidad: 1, precio: 139.9, descuento: 0 },
    { nombre: 'Cinturón', referencia: '', variante: '', cantidad: 2, precio: 15, descuento: 10 }],
  total: 166.9, descuento: 0, metodo_pago: 'efectivo', entregado: 200, cambio: 33.1,
});
formT.oninput = async (e) => {
  const el = e.target; if (!el.name) return;
  if (el.name === 'papel') { E.ticket.anchoImpresion = Number(el.value) == 58 ? 44 : 70; formT.anchoImpresion.value = E.ticket.anchoImpresion; }
  E.ticket[el.name] = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' || el.tagName === 'SELECT' ? Number(el.value) : el.value;
  await guardar('ticket', E.ticket); pintarPrevia();
};
$('#logo-archivo').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image();
  img.onload = async () => {
    // Se reduce y se pasa a blanco y negro para que la térmica lo imprima nítido.
    const ancho = Math.min(576, img.width), alto = Math.round(img.height * ancho / img.width);
    const c = Object.assign(document.createElement('canvas'), { width: ancho, height: alto }), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, ancho, alto); x.drawImage(img, 0, 0, ancho, alto);
    const d = x.getImageData(0, 0, ancho, alto);
    for (let i = 0; i < d.data.length; i += 4) { const g = d.data[i] * .3 + d.data[i + 1] * .59 + d.data[i + 2] * .11; d.data[i] = d.data[i + 1] = d.data[i + 2] = g; }
    x.putImageData(d, 0, 0);
    E.ticket.logo = c.toDataURL('image/png'); await guardar('ticket', E.ticket); pintarPrevia(); URL.revokeObjectURL(img.src);
  };
  img.src = URL.createObjectURL(f);
};
$('#quitar-logo').onclick = async () => { E.ticket.logo = ''; $('#logo-archivo').value = ''; await guardar('ticket', E.ticket); pintarPrevia(); };
$('#restaurar').onclick = async () => {
  const antes = E.ticket; E.ticket = { ...TICKET_INICIAL }; await guardar('ticket', E.ticket); pintarAjustes();
  aviso('Diseño del ticket restaurado', async () => { E.ticket = antes; await guardar('ticket', antes); pintarAjustes(); });
};
$('#probar').onclick = () => imprimir([htmlTicket(ventaEjemplo())]);

function pintarCuenta() {
  if (!$('#cuenta')) return;
  $('#form-login').classList.toggle('oculto', !!sesionActiva);
  $('#cuenta').innerHTML = sesionActiva
    ? `<p>Conectada como <b>${esc(sesionActiva.user.email)}</b>.</p>
       <p class="nota">${E.ultimaSync ? 'Última sincronización: ' + fechaLarga(E.ultimaSync) : ''} ${E.cola.length ? `· ${E.cola.length} cambios por subir` : ''}</p>
       ${E.errorSync ? `<p class="nota" style="color:var(--rojo)">Último error: ${esc(E.errorSync)}</p>` : ''}
       <div class="fila"><button class="prim" id="sync-ya">Sincronizar ahora</button><button class="sec" id="salir">Salir</button></div>`
    : '';
  if (sesionActiva) {
    $('#sync-ya').onclick = sincronizar;
    $('#salir').onclick = async () => { await sb.auth.signOut(); if (E.cola.length) aviso('Los cambios sin subir se quedan guardados en el portátil hasta que vuelvas a entrar'); };
  }
  pintarEstado();
}
$('#form-login').onsubmit = async (e) => {
  e.preventDefault();
  const msg = $('#login-msg'); msg.textContent = 'Entrando…';
  const { error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#clave').value });
  msg.textContent = error ? 'Correo o contraseña incorrectos.' : '';
};
$('#login-enlace').onclick = async () => {
  const msg = $('#login-msg'); msg.textContent = 'Enviando…';
  const { error } = await sb.auth.signInWithOtp({ email: $('#email').value.trim(), options: { emailRedirectTo: location.href.split('#')[0].split('?')[0], shouldCreateUser: false } });
  msg.textContent = error ? 'No se pudo enviar: ' + error.message : 'Listo. Abre el correo en este portátil y pulsa el enlace.';
};
$('#exportar').onclick = () => {
  const datos = { exportado: new Date().toISOString(), reservas: E.reservas, cierres: E.cierres, ventas: E.ventas, stock: Object.fromEntries(E.prendas.map((p) => [p.referencia || p.nombre, stockDe(p.id)])), pendientes: E.cola };
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(datos, null, 1)], { type: 'application/json' })), download: `caja-jaqueline-${hoy()}.json` });
  a.click();
};

// ---------- Arranque ----------
(async () => {
  [E.prendas, E.stockServ, E.ventas, E.cola, E.contador, E.ticket, E.carrito, E.ultimaSync, E.dispositivo] = await Promise.all([
    leer('prendas', []), leer('stockServ', {}), leer('ventas', []), leer('cola', []), leer('contador', {}),
    leer('ticket', null), leer('carrito', []), leer('ultimaSync', null), leer('dispositivo', ''),
  ]);
  E.rapidos = await leer('rapidos', null) || RAPIDOS_INICIALES;
  if (!(await leer('rapidosGrupos', false))) { // Bisutería como grupo + Blusas y Conjuntos (para los botones ya guardados)
    const tiene = (n) => E.rapidos.some((r) => r.nombre === n);
    if (!tiene('Vestidos')) E.rapidos.unshift({ icono: '👗', nombre: 'Vestidos' });
    const tras = E.rapidos.findIndex((r) => r.nombre === 'Vestidos') + 1;
    if (!tiene('Conjuntos')) E.rapidos.splice(tras, 0, { icono: '👘', nombre: 'Conjuntos' });
    if (!tiene('Blusas')) E.rapidos.splice(tras, 0, { icono: '👚', nombre: 'Blusas' });
    if (!E.rapidos.some((r) => r.esGrupo)) {
      const dentro = ['Pendientes', 'Collares', 'Cinturones', 'Bisutería varia'];
      const pos = E.rapidos.findIndex((r) => dentro.includes(r.nombre));
      E.rapidos.splice(pos < 0 ? E.rapidos.length : pos, 0, { icono: '💍', nombre: 'Bisutería', esGrupo: true });
      for (const r of E.rapidos) if (dentro.includes(r.nombre)) r.grupo = 'Bisutería';
    }
    guardar('rapidos', E.rapidos); guardar('rapidosGrupos', true);
  }
  E.verPrecios = await leer('verPrecios', false);
  $('#ver-precios').checked = E.verPrecios;
  E.cierres = await leer('cierres', []);
  E.reservas = await leer('reservas', []);
  pintarRapidos();
  E.ticket = { ...TICKET_INICIAL, ...(E.ticket || {}) };
  // Ajustes de la térmica de 58 mm tras la primera prueba (se cortaba por la izquierda y salía claro).
  if ((E.ticket.version || 0) < 3) Object.assign(E.ticket, { anchoImpresion: 44, margenIzq: 3, letra: 11 });
  if ((E.ticket.version || 0) < 4) { Object.assign(E.ticket, { negrita: true, version: 4 }); guardar('ticket', E.ticket); }
  if (!E.dispositivo) { E.dispositivo = 'caja-' + uuid().slice(0, 6); guardar('dispositivo', E.dispositivo); }
  // Sin internet y sin datos todavía: enseña el catálogo de ejemplo de la web para poder probar.
  if (!E.prendas.length) {
    try { E.prendas = (await (await fetch('../data/catalogo.json?v=10')).json()).map((p, i) => ({ ...p, id: p.id || 'ejemplo-' + i })); E.ejemplo = true; } catch {}
  }
  const { data } = await sb.auth.getSession(); sesionActiva = data.session;
  irA('vender');
  if (sesionActiva) sincronizar(); else setTimeout(guardarFotosSinInternet, 3000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();
