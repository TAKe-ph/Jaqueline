// Color aproximado de cada nombre, para las bolitas del catálogo.
const BASE = {
  aceite: '#8C8A2E', agua: '#8FD3D6', amarillo: '#E8C33B', azul: '#2F4FA8', beige: '#D9C4A3', blanco: '#F7F5F0',
  botella: '#1F4D3A', buganvilla: '#B0306E', caldera: '#A8553F', cava: '#EFE3C8', chocolate: '#4E3328', crema: '#F1E6CF',
  fresa: '#D8345F', granate: '#7B1E2D', marino: '#1B2547', morado: '#5B2A6E', mostaza: '#C59A1E', naranja: '#E2672C',
  negro: '#151515', noche: '#20223F', petróleo: '#1E4E5A', piedra: '#B9B0A3', rojo: '#C2202B', rosa: '#E7A3B5',
  tierra: '#9C6B4A', tinta: '#1D2A4D', ocre: '#C48A2C', turquesa: '#1FA9A4', vainilla: '#F3E3B3', verde: '#3E7A4A', marrón: '#6B4A33',
};
export function muestra(nombre = '') {
  const partes = nombre.toLowerCase().replace('topos ', '').split('/').map((s) => s.trim());
  const cs = partes.map((p) => BASE[p] || '#C9BDB7');
  const topos = nombre.toLowerCase().startsWith('topos');
  if (topos) return `radial-gradient(circle at 30% 30%, #fff 18%, transparent 20%) 0 0/8px 8px, ${cs[0]}`;
  return cs.length > 1 ? `linear-gradient(135deg, ${cs[0]} 50%, ${cs[1]} 50%)` : cs[0];
}
