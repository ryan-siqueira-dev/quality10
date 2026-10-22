export {
  TesseractOcrEngine,
  MockOcrEngine,
  FallbackOcrEngine,
  makeOcrEngine,
  collectOcrWords,
  wordsForWindow,
  scorePlateMatch,
  type OcrEngine,
  type OcrResult,
  type OcrCandidateResult,
  type OcrWord,
} from './engine.js';
export {
  GeminiOcrEngine,
  detectImageMime,
  extractGeminiText,
  parseModelJson,
  resolvePlate,
  type GeminiOcrOptions,
  type GeminiPlateReading,
} from './gemini.js';
export { preprocessCandidates, type PreprocessCandidate } from './preprocess.js';
