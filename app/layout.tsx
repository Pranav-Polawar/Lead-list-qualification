import './globals.css';
import Link from 'next/link';
import type { ReactNode } from 'react';

export const metadata = { title: 'roister – Lead Qualification' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <aside>
            <div className="logo">roister</div>
            <Link href="/" className="nav active">Campaigns</Link>
          </aside>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
