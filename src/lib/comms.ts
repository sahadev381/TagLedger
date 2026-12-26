/**
 * Client-side WhatsApp / SMS deep-link builders and photo evidence compressor.
 * Always use <a href={...} target="_blank" rel="noopener noreferrer"> rather than
 * window.open() so links behave safely inside sandboxed iframes.
 */

export function cleanPhoneForMessaging(rawPhone?: string): string {
  if (!rawPhone) return '';
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';
  // Auto-prepend Nepal country code (977) for standard 10-digit mobile numbers starting with 9
  if (digits.length === 10 && digits.startsWith('9')) {
    return `977${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const cleaned = cleanPhoneForMessaging(phone);
  const encoded = encodeURIComponent(message);
  return cleaned ? `https://wa.me/${cleaned}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildSmsUrl(phone: string | undefined, message: string): string {
  const cleaned = cleanPhoneForMessaging(phone);
  const encoded = encodeURIComponent(message);
  return cleaned ? `sms:${cleaned}?body=${encoded}` : `sms:?body=${encoded}`;
}

/**
 * Resizes and compresses a selected/captured photo into a compact JPEG data URL
 * capped safely under ~110 KB so it can be attached to slips, assets, and RMA
 * tickets in Firestore without risking document-size limits.
 */
export async function compressPhotoEvidence(
  file: File,
  maxDimension = 720,
  quality = 0.62
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        // Step down quality once if still large
        if (dataUrl.length > 125_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.42);
        }
        if (dataUrl.length > 135_000) {
          reject(new Error('Photo is still too large after compression. Choose a simpler shot.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function buildMapsExternalUrl(lat: number, lng: number, label?: string): string {
  const q = label ? `${lat},${lng}(${encodeURIComponent(label)})` : `${lat},${lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
