'use client';

import SegmentedControl from '@/components/ui/SegmentedControl';
import { useI18n } from '@/lib/i18n/I18nProvider';
import type { DialogStreamMode } from '@/lib/camera/helpers';

interface StreamTypeFieldProps {
  editingCameraId: string | null;
  value: DialogStreamMode;
  onChange: (next: DialogStreamMode) => void;
}

/** Connection type switch (RTSP / HLS / snapshot / MJPEG). */
export default function StreamTypeField({
  editingCameraId,
  value,
  onChange,
}: StreamTypeFieldProps) {
  const { tr } = useI18n();
  const label = tr('ประเภทการเชื่อมต่อ (Stream Type)', 'Connection type (stream type)');

  return (
    <div>
      <span className="block text-xs font-semibold text-[var(--ink-secondary)]">{label}</span>
      <SegmentedControl
        label={label}
        className="mt-1.5"
        fullWidth
        value={value}
        onChange={(next) => onChange(next)}
        options={[
          ...(!editingCameraId
            // Short labels on purpose: four segments in a 343px dialog truncated
            // the long RTSP/HLS names, which named nothing. The field below
            // explains the URL.
            ? [{ value: 'rtsp' as const, label: 'RTSP' }]
            : []),
          { value: 'hls' as const, label: 'HLS' },
          { value: 'snapshot' as const, label: tr('ภาพนิ่ง', 'Snapshot') },
          { value: 'mjpeg' as const, label: 'MJPEG' },
        ]}
      />
    </div>
  );
}
