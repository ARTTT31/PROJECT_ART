'use client';

import { useI18n } from '@/lib/i18n/I18nProvider';
import { getCameraGridClasses, type CameraViewCount } from '@/lib/camera/helpers';

interface CameraWallAndListSkeletonProps {
  viewCount: CameraViewCount;
}

/** Matches the real camera wall + "กล้องของคุณ" card with soft shimmer bars. */
export function CameraWallAndListSkeleton({ viewCount }: CameraWallAndListSkeletonProps) {
  return (
    <>
      {/* Camera wall */}
      <section className="w-full" aria-hidden="true">
        <div className={getCameraGridClasses(viewCount, false)}>
          {Array.from({ length: viewCount }, (_, index) => (
            <div
              key={`loading-slot-${index}`}
              className="skeleton-shimmer aspect-video w-full rounded-apple-lg border border-[var(--hairline)]"
            />
          ))}
        </div>
      </section>

      {/* Camera list card */}
      <section className="w-full" aria-hidden="true">
        <div className="liquid-glass-surface rounded-[22px] p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2.5">
            <div className="skeleton-shimmer h-8 w-8 shrink-0 rounded-apple-md" />
            <div className="skeleton-shimmer h-4 w-32 rounded-full" />
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {Array.from({ length: 2 }, (_, index) => (
              <div
                key={`loading-card-${index}`}
                className="flex items-center justify-between gap-3 rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <div className="skeleton-shimmer h-4 w-3 shrink-0 rounded-sm" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="skeleton-shimmer h-3.5 w-2/3 rounded-full" />
                    <div className="skeleton-shimmer h-3 w-1/2 rounded-full" />
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <div className="skeleton-shimmer h-5 w-16 rounded-full" />
                  <div className="flex items-center gap-1">
                    <div className="skeleton-shimmer h-6 w-6 rounded-apple-md" />
                    <div className="skeleton-shimmer h-6 w-6 rounded-apple-md" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

/** Full-page skeleton mirroring the real /camera page layout. */
export function CameraPageSkeleton({ viewCount = 1 }: { viewCount?: CameraViewCount }) {
  const { tr } = useI18n();

  return (
    <div
      className="flex flex-col gap-5"
      role="status"
      aria-label={tr('กำลังโหลดหน้ากล้องวงจรปิด', 'Loading the CCTV page')}
      aria-busy="true"
    >
      {/* Unified header card */}
      <section className="liquid-glass-surface rounded-[22px] p-3.5 sm:p-5" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-apple-widget sm:h-10 sm:w-10" />
            <div className="space-y-1.5">
              <div className="skeleton-shimmer h-5 w-32 rounded-full sm:h-6 sm:w-40" />
              <div className="skeleton-shimmer hidden h-3 w-48 rounded-full sm:block" />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div className="skeleton-shimmer h-9 w-9 rounded-full sm:w-20" />
            <div className="skeleton-shimmer h-9 w-24 rounded-full sm:w-28" />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--hairline-soft)] pt-2.5 sm:mt-4 sm:pt-3">
          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1">
            {[1, 2, 4, 6, 9, 12].map((count) => (
              <div
                key={count}
                className={`h-6 w-10 rounded-full ${count === viewCount ? 'bg-[var(--surface)]' : 'skeleton-shimmer'}`}
              />
            ))}
          </div>
        </div>
      </section>

      <CameraWallAndListSkeleton viewCount={viewCount} />
    </div>
  );
}
