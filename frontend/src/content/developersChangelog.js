/**
 * Changelog público de Slot Database API.
 * Añade una entrada nueva al principio; las claves `noteKeys` viven en
 * `frontend/src/i18n/locales/{es,en,de,it}/developers.json` → changelog.
 */
export const DEVELOPERS_CHANGELOG = [
  {
    version: '1.1.0',
    date: '2026-09-24',
    titleKey: 'v11Title',
    noteKeys: [
      'v11NoteIdempotency',
      'v11NoteRateLimit',
      'v11NoteMultiKey',
      'v11NoteClubKey',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-09-24',
    titleKey: 'v1Title',
    noteKeys: [
      'v1NoteLaunch',
      'v1NoteSwagger',
      'v1NoteModes',
      'v1NoteMembers',
      'v1NoteVehicleId',
      'v1NoteExternals',
    ],
  },
];
