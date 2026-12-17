'use strict';

const { parseGtin, candidatesFromNormalized, displayEan } = require('./barcodeGtin');

const STATUSES = new Set(['pending', 'linked_existing', 'created_new', 'ignored']);
const SORTS = new Set(['users', 'scans', 'recent']);

function isUuid(id) {
  return (
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)
  );
}

function clipNote(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return s.slice(0, 500);
}

async function listBarcodeMisses(sb, { status, sort } = {}) {
  const wanted = STATUSES.has(status) ? status : 'pending';
  const order = SORTS.has(sort) ? sort : 'users';
  let query = sb.from('barcode_scan_misses').select('*').eq('status', wanted);
  if (order === 'scans') {
    query = query
      .order('scan_count', { ascending: false })
      .order('distinct_users', { ascending: false })
      .order('last_seen_at', { ascending: false });
  } else if (order === 'recent') {
    query = query.order('last_seen_at', { ascending: false });
  } else {
    query = query
      .order('distinct_users', { ascending: false })
      .order('scan_count', { ascending: false })
      .order('last_seen_at', { ascending: false });
  }
  const { data, error } = await query.limit(200);
  if (error) throw new Error(error.message);
  const rows = data || [];
  const candidates = [...new Set(rows.flatMap((row) => candidatesFromNormalized(row.normalized_ean)))];
  const aliasEans = new Set();
  if (candidates.length) {
    const aliasRes = await sb
      .from('slot_catalog_item_aliases')
      .select('ean')
      .in('ean', candidates)
      .limit(500);
    if (aliasRes.error) throw new Error(aliasRes.error.message);
    for (const row of aliasRes.data || []) {
      if (row.ean) aliasEans.add(String(row.ean));
    }
  }
  return rows.map((row) => {
    const forms = candidatesFromNormalized(row.normalized_ean);
    return {
      ...row,
      display_ean: displayEan(row),
      alias_match: forms.some((form) => aliasEans.has(form)),
    };
  });
}

async function loadPendingMiss(sb, rawEan) {
  const parsed = parseGtin(rawEan);
  if (!parsed) return { error: { status: 400, message: 'Código no válido' } };
  const { data, error } = await sb
    .from('barcode_scan_misses')
    .select('*')
    .eq('normalized_ean', parsed.normalized)
    .maybeSingle();
  if (error) return { error: { status: 500, message: error.message } };
  if (!data) return { error: { status: 404, message: 'Código no encontrado' } };
  if (data.status !== 'pending') {
    return { error: { status: 409, message: 'Este código ya no está pendiente' } };
  }
  return { parsed, miss: data };
}

async function resolveMiss(sb, parsed, { status, catalogItemId, userId, note }) {
  const patch = {
    status,
    resolved_by: userId || null,
    resolved_at: new Date().toISOString(),
    resolution_note: note ?? null,
  };
  if (catalogItemId) patch.resolved_catalog_item_id = catalogItemId;
  const { error } = await sb
    .from('barcode_scan_misses')
    .update(patch)
    .eq('normalized_ean', parsed.normalized)
    .eq('status', 'pending');
  if (error) return { error: { status: 500, message: error.message } };
  return { ok: true, status };
}

async function linkBarcodeMiss(sb, rawEan, catalogItemId, userId) {
  if (!isUuid(catalogItemId)) return { error: { status: 400, message: 'catalog_item_id no válido' } };
  const loaded = await loadPendingMiss(sb, rawEan);
  if (loaded.error) return loaded;
  const { parsed } = loaded;
  const { data: item, error } = await sb
    .from('slot_catalog_items')
    .select('id, ean')
    .eq('id', catalogItemId)
    .maybeSingle();
  if (error) return { error: { status: 500, message: error.message } };
  if (!item) return { error: { status: 404, message: 'Ficha no encontrada' } };

  const current = item.ean != null ? String(item.ean).trim() : '';
  if (current) {
    const existing = parseGtin(current);
    const same = existing && existing.normalized === parsed.normalized;
    if (!same) {
      return { error: { status: 409, message: 'La ficha ya tiene otro EAN' } };
    }
  } else {
    const { error: upErr } = await sb
      .from('slot_catalog_items')
      .update({ ean: parsed.stored })
      .eq('id', catalogItemId);
    if (upErr) return { error: { status: 500, message: upErr.message } };
  }
  return resolveMiss(sb, parsed, { status: 'linked_existing', catalogItemId, userId });
}

async function markBarcodeMissCreated(sb, rawEan, catalogItemId, userId) {
  if (!isUuid(catalogItemId)) return { error: { status: 400, message: 'catalog_item_id no válido' } };
  const loaded = await loadPendingMiss(sb, rawEan);
  if (loaded.error) return loaded;
  const { data: item, error } = await sb
    .from('slot_catalog_items')
    .select('id')
    .eq('id', catalogItemId)
    .maybeSingle();
  if (error) return { error: { status: 500, message: error.message } };
  if (!item) return { error: { status: 404, message: 'Ficha no encontrada' } };
  return resolveMiss(sb, loaded.parsed, { status: 'created_new', catalogItemId, userId });
}

async function ignoreBarcodeMiss(sb, rawEan, note, userId) {
  const loaded = await loadPendingMiss(sb, rawEan);
  if (loaded.error) return loaded;
  return resolveMiss(sb, loaded.parsed, {
    status: 'ignored',
    userId,
    note: clipNote(note),
  });
}

module.exports = {
  listBarcodeMisses,
  linkBarcodeMiss,
  markBarcodeMissCreated,
  ignoreBarcodeMiss,
};
