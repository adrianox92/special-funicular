import React, { useState, useEffect } from 'react';
import { Trophy, Plus, Trash2, Save, X } from 'lucide-react';
import axios from '../lib/axios';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Alert, AlertDescription } from './ui/alert';
import { Switch } from './ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Spinner } from './ui/spinner';
import { useTranslation } from 'react-i18next';

const DEFAULT_FORM_DATA = {
  name: '',
  rule_type: 'per_round',
  description: '',
  points_structure: { "1": 10, "2": 8, "3": 6, "4": 4, "5": 2 },
  use_bonus_best_lap: false,
  category_id: '',
  target_rounds: [],
};

const RuleFormModal = ({
  show,
  onHide,
  rule,
  competitionId,
  leagueId,
  categories = [],
  totalRounds = 1,
  onSave,
  disabled = false,
  templateMode = false,
}) => {
  const { t } = useTranslation('competitions');
  const [formData, setFormData] = useState(DEFAULT_FORM_DATA);
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const isTemplateOnly = templateMode === true;

  useEffect(() => {
    if (show) {
      if (rule) {
        setFormData({
          name: rule.name || '',
          rule_type: rule.rule_type,
          description: rule.description || '',
          points_structure: rule.points_structure,
          use_bonus_best_lap: rule.use_bonus_best_lap || false,
          category_id: rule.category_id || '',
          target_rounds: Array.isArray(rule.target_rounds) ? rule.target_rounds : [],
        });
      } else {
        setFormData(DEFAULT_FORM_DATA);
      }
      setSaveAsTemplate(false);
      setError(null);
    }
  }, [show, rule]);

  const updatePointsStructure = (position, points) => {
    const newStructure = { ...formData.points_structure };
    if (points === '' || points === null) {
      delete newStructure[position];
    } else {
      newStructure[position] = parseInt(points) || 0;
    }
    setFormData({ ...formData, points_structure: newStructure });
  };

  const addPosition = () => {
    const positions = Object.keys(formData.points_structure).map(Number);
    const nextPosition = positions.length > 0 ? Math.max(...positions) + 1 : 1;
    setFormData({
      ...formData,
      points_structure: { ...formData.points_structure, [nextPosition]: 0 }
    });
  };

  const removePosition = (position) => {
    const newStructure = { ...formData.points_structure };
    delete newStructure[position];
    setFormData({ ...formData, points_structure: newStructure });
  };

  const toggleTargetRound = (round) => {
    const current = formData.target_rounds || [];
    const next = current.includes(round)
      ? current.filter((r) => r !== round)
      : [...current, round].sort((a, b) => a - b);
    setFormData({ ...formData, target_rounds: next });
  };

  const getRuleTypeDescription = () => {
    switch (formData.rule_type) {
      case 'per_round':
        return t('ruleForm.typeHelp.per_round');
      case 'final':
        return t('ruleForm.typeHelp.final');
      case 'power_stage':
        return t('ruleForm.typeHelp.power_stage');
      default:
        return '';
    }
  };

  const buildRulePayload = (isTemplate) => ({
    name: isTemplate ? formData.name.trim() : undefined,
    rule_type: formData.rule_type,
    description: formData.description,
    points_structure: formData.points_structure,
    is_template: isTemplate,
    use_bonus_best_lap: formData.use_bonus_best_lap,
    target_rounds: formData.rule_type === 'power_stage' ? formData.target_rounds : null,
    ...(isTemplate
      ? {}
      : {
          competition_id: leagueId ? undefined : competitionId,
          league_id: leagueId || undefined,
          category_id: leagueId ? null : (formData.category_id || null),
        }),
  });

  const handleSave = async (e) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (!formData.rule_type) {
        setError(t('ruleForm.errors.type'));
        setSaving(false);
        return;
      }
      if ((formData.rule_type === 'per_round' || formData.rule_type === 'final' || formData.rule_type === 'power_stage') &&
          (!formData.points_structure || Object.keys(formData.points_structure).length === 0)) {
        setError(t('ruleForm.errors.points'));
        setSaving(false);
        return;
      }
      if (formData.rule_type === 'power_stage' && (!formData.target_rounds || formData.target_rounds.length === 0)) {
        setError(t('ruleForm.errors.rounds'));
        setSaving(false);
        return;
      }

      if (isTemplateOnly || saveAsTemplate) {
        if (!formData.name.trim()) {
          setError(t('ruleForm.errors.name'));
          setSaving(false);
          return;
        }
      }

      if (isTemplateOnly) {
        const templateData = buildRulePayload(true);
        if (rule) {
          await axios.put(`/competition-rules/${rule.id}`, templateData);
        } else {
          await axios.post('/competition-rules', templateData);
        }
      } else if (rule) {
        const ruleData = buildRulePayload(false);
        await axios.put(`/competition-rules/${rule.id}`, ruleData);
      } else {
        const ruleData = buildRulePayload(false);
        await axios.post('/competition-rules', ruleData);

        if (saveAsTemplate) {
          await axios.post('/competition-rules', buildRulePayload(true));
        }
      }

      onHide();
      onSave?.();
    } catch (err) {
      console.error('Error al guardar regla:', err);
      setError(err.response?.data?.error || t('ruleForm.errors.save'));
    } finally {
      setSaving(false);
    }
  };

  const dialogTitle = isTemplateOnly
    ? (rule ? t('ruleForm.editTemplate') : t('ruleForm.newTemplate'))
    : (rule ? t('ruleForm.editRule') : t('ruleForm.newRule'));

  return (
    <Dialog open={show} onOpenChange={(open) => !open && onHide()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trophy className="size-5" />
            {dialogTitle}
          </DialogTitle>
          <DialogDescription>
            {isTemplateOnly
              ? t('ruleForm.templateSubtitle')
              : t('ruleForm.ruleSubtitle')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave}>
          <div className="space-y-4 py-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {(isTemplateOnly || saveAsTemplate) && (
              <div className="space-y-2">
                <Label htmlFor="rule-name">{t('rules.templateName')} *</Label>
                <Input
                  id="rule-name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder={t('ruleForm.namePlaceholder')}
                  disabled={disabled}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t('ruleForm.type')} *</Label>
                <Select
                  value={formData.rule_type}
                  onValueChange={(v) => setFormData({ ...formData, rule_type: v })}
                  disabled={disabled}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="per_round">{t('rules.types.per_round')}</SelectItem>
                    <SelectItem value="final">{t('rules.types.final')}</SelectItem>
                    <SelectItem value="power_stage">{t('rules.types.power_stage')}</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-sm text-muted-foreground">
                  {getRuleTypeDescription()}
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="rule-desc">{t('ruleForm.description')}</Label>
                <Input
                  id="rule-desc"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={t('ruleForm.descriptionPlaceholder')}
                  disabled={disabled}
                />
              </div>
            </div>

            {!isTemplateOnly && !disabled && categories.length > 0 && (
              <div className="space-y-2">
                <Label>{t('ruleForm.category')}</Label>
                <Select
                  value={formData.category_id || 'all'}
                  onValueChange={(v) =>
                    setFormData({ ...formData, category_id: v === 'all' ? '' : v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t('ruleForm.allCategories')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('ruleForm.allCategoriesGlobal')}</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-sm text-muted-foreground">
                  {t('ruleForm.categoryHelp')}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label>{t('ruleForm.points')} *</Label>
              <div className="rounded-lg border p-4 space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-sm text-muted-foreground">{t('ruleForm.pointsHelp')}</span>
                  <Button type="button" variant="outline" size="sm" onClick={addPosition} disabled={disabled} className="flex items-center gap-1">
                    <Plus className="size-4" />
                    {t('ruleForm.addPosition')}
                  </Button>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {Object.entries(formData.points_structure)
                    .sort(([a], [b]) => parseInt(a) - parseInt(b))
                    .map(([position, points]) => (
                      <div key={position} className="flex gap-2 items-center">
                        <span className="text-sm font-medium w-8">{position}º</span>
                        <Input
                          type="number"
                          min="0"
                          value={points}
                          onChange={(e) => updatePointsStructure(position, e.target.value)}
                          placeholder={t('ruleForm.pointsPlaceholder')}
                          disabled={disabled}
                          className="flex-1"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="text-destructive hover:text-destructive shrink-0"
                          onClick={() => removePosition(position)}
                          disabled={disabled || Object.keys(formData.points_structure).length === 1}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            {formData.rule_type === 'power_stage' && (
              <div className="space-y-2">
                <Label>{t('ruleForm.targetRounds')} *</Label>
                <div className="rounded-lg border p-4">
                  <p className="text-sm text-muted-foreground mb-3">
                    {t('ruleForm.targetRoundsHelp')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: totalRounds }, (_, i) => i + 1).map((round) => {
                      const selected = (formData.target_rounds || []).includes(round);
                      return (
                        <Button
                          key={round}
                          type="button"
                          variant={selected ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => toggleTargetRound(round)}
                          disabled={disabled}
                        >
                          {t('timingsPage.roundTitle', { n: round })}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {formData.rule_type === 'per_round' && (
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div className="space-y-0.5">
                  <Label htmlFor="bonus-lap">{t('ruleForm.bonus')}</Label>
                  <p className="text-sm text-muted-foreground">
                    {t('ruleForm.bonusHelp')}
                  </p>
                </div>
                <Switch
                  id="bonus-lap"
                  checked={formData.use_bonus_best_lap}
                  onCheckedChange={(checked) => setFormData({ ...formData, use_bonus_best_lap: checked })}
                  disabled={disabled}
                />
              </div>
            )}

            {!isTemplateOnly && !rule && !disabled && (
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div className="space-y-0.5">
                  <Label htmlFor="save-as-template">{t('ruleForm.alsoTemplate')}</Label>
                  <p className="text-sm text-muted-foreground">
                    {t('ruleForm.alsoTemplateHelp')}
                  </p>
                </div>
                <Switch
                  id="save-as-template"
                  checked={saveAsTemplate}
                  onCheckedChange={setSaveAsTemplate}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onHide} disabled={saving}>
              <X className="size-4 mr-2" />
              {t('timingsPage.cancel')}
            </Button>
            <Button type="submit" disabled={saving || disabled}>
              {saving ? (
                <>
                  <Spinner className="size-4 mr-2" />
                  {t('timingsPage.saving')}
                </>
              ) : (
                <>
                  <Save className="size-4 mr-2" />
                  {isTemplateOnly ? (rule ? t('ruleForm.updateTemplate') : t('ruleForm.createTemplate')) : (rule ? t('ruleForm.update') : t('ruleForm.create'))}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default RuleFormModal;
