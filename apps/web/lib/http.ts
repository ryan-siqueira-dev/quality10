export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin) {
    const secFetchSite = request.headers.get('sec-fetch-site');
    return secFetchSite === 'same-origin' || secFetchSite === 'none';
  }
  if (!host) return false;
  return origin === `https://${host}` || origin === `http://${host}`;
}
