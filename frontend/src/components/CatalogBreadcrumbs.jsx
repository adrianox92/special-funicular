import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../hooks/useLocale';
import { localizePath } from '../i18n/localeUtils';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from './ui/breadcrumb';

// CJS module: named ESM imports fail in CRA production webpack ("Attempted import error").
const { catalogBrandPath } = require('../utils/catalogSeoCopy');

/** Inicio › Catálogo › Marca › Modelo, en la ficha pública del catálogo. */
export default function CatalogBreadcrumbs({ item }) {
  const { t } = useTranslation('catalog');
  const { locale } = useLocale();
  const links = [
    { to: localizePath(locale, '/'), label: t('detail.home') },
    { to: localizePath(locale, '/catalogo'), label: t('detail.catalog') },
    item.manufacturer && { to: catalogBrandPath(item, locale), label: item.manufacturer },
  ].filter(Boolean);

  return (
    <Breadcrumb aria-label={t('detail.breadcrumbAria')}>
      <BreadcrumbList>
        {links.map((link) => (
          <React.Fragment key={link.to}>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to={link.to}>{link.label}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
          </React.Fragment>
        ))}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="min-w-0 break-words">
            {item.model_name || item.reference}
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
