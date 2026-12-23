'use client';

import { useState } from 'react';
import {
  QUICK_LINK_ICON_MAP,
  getQuickLinkFaviconUrl,
  matchBrandIconByUrl,
  type QuickLinkIconKey,
} from '@/utils/quickLinks';

interface QuickLinkIconProps {
  icon: QuickLinkIconKey;
  url: string;
  size?: number;
  color?: string;
  className?: string;
}

/**
 * Renders a quick link's icon. When `icon === 'favicon'`, it loads the site's
 * favicon first and gracefully falls back to a matching built-in brand icon or
 * `Globe` if the image cannot be fetched (offline, LAN host, or 404).
 */
export function QuickLinkIcon({
  icon,
  url,
  size = 17,
  color,
  className,
}: QuickLinkIconProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const faviconUrl = icon === 'favicon' ? getQuickLinkFaviconUrl(url) : null;

  if (faviconUrl && failedUrl !== faviconUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={faviconUrl}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(faviconUrl)}
        className={['shrink-0 rounded-[4px] object-contain', className].filter(Boolean).join(' ')}
        style={{ width: size, height: size }}
      />
    );
  }

  const fallbackKey: QuickLinkIconKey =
    icon === 'favicon' ? (matchBrandIconByUrl(url) ?? 'globe') : icon;
  const FallbackIcon = QUICK_LINK_ICON_MAP[fallbackKey] ?? QUICK_LINK_ICON_MAP.link;

  return (
    <FallbackIcon
      size={size}
      aria-hidden="true"
      className={className}
      style={color ? { color } : undefined}
    />
  );
}

export default QuickLinkIcon;
