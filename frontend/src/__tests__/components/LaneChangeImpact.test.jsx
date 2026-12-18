import React from 'react';
import { render, screen } from '@testing-library/react';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (opts ? `${key} ${JSON.stringify(opts)}` : key),
  }),
}));

jest.mock('../../data/componentTypes', () => ({
  getVehicleComponentTypeLabel: (type) => ({ pinion: 'Piñón', other: 'Otros' }[type] || type),
}));

jest.mock('../../utils/formatUtils', () => ({ getIntlLocale: () => 'es-ES' }));

import LaneChangeImpact from '../../components/LaneChangeImpact';

const snap = (teeth, extra = []) => JSON.stringify([{ component_type: 'pinion', element: 'Sloting', teeth }, ...extra]);

describe('LaneChangeImpact', () => {
  it('muestra solo lo que cambió y el resultado de cada carril', () => {
    const timings = [
      { id: 1, timing_date: '2026-01-01', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(11), best_lap_timestamp: 8.5 },
      { id: 2, timing_date: '2026-01-01', circuit_id: 'c1', circuit: 'Club', lane: '2', setup_snapshot: snap(11), best_lap_timestamp: 8.6 },
      { id: 3, timing_date: '2026-01-05', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(12, [{ component_type: 'other', element: 'Correa' }]), best_lap_timestamp: 8.2 },
      { id: 4, timing_date: '2026-01-05', circuit_id: 'c1', circuit: 'Club', lane: '2', setup_snapshot: snap(12, [{ component_type: 'other', element: 'Correa' }]), best_lap_timestamp: 8.7 },
    ];
    render(<LaneChangeImpact timings={timings} />);
    expect(screen.getByText('Piñón: 11T → 12T')).toBeInTheDocument();
    expect(screen.getByText(/analysis.laneImpact.itemAdded.*Correa/)).toBeInTheDocument();
    expect(screen.getByText('−0.300 s')).toBeInTheDocument();
    expect(screen.getByText('+0.100 s')).toBeInTheDocument();
    expect(screen.getAllByText(/changeOn/)).toHaveLength(1);
  });

  it('muestra un estado vacío si ningún carril tiene cambios comparables', () => {
    const timings = [
      { id: 1, timing_date: '2026-01-01', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(11), best_lap_timestamp: 8.5 },
      { id: 2, timing_date: '2026-01-05', circuit_id: 'c1', circuit: 'Club', lane: '2', setup_snapshot: snap(12), best_lap_timestamp: 8.2 },
    ];
    render(<LaneChangeImpact timings={timings} />);
    expect(screen.getByText('analysis.laneImpact.empty')).toBeInTheDocument();
  });
});
