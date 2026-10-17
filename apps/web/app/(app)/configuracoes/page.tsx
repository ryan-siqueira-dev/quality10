import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { BusinessSettingsInput } from '@quality10/shared';
import { DEFAULT_BUSINESS_SETTINGS } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getProfile, getSessionUser, isAdmin } from '@/lib/auth';
import type { BusinessSettingsRow, EmployeeRow } from '@/lib/db-types';
import { mapBusinessSettings, mapEmployee } from '@/lib/mappers';
import { PageHeader } from '@/components/page-header';
import { EmployeesManager, type EmployeeView } from '@/components/settings/employees-manager';
import { SettingsForm } from '@/components/settings/settings-form';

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
    <>
        <PageHeader
          title="Configurações"
          description="Ajustes do negócio e cadastro de funcionários"
        />
        <div className="flex flex-col gap-4">
          <SettingsForm initial={initial} />
          <EmployeesManager employees={employees} />
        </div>
    </>
  );
}
