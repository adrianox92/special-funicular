import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileSpreadsheet, FileText, Share2, Table2 } from 'lucide-react';
import { toast } from 'sonner';
import axios from '../../../lib/axios';
import { Button } from '../../ui/button';
import { downloadBlob, exportFilename } from './timingUtils';
import SocialShareDialog from '../SocialShareDialog';

const FORMATS = [
  { key: 'csv', ext: 'csv', icon: FileSpreadsheet },
  { key: 'pdf', ext: 'pdf', icon: FileText },
  { key: 'xlsx', ext: 'xlsx', icon: Table2 },
  { key: 'social', icon: Share2, needsComplete: true },
];

/**
 * Botones de exportación. CSV, PDF y Excel están siempre disponibles (si faltan tiempos, el PDF sale
 * marcado como provisional); la imagen para redes (historia o publicación) solo con todos los tiempos.
 */
export default function ExportButtons({ competition, complete = true, className = 'flex flex-wrap gap-2' }) {
  const { t } = useTranslation('competitions');
  const [socialOpen, setSocialOpen] = useState(false);
  const handle = async (fmt) => {
    if (fmt.key === 'social') {
      setSocialOpen(true);
      return;
    }
    try {
      const response = await axios.get(`/competitions/${competition.id}/export/${fmt.key}`, { responseType: 'blob' });
      downloadBlob(response.data, exportFilename(competition.name, fmt.ext, fmt.suffix));
    } catch (err) {
      console.error(`Error al exportar ${fmt.key}:`, err);
      toast.error(t('export.error', { format: t(`export.formats.${fmt.key}`) }));
    }
  };
  return (
    <div className={className}>
      {FORMATS.filter((fmt) => complete || !fmt.needsComplete).map((fmt) => {
        const Icon = fmt.icon;
        return (
          <Button key={fmt.key} variant="outline" onClick={() => handle(fmt)}>
            <Icon className="size-4" />
            {t(`export.formats.${fmt.key}`)}
          </Button>
        );
      })}
      {complete && (
        <SocialShareDialog
          open={socialOpen}
          onOpenChange={setSocialOpen}
          dataUrl={`/competitions/${competition.id}/export/social-data`}
        />
      )}
    </div>
  );
}
