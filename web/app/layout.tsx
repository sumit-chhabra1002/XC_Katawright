import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Katawright by Xceedance — Katalon → Playwright Migration Platform',
  description: 'Xceedance enterprise platform for migrating Katalon projects to Playwright TypeScript',
  icons: { icon: '/xceedance-logo.svg' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
