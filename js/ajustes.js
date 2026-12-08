// Ajustes de la web que la tienda cambia desde el panel (pestaña «Ajustes»).
import { configurado, sb } from './db.js?v=11';

export const FUENTES = {
  elegante:  { nombre: 'Elegante',  titulos: 'Cormorant Garamond', texto: 'Montserrat', url: 'Cormorant+Garamond:ital,wght@0,300;0,400;0,500;1,300;1,400&family=Montserrat:wght@300;400;500;600' },
  clasica:   { nombre: 'Clásica',   titulos: 'Playfair Display',   texto: 'Lato',       url: 'Playfair+Display:ital,wght@0,400;0,500;1,400&family=Lato:wght@300;400;700' },
  moderna:   { nombre: 'Moderna',   titulos: 'Bodoni Moda',        texto: 'Jost',       url: 'Bodoni+Moda:ital,wght@0,400;0,500;1,400&family=Jost:wght@300;400;500;600' },
  romantica: { nombre: 'Romántica', titulos: 'Italiana',           texto: 'Raleway',    url: 'Italiana&family=Raleway:wght@300;400;500;600' },
};

export const PREDETERMINADOS = {
  fuente: 'elegante',
  titulo: 'Para invitadas, madrinas y fiestas',
  portada: ['img/catalogo/2712-aceite.jpg', 'img/catalogo/2728-azul.jpg', 'img/catalogo/2745-verde.jpg', 'img/catalogo/2737-rosa.jpg'],
  categorias: ['Vestidos', 'Conjuntos', 'Tops y faldas', 'Complementos'],
};

export async function leerAjustes() {
  if (!configurado) return { ...PREDETERMINADOS };
  const { data, error } = await sb.from('ajustes').select('datos').eq('id', 1).maybeSingle();
  if (error) console.error('Ajustes:', error);
  return { ...PREDETERMINADOS, ...(data?.datos || {}) };
}
export async function guardarAjustes(datos) {
  const { error } = await sb.from('ajustes').upsert({ id: 1, datos });
  if (error) throw error;
}

export function aplicarFuente(clave) {
  const f = FUENTES[clave] || FUENTES.elegante;
  let link = document.getElementById('fuente-web');
  if (!link) { link = document.createElement('link'); link.id = 'fuente-web'; link.rel = 'stylesheet'; document.head.append(link); }
  link.href = `https://fonts.googleapis.com/css2?family=${f.url}&display=swap`;
  document.documentElement.style.setProperty('--serif', `'${f.titulos}', Georgia, serif`);
  document.documentElement.style.setProperty('--sans', `'${f.texto}', system-ui, sans-serif`);
}
