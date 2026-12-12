const sampleWidth = 48;
const sampleHeight = 32;
const poseReferences = ["fleet-olive.webp", "fleet-ivory-matched.webp", "fleet-navy.webp"];

export function detectHeroPhotoFlip(frame: Uint8ClampedArray, references: Uint8ClampedArray[]): boolean | null {
  function distance(reference: Uint8ClampedArray, flip: boolean) {
    let score = 0;
    for (let y = 0; y < sampleHeight; y++) {
      for (let x = 0; x < sampleWidth; x++) {
        const i = (y * sampleWidth + x) * 4;
        const j = (y * sampleWidth + (flip ? sampleWidth - 1 - x : x)) * 4;
        const opacity = Math.min(reference[i + 3], frame[j + 3]) / 255;
        const light = (reference[i] - frame[j]) * .299 +
          (reference[i + 1] - frame[j + 1]) * .587 + (reference[i + 2] - frame[j + 2]) * .114;
        score += (Math.abs(reference[i + 3] - frame[j + 3]) * .55 + opacity * Math.abs(light)) / 255;
      }
    }
    return score;
  }
  if (!references.length) return null;
  const direct = Math.min(...references.map((reference) => distance(reference, false)));
  const mirrored = Math.min(...references.map((reference) => distance(reference, true)));
  if (Math.abs(direct - mirrored) < sampleWidth * sampleHeight * .018) return null;
  return mirrored < direct;
}

function context(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const drawing = canvas.getContext("2d");
  if (!drawing) throw new Error("Browser tidak dapat menyiapkan foto.");
  return drawing;
}

function sample(image: CanvasImageSource) {
  const drawing = context(sampleWidth, sampleHeight);
  drawing.drawImage(image, 0, 0, sampleWidth, sampleHeight);
  return drawing.getImageData(0, 0, sampleWidth, sampleHeight).data;
}

function bounds(bitmap: ImageBitmap) {
  const width = 160;
  const height = Math.max(1, Math.round(width * bitmap.height / bitmap.width));
  const drawing = context(width, height);
  drawing.drawImage(bitmap, 0, 0, width, height);
  const { data } = drawing.getImageData(0, 0, width, height);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 24) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) throw new Error("Foto kosong. Pilih foto Jeep yang terlihat.");
  left = Math.max(0, left - 1);
  top = Math.max(0, top - 1);
  right = Math.min(width, right + 2);
  bottom = Math.min(height, bottom + 2);
  return {
    x: left * bitmap.width / width, y: top * bitmap.height / height,
    width: (right - left) * bitmap.width / width, height: (bottom - top) * bitmap.height / height,
  };
}

export async function prepareHeroPhoto(file: File): Promise<{ photo: File; flip: boolean | null }> {
  if (file.size > 3_000_000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("Pilih foto JPEG, PNG, atau WebP maksimal 3 MB.");

  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Foto tidak dapat dibaca."); });
  try {
    if (bitmap.width * bitmap.height > 26_000_000 || bitmap.width < 100 || bitmap.height < 100 ||
        bitmap.width > bitmap.height * 5 || bitmap.height > bitmap.width * 5)
      throw new Error("Pilih foto Jeep dengan ukuran dan proporsi yang wajar.");
    const crop = bounds(bitmap);
    const drawing = context(768, 512);
    const scale = Math.min(720 / crop.width, 408 / crop.height);
    const width = crop.width * scale;
    const height = crop.height * scale;
    drawing.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, (768 - width) / 2, 477 - height, width, height);
    const blob = await new Promise<Blob | null>((resolve) => drawing.canvas.toBlob(resolve, "image/webp", .9));
    if (!blob || blob.type !== "image/webp") throw new Error("Browser belum mendukung penyiapan foto WebP.");
    const results = await Promise.allSettled(poseReferences.map(async (name) => {
      const response = await fetch("/images/landing/" + name, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error("Referensi foto belum tersedia.");
      const image = await createImageBitmap(await response.blob());
      try { return sample(image); } finally { image.close(); }
    }));
    const references = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
    return {
      photo: new File([blob], "jeep-beranda.webp", { type: blob.type }),
      flip: detectHeroPhotoFlip(sample(drawing.canvas), references),
    };
  } finally {
    bitmap.close();
  }
}
