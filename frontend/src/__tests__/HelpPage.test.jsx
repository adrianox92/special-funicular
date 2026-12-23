import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import i18n from '../i18n';
import HelpPage from '../pages/HelpPage';
import api from '../lib/axios';

jest.mock('../lib/axios', () => ({ __esModule: true, default: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { email: 'piloto@example.com' } }) }));
jest.mock('../components/ChangelogMarkdown', () => ({
  ChangelogMarkdown: ({ children }) => <div>{children}</div>,
}));

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: () => mockNavigate,
}));

const renderAt = (url) => render(<MemoryRouter initialEntries={[url]}><HelpPage /></MemoryRouter>);

beforeAll(() => i18n.changeLanguage('es'));

beforeEach(() => {
  api.get.mockResolvedValue({ data: { available: false } });
});

test('la portada muestra los temas y no el asistente si no está disponible', async () => {
  renderAt('/help');
  expect(screen.getByRole('heading', { name: 'Tu colección' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Clubes' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Administración' })).not.toBeInTheDocument();
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/help/status'));
  expect(screen.queryByText('Pregunta al asistente')).not.toBeInTheDocument();
});

test('un enlace a una pregunta la abre', async () => {
  renderAt('/help?tema=tiempos&pregunta=importar-tiempos');
  expect(screen.getByRole('heading', { name: 'Tiempos' })).toBeInTheDocument();
  expect(screen.getByText(/Hay una plantilla para descargar/)).toBeInTheDocument();
  await waitFor(() => expect(api.get).toHaveBeenCalled());
});

test('los enlaces antiguos con ancla siguen funcionando', async () => {
  renderAt('/help#perfil');
  await waitFor(() =>
    expect(mockNavigate).toHaveBeenCalledWith('/help?tema=configuracion', { replace: true }));
});

test('buscar muestra respuestas y permite abrirlas', async () => {
  renderAt('/help');
  const input = screen.getByLabelText('Buscar en la ayuda');
  fireEvent.change(input, { target: { value: 'importar coches' } });
  fireEvent.click(screen.getByRole('button', { name: /importar mi colección/ }));
  expect(screen.getByText(/Solo son obligatorias la marca y el modelo/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'zzzz' } });
  expect(screen.getByRole('status')).toHaveTextContent('No hay respuestas para «zzzz»');
  await waitFor(() => expect(api.get).toHaveBeenCalled());
});

test('el asistente usa lo buscado como pregunta', async () => {
  api.get.mockResolvedValue({ data: { available: true } });
  api.post.mockResolvedValue({ data: { answer: 'Respuesta de prueba' } });
  renderAt('/help');
  await screen.findByText('Pregunta al asistente');
  fireEvent.change(screen.getByLabelText('Buscar en la ayuda'), { target: { value: 'zzzz' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preguntar' }));
  expect(await screen.findByText('Respuesta de prueba')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/help/ask', { question: 'zzzz', locale: 'es' });
});
