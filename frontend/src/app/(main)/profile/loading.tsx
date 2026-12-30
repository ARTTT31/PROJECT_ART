export default function ProfileLoading() {
  return (
    <div
      className="space-y-5 pb-12"
      role="status"
      aria-label="กำลังโหลดหน้าโปรไฟล์"
      aria-busy="true"
    >
      {/* Hero identity card */}
      <section className="ios-grouped-list flex items-center gap-4 p-5 sm:p-6" aria-hidden="true">
        <div className="skeleton-shimmer h-16 w-16 shrink-0 rounded-apple-lg" />
        <div className="space-y-2">
          <div className="skeleton-shimmer h-5 w-40 rounded-full" />
          <div className="skeleton-shimmer h-3.5 w-48 rounded-full" />
        </div>
      </section>

      {/* 4-tab bar */}
      <div
        className="grid grid-cols-2 gap-1 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1 sm:grid-cols-4"
        aria-hidden="true"
      >
        {[0, 1, 2, 3].map((tab) => (
          <div
            key={tab}
            className={`h-10 rounded-apple-md ${tab === 0 ? 'bg-[var(--surface)]' : 'skeleton-shimmer'}`}
          />
        ))}
      </div>

      {/* Sub-tab pills */}
      <div
        className="skeleton-shimmer h-9 w-56 rounded-full border border-[var(--hairline)]"
        aria-hidden="true"
      />

      {/* Active card */}
      <section className="ios-grouped-list space-y-4 p-5 sm:p-6" aria-hidden="true">
        <div className="skeleton-shimmer h-5 w-36 rounded-full" />
        <div className="space-y-3">
          <div className="skeleton-shimmer h-12 rounded-apple-widget" />
          <div className="skeleton-shimmer h-12 rounded-apple-widget" />
        </div>
      </section>
    </div>
  );
}
