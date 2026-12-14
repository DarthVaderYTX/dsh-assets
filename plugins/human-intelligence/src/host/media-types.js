/**
 * Shared media type maps used by upload handling and dataset validation.
 */
export const IMAGE_TYPES = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['bmp', 'image/bmp'],
  ['avif', 'image/avif'],
]);

export const VIDEO_TYPES = new Map([
  ['mp4', 'video/mp4'],
  ['m4v', 'video/mp4'],
  ['webm', 'video/webm'],
  ['ogg', 'video/ogg'],
  ['ogv', 'video/ogg'],
  ['mov', 'video/quicktime'],
  ['mkv', 'video/x-matroska'],
]);

export const MIME_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogv',
  'video/quicktime': 'mov',
  'video/x-matroska': 'mkv',
};

/**
 * Checks that a stored media reference matches a dataset modality. The
 * extension is authoritative because uploads are named from the declared
 * MIME type; both must agree with the dataset modality.
 */
export function mediaMatchesModality(modality, media) {
  if (!media || typeof media.mime !== 'string') return false;
  const extension = String(media.file || '').split('.').pop().toLowerCase();
  const expected = IMAGE_TYPES.get(extension) || VIDEO_TYPES.get(extension);
  if (!expected) return false;
  if (modality === 'image') return IMAGE_TYPES.has(extension) && media.mime.toLowerCase() === expected;
  if (modality === 'video') return VIDEO_TYPES.has(extension) && media.mime.toLowerCase() === expected;
  return true;
}
