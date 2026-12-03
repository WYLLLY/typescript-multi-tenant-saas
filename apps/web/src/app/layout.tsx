import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ApplicationProvider } from '../components/application-provider';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Workspace — Multi-tenant SaaS',
  description: 'A locally verified, organization-isolated team workspace.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ApplicationProvider>{children}</ApplicationProvider>
      </body>
    </html>
  );
}
