import { buildTodayItems } from '../../utils/dashboardToday';

describe('buildTodayItems', () => {
  test('sin datos devuelve una lista vacía', () => {
    expect(buildTodayItems(null, null)).toEqual({ items: [], hiddenCount: 0 });
  });

  test('ordena por urgencia y no repite la próxima competición', () => {
    const actions = {
      nextCompetition: { id: 1, name: 'A', times_remaining: 3, progress_percentage: 50 },
      openCompetitionTimings: [
        { id: 1, name: 'A', times_remaining: 3, total_required_times: 6, progress_percentage: 50 },
        { id: 2, name: 'B', times_remaining: 0, total_required_times: 6, progress_percentage: 100 },
      ],
      usualCircuit: { name: 'Club' },
      staleVehiclesAtUsualCircuit: [{ id: 9, manufacturer: 'Ninco', model: 'R8', days_since: 70 }],
      staleDaysThreshold: 60,
      lowStockCritical: [{ id: 5, name: 'Neumáticos', quantity: 1, min_stock: 4 }],
    };
    const maint = {
      upcomingScheduled: [{ vehicle_id: 3, manufacturer: 'Slot.it', model: 'LC2', kind: 'cleaning', next_due_at: '2026-12-23' }],
      vehiclesWithoutRecentMaintenanceTotal: 4,
      vehiclesWithoutRecentMaintenance: [{ id: 9, manufacturer: 'Ninco', model: 'R8' }],
    };

    const { items } = buildTodayItems(actions, maint);
    expect(items.map((i) => i.kind)).toEqual([
      'competition',
      'maintenanceDue',
      'lowStock',
      'staleCircuit',
      'maintenanceStale',
    ]);
    expect(items[0]).toMatchObject({ id: 1, remaining: 3, total: 6 });
    expect(items[3]).toMatchObject({ circuitName: 'Club', count: 1 });
    expect(items[4]).toMatchObject({ count: 4, names: ['Ninco R8'] });
  });

  test('agrupa el stock bajo y limita competiciones', () => {
    const comps = [1, 2, 3, 4, 5].map((id) => ({ id, name: `C${id}`, times_remaining: 1, total_required_times: 2 }));
    const { items, hiddenCount } = buildTodayItems(
      {
        openCompetitionTimings: comps,
        lowStockCritical: [1, 2, 3].map((id) => ({ id, name: `P${id}`, quantity: 0, min_stock: 2 })),
      },
      {},
    );
    expect(items.filter((i) => i.kind === 'competition')).toHaveLength(3);
    expect(hiddenCount).toBe(2);
    const low = items.filter((i) => i.kind === 'lowStock');
    expect(low).toHaveLength(1);
    expect(low[0]).toMatchObject({ count: 3, names: ['P1', 'P2', 'P3'] });
  });
});
