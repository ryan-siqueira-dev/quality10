import { describe, expect, it } from 'vitest';
import { anonymousRedirectPath, isPublicPath, isRestrictedPath } from '@/lib/access';

describe('anonymous route access', () => {
  it('routes the home page to the public read-only viewer', () => {
    expect(anonymousRedirectPath('/')).toBe('/visualizacao');
  });

  it.each(['/login', '/visualizacao', '/visualizacao/'])('%s is public', (pathname) => {
    expect(isPublicPath(pathname)).toBe(true);
    expect(anonymousRedirectPath(pathname)).toBeNull();
  });

  it.each([
    '/relatorios',
    '/configuracoes',
    '/api/export/csv',
    '/api/export/pdf',
    '/veiculos/vehicle-id',
  ])('%s still requires login', (pathname) => {
    expect(anonymousRedirectPath(pathname)).toBe('/login');
  });

  it('keeps settings identified as an admin-only area', () => {
    expect(isRestrictedPath('/configuracoes')).toBe(true);
    expect(isRestrictedPath('/configuracoes/funcionarios')).toBe(true);
    expect(isRestrictedPath('/relatorios')).toBe(false);
  });

  it('continues to allow static assets without a session', () => {
    expect(isPublicPath('/icons/logo.svg')).toBe(true);
    expect(anonymousRedirectPath('/icons/logo.svg')).toBeNull();
  });
});
