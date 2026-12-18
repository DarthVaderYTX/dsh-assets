/**
 * M1.6 asset configuration resolution (default config vs named variants).
 *
 * Pure helpers shared by the compiler, fingerprint, asset views, validation
 * and restore sanitization. Nothing here performs I/O or mutation.
 *
 * Reference-set semantics:
 *   - `asset.defaultReferenceImageMediaIds` is OPTIONAL: when present (even `[]`)
 *     it is the default config's manual reference set; when absent the default
 *     config falls back to legacy image `media[].primary` (M1.5 behavior).
 *   - `variant.referenceImageMediaIds` is OPTIONAL: when present (even `[]`) it
 *     is that variant's explicit set; when absent it falls back to the default
 *     config's EFFECTIVE set (manual or legacy-primary fallback).
 *   - Effective sets only ever contain existing image media, preserving order
 *     and de-duplicating by first occurrence.
 */
import { DEFAULT_CONFIG_ID, DEFAULT_CONFIG_NAME } from './common.js';

export { DEFAULT_CONFIG_ID, DEFAULT_CONFIG_NAME };

/** Set of existing image-media ids for one asset. */
export function imageMediaIdSet(asset) {
  const ids = new Set();
  for (const item of Array.isArray(asset?.media) ? asset.media : []) {
    if (item && item.kind === 'image' && typeof item.id === 'string' && item.id) ids.add(item.id);
  }
  return ids;
}

/** Keep only existing image ids, de-duplicated, in input order. */
export function filterImageMediaIds(asset, value) {
  if (!Array.isArray(value)) return [];
  const valid = imageMediaIdSet(asset);
  const seen = new Set();
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw) continue;
    if (!valid.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

/** True when the default config's reference set was manually fixed (stored array). */
export function isDefaultReferenceManual(asset) {
  return Array.isArray(asset?.defaultReferenceImageMediaIds);
}

/**
 * Effective default-config reference set: manual array when stored, otherwise
 * legacy image `media[].primary` fallback (in media order).
 */
export function effectiveDefaultReferenceImageMediaIds(asset) {
  if (Array.isArray(asset?.defaultReferenceImageMediaIds)) {
    return filterImageMediaIds(asset, asset.defaultReferenceImageMediaIds);
  }
  const seen = new Set();
  const ids = [];
  for (const item of Array.isArray(asset?.media) ? asset.media : []) {
    if (!item || item.kind !== 'image' || item.primary !== true) continue;
    if (typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    ids.push(item.id);
  }
  return ids;
}

/** Effective reference set for one named variant (explicit array or default fallback). */
export function effectiveVariantReferenceImageMediaIds(asset, variant) {
  if (variant && Array.isArray(variant.referenceImageMediaIds)) {
    return filterImageMediaIds(asset, variant.referenceImageMediaIds);
  }
  return effectiveDefaultReferenceImageMediaIds(asset);
}

/** Find a named variant on an asset; `default`/empty never matches. */
export function findVariant(asset, variantId) {
  if (typeof variantId !== 'string' || !variantId || variantId === DEFAULT_CONFIG_ID) return null;
  for (const variant of Array.isArray(asset?.variants) ? asset.variants : []) {
    if (variant && typeof variant === 'object' && variant.id === variantId) return variant;
  }
  return null;
}

/**
 * Resolved facet values for a config: every current asset facet key gets the
 * variant's value when it is a string, otherwise the facet's default value.
 * Unknown keys are ignored. Object key order follows `asset.facets`.
 */
export function resolveFacetValues(asset, variant) {
  const facets = Array.isArray(asset?.facets) ? asset.facets : [];
  const source =
    variant && variant.facetValues && typeof variant.facetValues === 'object' && !Array.isArray(variant.facetValues)
      ? variant.facetValues
      : {};
  const out = {};
  for (const facet of facets) {
    if (!facet || typeof facet !== 'object' || typeof facet.key !== 'string' || !facet.key) continue;
    const raw = source[facet.key];
    out[facet.key] = typeof raw === 'string' ? raw : typeof facet.value === 'string' ? facet.value : '';
  }
  return out;
}

/** Resolved facet list `[{key,label,value}]` in shared facet order. */
export function resolveFacets(asset, variant) {
  const facets = Array.isArray(asset?.facets) ? asset.facets : [];
  const values = resolveFacetValues(asset, variant);
  const out = [];
  for (const facet of facets) {
    if (!facet || typeof facet !== 'object' || typeof facet.key !== 'string' || !facet.key) continue;
    const label = (typeof facet.label === 'string' && facet.label.trim()) || facet.key;
    out.push({ key: facet.key, label, value: typeof values[facet.key] === 'string' ? values[facet.key] : '' });
  }
  return out;
}

/**
 * Resolve the config a shot selected for one bound asset.
 *
 * Returns `{ id, name, description, facets, referenceImageMediaIds, isDefault,
 * variantId, variantMissing }`. A missing/invalid selected variant id falls
 * back to the default config and sets `variantMissing: true` (the compiler
 * emits a warning; restore/PATCH clean such references).
 */
export function resolveAssetConfig(asset, selectedVariantId) {
  const assetObj = asset && typeof asset === 'object' ? asset : {};
  const requestedVariantId =
    typeof selectedVariantId === 'string' && selectedVariantId && selectedVariantId !== DEFAULT_CONFIG_ID
      ? selectedVariantId
      : null;
  const variant = requestedVariantId ? findVariant(assetObj, requestedVariantId) : null;
  if (variant) {
    return {
      id: variant.id,
      name: typeof variant.name === 'string' && variant.name ? variant.name : variant.id,
      description: typeof variant.description === 'string' ? variant.description : '',
      facets: resolveFacets(assetObj, variant),
      referenceImageMediaIds: effectiveVariantReferenceImageMediaIds(assetObj, variant),
      isDefault: false,
      variantId: variant.id,
      variantMissing: false,
    };
  }
  return {
    id: DEFAULT_CONFIG_ID,
    name: DEFAULT_CONFIG_NAME,
    description: typeof assetObj.description === 'string' ? assetObj.description : '',
    facets: resolveFacets(assetObj, null),
    referenceImageMediaIds: effectiveDefaultReferenceImageMediaIds(assetObj),
    isDefault: true,
    variantId: null,
    variantMissing: Boolean(requestedVariantId),
  };
}

/** True when the shot selects at least one non-default config (even if stale). */
export function hasNonDefaultVariantSelection(shot) {
  const map = shot?.assetVariants;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return false;
  return Object.values(map).some(
    (value) => typeof value === 'string' && value !== '' && value !== DEFAULT_CONFIG_ID,
  );
}

/** Build the view-level `variantUsage` object for one asset. */
export function variantUsageView(asset, variantUsageIndex) {
  const out = {};
  for (const variant of Array.isArray(asset?.variants) ? asset.variants : []) {
    if (!variant || typeof variant !== 'object' || typeof variant.id !== 'string') continue;
    const references = variantUsageIndex?.get?.(variant.id) || [];
    out[variant.id] = {
      projects: references.length,
      shots: references.reduce((total, entry) => total + (Array.isArray(entry.shotIds) ? entry.shotIds.length : 0), 0),
    };
  }
  return out;
}
