'use client';

import { Check, Share2, X } from 'lucide-react';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { CameraShareInvite } from '@/lib/camera/helpers';

interface CameraShareInvitesProps {
  invites: CameraShareInvite[];
  respondingShareId: number | null;
  onAccept: (invite: CameraShareInvite) => void;
  onDecline: (invite: CameraShareInvite) => void;
}

/** Pending camera shares offered to this account, waiting for accept/decline. */
export default function CameraShareInvites({
  invites,
  respondingShareId,
  onAccept,
  onDecline,
}: CameraShareInvitesProps) {
  const { t, tr } = useI18n();

  if (invites.length === 0) return null;

  return (
    <section
      aria-label={t('camera.shareRequests')}
      className="rounded-apple-lg border border-[var(--hairline)] bg-[var(--surface)] p-4 sm:p-5"
    >
      <h2 className="flex items-center gap-2.5 text-[15px] sm:text-[16px] font-semibold tracking-tight text-[var(--ink)]">
        <span className="flex h-8 w-8 items-center justify-center rounded-apple-md bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <Share2 size={16} aria-hidden="true" />
        </span>
        {t('camera.shareRequestsCount', {
          count: invites.length,
        })}
      </h2>
      <ul className="mt-3 flex flex-col gap-2">
        {invites.map((invite) => (
          <li
            key={invite.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-apple-widget border border-[var(--hairline-soft)] bg-[var(--surface-grouped)] px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[var(--ink)]">
                {invite.name}
              </p>
              <p className="truncate text-[12px] text-[var(--ink-muted)]">
                {tr('แชร์โดย {name}', 'Shared by {name}', { name: invite.shared_by })}
                {invite.location ? ` · ${invite.location}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onAccept(invite)}
                disabled={respondingShareId === invite.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Check size={14} aria-hidden="true" />
                {t('camera.acceptShare')}
              </button>
              <button
                type="button"
                onClick={() => onDecline(invite)}
                disabled={respondingShareId === invite.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-chip)] px-3.5 py-1.5 text-[13px] font-semibold text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-grouped)] disabled:opacity-50"
              >
                <X size={14} aria-hidden="true" />
                {t('camera.declineShare')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
