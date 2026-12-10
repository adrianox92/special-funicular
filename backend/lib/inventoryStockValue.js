/**
 * Importe de una línea de stock en el cajón: precio de compra × cantidad.
 * Precio vacío o no numérico, y cantidad ≤ 0, cuentan como 0.
 * @param {unknown} price
 * @param {unknown} quantity
 * @returns {number}
 */
function inventoryLineStockValue(price, quantity) {
  const q = Number(quantity);
  if (!Number.isFinite(q) || q <= 0) return 0;
  if (price == null || price === '') return 0;
  const unit = Number(price);
  if (!Number.isFinite(unit)) return 0;
  return unit * q;
}

/**
 * Suma el valor del stock no montado (líneas con cantidad > 0).
 * @param {Array<{ purchase_price?: unknown, quantity?: unknown }> | null | undefined} items
 * @returns {number}
 */
function inventoryStockValue(items) {
  if (!Array.isArray(items) || items.length === 0) return 0;
  return items.reduce(
    (sum, item) => sum + inventoryLineStockValue(item?.purchase_price, item?.quantity),
    0,
  );
}

module.exports = { inventoryLineStockValue, inventoryStockValue };
