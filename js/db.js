import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=12';

export const configurado = !SUPABASE_URL.startsWith('PON_') && !SUPABASE_KEY.startsWith('PON_');
// Supabase solo se descarga si está configurado.
export const sb = configurado
  ? (await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')).createClient(SUPABASE_URL, SUPABASE_KEY, {
    // «Guardar en este dispositivo»: la sesión se queda aunque cierres el navegador.
    auth: { persistSession: true },
  })
  : null;
// Si entró sin «Guardar en este dispositivo», la sesión se cierra al cerrar el navegador.
if (sb && localStorage.getItem('jl-temporal') === '1' && !sessionStorage.getItem('jl-temporal')) {
  localStorage.removeItem('jl-temporal');
  await sb.auth.signOut({ scope: 'local' });
}
const BUCKET = 'fotos';

// ---------- Catálogo (lo que ve todo el mundo) ----------
export async function listarPrendas() {
  if (!configurado) return (await fetch('data/catalogo.json?v=12')).json();
  const { data, error } = await sb.from('prendas').select('*')
    .order('orden', { ascending: true }).order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}
// Las fotos del catálogo del proveedor están en la web (img/…); las que sube la tienda, en Supabase.
export const urlFoto = (ruta) => (!ruta ? '' : /^(https?:|img\/|data:)/.test(ruta) ? ruta
  : sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl);

// ---------- Solo la tienda ----------
export async function sesion() {
  if (!configurado) return null;
  const { data } = await sb.auth.getSession();
  return data.session;
}
export async function esAdmin() {
  if (!configurado || !(await sesion())) return false;
  const { data } = await sb.rpc('es_admin');
  return data === true;
}
export async function entrarConEmail(email) {
  const emailRedirectTo = location.href.split('#')[0].split('?')[0];
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo, shouldCreateUser: false } });
  if (error) throw error;
}
export async function entrarConClave(email, password, recordar) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  if (recordar) { localStorage.removeItem('jl-temporal'); sessionStorage.removeItem('jl-temporal'); }
  else { localStorage.setItem('jl-temporal', '1'); sessionStorage.setItem('jl-temporal', '1'); }
}
export async function cambiarClave(password) {
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
}
export const salir = () => sb.auth.signOut();

// Referencia, precio de compra y datos del proveedor: tabla privada, solo la ve la tienda.
export async function listarCostes() {
  const { data, error } = await sb.from('costes').select('*');
  if (error) throw error;
  return Object.fromEntries(data.map((c) => [c.referencia, c]));
}
export async function guardarCoste(referencia, precio_compra) {
  if (!referencia) return;
  const { error } = await sb.from('costes').upsert({ referencia, precio_compra });
  if (error) throw error;
}

export async function guardarPrenda(v) {
  const { id, ...datos } = v;
  const q = id ? sb.from('prendas').update(datos).eq('id', id) : sb.from('prendas').insert(datos);
  const { error } = await q;
  if (error) throw error;
}
export async function borrarPrenda(v) {
  const { error } = await sb.from('prendas').delete().eq('id', v.id);
  if (error) throw error;
  const rutas = (v.fotos || []).filter((r) => !/^(https?:|img\/)/.test(r));
  if (rutas.length) await sb.storage.from(BUCKET).remove(rutas);
}
export async function cambiarEstado(id, estado) {
  const { error } = await sb.from('prendas').update({ estado }).eq('id', id);
  if (error) throw error;
}
export async function renombrarCategoria(antes, despues) {
  const { error } = await sb.from('prendas').update({ categoria: despues }).eq('categoria', antes);
  if (error) throw error;
}
export async function cambiarVisible(id, visible) {
  const { error } = await sb.from('prendas').update({ visible }).eq('id', id);
  if (error) throw error;
}

// Reduce la foto del móvil (suelen pesar 4-8 MB) a 1600 px y la sube.
export async function subirFoto(archivo) {
  const blob = await reducir(archivo, 1600, 0.85);
  const ruta = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(ruta, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) throw error;
  return ruta;
}
async function reducir(archivo, max, calidad) {
  const img = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', calidad));
}
