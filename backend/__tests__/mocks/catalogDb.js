/** Supabase mínimo sobre arrays para probar el buscador del catálogo. */
function createCatalogDb({ items, aliases = [], brands, ratings = [] }) {
  const brandName = new Map(brands.map((b) => [b.id, b.name]));
  const calls = [];
  const db = {
    calls,
    tables: {
      slot_catalog_items: items,
      slot_catalog_item_aliases: aliases,
      slot_catalog_brands: brands,
      slot_catalog_ratings: ratings,
    },
    from(table) {
      const rows = () => (table === 'slot_catalog_items_with_ratings'
        ? db.tables.slot_catalog_items.map((i) => ({ ...i, manufacturer: brandName.get(i.manufacturer_id) }))
        : db.tables[table]);
      const filters = [];
      let head = false;
      let window = null;
      const builder = {
        select(_, opts) { head = Boolean(opts?.head); return builder; },
        order() { return builder; },
        gte(col, value) { filters.push((r) => r[col] >= value); return builder; },
        eq(col, value) { filters.push((r) => r[col] === value); return builder; },
        in(col, values) { filters.push((r) => values.includes(r[col])); return builder; },
        range(from, to) { window = [from, to + 1]; return builder; },
        maybeSingle() { return builder.run().then(({ data }) => ({ data: data[0] || null, error: null })); },
        run() {
          const all = rows().filter((r) => filters.every((f) => f(r)));
          const data = window ? all.slice(...window) : all;
          calls.push({ table, head, rows: head ? 0 : data.length });
          return Promise.resolve({ data: head ? null : data, count: all.length, error: null });
        },
        then(ok, fail) { return builder.run().then(ok, fail); },
      };
      return builder;
    },
  };
  return db;
}

module.exports = { createCatalogDb };
