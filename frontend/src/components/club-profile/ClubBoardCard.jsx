import React from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Link as LinkIcon, Megaphone, Pin } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { toIntlLocale } from '../../i18n/localeUtils';

function snippet(text, max = 180) {
  const s = String(text || '').trim();
  if (!s) return null;
  return s.length <= max ? s : `${s.slice(0, max).trim()}…`;
}

function formatDate(iso, locale) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(toIntlLocale(locale), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Tablón público: avisos fijados primero, con enlaces y documentos. */
export default function ClubBoardCard({ items = [] }) {
  const { t, i18n } = useTranslation('clubs');
  if (items.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Megaphone className="size-5 text-red-600" />
          {t('publicProfile.boardTitle')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-3">
          {items.map((item) => {
            const body = snippet(item.body);
            const published = formatDate(item.created_at, i18n.language);
            return (
              <li key={item.id} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium leading-tight">{item.title}</p>
                  {item.pinned ? (
                    <Badge variant="secondary" className="shrink-0 gap-1 text-xs">
                      <Pin className="size-3" />
                      {t('publicProfile.pinned')}
                    </Badge>
                  ) : null}
                </div>
                {body ? <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{body}</p> : null}
                {item.link_url || item.document_url ? (
                  <div className="mt-2 flex flex-col gap-1.5 text-sm">
                    {item.link_url ? (
                      <a
                        href={item.link_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-primary underline-offset-4 hover:underline"
                      >
                        <LinkIcon className="size-4 shrink-0" />
                        <span className="truncate">{item.link_label || item.link_url}</span>
                      </a>
                    ) : null}
                    {item.document_url ? (
                      <a
                        href={item.document_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-primary underline-offset-4 hover:underline"
                      >
                        <FileText className="size-4 shrink-0" />
                        {item.document_label || t('publicProfile.document')}
                      </a>
                    ) : null}
                  </div>
                ) : null}
                {published ? (
                  <p className="mt-2 text-xs text-muted-foreground">{t('publicProfile.publishedOn', { date: published })}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
