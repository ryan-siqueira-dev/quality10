import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Profile } from '@quality10/shared';
import type { ProfileRow } from '@/lib/db-types';
import { mapProfile } from '@/lib/mappers';

export async function getSessionUser(supabase: SupabaseClient): Promise<User | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

export async function getProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .returns<ProfileRow[]>();
  if (error) return null;
  const row = data?.[0];
  return row ? mapProfile(row) : null;
}

export function isAdmin(profile: Profile | null): boolean {
  return profile?.role === 'admin';
}
