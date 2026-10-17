import sharp from 'sharp';

export interface PreprocessCandidate {
  label: string;
  buffer: Buffer;
}

const MAX_WIDTH = 1280;

function basePipeline(image: Buffer): ReturnType<typeof sharp> {
  return sharp(image).rotate().resize({ width: MAX_WIDTH, withoutEnlargement: true });
}

export async function preprocessCandidates(image: Buffer): Promise<PreprocessCandidate[]> {
  const candidates: PreprocessCandidate[] = [];

  const original = await basePipeline(image).jpeg({ quality: 92 }).toBuffer();
  candidates.push({ label: 'original', buffer: original });

  const gray = await basePipeline(image)
    .grayscale()
    .normalize()
    .sharpen({ sigma: 1.2 })
    .jpeg({ quality: 92 })
    .toBuffer();
  candidates.push({ label: 'gray_sharpen', buffer: gray });

  const highContrast = await basePipeline(image)
    .grayscale()
    .normalise({ lower: 2, upper: 98 })
    .linear(1.35, -18)
    .threshold(140)
    .jpeg({ quality: 92 })
    .toBuffer();
  candidates.push({ label: 'threshold', buffer: highContrast });

  const meta = await sharp(image).metadata();
  const height = meta.height ?? 0;
  if (height > 200) {
    const bandTop = Math.floor(height * 0.3);
    const bandHeight = Math.floor(height * 0.45);
    const band = await sharp(image)
      .extract({ left: 0, top: bandTop, width: meta.width ?? MAX_WIDTH, height: bandHeight })
      .resize({ width: 1400, withoutEnlargement: false })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 1.5 })
      .jpeg({ quality: 92 })
      .toBuffer();
    candidates.push({ label: 'center_band', buffer: band });

    const bottom = await sharp(image)
      .extract({
        left: 0,
        top: Math.floor(height * 0.55),
        width: meta.width ?? MAX_WIDTH,
        height: Math.floor(height * 0.4),
      })
      .resize({ width: 1400, withoutEnlargement: false })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 1.5 })
      .jpeg({ quality: 92 })
      .toBuffer();
    candidates.push({ label: 'bottom_band', buffer: bottom });
  }

  return candidates;
}
