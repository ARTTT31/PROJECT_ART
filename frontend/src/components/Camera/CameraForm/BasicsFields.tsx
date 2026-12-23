'use client';

import { useI18n } from '@/lib/i18n/I18nProvider';

interface BasicsFieldsProps {
  name: string;
  onNameChange: (value: string) => void;
  location: string;
  onLocationChange: (value: string) => void;
}

/** Camera name and location inputs. */
export default function BasicsFields({
  name,
  onNameChange,
  location,
  onLocationChange,
}: BasicsFieldsProps) {
  const { tr } = useI18n();

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor="camera-name" className="block text-xs font-semibold text-[var(--ink)]">
          {tr('ชื่อกล้อง', 'Camera name')} <span className="text-[var(--danger)]">*</span>
        </label>
        <input
          id="camera-name"
          type="text"
          required
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={tr('เช่น หน้าร้าน', 'e.g. Front entrance')}
          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
      </div>

      <div>
        <label htmlFor="camera-location" className="block text-xs font-semibold text-[var(--ink)]">
          {tr('ตำแหน่ง (ไม่บังคับ)', 'Location (optional)')}
        </label>
        <input
          id="camera-location"
          type="text"
          value={location}
          onChange={(e) => onLocationChange(e.target.value)}
          placeholder={tr('เช่น ประตูหน้า', 'e.g. Main door')}
          className="mt-1 block w-full rounded-apple-widget border border-[var(--hairline)] bg-[var(--surface-grouped)] px-3 py-2 text-sm text-[var(--ink)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-hidden focus:ring-2 focus:ring-[var(--accent-ring)]"
        />
      </div>
    </div>
  );
}
