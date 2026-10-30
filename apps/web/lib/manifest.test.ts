import { describe, expect, it } from 'vitest';
import manifest from '../app/manifest';

describe('manifesto do aplicativo', () => {
  it('abre o Quality 10 como aplicativo com ícones próprios', () => {
    const app = manifest();
    expect(app.name).toBe('Quality 10');
    expect(app.start_url).toBe('/');
    expect(app.display).toBe('standalone');
    expect(app.icons).toEqual(expect.arrayContaining([
      expect.objectContaining({ src: '/omoda-jaecoo-192.png', sizes: '192x192' }),
      expect.objectContaining({ src: '/omoda-jaecoo-512.png', sizes: '512x512' }),
    ]));
  });
});
