/**
 * «Para hoy» del dashboard: une en una sola lista, por urgencia, lo que pide algo al usuario.
 * Entradas: respuesta de /dashboard/action-items y /dashboard/maintenance-summary.
 * Devuelve filas neutras (sin textos); la UI decide el copy con `kind` y los datos de cada fila.
 */

export const TODAY_KIND_ORDER = ['competition', 'maintenanceDue', 'lowStock', 'staleCircuit', 'maintenanceStale'];

const MAX_COMPETITIONS = 3;
const MAX_UPCOMING = 3;
const MAX_LOW_STOCK_ROWS = 2;

function vehicleName(row) {
  return [row?.manufacturer, row?.model].filter(Boolean).join(' ');
}

export function buildTodayItems(actionItems, maintenanceSummary) {
  const items = [];
  const actions = actionItems || {};
  const maint = maintenanceSummary || {};

  // 1. Competiciones con tiempos por registrar (la próxima primero).
  const competitions = [];
  const seen = new Set();
  const pushCompetition = (c) => {
    if (!c || c.id == null || seen.has(c.id)) return;
    const remaining = Number(c.times_remaining) || 0;
    if (remaining <= 0) return;
    seen.add(c.id);
    competitions.push({
      key: `competition-${c.id}`,
      kind: 'competition',
      id: c.id,
      name: c.name,
      remaining,
      total: Number(c.total_required_times) || null,
      progress: Number(c.progress_percentage) || 0,
      circuitName: c.circuit_name || null,
    });
  };
  const open = actions.openCompetitionTimings || [];
  const next = actions.nextCompetition;
  // La próxima va primero, completada con los datos de la lista (que trae el total de tiempos).
  if (next) pushCompetition({ ...next, ...(open.find((c) => c.id === next.id) || {}) });
  open.forEach(pushCompetition);
  items.push(...competitions.slice(0, MAX_COMPETITIONS));
  const extraCompetitions = Math.max(0, competitions.length - MAX_COMPETITIONS);

  // 2. Mantenimientos programados en los próximos días.
  const upcoming = maint.upcomingScheduled || [];
  upcoming.slice(0, MAX_UPCOMING).forEach((row) => {
    items.push({
      key: `maintenance-due-${row.vehicle_id}-${row.next_due_at}`,
      kind: 'maintenanceDue',
      vehicleId: row.vehicle_id,
      vehicleName: vehicleName(row),
      maintenanceKind: row.kind || null,
      dueAt: row.next_due_at || null,
    });
  });
  const extraUpcoming = Math.max(0, upcoming.length - MAX_UPCOMING);

  // 3. Stock bajo en inventario.
  const lowStock = actions.lowStockCritical || [];
  if (lowStock.length > MAX_LOW_STOCK_ROWS) {
    items.push({
      key: 'low-stock-group',
      kind: 'lowStock',
      count: lowStock.length,
      names: lowStock.slice(0, 3).map((i) => i.name),
    });
  } else {
    lowStock.forEach((i) => {
      items.push({
        key: `low-stock-${i.id}`,
        kind: 'lowStock',
        count: 1,
        name: i.name,
        quantity: i.quantity,
        minStock: i.min_stock,
      });
    });
  }

  // 4. Coches sin rodar en el circuito habitual.
  const stale = actions.staleVehiclesAtUsualCircuit || [];
  if (actions.usualCircuit && stale.length) {
    items.push({
      key: 'stale-circuit',
      kind: 'staleCircuit',
      circuitName: actions.usualCircuit.name,
      days: actions.staleDaysThreshold ?? 60,
      count: stale.length,
      vehicles: stale.slice(0, 2).map((v) => ({ id: v.id, name: vehicleName(v), daysSince: v.days_since })),
    });
  }

  // 5. Coches sin revisión reciente.
  const staleMaintTotal = Number(maint.vehiclesWithoutRecentMaintenanceTotal) || 0;
  if (staleMaintTotal > 0) {
    const rows = maint.vehiclesWithoutRecentMaintenance || [];
    items.push({
      key: 'maintenance-stale',
      kind: 'maintenanceStale',
      count: staleMaintTotal,
      names: rows.slice(0, 2).map(vehicleName).filter(Boolean),
    });
  }

  return { items, hiddenCount: extraCompetitions + extraUpcoming };
}
