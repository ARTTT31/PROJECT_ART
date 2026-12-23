'use client';

import Select from '@/components/ui/Select';
import { useI18n } from '@/lib/i18n/I18nProvider';

interface SnapshotIntervalFieldProps {
  value: number;
  onChange: (value: number) => void;
}

/** Refresh interval for snapshot cameras. */
export default function SnapshotIntervalField({ value, onChange }: SnapshotIntervalFieldProps) {
  const { tr } = useI18n();
  const label = tr('รอบการรีเฟรชภาพนิ่ง (วินาที)', 'Snapshot refresh interval (seconds)');

  return (
    <div>
      <label className="block text-xs font-semibold text-[var(--ink)]">{label}</label>
      <Select
        ariaLabel={label}
        value={String(value)}
        onChange={(next) => onChange(Number(next))}
        size="md"
        options={[
          { value: '1', label: tr('ทุก 1 วินาที (เร็ว)', 'Every 1 second (fast)') },
          { value: '2', label: tr('ทุก 2 วินาที', 'Every 2 seconds') },
          { value: '3', label: tr('ทุก 3 วินาที (แนะนำ)', 'Every 3 seconds (recommended)') },
          { value: '5', label: tr('ทุก 5 วินาที', 'Every 5 seconds') },
          { value: '10', label: tr('ทุก 10 วินาที', 'Every 10 seconds') },
        ]}
        className="mt-1 w-full"
      />
    </div>
  );
}
