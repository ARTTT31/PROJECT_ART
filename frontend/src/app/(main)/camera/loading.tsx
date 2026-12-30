'use client';

import { useEffect, useState } from 'react';
import { CameraPageSkeleton } from '@/components/Camera/CameraSkeleton';
import { scopedStorageKey } from '@/lib/offline/localStore';

export default function CameraLoading() {
  const [viewCount, setViewCount] = useState<1 | 2 | 4>(1);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(scopedStorageKey('camera-view'));
      if (!raw) return;
      const saved = JSON.parse(raw) as { count?: unknown };
      if (saved.count === 2 || saved.count === 4) {
        setViewCount(saved.count);
      }
    } catch {
      // Ignore storage read errors and keep default 1-slot skeleton.
    }
  }, []);

  return <CameraPageSkeleton viewCount={viewCount} />;
}
