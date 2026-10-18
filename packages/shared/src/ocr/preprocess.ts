import sharp from 'sharp';

export interface PreprocessCandidate {
  label: string;
  buffer: Buffer;
}

const MAX_WIDTH = 1280;
/** Proporção aproximada de uma placa Mercosul (lado maior / lado menor). */
export const PLATE_ASPECT = 4.2;

function basePipeline(image: Buffer): ReturnType<typeof sharp> {
  return sharp(image).rotate().resize({ width: MAX_WIDTH, withoutEnlargement: true });
}

async function cropCandidate(
  image: Buffer,
  region: { left: number; top: number; width: number; height: number },
  label: string,
): Promise<PreprocessCandidate | null> {
  if (region.width < 40 || region.height < 12) return null;
  try {
    const buffer = await sharp(image)
      .extract(region)
      .resize({ width: 1400, withoutEnlargement: false })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 1.6 })
      .jpeg({ quality: 95 })
      .toBuffer();
    return { label, buffer };
  } catch {
    return null;
  }
}

interface BluePlateRegion {
  left: number;
  top: number;
  width: number;
  height: number;
  angle: number;
  score: number;
}

/** A faixa azul "BRASIL" é um marcador visual forte das placas Mercosul. */
async function detectBluePlateRegions(image: Buffer): Promise<BluePlateRegion[]> {
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 240 || height < 100) return [];

  const analysisWidth = 640;
  const scale = analysisWidth / width;
  const analysisHeight = Math.round(height * scale);
  const { data, info } = await sharp(image)
    .resize({ width: analysisWidth, height: analysisHeight, fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const rowRuns: Array<{ y: number; left: number; right: number }> = [];

  for (let y = Math.floor(analysisHeight * 0.22); y < Math.floor(analysisHeight * 0.78); y++) {
    let start = -1;
    for (let x = Math.floor(analysisWidth * 0.1); x < Math.floor(analysisWidth * 0.9); x++) {
      const idx = (y * info.width + x) * channels;
      const red = data[idx];
      const green = data[idx + 1];
      const blue = data[idx + 2];
      const isBlue = blue > 65 && blue > red * 1.22 && blue > green * 1.02;
      if (isBlue && start < 0) start = x;
      if ((!isBlue || x === Math.floor(analysisWidth * 0.9) - 1) && start >= 0) {
        const end = isBlue ? x : x - 1;
        if (end - start >= 8) rowRuns.push({ y, left: start, right: end });
        start = -1;
      }
    }
  }

  // Junta pedaços da faixa (o texto BRASIL e o símbolo podem interromper o azul).
  const groups: Array<{ top: number; bottom: number; left: number; right: number; rows: number }> =
    [];
  for (const run of rowRuns) {
    const group = groups.find(
      (candidate) =>
        run.y <= candidate.bottom + 2 &&
        run.right > candidate.left - 12 &&
        run.left < candidate.right + 12,
    );
    if (group) {
      group.bottom = Math.max(group.bottom, run.y);
      group.left = Math.min(group.left, run.left);
      group.right = Math.max(group.right, run.right);
      group.rows++;
    } else {
      groups.push({ top: run.y, bottom: run.y, left: run.left, right: run.right, rows: 1 });
    }
  }

  const regions: BluePlateRegion[] = [];
  for (const group of groups) {
    const bandWidth = (group.right - group.left) / scale;
    if (bandWidth < width * 0.16) continue;

    // Estima a inclinação pela posição vertical média dos pixels azuis em cada x.
    let sumX = 0,
      sumY = 0,
      sumXX = 0,
      sumXY = 0,
      points = 0;
    for (let x = group.left; x <= group.right; x++) {
      let ySum = 0,
        yCount = 0;
      for (let y = group.top; y <= group.bottom; y++) {
        const idx = (y * info.width + x) * channels;
        const red = data[idx],
          green = data[idx + 1],
          blue = data[idx + 2];
        if (blue > 65 && blue > red * 1.22 && blue > green * 1.02) {
          ySum += y;
          yCount++;
        }
      }
      if (yCount === 0) continue;
      const originalX = x / scale;
      const originalY = ySum / yCount / scale;
      sumX += originalX;
      sumY += originalY;
      sumXX += originalX * originalX;
      sumXY += originalX * originalY;
      points++;
    }
    const denominator = points * sumXX - sumX * sumX;
    const slope = denominator ? (points * sumXY - sumX * sumY) / denominator : 0;
    const angle = Math.atan(slope) * (180 / Math.PI);
    const bandTop = group.top / scale;
    const bandHeight = (group.bottom - group.top + 1) / scale;
    const cropWidth = Math.min(width, Math.round(bandWidth * 1.12));
    // A faixa azul é só o topo da placa; inclui o campo branco abaixo dela.
    const cropHeight = Math.min(height, Math.round(Math.max(cropWidth / 2.8, bandHeight * 2.3)));
    const centerX = (group.left + group.right) / 2 / scale;
    const left = Math.max(0, Math.min(width - cropWidth, Math.round(centerX - cropWidth / 2)));
    const top = Math.max(0, Math.min(height - cropHeight, Math.round(bandTop - cropHeight * 0.03)));
    regions.push({
      left,
      top,
      width: cropWidth,
      height: cropHeight,
      angle,
      score: bandWidth * bandHeight,
    });
  }
  return regions.sort((a, b) => b.score - a.score).slice(0, 2);
}

async function bluePlateCandidate(
  image: Buffer,
  region: BluePlateRegion,
  index: number,
): Promise<PreprocessCandidate | null> {
  try {
    // Deskew ANTES do upscale; nesta ordem o Tesseract reconhece placas inclinadas
    // que não lê na foto inteira.
    const normalized = await sharp(image)
      .extract({ left: region.left, top: region.top, width: region.width, height: region.height })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 1.5 })
      .png()
      .toBuffer();
    const buffer = await sharp(normalized)
      .rotate(-region.angle, { background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .resize({ width: 1600 })
      .jpeg({ quality: 96 })
      .toBuffer();
    return { label: `blueplate_${index + 1}`, buffer };
  } catch {
    return null;
  }
}

/**
 * Localiza a placa pela maior "faixa de texto" (células escuras rodeadas de
 * claras) numa proporção 4.2:1, na metade inferior (capô/grade). Usa só
 * luminosidade por célula (barato, sem OCR) e devolve as melhores posições.
 *
 * Retorna regiões no espaço da imagem ORIGINAL (já convertido de volta).
 */
export async function detectPlateRegions(
  image: Buffer,
): Promise<{ left: number; top: number; width: number; height: number; score: number }[]> {
  const meta = await sharp(image).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 240 || height < 100) return [];

  const analysisWidth = 640;
  const scale = analysisWidth / width;
  const analysisHeight = Math.max(1, Math.round(height * scale));
  const { data, info } = await sharp(image)
    .resize({ width: analysisWidth, height: analysisHeight, fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const channels = info.channels;
  const w = info.width;
  const cols = Math.floor(analysisWidth / 8);
  const rows = Math.floor(analysisHeight / 8);
  // Luminosidade média por célula 8x8.
  const lum: number[][] = [];
  for (let r = 0; r < rows; r++) {
    lum[r] = [];
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      let n = 0;
      for (let y = r * 8; y < (r + 1) * 8 && y < analysisHeight; y++) {
        for (let x = c * 8; x < (c + 1) * 8 && x < analysisWidth; x++) {
          sum += data[(y * w + x) * channels];
          n++;
        }
      }
      lum[r][c] = n > 0 ? sum / n : 0;
    }
  }

  // Varre janelas ~4.2:1 na metade inferior procurando texto (células escuras)
  // dentro de área clara. Pontua por proporção de escuro + claro.
  const hMin = 3;
  const hMax = Math.max(4, Math.round(rows * 0.14));
  const halfStart = Math.floor(rows * 0.22);
  const candidates: { left: number; top: number; width: number; height: number; score: number }[] =
    [];

  for (let hCells = hMin; hCells <= hMax; hCells++) {
    const wCells = Math.round(hCells * PLATE_ASPECT);
    if (wCells < 6 || wCells > cols) continue;
    if (wCells * hCells > cols * rows * 0.22) continue;
    for (let r = halfStart; r + hCells <= rows; r++) {
      for (let c = 0; c + wCells <= cols; c++) {
        let bright = 0;
        let dark = 0;
        let total = 0;
        for (let rr = r; rr < r + hCells; rr++) {
          for (let cc = c; cc < wCells + c; cc++) {
            const v = lum[rr][cc];
            if (v > 180) bright++;
            else if (v < 110) dark++;
            total++;
          }
        }
        if (total === 0) continue;
        const brightRatio = bright / total;
        const darkRatio = dark / total;
        // Placa: tem texto escuro (dark) dentro de área clara (bright), mas não é
        // plano (ex.: parede clara sem texto) nem escuro demais (sombra).
        if (brightRatio > 0.42 && darkRatio > 0.15 && darkRatio < 0.5) {
          const score = darkRatio * 0.55 + brightRatio * 0.45;
          candidates.push({
            left: Math.round((c * 8) / scale),
            top: Math.round((r * 8) / scale),
            width: Math.round((wCells * 8) / scale),
            height: Math.round((hCells * 8) / scale),
            score,
          });
        }
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  // Une janelas vizinhas (o texto da placa frequentemente ocupa duas ou mais
  // janelas 4.2:1). Depois expande a altura para a proporção da placa inteira.
  const clusters: typeof candidates = [];
  for (const cand of candidates) {
    const cluster = clusters.find((p) => {
      const verticalOverlap =
        Math.min(p.top + p.height, cand.top + cand.height) - Math.max(p.top, cand.top);
      const minHeight = Math.min(p.height, cand.height);
      const horizontalGap = Math.max(
        0,
        Math.max(p.left, cand.left) - Math.min(p.left + p.width, cand.left + cand.width),
      );
      return (
        verticalOverlap >= minHeight * 0.55 && horizontalGap <= Math.min(p.width, cand.width) * 0.12
      );
    });
    if (cluster) {
      const right = Math.max(cluster.left + cluster.width, cand.left + cand.width);
      const bottom = Math.max(cluster.top + cluster.height, cand.top + cand.height);
      cluster.left = Math.min(cluster.left, cand.left);
      cluster.top = Math.min(cluster.top, cand.top);
      cluster.width = right - cluster.left;
      cluster.height = bottom - cluster.top;
      cluster.score = Math.max(cluster.score, cand.score);
    } else if (clusters.length < 12) {
      clusters.push({ ...cand });
    }
  }

  return clusters
    .filter((c) => c.width <= width * 0.72)
    .map((c) => {
      const targetHeight = Math.max(c.height, Math.round(c.width / PLATE_ASPECT));
      // A janela escura costuma estar no topo da placa; deslocar levemente para
      // baixo enquadra a linha completa (calibrado com fotos reais de celular).
      const top = Math.max(0, c.top + Math.round((targetHeight - c.height) * 0.25));
      const left = Math.max(0, c.left - Math.round(c.width * 0.025));
      const expandedWidth = Math.min(width - left, c.width + Math.round(c.width * 0.05));
      const cropHeight = Math.min(
        height - top,
        Math.max(targetHeight, Math.round(expandedWidth / PLATE_ASPECT)),
      );
      return { left, top, width: expandedWidth, height: cropHeight, score: c.score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);
}

/**
 * Cortes-ancla de placa para fotos de celular. O carro costuma ocupar o centro
 * do quadro e a placa fica entre 28% e 68% da altura (dependendo da distância e
 * do ângulo). Várias dimensões/centros são avaliados por contraste barato; só
 * os melhores 8 chegam ao OCR.
 */
async function plateAnchorCandidates(
  image: Buffer,
  width: number,
  height: number,
): Promise<PreprocessCandidate[]> {
  const ranked: Array<{
    region: { left: number; top: number; width: number; height: number };
    score: number;
    label: string;
  }> = [];
  const widthRatios = [0.32, 0.38];
  const centerRatios = [0.35, 0.5, 0.65];
  const topRatios = [0.28, 0.38, 0.48, 0.58, 0.68];

  for (const widthRatio of widthRatios) {
    const cropWidth = Math.round(width * widthRatio);
    const cropHeight = Math.round(cropWidth / 4);
    if (cropWidth < 120 || cropHeight < 30 || cropWidth > width || cropHeight > height) continue;

    for (const centerRatio of centerRatios) {
      const left = Math.max(
        0,
        Math.min(width - cropWidth, Math.round(width * centerRatio - cropWidth / 2)),
      );
      for (const topRatio of topRatios) {
        const top = Math.max(0, Math.min(height - cropHeight, Math.round(height * topRatio)));
        try {
          const { data } = await sharp(image)
            .extract({ left, top, width: cropWidth, height: cropHeight })
            .resize({ width: 96, height: 24, fit: 'fill' })
            .grayscale()
            .raw()
            .toBuffer({ resolveWithObject: true });
          let bright = 0;
          let dark = 0;
          for (const value of data) {
            if (value > 180) bright++;
            else if (value < 110) dark++;
          }
          const total = data.length;
          const brightRatio = bright / total;
          const darkRatio = dark / total;
          // Placa branca com caracteres escuros; min() penaliza paredes lisas
          // (muito claro, quase sem caracteres) e grade escura (vice-versa).
          const score = 2 * Math.min(brightRatio, darkRatio);
          ranked.push({
            region: { left, top, width: cropWidth, height: cropHeight },
            score,
            label: `anchor_w${Math.round(widthRatio * 100)}_x${Math.round(centerRatio * 100)}_y${Math.round(topRatio * 100)}`,
          });
        } catch {
          // Ignora cortes inválidos e mantém os outros candidatos.
        }
      }
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  const candidates: PreprocessCandidate[] = [];
  for (const item of ranked.slice(0, 8)) {
    const crop = await cropCandidate(image, item.region, item.label);
    if (crop) candidates.push(crop);
  }
  return candidates;
}

export async function preprocessCandidates(image: Buffer): Promise<PreprocessCandidate[]> {
  const candidates: PreprocessCandidate[] = [];
  const rotated = await basePipeline(image).jpeg({ quality: 92 }).toBuffer();
  // Dimensions after EXIF rotation (can differ from the raw metadata).
  const rotatedMeta = await sharp(rotated).metadata();
  const width = rotatedMeta.width ?? 0;
  const height = rotatedMeta.height ?? 0;

  // 1) Placa Mercosul: a faixa azul permite crop + deskew mais preciso.
  const blueRegions = await detectBluePlateRegions(rotated);
  for (const [i, region] of blueRegions.entries()) {
    const candidate = await bluePlateCandidate(rotated, region, i);
    if (candidate) candidates.push(candidate);
  }

  // 2) Cortes-ancla por contraste + regiões detectadas como placa.
  candidates.push(...(await plateAnchorCandidates(rotated, width, height)));
  const regions = await detectPlateRegions(rotated);
  for (const [i, region] of regions.entries()) {
    const crop = await cropCandidate(
      rotated,
      { left: region.left, top: region.top, width: region.width, height: region.height },
      `plate_${i + 1}`,
    );
    if (crop) candidates.push(crop);
  }

  // 3) Faixas amplas (capô/grade) — cobrem placas grandes e dão fallback.
  if (height > 300 && width > 300) {
    const bands: { top: number; height: number; label: string }[] = [
      { top: Math.floor(height * 0.35), height: Math.floor(height * 0.3), label: 'band_mid' },
      { top: Math.floor(height * 0.5), height: Math.floor(height * 0.35), label: 'band_low' },
      { top: Math.floor(height * 0.4), height: Math.floor(height * 0.5), label: 'band_car' },
    ];
    for (const band of bands) {
      const crop = await cropCandidate(
        rotated,
        { left: 0, top: band.top, width, height: Math.min(band.height, height - band.top) },
        band.label,
      );
      if (crop) candidates.push(crop);
    }
  }

  // 4) Pipeline clássico (imagem inteira) — mantém compatibilidade e pega placas grandes.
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

  if (height > 200) {
    const bandTop = Math.floor(height * 0.3);
    const bandHeight = Math.floor(height * 0.45);
    const band = await sharp(image)
      .extract({ left: 0, top: bandTop, width: width || MAX_WIDTH, height: bandHeight })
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
        width: width || MAX_WIDTH,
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
