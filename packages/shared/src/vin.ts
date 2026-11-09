import { parsePlate } from './plate.js';

export const VIN_LENGTH = 17;
export const VIN_SUFFIX_LENGTH = 8;

// VIN não usa I, O e Q (ISO 3779).
const VIN_CHARS = /^[A-HJ-NPR-Z0-9]+$/;
const VIN_TRANSLITERATION: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

export interface ParsedVin {
  vin: string;
  checkDigitValid: boolean;
}

export interface VehicleIdentifiers {
  plate: string | null;
  vin: string | null;
  vinSuffix: string | null;
}

export function normalizeVin(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Preserve an explicitly supplied chassis code; only 17 characters form a full VIN. */
export function parseReportedChassis(input: string): string | null {
  const value = normalizeVin(input);
  return value.length >= 9 && value.length <= VIN_LENGTH && VIN_CHARS.test(value) ? value : null;
}

/** Dígito verificador (posição 9) conforme ISO 3779. */
export function vinCheckDigitValid(vin: string): boolean {
  if (vin.length !== VIN_LENGTH) return false;
  let sum = 0;
  for (let i = 0; i < VIN_LENGTH; i++) {
    const char = vin.charAt(i);
    const value = /[0-9]/.test(char) ? Number(char) : VIN_TRANSLITERATION[char];
    if (value === undefined) return false;
    sum += value * (VIN_WEIGHTS[i] ?? 0);
  }
  const remainder = sum % 11;
  return vin.charAt(8) === (remainder === 10 ? 'X' : String(remainder));
}

export function parseVin(input: string): ParsedVin | null {
  const vin = normalizeVin(input);
  if (vin.length !== VIN_LENGTH || !VIN_CHARS.test(vin)) return null;
  return { vin, checkDigitValid: vinCheckDigitValid(vin) };
}

/**
 * Últimos 8 caracteres do chassi (ex.: VD665965), que é o que aparece no adesivo do vidro
 * e na legenda das fotos. Exige letras e pelo menos 4 dígitos para não confundir com
 * números de pedido ou sequências comuns em texto.
 */
export function parseVinSuffix(input: string): string | null {
  const suffix = normalizeVin(input);
  if (suffix.length !== VIN_SUFFIX_LENGTH || !VIN_CHARS.test(suffix)) return null;
  const digits = (suffix.match(/[0-9]/g) ?? []).length;
  const letters = suffix.length - digits;
  return digits >= 4 && letters >= 1 ? suffix : null;
}

export function vinSuffixOf(vin: string): string {
  return vin.slice(-VIN_SUFFIX_LENGTH);
}

/**
 * Converte a leitura de um motor de OCR em identificadores confiáveis: chassi completo só
 * com dígito verificador válido; caso contrário, aceita apenas o sufixo de 8 caracteres.
 */
export function vinFromReading(raw: string | null | undefined): {
  vin: string | null;
  vinSuffix: string | null;
} {
  if (!raw) return { vin: null, vinSuffix: null };
  const full = parseVin(raw);
  if (full) {
    return full.checkDigitValid
      ? { vin: full.vin, vinSuffix: vinSuffixOf(full.vin) }
      : { vin: null, vinSuffix: null };
  }
  return { vin: null, vinSuffix: parseVinSuffix(raw) };
}

/** Identificadores presentes em um texto (legenda, mensagem ou dica de OCR). */
export function identifiersFromText(text: string | null | undefined): VehicleIdentifiers {
  let plate: string | null = null;
  let vin: string | null = null;
  let vinSuffix: string | null = null;
  for (const token of (text ?? '').toUpperCase().split(/[^A-Z0-9]+/)) {
    if (!token) continue;
    if (!parseVinSuffix(token)) plate ??= parsePlate(token)?.plate ?? null;
    vin ??= parseVin(token)?.vin ?? null;
    vinSuffix ??= parseVinSuffix(token);
  }
  if (vin) vinSuffix = vinSuffixOf(vin);
  return { plate, vin, vinSuffix };
}

/** Dois conjuntos de identificadores se referem ao mesmo veículo? */
export function sharesIdentifier(a: VehicleIdentifiers, b: VehicleIdentifiers): boolean {
  return (
    (a.vin !== null && a.vin === b.vin) ||
    (a.vinSuffix !== null && a.vinSuffix === b.vinSuffix) ||
    (a.plate !== null && a.plate === b.plate)
  );
}
