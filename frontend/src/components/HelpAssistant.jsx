import React, { useEffect, useState, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, MessageCircleQuestion } from 'lucide-react';
import api from '../lib/axios';
import { ChangelogMarkdown } from './ChangelogMarkdown';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';

/**
 * Pregunta abierta a la guía. Si el servidor no tiene el asistente activo no
 * se muestra: el buscador de la página cubre ese caso.
 */
export default function HelpAssistant({ suggestedQuestion = '' }) {
  const { t, i18n } = useTranslation('help');
  const locale = i18n.language?.split('-')[0] || 'es';
  const questionId = useId();
  const [question, setQuestion] = useState('');
  const [edited, setEdited] = useState(false);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(false);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/help/status')
      .then((res) => {
        if (!cancelled) setAvailable(Boolean(res.data?.available));
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  // Lo escrito en el buscador sirve de borrador hasta que se edita la pregunta.
  const value = edited ? question : suggestedQuestion;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed.length < 3) {
      setError(t('assistant.minLength'));
      return;
    }
    setQuestion(value);
    setEdited(true);
    setError(null);
    setAnswer(null);
    setLoading(true);
    try {
      const { data } = await api.post('/help/ask', { question: trimmed, locale });
      if (data?.answer) setAnswer(data.answer);
      else setError(data?.message || t('assistant.genericError'));
    } catch (err) {
      setError(err.response?.data?.error || t('assistant.genericError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="max-w-3xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageCircleQuestion className="size-5 text-primary" aria-hidden />
          {t('assistant.title')}
        </CardTitle>
        <CardDescription>{t('assistant.lead')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          <Label htmlFor={questionId} className="sr-only">{t('assistant.label')}</Label>
          <Textarea
            id={questionId}
            value={value}
            onChange={(e) => {
              setEdited(true);
              setQuestion(e.target.value);
            }}
            placeholder={t('assistant.placeholder')}
            rows={2}
            maxLength={900}
            disabled={loading}
          />
          <Button type="submit" disabled={loading}>
            {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {loading ? t('assistant.searching') : t('assistant.submit')}
          </Button>
        </form>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div aria-live="polite">
          {answer && (
            <div className="rounded-md bg-muted p-4">
              <ChangelogMarkdown>{answer}</ChangelogMarkdown>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
