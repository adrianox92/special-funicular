import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { formatPercent, percent } from '../../../utils/platformMetrics';
import MetricsBarList from './MetricsBarList';

/** Reparto por origen: qué app o qué vía usa la gente. */
export default function MetricsSourcesCard({ title, description, sources = [], labels }) {
  const total = sources.reduce((acc, s) => acc + s.count, 0);
  const rows = sources.map((s) => ({
    key: s.source,
    label: labels[s.source] || s.source,
    value: s.count,
    detail: `${formatPercent(percent(s.count, total))} · ${s.users} ${s.users === 1 ? 'usuario' : 'usuarios'}`,
  }));
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <MetricsBarList rows={rows} max={total} />
      </CardContent>
    </Card>
  );
}
