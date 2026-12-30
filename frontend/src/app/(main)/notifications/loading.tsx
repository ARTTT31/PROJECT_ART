/**
 * Notification history fallback: matches the real header card + grouped list.
 */
export default function NotificationsLoading() {
  return (
    <div
      className="space-y-5"
      role="status"
      aria-label="กำลังโหลดประวัติการแจ้งเตือน"
      aria-busy="true"
    >
      <section className="liquid-glass-surface rounded-[22px] p-4 sm:p-5" aria-hidden="true">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="skeleton-shimmer h-10 w-10 shrink-0 rounded-apple-widget" />
            <div className="space-y-2">
              <div className="skeleton-shimmer h-5 w-40 rounded-full sm:w-48" />
              <div className="skeleton-shimmer hidden h-3 w-44 rounded-full sm:block" />
            </div>
          </div>
          <div className="skeleton-shimmer h-9 w-24 rounded-full sm:w-28" />
        </div>
        <div className="mt-3 border-t border-[var(--hairline-soft)] pt-3">
          <div className="skeleton-shimmer h-8 w-44 rounded-full" />
        </div>
      </section>

      <section className="ios-grouped-list divide-y divide-[var(--hairline)]" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex gap-3 p-4">
            <div className="skeleton-shimmer h-9 w-9 shrink-0 rounded-apple-md" />
            <div className="flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <div className="skeleton-shimmer h-5 w-20 rounded-full" />
                <div className="skeleton-shimmer h-3 w-16 rounded-full" />
              </div>
              <div className="skeleton-shimmer h-3 w-3/4 rounded-full" />
              <div className="skeleton-shimmer h-3 w-1/2 rounded-full" />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
