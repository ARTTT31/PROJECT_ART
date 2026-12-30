export default function DashboardLoading() {
  return (
    <div
      className="space-y-5"
      role="status"
      aria-label="กำลังโหลดหน้าแรก"
      aria-busy="true"
    >
      {/* Greeting / header card */}
      <section className="liquid-glass-surface rounded-[22px] p-4 sm:p-6" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="skeleton-shimmer h-6 w-48 rounded-full sm:h-7 sm:w-56" />
            <div className="skeleton-shimmer h-3.5 w-36 rounded-full" />
          </div>
          <div className="skeleton-shimmer h-9 w-28 rounded-full" />
        </div>
        <div className="mt-4 border-t border-[var(--hairline-soft)] pt-3">
          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1">
            {[0, 1, 2].map((tab) => (
              <div
                key={tab}
                className={`h-6 w-16 rounded-full ${tab === 0 ? 'bg-[var(--surface)]' : 'skeleton-shimmer'}`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Widget grid */}
      <section
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        aria-hidden="true"
      >
        {[0, 1, 2, 3].map((card) => (
          <div
            key={card}
            className={`rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5 ${card === 0 ? 'md:col-span-2' : ''}`}
          >
            <div className="flex items-center gap-2.5">
              <div className="skeleton-shimmer h-8 w-8 shrink-0 rounded-apple-md" />
              <div className="skeleton-shimmer h-4 w-32 rounded-full" />
            </div>
            <div className="mt-4 space-y-2.5">
              <div className="skeleton-shimmer h-10 w-full rounded-apple-widget" />
              <div className="skeleton-shimmer h-4 w-3/4 rounded-full" />
              <div className="skeleton-shimmer h-4 w-1/2 rounded-full" />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
