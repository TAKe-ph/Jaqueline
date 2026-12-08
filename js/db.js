import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=1';

export const configurado = !SUPABASE_URL.startsWith('PON_') && !SUPABASE_KEY.startsWith('PON_');
// Supabase solo se descarga si está configurado (en modo ejemplo no hace falta).
export const sb = configurado
  ? (await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')).createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;
const BUCKET = 'fotos';

// ---------- Prendas de ejemplo (solo mientras no hay Supabase) ----------
const EJEMPLO = [
  { id: 'e1', nombre: 'Vestido midi satinado', precio: 59, categoria: 'Vestidos', tallas: ['S', 'M', 'L'], estado: 'disponible', novedad: true, descripcion: 'Satén con caída, tirantes finos y escote en pico. Perfecto para bodas e invitadas.', fotos: [], color: '#7B2D3B' },
  { id: 'e2', nombre: 'Vestido largo de flores', precio: 49, categoria: 'Vestidos', tallas: ['M', 'L'], estado: 'disponible', novedad: true, descripcion: 'Gasa con forro y cinturón a juego.', fotos: [], color: '#C98B8B' },
  { id: 'e3', nombre: 'Jeans wide leg', precio: 39, categoria: 'Jeans', tallas: ['36', '38', '40', '42'], estado: 'disponible', descripcion: 'Tiro alto, pierna ancha y lavado claro.', fotos: [], color: '#5F7A99' },
  { id: 'e4', nombre: 'Vestido de punto', precio: 35, categoria: 'Vestidos', tallas: ['Única'], estado: 'reservado', descripcion: 'Punto suave, ajustado, ideal para otoño.', fotos: [], color: '#8C7B6B' },
  { id: 'e5', nombre: 'Vestido de lentejuelas', precio: 65, categoria: 'Fiesta', tallas: ['S', 'M'], estado: 'disponible', novedad: true, descripcion: 'Corto, con brillo discreto y espalda abierta.', fotos: [], color: '#1F2A44' },
  { id: 'e6', nombre: 'Bolso de mano dorado', precio: 25, categoria: 'Complementos', tallas: [], estado: 'disponible', descripcion: 'Bolso joya con cadena desmontable.', fotos: [], color: '#B89458' },
  { id: 'e7', nombre: 'Vestido largo verde', precio: 69, categoria: 'Fiesta', tallas: ['S', 'M', 'L'], estado: 'vendido', descripcion: 'Escote halter y abertura lateral.', fotos: [], color: '#3F6B4F' },
  { id: 'e8', nombre: 'Vestido camisero de lino', precio: 42, categoria: 'Vestidos', tallas: ['S', 'M', 'L', 'XL'], estado: 'disponible', descripcion: 'Fresco, con bolsillos y botones de nácar.', fotos: [], color: '#D2C2A8' },
];

// ---------- Catálogo ----------
export async function listarPrendas() {
  if (!configurado) return EJEMPLO;
  const { data, error } = await sb.from('prendas').select('*')
    .order('orden', { ascending: true }).order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}
export const urlFoto = (ruta) => (!ruta ? '' : ruta.startsWith('http') ? ruta
  : sb.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl);

// ---------- Administración ----------
export async function sesion() {
  const { data } = await sb.auth.getSession();
  return data.session;
}
export async function entrarConEmail(email) {
  const emailRedirectTo = location.href.split('#')[0].split('?')[0];
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo, shouldCreateUser: false } });
  if (error) throw error;
}
export const salir = () => sb.auth.signOut();

export async function guardarPrenda(v) {
  const { id, ...datos } = v;
  const q = id ? sb.from('prendas').update(datos).eq('id', id) : sb.from('prendas').insert(datos);
  const { error } = await q;
  if (error) throw error;
}
export async function borrarPrenda(v) {
  const { error } = await sb.from('prendas').delete().eq('id', v.id);
  if (error) throw error;
  const rutas = (v.fotos || []).filter((r) => !r.startsWith('http'));
  if (rutas.length) await sb.storage.from(BUCKET).remove(rutas);
}
export async function cambiarEstado(id, estado) {
  const { error } = await sb.from('prendas').update({ estado }).eq('id', id);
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
