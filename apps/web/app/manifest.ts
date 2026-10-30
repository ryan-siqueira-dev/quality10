import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Quality 10',
    short_name: 'Quality 10',
    description: 'Acompanhamento da operação da lavação de veículos',
    start_url: '/',
    display: 'standalone',
    background_color: '#f6f8fa',
    theme_color: '#ffffff',
    icons: [
      { src: '/omoda-jaecoo-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/omoda-jaecoo-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
