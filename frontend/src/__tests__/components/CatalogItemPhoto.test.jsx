import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import CatalogItemPhoto from '../../components/CatalogItemPhoto';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));

describe('CatalogItemPhoto', () => {
  test('no se amplía al pasar el ratón, solo al pulsar, y se cierra con Escape', () => {
    render(<CatalogItemPhoto src="/foto.webp" alt="Coche" title="GT40" />);
    const trigger = screen.getByRole('button', { name: 'detail.zoomImage' });

    fireEvent.mouseEnter(trigger);
    fireEvent.mouseOver(trigger);
    fireEvent.focus(trigger);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'GT40' });
    expect(dialog.querySelector('img')).toHaveAttribute('src', '/foto.webp');

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  test('sin foto usa la imagen por defecto y no ofrece ampliar', () => {
    render(<CatalogItemPhoto src="" alt="Coche" title="GT40" />);
    expect(screen.getByAltText('detail.noImage')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('muestra el autor solo cuando lo hay', () => {
    const { rerender } = render(<CatalogItemPhoto src="/foto.webp" alt="Coche" title="GT40" />);
    expect(screen.queryByText('detail.imageCredit')).not.toBeInTheDocument();
    rerender(<CatalogItemPhoto src="/foto.webp" alt="Coche" title="GT40" credit="Ana" />);
    expect(screen.getByText('detail.imageCredit')).toBeInTheDocument();
  });
});
