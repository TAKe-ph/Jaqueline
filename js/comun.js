// Utilidades compartidas por el catálogo y el panel.
export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const euros = (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: Number(n) % 1 ? 2 : 0 }));

// Imagen provisional para las prendas sin foto (solo en los ejemplos o si falta la foto).
export function provisional(color = '#C98B8B', tipo = 'Vestidos') {
  const forma = tipo === 'Jeans'
    ? '<path d="M120 70h80l6 230h-34l-12-170-12 170h-34z" fill="rgba(255,255,255,.55)"/>'
    : tipo === 'Complementos'
      ? '<path d="M110 160h100l-10 90h-80z M135 160c0-30 50-30 50 0" fill="rgba(255,255,255,.55)" stroke="rgba(255,255,255,.55)" stroke-width="6"/>'
      : '<path d="M140 60l-6 40c-6 10-18 22-18 40l12 30-40 160h144l-40-160 12-30c0-18-12-30-18-40l-6-40-8 30h-24z" fill="rgba(255,255,255,.55)"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 426"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".55"/><stop offset="1" stop-color="${color}"/></linearGradient></defs><rect width="320" height="426" fill="#F6E7E2"/><rect width="320" height="426" fill="url(#g)"/>${forma}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export const ICONOS = {
  instagram: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".6"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24"><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z"/></svg>',
  email: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 6l9 7 9-7"/></svg>',
  mapa: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
};
