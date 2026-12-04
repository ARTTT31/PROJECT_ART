/**
 * The product's own defaults for an unnamed workspace.
 *
 * Both languages live here because three places need the pair: the sidebar and
 * the browser title (which pick one by language), and the server branding
 * endpoint's fallback. Keeping one copy is what stops the Thai and English
 * strings drifting apart.
 */

export const DEFAULT_WORKSPACE_NAME = 'Workspace';
export const DEFAULT_WORKSPACE_TAGLINE_TH = 'จัดการวันทำงานของคุณให้ง่ายขึ้น';
export const DEFAULT_WORKSPACE_TAGLINE_EN = 'Manage your workday with ease';
