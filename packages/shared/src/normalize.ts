export function stripAccents(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeSenderName(name: string): string {
  return stripAccents(name).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizePhone(input: string): string {
  return input.replace(/[^0-9]/g, '');
}

export function truncate(input: string, max: number): string {
  return input.length <= max ? input : input.slice(0, max);
}
