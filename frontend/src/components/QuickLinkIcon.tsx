'use client';

import { useState } from 'react';
import {
  QUICK_LINK_ICON_MAP,
  getQuickLinkFaviconSources,
  isAutoQuickLinkIcon,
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

function relativeLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return null;
  const raw =
    match[1].length === 3
      ? match[1]
          .split('')
          .map((char) => char + char)
          .join('')
      : match[1];
  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(raw.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Near-black brand colours (GitHub, X, Apple, Notion…) vanish on the dark
 * surface. Mixing them toward `--ink` keeps the hue while staying readable in
 * both themes; light mode barely changes because its `--ink` is dark.
 */
function readableIconColor(color: string): string {
  const luminance = relativeLuminance(color);
  if (luminance === null || luminance >= 0.16) return color;
  return `color-mix(in srgb, ${color.trim()} 60%, var(--ink))`;
}

/**
 * Renders a quick link's icon. The auto state (`favicon`, plus the legacy
 * `link` key) loads the real site icon from the first source that works, then
 * falls back to a matching built-in brand icon or `Globe` (offline, LAN host,
 * or 404). Any other key renders that exact icon the user picked.
 */
export function QuickLinkIcon({
  icon,
  url,
  size = 17,
  color,
  className,
}: QuickLinkIconProps) {
  const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(() => new Set());
  const auto = isAutoQuickLinkIcon(icon);
  const sources = auto ? getQuickLinkFaviconSources(url) : [];
  const faviconUrl = sources.find((source) => !failedSources.has(source)) ?? null;

  if (faviconUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        key={faviconUrl}
        src={faviconUrl}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() =>
          setFailedSources((previous) => {
            const next = new Set(previous);
            next.add(faviconUrl);
            return next;
          })
        }
        className={[
          'shrink-0 rounded-[4px] bg-[var(--favicon-plate)] object-contain',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ width: size, height: size }}
      />
    );
  }

  const fallbackKey: QuickLinkIconKey = auto ? (matchBrandIconByUrl(url) ?? 'globe') : icon;
  const FallbackIcon = QUICK_LINK_ICON_MAP[fallbackKey] ?? QUICK_LINK_ICON_MAP.globe;

  return (
    <FallbackIcon
      size={size}
      aria-hidden="true"
      className={className}
      style={color ? { color: readableIconColor(color) } : undefined}
    />
  );
}

export default QuickLinkIcon;
