import type { NextRequest } from 'next/server';
import { reportQuerySchema, reportToCsv } from '@/lib/shared';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import {
  loadBusinessSettings,
  loadReport,
  parseAnchor,
  parseReportPeriod,
} from '@/lib/report-data';
import { dayKey } from '@/lib/shared';

function unauthorized() {
  return new Response(JSON.stringify({ error: 'Não autenticado' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function badRequest(message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status: 400,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  if (!user) return unauthorized();

  const query = request.nextUrl.searchParams;
  const parsed = reportQuerySchema.safeParse({
    period: query.get('period') ?? undefined,
    anchor: query.get('anchor') ?? undefined,
  });
  if (!parsed.success) return badRequest('Parâmetros de relatório inválidos');

  const settings = await loadBusinessSettings(supabase);
  const period = parseReportPeriod(parsed.data.period);
  const anchor = parseAnchor(parsed.data.anchor, settings.timezone);
  const loaded = await loadReport(supabase, period, anchor);
  const anchorKey = dayKey(loaded.anchor, loaded.settings.timezone);

  const csv = reportToCsv(loaded.report);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="relatorio-${period}-${anchorKey}.csv"`,
    },
  });
}
