const PUBLIC_PATHS = new Set(['/login', '/visualizacao']);

function normalizePathname(pathname: string): string {
  if (pathname.length <= 1) return pathname;
  return pathname.replace(/\/+$/, '');
}

export function isPublicPath(pathname: string): boolean {
  const normalizedPath = normalizePathname(pathname);
  if (PUBLIC_PATHS.has(normalizedPath)) return true;
  const lastSegment = normalizedPath.split('/').pop() ?? '';
  return lastSegment.includes('.');
}

export function isRestrictedPath(pathname: string): boolean {
  return normalizePathname(pathname).startsWith('/configuracoes');
}

export function anonymousRedirectPath(pathname: string): string | null {
  const normalizedPath = normalizePathname(pathname);
  if (normalizedPath === '/') return '/visualizacao';
  return isPublicPath(normalizedPath) ? null : '/login';
}
