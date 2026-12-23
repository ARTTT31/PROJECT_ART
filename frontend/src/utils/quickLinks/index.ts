'use client';

/**
 * Quick-link domain helpers, split by concern:
 * - `icons`        icon keys, picker catalogue, brand fallbacks
 * - `favicon`      real website icon sources
 * - `model`        the stored shape, URL rules, parse/serialize
 * - `environments` legacy production/staging/development destinations
 * - `visibility`   which links this account may see
 *
 * Import from `@/utils/quickLinks`; this barrel keeps every existing import.
 */
export * from './icons';
export * from './favicon';
export * from './model';
export * from './environments';
export * from './visibility';
export { isPublicExternalHostname } from '../publicHost';
