import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/theme-provider';
import { Toaster } from '@/components/ui/sonner';

export const metadata: Metadata = {
  title: 'Quality 10 — Gestão da Lavação',
  description: 'Gestão operacional e automação de lavação de veículos',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Quality 10', statusBarStyle: 'default' },
  icons: { icon: '/omoda-jaecoo-192.png', apple: '/apple-omoda-jaecoo.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          {children}
          <Toaster richColors position="top-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
