/**
 * Audit log fallback: matches the real header card, filters, and grouped list.
 */
export default function AuditLoading() {
  return (
    <div className="space-y-5" role="status" aria-label="กำลังโหลดบันทึกกิจกรรม" aria-busy="true">
      {/* Header card */}
      <section className="liquid-glass-surface rounded-[22px] p-5 sm:p-6" aria-hidden="true">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="skeleton-shimmer h-10 w-10 shrink-0 rounded-apple-widget" />
            <div className="space-y-2">
              <div className="skeleton-shimmer h-5 w-36 rounded-full sm:h-6 sm:w-44" />
              <div className="skeleton-shimmer h-3 w-56 rounded-full sm:w-72" />
            </div>
          </div>
          <div className="skeleton-shimmer h-9 w-28 rounded-full" />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--hairline-soft)] pt-4">
          <div className="skeleton-shimmer h-10 w-full rounded-apple-widget sm:w-64" />
          <div className="skeleton-shimmer h-10 w-36 rounded-apple-widget" />
          <div className="skeleton-shimmer h-10 w-36 rounded-apple-widget" />
        </div>
      </section>

      {/* Log rows card */}
      <section className="ios-grouped-list divide-y divide-[var(--hairline)]" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((row) => (
          <div
            key={row}
            className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="skeleton-shimmer h-5 w-24 rounded-full" />
                <div className="skeleton-shimmer h-3 w-28 rounded-full" />
              </div>
              <div className="skeleton-shimmer h-3 w-56 rounded-full" />
            </div>
            <div className="skeleton-shimmer h-3 w-20 rounded-full" />
          </div>
        ))}
      </section>
    </div>
  );
}
