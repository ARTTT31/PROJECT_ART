export default function ShareTargetLoading() {
  return (
    <div
      className="mx-auto max-w-lg space-y-5 pb-12 pt-4"
      role="status"
      aria-label="กำลังโหลดหน้าบันทึกข้อมูล"
      aria-busy="true"
    >
      <div className="skeleton-shimmer h-8 w-48 rounded-full" aria-hidden="true" />
      <section
        className="space-y-4 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-6"
        aria-hidden="true"
      >
        <div className="space-y-2">
          <div className="skeleton-shimmer h-4 w-20 rounded-full" />
          <div className="skeleton-shimmer h-11 rounded-apple-md" />
        </div>
        <div className="space-y-2">
          <div className="skeleton-shimmer h-4 w-16 rounded-full" />
          <div className="skeleton-shimmer h-24 rounded-apple-md" />
        </div>
        <div className="space-y-2">
          <div className="skeleton-shimmer h-4 w-24 rounded-full" />
          <div className="skeleton-shimmer h-11 rounded-apple-md" />
        </div>
        <div className="pt-2">
          <div className="skeleton-shimmer h-11 w-full rounded-full" />
        </div>
      </section>
    </div>
  );
}
