const {
  normalizeJoinPolicy,
  viewerMembership,
  joinOrRequest,
  cancelRequest,
  listPendingRequests,
  decideRequest,
} = require('../../lib/clubJoin');

/** Supabase en memoria: lo justo para select/eq/maybeSingle/insert/update/delete/order. */
function fakeDb(tables) {
  let seq = 0;
  const db = { tables };
  function builder(table) {
    const filters = [];
    let op = 'select';
    let payload = null;
    const rows = () => (tables[table] = tables[table] || []);
    const match = (r) => filters.every(([k, v]) => r[k] === v);
    const api = {
      select() { return api; },
      eq(k, v) { filters.push([k, v]); return api; },
      order() { return api; },
      insert(row) { op = 'insert'; payload = row; return api; },
      update(row) { op = 'update'; payload = row; return api; },
      delete() { op = 'delete'; return api; },
      maybeSingle: async () => ({ data: rows().find(match) || null, error: null }),
      then(resolve) {
        if (op === 'insert') {
          rows().push({ id: `id-${++seq}`, ...payload });
          return resolve({ error: null });
        }
        if (op === 'update') {
          rows().filter(match).forEach((r) => Object.assign(r, payload));
          return resolve({ error: null });
        }
        if (op === 'delete') {
          tables[table] = rows().filter((r) => !match(r));
          return resolve({ error: null });
        }
        return resolve({ data: rows().filter(match), error: null });
      },
    };
    return api;
  }
  db.from = builder;
  db.auth = { admin: { getUserById: async (id) => ({ data: { user: { email: `${id}@mail.test` } } }) } };
  return db;
}

const club = (policy) => ({ clubs: [{ id: 'c1', owner_user_id: 'owner', join_policy: policy }], club_members: [], club_join_requests: [] });

describe('clubJoin', () => {
  it('normaliza la política (por defecto, solo invitación)', () => {
    expect(normalizeJoinPolicy('OPEN')).toBe('open');
    expect(normalizeJoinPolicy(undefined)).toBe('invite');
    expect(normalizeJoinPolicy('x')).toBe('invite');
  });

  it('entrada libre: alta inmediata como miembro', async () => {
    const db = fakeDb(club('open'));
    expect(await joinOrRequest(db, 'c1', 'u1')).toEqual({ status: 'joined' });
    expect(db.tables.club_members).toEqual([expect.objectContaining({ club_id: 'c1', user_id: 'u1', role: 'member' })]);
    expect(await joinOrRequest(db, 'c1', 'u1')).toEqual({ status: 'member' });
    expect(await viewerMembership(db, 'c1', 'u1')).toEqual({ is_member: true, request_status: null });
  });

  it('solo invitación: rechaza con 403', async () => {
    const db = fakeDb(club('invite'));
    await expect(joinOrRequest(db, 'c1', 'u1')).rejects.toMatchObject({ status: 403 });
  });

  it('con aprobación: solicitud, listado, aceptación y alta', async () => {
    const db = fakeDb(club('approval'));
    expect(await joinOrRequest(db, 'c1', 'u1', ' Hola ')).toEqual({ status: 'pending' });
    expect(await joinOrRequest(db, 'c1', 'u1')).toEqual({ status: 'pending' });
    expect(db.tables.club_join_requests).toHaveLength(1);
    expect(db.tables.club_join_requests[0].message).toBe('Hola');
    expect(await viewerMembership(db, 'c1', 'u1')).toEqual({ is_member: false, request_status: 'pending' });

    const pending = await listPendingRequests(db, 'c1');
    expect(pending).toEqual([expect.objectContaining({ user_id: 'u1', email: 'u1@mail.test' })]);

    expect(await decideRequest(db, 'c1', pending[0].id, 'owner', 'approve')).toEqual({ status: 'approved' });
    expect(db.tables.club_members).toEqual([expect.objectContaining({ user_id: 'u1' })]);
    expect(db.tables.club_join_requests[0]).toMatchObject({ status: 'approved', decided_by: 'owner' });
    await expect(decideRequest(db, 'c1', pending[0].id, 'owner', 'approve')).rejects.toMatchObject({ status: 404 });
  });

  it('rechazada: no deja volver a pedir; retirar borra la pendiente', async () => {
    const db = fakeDb(club('approval'));
    await joinOrRequest(db, 'c1', 'u1');
    const [req] = await listPendingRequests(db, 'c1');
    await decideRequest(db, 'c1', req.id, 'owner', 'reject');
    expect(db.tables.club_members).toHaveLength(0);
    expect(await viewerMembership(db, 'c1', 'u1')).toEqual({ is_member: false, request_status: 'rejected' });
    await expect(joinOrRequest(db, 'c1', 'u1')).rejects.toMatchObject({ status: 403 });

    await joinOrRequest(db, 'c1', 'u2');
    await cancelRequest(db, 'c1', 'u2');
    expect(db.tables.club_join_requests.filter((r) => r.user_id === 'u2')).toHaveLength(0);
  });

  it('el propietario cuenta como miembro y un visitante anónimo no', async () => {
    const db = fakeDb(club('open'));
    expect(await viewerMembership(db, 'c1', 'owner')).toEqual({ is_member: true, request_status: null });
    expect(await viewerMembership(db, 'c1', null)).toEqual({ is_member: false, request_status: null });
  });
});
