import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Info } from 'lucide-react';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

const COLLAPSE_AT = 320;

/** «Sobre el club» con «Leer más» para descripciones largas. */
export default function ClubAboutCard({ description }) {
  const { t } = useTranslation('clubs');
  const [expanded, setExpanded] = useState(false);
  const text = String(description || '').trim();
  const long = text.length > COLLAPSE_AT;
  const shown = long && !expanded ? `${text.slice(0, COLLAPSE_AT).trimEnd()}…` : text;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Info className="size-5 text-red-600" />
          {t('publicProfile.about')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {text ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{shown}</p>
        ) : (
          <p className="text-sm italic text-muted-foreground">{t('publicProfile.noDescription')}</p>
        )}
        {long ? (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setExpanded((v) => !v)}>
            {expanded ? t('publicProfile.readLess') : t('publicProfile.readMore')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
