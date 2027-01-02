'use strict';

/**
 * Autor de las fotos del catálogo enviadas por usuarios.
 * El nombre es público, así que nunca puede ser un correo.
 */
const { displayNameFromAuthUser } = require('./clubMembers');

const CREDIT_NAME_MAX = 60;

/**
 * @param {unknown} raw
 * @returns {{ ok: true, name: string|null } | { ok: false, error: string }}
 */
function parseCreditName(raw) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: true, name: null };
  if (name.includes('@')) {
    return { ok: false, error: 'El nombre del autor de la foto no puede ser un correo' };
  }
  if (name.length > CREDIT_NAME_MAX) {
    return { ok: false, error: `El nombre del autor de la foto admite ${CREDIT_NAME_MAX} caracteres como máximo` };
  }
  return { ok: true, name };
}

/** Nombre de la ficha de piloto o, si no hay, el de la cuenta. Nunca el correo. */
function suggestedCreditName(profileName, user) {
  for (const candidate of [profileName, displayNameFromAuthUser(user)]) {
    const parsed = parseCreditName(candidate);
    if (parsed.ok && parsed.name) return parsed.name;
  }
  return null;
}

/** @returns {Promise<Map<string, string>>} user_id -> display_name */
async function fetchPilotNames(sb, userIds) {
  if (!userIds.length) return new Map();
  const { data, error } = await sb
    .from('pilot_public_profiles')
    .select('user_id, display_name')
    .in('user_id', userIds);
  if (error) console.warn('[catalog] pilot names', error.message);
  return new Map((data || []).map((row) => [row.user_id, row.display_name]));
}

/** Guarda el autor de la foto actual de una ficha. Devuelve el error, si lo hay. */
async function saveImageCredit(sb, { catalogItemId, imageUrl, userId, name }) {
  const { error } = await sb.from('slot_catalog_image_credits').upsert(
    {
      catalog_item_id: catalogItemId,
      image_url: imageUrl,
      user_id: userId,
      credit_name: name,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'catalog_item_id' },
  );
  if (error) console.error('[catalog] image credit', error.message);
  return error ?? null;
}

/** Nombre del autor si la foto de la ficha sigue siendo la suya. */
async function fetchImageCredit(sb, item) {
  if (!item?.image_url) return null;
  const { data, error } = await sb
    .from('slot_catalog_image_credits')
    .select('image_url, credit_name')
    .eq('catalog_item_id', item.id)
    .maybeSingle();
  if (error) {
    console.warn('[catalog] image credit', error.message);
    return null;
  }
  return data?.image_url === item.image_url ? data.credit_name || null : null;
}

module.exports = {
  CREDIT_NAME_MAX,
  parseCreditName,
  suggestedCreditName,
  fetchPilotNames,
  saveImageCredit,
  fetchImageCredit,
};
