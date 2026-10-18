import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { anonymousRedirectPath, isRestrictedPath } from '@/lib/access';
import { createProxyClient } from '@/lib/supabase/proxy';

export default async function proxy(request: NextRequest) {
  const response = NextResponse.next({ request });
  const supabase = createProxyClient(request, response);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { pathname } = request.nextUrl;

  const anonymousRedirect = user ? null : anonymousRedirectPath(pathname);
  if (anonymousRedirect) {
    const url = request.nextUrl.clone();
    url.pathname = anonymousRedirect;
    url.search = '';
    return NextResponse.redirect(url);
  }

  if (user && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    return NextResponse.redirect(url);
  }

  if (user && isRestrictedPath(pathname)) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle();
    if (profile?.role !== 'admin') {
      const url = request.nextUrl.clone();
      url.pathname = '/';
      url.search = '?msg=acesso-negado';
      return NextResponse.redirect(url);
    }
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
