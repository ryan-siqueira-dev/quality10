import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { preprocessCandidates } from '../src/ocr/preprocess.js';

describe('preprocessCandidates', () => {
  it('inclui crop-ancla apertado sobre placa no centro de foto vertical', async () => {
    const svg = `<svg width="900" height="1600" xmlns="http://www.w3.org/2000/svg">
      <rect width="900" height="1600" fill="#888" />
      <rect x="280" y="455" width="340" height="85" rx="5" fill="white" stroke="#0645ad" stroke-width="5" />
      <rect x="284" y="459" width="332" height="18" fill="#0645ad" />
      <text x="450" y="515" text-anchor="middle" font-family="Arial" font-size="58" font-weight="bold" fill="black">TPN9D15</text>
    </svg>`;
    const image = await sharp(Buffer.from(svg)).png().toBuffer();

    const candidates = await preprocessCandidates(image);
    const anchor = candidates.find((candidate) => candidate.label === 'anchor_w38_x50_y28');
    const bluePlate = candidates.find((candidate) => candidate.label === 'blueplate_1');

    expect(anchor).toBeDefined();
    expect(bluePlate).toBeDefined();
    const dimensions = await sharp(anchor!.buffer).metadata();
    expect(dimensions.width).toBe(1400);
    expect(candidates.length).toBeLessThanOrEqual(24);
  });
});
