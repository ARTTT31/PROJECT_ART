'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Share2, Check, ArrowRight, FileText, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { fetchWithAuth } from '@/lib/api/fetchWithAuth';
import { writeCached } from '@/lib/offline/localStore';
import { showToast } from '@/utils/sweetalert';
import { hapticSuccess, hapticTap } from '@/utils/haptics';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface ShareTargetClientProps {
  initialTitle?: string;
  initialText?: string;
  initialUrl?: string;
}

const MAX_NOTE_LENGTH = 200;

export default function ShareTargetClient({
  initialTitle = '',
  initialText = '',
  initialUrl = '',
}: ShareTargetClientProps) {
  const { t, tr } = useI18n();
  const router = useRouter();
  const [isSaving, setIsSaving] = useState(false);

  // Combine shared parts intelligently
  const combinedInitial = [initialTitle, initialText, initialUrl]
    .filter(Boolean)
    .join(' - ');

  const [noteText, setNoteText] = useState(combinedInitial);
  const noteLength = noteText.length;
  const isOverLimit = noteLength > MAX_NOTE_LENGTH;

  const handleSaveToNotes = async () => {
    const trimmed = noteText.trim();
    if (!trimmed || isOverLimit) return;
    setIsSaving(true);
    hapticTap();

    try {
      // 1. Fetch existing notes; abort if the read fails so we never overwrite
      //    the user's existing notes with a single shared item.
      const res = await fetchWithAuth('/api/v1/profile/quick-notes');
      if (!res.ok) {
        throw new Error(t('share.loadNotesFailed'));
      }
      const rawVer = res.headers?.get?.('X-Profile-Version');
      const baseVersion =
        rawVer !== null && rawVer !== undefined && Number.isFinite(Number(rawVer))
          ? Number(rawVer)
          : undefined;
      const body = await res.json();
      const currentNotes: Array<{ id: string; text: string; done: boolean }> = Array.isArray(
        body?.notes,
      )
        ? body.notes
        : [];

      const newNote = {
        id:
          typeof crypto !== 'undefined' && 'randomUUID' in crypto
            ? crypto.randomUUID()
            : `note-${Date.now()}`,
        text: trimmed,
        done: false,
      };

      const updated = [newNote, ...currentNotes];

      // 2. Save updated notes with optimistic concurrency guard when available
      const payload: {
        notes: Array<{ id: string; text: string; done: boolean }>;
        base_version?: number;
      } = { notes: updated };
      if (baseVersion !== undefined) {
        payload.base_version = baseVersion;
      }
      const saveRes = await fetchWithAuth('/api/v1/profile/quick-notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (saveRes.status === 409) {
        showToast(t('share.conflict'), 'warning');
        return;
      }
      if (!saveRes.ok) {
        throw new Error(tr('บันทึกไม่สำเร็จ', 'Failed to save'));
      }

      const savedVer = saveRes.headers?.get?.('X-Profile-Version');
      if (savedVer && Number.isFinite(Number(savedVer))) {
        window.dispatchEvent(
          new CustomEvent('workspace:profile-version', { detail: Number(savedVer) }),
        );
      }

      writeCached('profile/quick-notes', { notes: updated });
      hapticSuccess();
      showToast(tr('บันทึกลงโน้ตด่วนเรียบร้อยแล้ว', 'Saved to Quick Notes'), 'success');
      router.push('/dashboard?action=quick-note');
    } catch {
      showToast(tr('เกิดข้อผิดพลาดในการบันทึกข้อมูล', 'Failed to save data'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <div className="liquid-glass-surface rounded-[22px] p-6">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <Share2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-apple-headline font-semibold text-[var(--ink)]">
              {tr('แชร์ข้อมูลเข้า Workspace', 'Share to Workspace')}
            </h1>
            <p className="text-[12px] text-[var(--ink-muted)]">
              {tr('บันทึกข้อความหรือลิงก์จากแอปอื่นลงในโน้ตด่วน', 'Save text or a link from another app to Quick Notes')}
            </p>
          </div>
        </div>

        {/* Content Box */}
        <div className="mt-5 space-y-3">
          <div>
            <label htmlFor="shared-content" className="block text-xs font-semibold text-[var(--ink-secondary)] mb-1">
              {tr('ข้อความที่จะบันทึก', 'Text to save')}
            </label>
            <textarea
              id="shared-content"
              rows={4}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              aria-invalid={isOverLimit || undefined}
              aria-describedby="shared-content-counter"
              className={`liquid-glass-well w-full rounded-apple-widget p-3.5 text-[16px] sm:text-[13.5px] text-[var(--ink)] placeholder:text-[var(--ink-tertiary)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 ${
                isOverLimit
                  ? 'border-[var(--danger)] focus:border-[var(--danger)] focus:ring-[var(--danger-soft)]'
                  : 'focus:border-[var(--accent)] focus:ring-[var(--accent-ring)]'
              }`}
              placeholder={tr('พิมพ์ข้อความที่ต้องการบันทึก...', 'Type the text you want to save...')}
            />
            <div
              id="shared-content-counter"
              className="mt-1.5 flex items-center justify-between gap-2 text-[12px]"
            >
              <span className={isOverLimit ? 'font-medium text-[var(--danger-ink)]' : 'text-[var(--ink-muted)]'}>
                {isOverLimit
                  ? tr(
                      'เกินขีดจำกัด {max} ตัวอักษร กรุณาย่อข้อความก่อนบันทึก',
                      'Exceeds the {max}-character limit. Please shorten before saving.',
                      { max: MAX_NOTE_LENGTH },
                    )
                  : tr('รองรับสูงสุด {max} ตัวอักษร', 'Maximum {max} characters', {
                      max: MAX_NOTE_LENGTH,
                    })}
              </span>
              <span
                className={`shrink-0 tabular-nums font-semibold ${
                  isOverLimit ? 'text-[var(--danger-ink)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {noteLength} / {MAX_NOTE_LENGTH}
              </span>
            </div>
          </div>

          {/* Details breakdown if title/url separate */}
          {(initialTitle || initialUrl) && (
            <div className="rounded-apple-md bg-[var(--surface-grouped)] p-3 text-xs text-[var(--ink-secondary)] space-y-1">
              {initialTitle && (
                <div className="flex items-center gap-1.5 truncate">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                  <span className="font-medium text-[var(--ink)] truncate">{initialTitle}</span>
                </div>
              )}
              {initialUrl && (
                <div className="flex items-center gap-1.5 truncate">
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="truncate text-[var(--accent-text)]">{initialUrl}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-end">
          <Button
            variant="ghost"
            size="sm"
            pill
            onClick={() => router.push('/dashboard')}
            className="px-4 py-2 text-[13px] font-semibold text-[var(--ink-secondary)]"
          >
            {tr('ยกเลิก', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            size="md"
            pill
            loading={isSaving}
            disabled={isSaving || !noteText.trim() || isOverLimit}
            onClick={handleSaveToNotes}
            className="px-5 text-[13px] font-semibold"
          >
            {!isSaving && <Check className="h-4 w-4" aria-hidden="true" />}
            <span>{tr('บันทึกลงโน้ตด่วน', 'Save to Quick Notes')}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
