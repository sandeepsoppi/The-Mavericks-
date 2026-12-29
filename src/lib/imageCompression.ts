import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_COMPRESSED_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_RAW_FILE_BYTES,
} from '../shared/constants.ts';

export interface CompressedPhotoResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  originalName: string;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this file as an image.'));
    img.src = objectUrl;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Browser failed to compress image.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read compressed image data.'));
    reader.readAsDataURL(blob);
  });
}

export async function compressIssuePhoto(file: File): Promise<CompressedPhotoResult> {
  const isAllowedMime = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type);
  if (!isAllowedMime) {
    throw new Error('Only JPEG, PNG, or WebP images are supported. Please pick a photo.');
  }

  if (file.size === 0) {
    throw new Error('The selected file appears to be empty.');
  }

  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error(
      `File is too large (${formatBytes(file.size)}). Please choose a photo under 20 MB.`,
    );
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const naturalW = img.naturalWidth;
    const naturalH = img.naturalHeight;
    if (!naturalW || !naturalH) {
      throw new Error('Invalid image dimensions.');
    }

    let maxEdge = MAX_IMAGE_DIMENSION;
    let targetW = naturalW;
    let targetH = naturalH;

    const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
    targetW = Math.max(1, Math.round(naturalW * scale));
    targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas compression is unavailable in this browser.');
    }

    let bestBlob: Blob | null = null;
    let finalW = targetW;
    let finalH = targetH;

    // Iteratively lower quality, then scale down if needed, until under 500 KB.
    for (let dimensionPass = 0; dimensionPass < 3; dimensionPass++) {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const quality of [0.84, 0.74, 0.64, 0.54, 0.44]) {
        const blob = await canvasToJpegBlob(canvas, quality);
        bestBlob = blob;
        finalW = targetW;
        finalH = targetH;
        if (blob.size <= MAX_COMPRESSED_BYTES) {
          break;
        }
      }

      if (bestBlob && bestBlob.size <= MAX_COMPRESSED_BYTES) {
        break;
      }

      maxEdge = Math.round(maxEdge * 0.75);
      const retryScale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
      targetW = Math.max(320, Math.round(naturalW * retryScale));
      targetH = Math.max(320, Math.round(naturalH * retryScale));
    }

    if (!bestBlob) {
      throw new Error('Could not compress image.');
    }

    if (bestBlob.size > MAX_COMPRESSED_BYTES) {
      throw new Error(
        `Photo could not be compressed under 500 KB (${formatBytes(bestBlob.size)}). Try cropping closer.`,
      );
    }

    const dataUrl = await blobToDataUrl(bestBlob);
    const base64 = dataUrl.split(',')[1] ?? '';

    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      originalBytes: file.size,
      compressedBytes: bestBlob.size,
      width: finalW,
      height: finalH,
      originalName: file.name,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
