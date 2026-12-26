import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '../../i18n';
import i18n from 'i18next';
import StartGridPanel from '../../components/competition/grid/StartGridPanel';

const PILOTS = [
  { id: 'a', driver_name: 'Ana', category_id: 'x' },
  { id: 'b', driver_name: 'Bea', category_id: 'y' },
  { id: 'c', driver_name: 'Carlos', category_id: 'x' },
];
const COMPETITION = { status: 'published', heat_mode: 'SIMULTANEOUS', num_lanes: 4 };

function Harness({ competition = COMPETITION, grid, pilots = PILOTS, onSave = () => {} }) {
  const [state, setState] = useState({ list: pilots, grid });
  return (
    <StartGridPanel
      competition={{ ...competition, start_grid: state.grid }}
      participants={state.list}
      categoryName={(id) => (id === 'x' ? 'GT3' : 'Clásicos')}
      canManage
      onChange={(list, next) => {
        setState({ list, grid: next });
        onSave(list, next);
      }}
      onOpenSettings={() => {}}
    />
  );
}

const order = (onSave) => onSave.mock.calls.at(-1)[0].map((p) => p.id).join('');

beforeAll(() => i18n.changeLanguage('es'));

test('elegir uno a uno ordena según se tocan los pilotos', () => {
  const onSave = jest.fn();
  render(<Harness onSave={onSave} />);
  fireEvent.click(screen.getByRole('button', { name: 'Elegir uno a uno' }));
  fireEvent.click(screen.getByRole('button', { name: /Carlos/ }));
  fireEvent.click(screen.getByRole('button', { name: /Bea/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
  expect(order(onSave)).toBe('cba');
});

test('ordenar por categoría junta los bloques', () => {
  const onSave = jest.fn();
  render(<Harness onSave={onSave} />);
  fireEvent.click(screen.getByRole('switch', { name: 'Ordenar por categoría' }));
  expect(order(onSave)).toBe('acb');
  fireEvent.click(screen.getByRole('button', { name: 'Bajar GT3' }));
  expect(order(onSave)).toBe('bac');
});

test('la clasificatoria guarda tiempos y aplica el orden inverso', () => {
  const onSave = jest.fn();
  render(<Harness onSave={onSave} grid={{ order_mode: 'qualifying', qualifying_order: 'slowest' }} />);
  const type = (name, value) => {
    const input = screen.getByLabelText(`Tiempo de clasificatoria de ${name}`);
    fireEvent.change(input, { target: { value } });
    fireEvent.blur(input);
  };
  type('Ana', '8412');
  type('Bea', '9100');
  type('Carlos', '8800');
  expect(onSave.mock.calls.at(-1)[0].map((p) => p.qualifying_time_ms)).toEqual([8412, 9100, 8800]);
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar orden de la clasificatoria' }));
  expect(order(onSave)).toBe('bca');
});

test('con la carrera empezada solo se puede mirar', () => {
  render(<Harness competition={{ ...COMPETITION, status: 'running' }} />);
  expect(screen.getByText('La parrilla se bloquea al empezar la carrera.')).toBeInTheDocument();
  expect(screen.queryByRole('switch')).toBeNull();
  expect(screen.getByText('Manga 1')).toBeInTheDocument();
  expect(screen.getByText('Carril 3')).toBeInTheDocument();
});

test('si no corren a la vez, manda a Ajustes en lugar de mostrar mangas', () => {
  render(<Harness competition={{ status: 'published', heat_mode: 'RALLY', num_lanes: 4 }} />);
  expect(screen.queryByText('Manga 1')).toBeNull();
  expect(screen.getByRole('button', { name: 'Abrir Ajustes' })).toBeInTheDocument();
});
