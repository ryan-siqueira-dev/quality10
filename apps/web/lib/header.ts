import type { ConnectionStatus, UserRole, WhatsAppMode } from '@quality10/shared';
import { DEFAULT_BUSINESS_SETTINGS } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getProfile, getSessionUser } from '@/lib/auth';
import { mapBusinessSettings, mapConnectionState } from '@/lib/mappers';
import type { BusinessSettingsRow, ConnectionStateRow } from '@/lib/db-types';

export interface AppHeaderData {
  businessName: string;
  userEmail: string;
  userRole: UserRole;
  connectionStatus: ConnectionStatus;
  whatsappMode: WhatsAppMode;
}

export async function loadAppHeader(): Promise<AppHeaderData | null> {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return null;

  const [profile, settingsResult, connectionResult] = await Promise.all([
    getProfile(supabase, user.id),
    supabase.from('business_settings').select('*').returns<BusinessSettingsRow[]>(),
    supabase.from('whatsapp_connection_state').select('*').returns<ConnectionStateRow[]>(),
  ]);
  const settings = settingsResult.data?.[0]
    ? mapBusinessSettings(settingsResult.data[0])
    : DEFAULT_BUSINESS_SETTINGS;
  const connection = connectionResult.data?.[0]
    ? mapConnectionState(connectionResult.data[0])
    : null;

  return {
    businessName: settings.businessName,
    userEmail: profile?.email ?? user.email ?? '',
    userRole: profile?.role ?? 'operator',
    connectionStatus: connection?.status ?? 'disconnected',
    whatsappMode: connection?.mode ?? settings.whatsappMode,
  };
}

export async function loadBusinessSettings() {
  const supabase = await createClient();
  const result = await supabase
    .from('business_settings')
    .select('*')
    .returns<BusinessSettingsRow[]>();
  return result.data?.[0] ? mapBusinessSettings(result.data[0]) : DEFAULT_BUSINESS_SETTINGS;
}
