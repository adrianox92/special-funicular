import React from 'react';
import { ClipboardList, Flag, Trophy } from 'lucide-react';

const SECTIONS = [
  { value: 'setup', icon: ClipboardList },
  { value: 'race', icon: Flag },
  { value: 'results', icon: Trophy },
];

export function buildCompetitionSectionOptions(t) {
  return SECTIONS.map(({ value, icon: Icon }) => ({
    value,
    label: t(`detail.sections.${value}`),
    trigger: (
      <>
        <Icon className="size-4 shrink-0" />
        {t(`detail.sections.${value}`)}
      </>
    ),
  }));
}
