'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import { scopedStorageKey } from '@/lib/offline/localStore';

export default function CameraLoading() {
  const { tr } = useI18n();
  const [viewCount, setViewCount] = useState<1 | 2 | 4>(1);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(scopedStorageKey('camera-view'));
      if (!raw) return;
      const saved = JSON.parse(raw) as { count?: unknown };
      if (saved.count === 2 || saved.count === 4) {
        setViewCount(saved.count);
      }
    } catch {
      // Ignore storage read errors and keep default 1-slot skeleton.
    }
  }, []);

  return (
    <div
      className="flex flex-col gap-5"
      aria-label={tr('กำลังโหลดหน้ากล้องวงจรปิด', 'Loading the CCTV page')}
      aria-busy="true"
    >
      <section className="w-full">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="h-8 w-44 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
          <div className="h-8 w-36 animate-pulse rounded-full bg-[var(--surface-grouped)]" />
        </div>
        <div
          className={`grid gap-2 ${viewCount === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}
        >
          {Array.from({ length: viewCount }, (_, index) => (
            <div
              key={`route-loading-slot-${index}`}
              className="flex aspect-video w-full items-center justify-center rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)]"
            >
              <Loader2
                size={22}
                className="animate-spin text-[var(--ink-tertiary)]"
                aria-hidden="true"
              />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
