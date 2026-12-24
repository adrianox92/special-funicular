/** Opciones y formatos de /admin/slot-intelligence. */

export const CAR_VIEWS = [
  { value: 'all', label: 'Todos los coches' },
  { value: 'popular', label: 'Con 5 dueños o más' },
  { value: 'wanted', label: 'Los que alguien busca' },
  { value: 'wanted_no_shop', label: 'Buscados y sin tienda' },
  { value: 'in_shops', label: 'A la venta en tiendas' },
  { value: 'no_shop', label: 'Sin tienda' },
];

export const CAR_SORTS = [
  { value: 'owners', label: 'Más dueños' },
  { value: 'new_owners', label: 'Más dueños nuevos' },
  { value: 'seekers', label: 'Más buscados' },
  { value: 'paid', label: 'Más caros' },
  { value: 'cheaper', label: 'En tienda, más baratos que lo pagado' },
  { value: 'dearer', label: 'En tienda, más caros que lo pagado' },
];

export const RARITY = [
  { key: 'none', label: 'Sin dueños' },
  { key: 'one', label: '1 dueño' },
  { key: 'few', label: '2–4 dueños' },
  { key: 'some', label: '5–14 dueños' },
  { key: 'many', label: '15 o más' },
];

/** El valor de la URL si es una de las opciones; si no, la primera. */
export function optionOrFirst(options, value) {
  return options.some((o) => o.value === value) ? value : options[0].value;
}

export function formatMoney(value, currency = 'EUR') {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString('es-ES', { style: 'currency', currency });
}

export function plural(count, one, many) {
  return `${Number(count || 0).toLocaleString('es-ES')} ${Number(count) === 1 ? one : many}`;
}

/** Precio en tienda frente a la mediana pagada. null si no hay datos para comparar. */
export function describeGap(gapPct) {
  if (gapPct == null) return null;
  const rounded = Math.round(Number(gapPct));
  if (rounded === 0) return { direction: 0, text: 'Igual que lo pagado' };
  return {
    direction: Math.sign(rounded),
    text: `${Math.abs(rounded).toLocaleString('es-ES')} % más ${rounded < 0 ? 'barato' : 'caro'}`,
  };
}

/** Tramos de precio en porcentaje de cada serie: hay muchos más coches que modelos a la venta. */
export function priceBandShares(bands = []) {
  const total = (key) => bands.reduce((sum, band) => sum + Number(band[key] || 0), 0);
  const paid = total('paid');
  const shop = total('shop');
  return bands.map((band, i) => ({
    label: i === bands.length - 1 ? `${band.from}\u00a0€\u00a0o\u00a0más` : `${band.from}–${band.from + 20}\u00a0€`,
    paid: paid ? (100 * band.paid) / paid : 0,
    shop: shop ? (100 * band.shop) / shop : 0,
    paidCount: Number(band.paid || 0),
    shopCount: Number(band.shop || 0),
  }));
}
