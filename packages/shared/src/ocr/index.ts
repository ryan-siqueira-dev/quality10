export {
  TesseractOcrEngine,
  MockOcrEngine,
  makeOcrEngine,
  collectOcrWords,
  wordsForWindow,
  scorePlateMatch,
  type OcrEngine,
  type OcrResult,
  type OcrCandidateResult,
  type OcrWord,
} from './engine.js';
export { preprocessCandidates, type PreprocessCandidate } from './preprocess.js';
