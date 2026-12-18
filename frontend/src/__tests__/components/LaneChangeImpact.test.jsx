import React from 'react';
import { render, screen } from '@testing-library/react';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (opts ? `${key} ${JSON.stringify(opts)}` : key),
  }),
}));

jest.mock('../../data/componentTypes', () => ({
  getVehicleComponentTypeLabel: (type) => ({ pinion: 'Piñón', motor: 'Motor' }[type] || type),
}));

jest.mock('../../utils/formatUtils', () => ({ getIntlLocale: () => 'es-ES' }));

import LaneChangeImpact from '../../components/LaneChangeImpact';

const snap = (teeth) => JSON.stringify([{ component_type: 'pinion', element: 'Sloting', teeth }]);

describe('LaneChangeImpact', () => {
  it('muestra el cambio que mejoró la mejor vuelta en cada carril', () => {
    const timings = [
      { id: 1, timing_date: '2026-01-01', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(11), best_lap_timestamp: 8.5 },
      { id: 2, timing_date: '2026-01-05', circuit_id: 'c1', circuit: 'Club', lane: '1', setup_snapshot: snap(12), best_lap_timestamp: 8.2 },
    ];
    render(<LaneChangeImpact timings={timings} />);
    expect(screen.getByText(/analysis\.laneImpact\.laneHeading.*Club/)).toBeInTheDocument();
    expect(screen.getByText(/analysis\.laneImpact\.bestChange/)).toHaveTextContent('Piñón: Sloting (11T) → Sloting (12T)');
    expect(screen.getByText('−0.300 s')).toBeInTheDocument();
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
