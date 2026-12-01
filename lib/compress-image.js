// Browser-only: shrink a photo or poster before it is uploaded for an email.
// Vercel rejects requests over about 4.5 MB, and large images slow emails down.

const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.82;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable-image'));
    };
    img.src = url;
  });
}

/**
 * Returns a JPEG File no larger than 1600px on its longest side.
 * GIFs are returned unchanged so animations keep working, and so is any
 * JPEG/PNG/WebP that is already small enough and would not get smaller.
 * Throws 'unreadable-image' if the browser can't open the file (e.g. HEIC in Chrome).
 */
export async function compressImage(file) {
  if (file.type === 'image/gif') return file;

  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
  if (!blob) throw new Error('unreadable-image');

  const emailSafe = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
  if (emailSafe && scale === 1 && blob.size >= file.size) return file;

  const name = file.name.replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${name}.jpg`, { type: 'image/jpeg' });
}
