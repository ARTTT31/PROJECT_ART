import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, parseLocaleCookie } from '@/lib/i18n/localeCookie';

export async function generateMetadata(): Promise<Metadata> {
  // Same readable cookie the root layout's default title uses: the dashboard
  // names itself, so it cannot leave an English tab reading "แดชบอร์ด".
  const locale = parseLocaleCookie((await cookies()).get(LOCALE_COOKIE)?.value);
  const title = locale === 'en' ? 'Dashboard' : 'แดชบอร์ด';

  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
    // The root layout's title template already appends "| <workspace name>", so
    // naming the brand here again printed it twice ("แดชบอร์ด | Workspace | Workspace").
    title,
    description:
      'ระบบแดชบอร์ด วันหยุดนักขัตฤกษ์ สภาพอากาศ ราคาน้ำมัน และเครื่องมือต่างๆ ในพื้นที่ทำงานของคุณ',
    keywords: 'dashboard, workspace, holidays, weather, oil prices, qr code',
    alternates: {
      canonical: '/dashboard',
    },
    robots: {
      index: false,
      follow: false,
    },
    openGraph: {
      title,
      description: 'ระบบจัดการงานและเครื่องมือต่างๆ ในที่เดียว',
      type: 'website',
    },
  };
}

export default function DashboardLayoutMetadata({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
