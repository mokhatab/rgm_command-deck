import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'RGM Command Deck | Multi-Hotel Commercial Governance',
  description:
    'Multi-hotel commercial strategy, special-rate conflict & displacement engine, RGM MFA channel governance, and automated market-expansion playbooks.',
  icons: {
    icon: '/icon.svg',
    shortcut: '/icon.svg',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <body
        style={{
          fontFamily:
            'system-ui, -apple-system, "Segoe UI", "Noto Sans Arabic", Tahoma, Arial, sans-serif',
        }}
      >
        {children}
      </body>
    </html>
  );
}
