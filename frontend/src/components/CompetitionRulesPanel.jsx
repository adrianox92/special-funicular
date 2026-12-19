import React, { useState, useEffect } from 'react';
import { Trophy, Plus, Pencil, Trash2, AlertTriangle, Settings, Wand2, Bookmark } from 'lucide-react';
import axios from '../lib/axios';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader } from './ui/card';
import { Badge } from './ui/badge';
import { Alert, AlertDescription } from './ui/alert';
import { Spinner } from './ui/spinner';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import RuleFormModal from './RuleFormModal';
import TemplatesDrawer from './TemplatesDrawer';
import { useTranslation } from 'react-i18next';

const CompetitionRulesPanel = ({ competitionId, leagueId, onRuleChange, readOnly = false }) => {
  const { t } = useTranslation('competitions');
  const [rules, setRules] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [showTemplatesDrawer, setShowTemplatesDrawer] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [competition, setCompetition] = useState(null);
  const [timesRegistered, setTimesRegistered] = useState(0);
  const [deleteConfirm, setDeleteConfirm] = useState({ open: false, ruleId: null });
  const [saveTemplateConfirm, setSaveTemplateConfirm] = useState({ open: false, ruleId: null, name: '' });
  const [savingTemplate, setSavingTemplate] = useState(false);

  useEffect(() => {
    if (competitionId) {
      axios.get(`/competitions/${competitionId}`).then((res) => {
        setCompetition(res.data);
        setCategories(Array.isArray(res.data?.categories) ? res.data.categories : []);
      }).catch(() => {});
      axios.get(`/competitions/${competitionId}/progress`).then(res => setTimesRegistered(res.data.times_registered || 0)).catch(() => setTimesRegistered(0));
    } else if (leagueId) {
      setCompetition(null);
      setCategories([]);
      setTimesRegistered(0);
    }
  }, [competitionId, leagueId]);

  const loadRules = async () => {
    if (!leagueId && !competitionId) {
      setRules([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const url = leagueId
        ? `/competition-rules/league/${leagueId}`
        : `/competition-rules/competition/${competitionId}`;
      const response = await axios.get(url);
      setRules(response.data);
      setError(null);
    } catch (err) {
      console.error('Error al cargar reglas:', err);
      setError(t('rules.loadError'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRules();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [competitionId, leagueId]);

  const openRuleModal = (rule = null) => {
    setEditingRule(rule);
    setShowRuleModal(true);
  };

  const handleDelete = (ruleId) => {
    setDeleteConfirm({ open: true, ruleId });
  };

  const confirmDelete = async () => {
    if (!deleteConfirm.ruleId) return;
    try {
      await axios.delete(`/competition-rules/${deleteConfirm.ruleId}`);
      setDeleteConfirm({ open: false, ruleId: null });
      loadRules();
      onRuleChange?.();
    } catch (err) {
      console.error('Error al eliminar regla:', err);
      toast.error(t('rules.deleteError'));
    }
  };

  const confirmSaveAsTemplate = async () => {
    if (!saveTemplateConfirm.ruleId || !saveTemplateConfirm.name.trim()) return;
    try {
      setSavingTemplate(true);
      await axios.post(`/competition-rules/${saveTemplateConfirm.ruleId}/save-as-template`, {
        name: saveTemplateConfirm.name.trim(),
      });
      setSaveTemplateConfirm({ open: false, ruleId: null, name: '' });
      toast.success(t('rules.templateSaved'));
    } catch (err) {
      console.error('Error al guardar plantilla:', err);
      toast.error(err.response?.data?.error || t('rules.templateSaveError'));
    } finally {
      setSavingTemplate(false);
    }
  };

  const getRuleTypeDescription = (type) => {
    switch (type) {
      case 'per_round': return t('rules.types.per_round');
      case 'final': return t('rules.types.final');
      case 'power_stage': return t('rules.types.power_stage');
      default: return type;
    }
  };

  const getRuleTypeVariant = (type) => {
    switch (type) {
      case 'per_round': return 'default';
      case 'final': return 'secondary';
      case 'power_stage': return 'destructive';
      case 'best_time_per_round': return 'outline';
      default: return 'secondary';
    }
  };

  const getCategoryName = (categoryId) => {
    if (!categoryId) return null;
    const cat = categories.find((c) => c.id === categoryId);
    return cat ? cat.name : null;
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <h6 className="font-semibold flex items-center gap-2">
            <Trophy className="size-4" />
            {t('rules.title')}
          </h6>
        </CardHeader>
        <CardContent className="text-center py-8">
          <Spinner className="size-6 mx-auto mb-2" />
          <p className="text-muted-foreground text-sm">{t('rules.loading')}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <h6 className="font-semibold flex items-center gap-2">
            <Trophy className="size-4" />
            {t('rules.titleCount', { count: rules.length })}
          </h6>
          {!readOnly && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowTemplatesDrawer(true)}
                disabled={!leagueId && timesRegistered > 0}
                className="flex items-center gap-1"
              >
                <Wand2 className="size-4" />
                {t('rules.applyTemplate')}
              </Button>
              <Button
                size="sm"
                onClick={() => openRuleModal()}
                disabled={!leagueId && timesRegistered > 0}
                className="flex items-center gap-1"
              >
                <Plus className="size-4" />
                {t('rules.newRule')}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {!readOnly && !leagueId && timesRegistered > 0 && (
            <Alert variant="destructive" className="mb-4">
              <AlertTriangle className="size-4" />
              <AlertDescription>
                {t('rules.lockedByTimings')}
              </AlertDescription>
            </Alert>
          )}

          {rules.length === 0 ? (
            <div className="text-center py-8">
              <Trophy className="size-8 mx-auto text-muted-foreground mb-3" />
              <p className="text-muted-foreground mb-4">{t('rules.empty')}</p>
              {!readOnly && (
                <div className="flex gap-2 justify-center flex-wrap">
                  <Button variant="outline" size="sm" onClick={() => setShowTemplatesDrawer(true)} className="flex items-center gap-1">
                    <Wand2 className="size-4" />
                    {t('rules.applyTemplate')}
                  </Button>
                  <Button size="sm" onClick={() => openRuleModal()} className="flex items-center gap-1">
                    <Plus className="size-4" />
                    {t('rules.createFirst')}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className="rounded-lg border p-4 space-y-2"
                >
                  <div className="flex justify-between items-start gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <Badge variant={getRuleTypeVariant(rule.rule_type)}>
                          {getRuleTypeDescription(rule.rule_type)}
                        </Badge>
                        {rule.use_bonus_best_lap && (
                          <Badge variant="secondary" className="flex items-center gap-1 w-fit">
                            <Settings className="size-3" />
                            {t('rules.bonus')}
                          </Badge>
                        )}
                        {getCategoryName(rule.category_id) ? (
                          <Badge variant="outline">{getCategoryName(rule.category_id)}</Badge>
                        ) : (
                          <Badge variant="outline">{t('rules.global')}</Badge>
                        )}
                        {rule.rule_type === 'power_stage' && Array.isArray(rule.target_rounds) && rule.target_rounds.length > 0 && (
                          <Badge variant="outline">
                            {t('rules.rounds', { list: rule.target_rounds.join(', ') })}
                          </Badge>
                        )}
                      </div>
                      {rule.description && (
                        <p className="text-sm text-muted-foreground">{rule.description}</p>
                      )}
                    </div>
                    {!readOnly && (
                      <div className="flex gap-2 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSaveTemplateConfirm({ open: true, ruleId: rule.id, name: rule.description || '' })}
                          title={t('rules.saveAsTemplate')}
                        >
                          <Bookmark className="size-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openRuleModal(rule)}
                          disabled={!leagueId && timesRegistered > 0}
                          title={t('rules.edit')}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => handleDelete(rule.id)}
                          disabled={!leagueId && timesRegistered > 0}
                          title={t('rules.delete')}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {rule.rule_type === 'best_time_per_round' ? (
                      <Badge variant="secondary">
                        {t('rules.ptsBestLap', { points: rule.points_structure?.points })}
                      </Badge>
                    ) : (
                      Object.entries(rule.points_structure || {})
                        .sort(([a], [b]) => parseInt(a) - parseInt(b))
                        .map(([pos, pts]) => (
                          <Badge key={pos} variant="secondary">{t('rules.ptsPosition', { pos, pts })}</Badge>
                        ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {!readOnly && (
      <AlertDialog open={deleteConfirm.open} onOpenChange={(open) => !open && setDeleteConfirm({ open: false, ruleId: null })}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('rules.deleteConfirmTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('rules.deleteConfirmText')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('timingsPage.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t('timingsPage.deleteConfirm.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      )}

      {!readOnly && (
      <AlertDialog
        open={saveTemplateConfirm.open}
        onOpenChange={(open) => !open && setSaveTemplateConfirm({ open: false, ruleId: null, name: '' })}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('rules.saveAsTemplate')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('rules.saveAsTemplateText')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="template-name">{t('rules.templateName')}</Label>
            <Input
              id="template-name"
              value={saveTemplateConfirm.name}
              onChange={(e) => setSaveTemplateConfirm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder={t('rules.templateNamePlaceholder')}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingTemplate}>{t('timingsPage.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmSaveAsTemplate}
              disabled={savingTemplate || !saveTemplateConfirm.name.trim()}
            >
              {savingTemplate ? t('timingsPage.saving') : t('rules.saveTemplate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      )}

      {!readOnly && (
      <RuleFormModal
        show={showRuleModal}
        onHide={() => setShowRuleModal(false)}
        rule={editingRule}
        competitionId={competitionId}
        leagueId={leagueId}
        categories={categories}
        totalRounds={competition?.rounds || 1}
        onSave={() => {
          loadRules();
          onRuleChange?.();
        }}
        disabled={!leagueId && timesRegistered > 0}
      />
      )}

      {!readOnly && (
      <TemplatesDrawer
        show={showTemplatesDrawer}
        onHide={() => setShowTemplatesDrawer(false)}
        competitionId={competitionId}
        leagueId={leagueId}
        categories={categories}
        onTemplateApplied={() => {
          loadRules();
          onRuleChange?.();
        }}
        disabled={!leagueId && timesRegistered > 0}
      />
      )}
    </>
  );
};

export default CompetitionRulesPanel;
