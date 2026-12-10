/**
 * Importe de una línea de stock en el cajón: precio de compra × cantidad.
 * Precio vacío o no numérico, y cantidad ≤ 0, cuentan como 0.
 * @param {unknown} price
 * @param {unknown} quantity
 * @returns {number}
 */
export function inventoryLineStockValue(price, quantity) {
  const q = Number(quantity);
  if (!Number.isFinite(q) || q <= 0) return 0;
  if (price == null || price === '') return 0;
  const unit = Number(price);
  if (!Number.isFinite(unit)) return 0;
  return unit * q;
}

/**
 * Suma el valor en stock de las líneas de una pieza.
 * @param {{ inventory_lines?: Array<{ purchase_price?: unknown, quantity?: unknown }> } | null | undefined} view
 * @returns {number}
 */
export function partStockValue(view) {
  const lines = Array.isArray(view?.inventory_lines) ? view.inventory_lines : [];
  return lines.reduce(
    (sum, line) => sum + inventoryLineStockValue(line?.purchase_price, line?.quantity),
    0,
  );
}
