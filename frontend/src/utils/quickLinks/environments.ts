import {
  QUICK_LINK_ENVIRONMENT_LABELS,
  QUICK_LINK_ENV_KEYS,
  type QuickLink,
  type QuickLinkEnvironment,
  type QuickLinkEnvironmentKey,
} from './model';

export interface QuickLinkEnvironmentOption {
  key: QuickLinkEnvironmentKey;
  label: string;
  url: string;
}

/** Every destination this link offers, production first. */
export function quickLinkEnvironmentOptions(link: QuickLink): QuickLinkEnvironmentOption[] {
  const options: QuickLinkEnvironmentOption[] = [
    { key: 'production', label: QUICK_LINK_ENVIRONMENT_LABELS.production, url: link.url },
  ];
  for (const key of QUICK_LINK_ENV_KEYS) {
    const url = link.envs?.[key];
    if (url) options.push({ key, label: QUICK_LINK_ENVIRONMENT_LABELS[key], url });
  }
  return options;
}

/** The URL for a chosen environment; unknown values fall back to production. */
export function resolveQuickLinkUrl(
  link: QuickLink,
  environment: string | null | undefined,
): string {
  if (!environment || environment === 'production') return link.url;
  return link.envs?.[environment as QuickLinkEnvironment] ?? link.url;
}
