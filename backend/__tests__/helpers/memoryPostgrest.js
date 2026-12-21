/**
 * Cliente Supabase en memoria algo más completo que memorySupabase.js:
 * eq/neq/in/is/lt, varios order, range, upsert (onConflict + ignoreDuplicates) y count head.
 * Suficiente para probar flujos de ingesta sin BD real.
 */

function clone(v) {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

function pick(row, cols) {
  if (!cols || cols.trim() === '*' || cols.includes('*')) return { ...row };
  const out = {};
  // Ignora embeds tipo "vehicles ( id, model )"
  const flat = cols.replace(/\w+\s*\([^)]*\)/g, '');
  for (const c of flat.split(',').map((x) => x.trim()).filter(Boolean)) out[c] = row[c];
  return out;
}

function createMemoryPostgrest(initial = {}) {
  const tables = {};
  for (const [k, rows] of Object.entries(initial)) tables[k] = clone(rows);
  let seq = 1;
  const uuid = () => {
    const n = String(seq++).padStart(12, '0');
    return `00000000-0000-4000-8000-${n}`;
  };

  function from(table) {
    if (!tables[table]) tables[table] = [];
    const st = { op: 'select', filters: [], orders: [], limit: null, range: null, cols: '*', payload: null, upsert: null, count: false, head: false, returning: false };

    const match = (row) =>
      st.filters.every((f) => {
        const v = row[f.col];
        switch (f.t) {
          case 'eq': return v == f.val; // eslint-disable-line eqeqeq
          case 'neq': return v != f.val; // eslint-disable-line eqeqeq
          case 'in': return f.val.some((x) => x == v); // eslint-disable-line eqeqeq
          case 'is': return f.val === null ? v == null : v === f.val;
          case 'lt': return v < f.val;
          default: return true;
        }
      });

    async function run(mode) {
      let rows = tables[table];
      let result = [];
      const now = new Date().toISOString();
      if (st.op === 'insert' || st.op === 'upsert') {
        const incoming = Array.isArray(st.payload) ? st.payload : [st.payload];
        for (const r of incoming) {
          const keys = st.upsert && st.upsert.onConflict ? st.upsert.onConflict.split(',').map((s) => s.trim()) : null;
          const existing = keys ? rows.find((x) => keys.every((k) => x[k] == r[k])) : null; // eslint-disable-line eqeqeq
          if (existing) {
            if (st.upsert.ignoreDuplicates) continue;
            Object.assign(existing, r);
            result.push(existing);
          } else {
            const row = { id: table === 'smartrace_events' ? seq++ : uuid(), created_at: now, processed_at: null, revoked_at: null, ...r };
            if (table === 'smartrace_session_cars' && !row.status) row.status = 'pending';
            rows.push(row);
            result.push(row);
          }
        }
      } else if (st.op === 'update') {
        for (const r of rows) if (match(r)) { Object.assign(r, clone(st.payload)); result.push(r); }
      } else if (st.op === 'delete') {
        const keep = [];
        for (const r of rows) (match(r) ? result : keep).push(r);
        tables[table] = keep;
      } else {
        result = rows.filter(match);
      }

      if (st.orders.length) {
        result = [...result].sort((a, b) => {
          for (const o of st.orders) {
            const av = a[o.col];
            const bv = b[o.col];
            if (av === bv) continue;
            if (av == null) return o.asc ? -1 : 1;
            if (bv == null) return o.asc ? 1 : -1;
            return (av < bv ? -1 : 1) * (o.asc ? 1 : -1);
          }
          return 0;
        });
      }
      const total = result.length;
      if (st.range) result = result.slice(st.range[0], st.range[1] + 1);
      if (st.limit != null) result = result.slice(0, st.limit);
      const data = result.map((r) => clone(pick(r, st.cols)));

      if (st.head) return { data: null, count: total, error: null };
      if (mode === 'single') return data[0] ? { data: data[0], error: null } : { data: null, error: { message: 'No rows' } };
      if (mode === 'maybe') return { data: data[0] || null, error: null };
      if ((st.op !== 'select') && !st.returning) return { data: null, error: null };
      return { data, error: null, count: st.count ? total : undefined };
    }

    const b = {
      select(cols, opts = {}) {
        st.cols = cols || '*';
        if (st.op !== 'select') st.returning = true;
        if (opts.count) st.count = true;
        if (opts.head) st.head = true;
        return b;
      },
      insert(p) { st.op = 'insert'; st.payload = clone(p); return b; },
      upsert(p, opts = {}) { st.op = 'upsert'; st.payload = clone(p); st.upsert = opts; return b; },
      update(p) { st.op = 'update'; st.payload = p; return b; },
      delete() { st.op = 'delete'; return b; },
      eq(col, val) { st.filters.push({ t: 'eq', col, val }); return b; },
      neq(col, val) { st.filters.push({ t: 'neq', col, val }); return b; },
      in(col, val) { st.filters.push({ t: 'in', col, val }); return b; },
      is(col, val) { st.filters.push({ t: 'is', col, val }); return b; },
      lt(col, val) { st.filters.push({ t: 'lt', col, val }); return b; },
      order(col, opts = {}) { st.orders.push({ col, asc: opts.ascending !== false }); return b; },
      limit(n) { st.limit = n; return b; },
      range(a, z) { st.range = [a, z]; return b; },
      single() { return run('single'); },
      maybeSingle() { return run('maybe'); },
      then(res, rej) { return run('many').then(res, rej); },
    };
    return b;
  }

  return { from, tables };
}

module.exports = { createMemoryPostgrest };
