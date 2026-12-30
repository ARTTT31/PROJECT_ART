export default function AdminLoading() {
  return (
    <div className="space-y-4" role="status" aria-label="กำลังโหลดหน้าจัดการระบบ" aria-busy="true">
      {/* Overview card (matches 2-column stat layout) */}
      <section className="ios-grouped-list" aria-hidden="true">
        <div className="flex items-center gap-2.5 border-b border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-4 py-3 sm:px-5">
          <div className="skeleton-shimmer h-8 w-8 shrink-0 rounded-apple-md" />
          <div className="space-y-1.5">
            <div className="skeleton-shimmer h-4 w-28 rounded-full" />
            <div className="skeleton-shimmer h-3 w-52 rounded-full" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2.5 p-4 sm:grid-cols-2 sm:p-5">
          {[0, 1].map((tile) => (
            <div
              key={tile}
              className="rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface)] px-3.5 py-3"
            >
              <div className="skeleton-shimmer h-3 w-24 rounded-full" />
              <div className="skeleton-shimmer mt-2 h-6 w-12 rounded-full" />
              <div className="skeleton-shimmer mt-1.5 h-2.5 w-36 rounded-full" />
            </div>
          ))}
        </div>
      </section>

      {/* Active sessions card */}
      <section className="ios-grouped-list" aria-hidden="true">
        <div className="flex items-center justify-between gap-2.5 border-b border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="skeleton-shimmer h-8 w-8 shrink-0 rounded-apple-md" />
            <div className="space-y-1.5">
              <div className="skeleton-shimmer h-4 w-40 rounded-full" />
              <div className="skeleton-shimmer h-3 w-56 rounded-full" />
            </div>
          </div>
          <div className="skeleton-shimmer h-8 w-20 rounded-full" />
        </div>
        <div className="space-y-2.5 p-4 sm:p-5">
          {[0, 1].map((row) => (
            <div
              key={row}
              className="flex items-center gap-3 rounded-apple-md border border-[var(--hairline-soft)] bg-[var(--surface-subtle)] px-3 py-2.5"
            >
              <div className="skeleton-shimmer h-7 w-7 shrink-0 rounded-apple-md" />
              <div className="flex-1 space-y-1.5">
                <div className="skeleton-shimmer h-3.5 w-44 rounded-full" />
                <div className="skeleton-shimmer h-2.5 w-28 rounded-full" />
              </div>
              <div className="skeleton-shimmer h-7 w-7 shrink-0 rounded-apple-md" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
