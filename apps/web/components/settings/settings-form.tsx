'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import type { BusinessSettingsInput } from '@quality10/shared';
import { businessSettingsInputSchema } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const DAY_LABELS = [
  { value: 0, label: 'Dom' },
  { value: 1, label: 'Seg' },
  { value: 2, label: 'Ter' },
  { value: 3, label: 'Qua' },
  { value: 4, label: 'Qui' },
  { value: 5, label: 'Sex' },
  { value: 6, label: 'Sáb' },
];

interface SettingsFormProps {
  initial: BusinessSettingsInput;
}

export function SettingsForm({ initial }: SettingsFormProps) {
  const router = useRouter();
  const [form, setForm] = useState<BusinessSettingsInput>(initial);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  function update<K extends keyof BusinessSettingsInput>(key: K, value: BusinessSettingsInput[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function toggleWorkingDay(day: number, checked: boolean) {
    setForm((current) => {
      const days = new Set(current.workingDays);
      if (checked) days.add(day);
      else days.delete(day);
      return { ...current, workingDays: [...days].sort((a, b) => a - b) };
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors([]);
    const parsed = businessSettingsInputSchema.safeParse({
      ...form,
      whatsappGroupJid: form.whatsappGroupJid?.trim() ? form.whatsappGroupJid.trim() : null,
    });
    if (!parsed.success) {
      setErrors(parsed.error.issues.map((issue) => issue.message));
      return;
    }
    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from('business_settings')
        .update({
          business_name: parsed.data.businessName,
          timezone: parsed.data.timezone,
          working_days: parsed.data.workingDays,
          workday_hours: parsed.data.workdayHours,
          association_window_minutes: parsed.data.associationWindowMinutes,
          delivery_warning_minutes: parsed.data.deliveryWarningMinutes,
          low_ocr_confidence: parsed.data.lowOcrConfidence,
          whatsapp_group_jid: parsed.data.whatsappGroupJid,
          whatsapp_mode: parsed.data.whatsappMode,
        })
        .eq('id', true);
      if (error) {
        setErrors([error.message]);
        toast.error(`Não foi possível salvar: ${error.message}`);
        return;
      }
      toast.success('Configurações salvas.');
      router.refresh();
    } catch {
      setErrors(['Erro inesperado ao salvar.']);
      toast.error('Erro inesperado ao salvar.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-md border border-border bg-card shadow-[var(--shadow-resting)]"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-base font-semibold text-fg-default">Dados do negócio</h2>
          <p className="text-xs text-fg-muted">
            Configurações usadas em relatórios, associação de mensagens e avisos de entrega.
          </p>
        </div>
        <Button type="submit" size="sm" disabled={loading}>
          {loading ? 'Salvando…' : 'Salvar configurações'}
        </Button>
      </header>

      <div className="flex flex-col gap-4 px-4 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="business-name" className="text-xs font-semibold text-fg-default">
              Nome da lavação
            </Label>
            <Input
              id="business-name"
              value={form.businessName}
              onChange={(event) => update('businessName', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="timezone" className="text-xs font-semibold text-fg-default">
              Fuso horário
            </Label>
            <Input
              id="timezone"
              value={form.timezone}
              onChange={(event) => update('timezone', event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label className="text-xs font-semibold text-fg-default">Dias de funcionamento</Label>
          <div className="flex flex-wrap gap-3">
            {DAY_LABELS.map((day) => (
              <label key={day.value} className="flex items-center gap-2 text-sm text-fg-default">
                <Checkbox
                  checked={form.workingDays.includes(day.value)}
                  onCheckedChange={(checked) => toggleWorkingDay(day.value, checked === true)}
                />
                {day.label}
              </label>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="workday-hours" className="text-xs font-semibold text-fg-default">
              Horas de trabalho por dia
            </Label>
            <Input
              id="workday-hours"
              type="number"
              min={1}
              max={24}
              value={form.workdayHours}
              onChange={(event) => update('workdayHours', Number(event.target.value))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="association-window" className="text-xs font-semibold text-fg-default">
              Janela de associação (min)
            </Label>
            <Input
              id="association-window"
              type="number"
              min={1}
              max={240}
              value={form.associationWindowMinutes}
              onChange={(event) => update('associationWindowMinutes', Number(event.target.value))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="delivery-warning" className="text-xs font-semibold text-fg-default">
              Aviso de entrega (min)
            </Label>
            <Input
              id="delivery-warning"
              type="number"
              min={1}
              max={720}
              value={form.deliveryWarningMinutes}
              onChange={(event) => update('deliveryWarningMinutes', Number(event.target.value))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="low-ocr" className="text-xs font-semibold text-fg-default">
              Limiar de confiança do OCR
            </Label>
            <Input
              id="low-ocr"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={form.lowOcrConfidence}
              onChange={(event) => update('lowOcrConfidence', Number(event.target.value))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="whatsapp-jid" className="text-xs font-semibold text-fg-default">
              JID do grupo do WhatsApp
            </Label>
            <Input
              id="whatsapp-jid"
              value={form.whatsappGroupJid ?? ''}
              onChange={(event) => update('whatsappGroupJid', event.target.value || null)}
              placeholder="120363000000000000@g.us"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="whatsapp-mode" className="text-xs font-semibold text-fg-default">
              Modo do WhatsApp
            </Label>
            <select
              id="whatsapp-mode"
              value={form.whatsappMode}
              disabled
              className="h-8 rounded-md border border-input bg-canvas-subtle px-2.5 text-sm text-fg-muted outline-none"
            >
              <option value="simulation">Simulação</option>
              <option value="real">Real</option>
            </select>
            <p className="text-xs text-fg-muted">
              Ativar o modo real é feito pela variável de ambiente do worker, conforme
              docs/whatsapp.md. Não há conexão automática por aqui.
            </p>
          </div>
        </div>

        {errors.length > 0 ? (
          <ul className="text-xs text-danger">
            {errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </form>
  );
}
