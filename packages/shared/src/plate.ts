import type { PlateFormat } from './types.js';

export function normalizePlate(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const MERCOSUL_REGEX = /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/;
const ANTIGA_REGEX = /^[A-Z]{3}[0-9]{4}$/;
const CODIGO_REGEX = /^[A-Z]{2}[0-9]{6}$/;

export function parsePlate(input: string): { plate: string; format: PlateFormat } | null {
  const plate = normalizePlate(input);
  if (MERCOSUL_REGEX.test(plate)) return { plate, format: 'mercosul' };
  if (ANTIGA_REGEX.test(plate)) return { plate, format: 'antiga' };
  if (CODIGO_REGEX.test(plate)) return { plate, format: 'codigo' };
  return null;
}

export function isValidPlate(input: string): boolean {
  return parsePlate(input) !== null;
}

export function detectPlateFormat(plate: string): PlateFormat | null {
  return parsePlate(plate)?.format ?? null;
}

export function formatPlate(plate: string): string {
  const n = normalizePlate(plate);
  if (MERCOSUL_REGEX.test(n)) return `${n.slice(0, 3)}-${n.slice(3)}`;
  if (ANTIGA_REGEX.test(n)) return `${n.slice(0, 3)}-${n.slice(3)}`;
  return n;
}

export function isLikelyPlateToken(token: string): boolean {
  return isValidPlate(token);
}
