export default function ProfileLoading() {
  return (
    <div className="space-y-5 pb-12" aria-label="กำลังโหลดหน้าโปรไฟล์" aria-busy="true">
      {/* Hero identity card */}
      <div className="flex animate-pulse items-center gap-4 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="h-16 w-16 shrink-0 rounded-apple-lg bg-[var(--surface-chip)]" />
        <div className="space-y-2">
          <div className="h-5 w-40 rounded-full bg-[var(--surface-chip)]" />
          <div className="h-3.5 w-48 rounded-full bg-[var(--surface-grouped)]" />
        </div>
      </div>

      {/* 4-tab bar */}
      <div className="grid animate-pulse grid-cols-2 gap-1 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1 sm:grid-cols-4">
        {[0, 1, 2, 3].map((tab) => (
          <div key={tab} className="h-10 rounded-apple-md bg-[var(--surface)]/70" />
        ))}
      </div>

      {/* Sub-tab pills */}
      <div className="h-9 w-56 animate-pulse rounded-full border border-[var(--hairline)] bg-[var(--surface-grouped)] p-1" />

      {/* Active card */}
      <div className="animate-pulse space-y-4 rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="h-5 w-36 rounded-full bg-[var(--surface-chip)]" />
        <div className="space-y-3">
          <div className="h-12 rounded-apple-widget bg-[var(--surface-grouped)]" />
          <div className="h-12 rounded-apple-widget bg-[var(--surface-grouped)]" />
        </div>
      </div>
    </div>
  );
}
