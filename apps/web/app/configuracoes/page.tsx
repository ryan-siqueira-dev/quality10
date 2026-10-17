import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { BusinessSettingsInput } from '@quality10/shared';
import { DEFAULT_BUSINESS_SETTINGS } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getProfile, getSessionUser, isAdmin } from '@/lib/auth';
import type { BusinessSettingsRow, EmployeeRow } from '@/lib/db-types';
import { mapBusinessSettings, mapEmployee } from '@/lib/mappers';
import { EmployeesManager, type EmployeeView } from '@/components/settings/employees-manager';
import { SettingsForm } from '@/components/settings/settings-form';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const metadata: Metadata = {
  title: 'Configurações — Quality 10',
};

export default async function SettingsPage() {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) redirect('/login');
  const profile = await getProfile(supabase, user.id);
  if (!isAdmin(profile)) redirect('/?msg=acesso-negado');

  const [settingsResult, employeesResult] = await Promise.all([
    supabase.from('business_settings').select('*').returns<BusinessSettingsRow[]>(),
    supabase.from('employees').select('*').order('name').returns<EmployeeRow[]>(),
  ]);

  const settings = settingsResult.data?.[0]
    ? mapBusinessSettings(settingsResult.data[0])
    : DEFAULT_BUSINESS_SETTINGS;

  const initial: BusinessSettingsInput = {
    businessName: settings.businessName,
    timezone: settings.timezone,
    workingDays: settings.workingDays,
    workdayHours: settings.workdayHours,
    associationWindowMinutes: settings.associationWindowMinutes,
    deliveryWarningMinutes: settings.deliveryWarningMinutes,
    lowOcrConfidence: settings.lowOcrConfidence,
    whatsappGroupJid: settings.whatsappGroupJid,
    whatsappMode: settings.whatsappMode,
  };

  const employees: EmployeeView[] = (employeesResult.data ?? []).map((row) => {
    const employee = mapEmployee(row);
    return {
      id: employee.id,
      name: employee.name,
      whatsappSenderId: employee.whatsappSenderId,
      active: employee.active,
    };
  });

  return (
    <div className="min-h-svh bg-muted">
      <header className="border-b bg-background">
        <div className="mx-auto max-w-6xl px-4 py-3">
          <h1 className="text-lg font-semibold">Configurações</h1>
          <p className="text-xs text-muted-foreground">
            Ajustes do negócio e cadastro de funcionários
          </p>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4">
        <Card>
          <CardHeader>
            <CardTitle>Dados do negócio</CardTitle>
            <CardDescription>
              Configurações usadas em relatórios, associação de mensagens e avisos de entrega.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SettingsForm initial={initial} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Funcionários</CardTitle>
            <CardDescription>
              Funcionários disponíveis para associação com os veículos. O ID do remetente é usado
              pelo worker para reconhecer quem enviou a foto.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmployeesManager employees={employees} />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
