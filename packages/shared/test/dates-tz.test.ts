process.env.TZ = 'America/Los_Angeles';

import { describe, expect, it } from 'vitest';
import { dayKey, dayOfWeekTz, formatInTz, startOfWeekTz } from '../src/dates.js';

const TZ = 'America/Sao_Paulo';

describe('dates com runtime em fuso diferente', () => {
  it('startOfWeekTz retorna segunda-feira no fuso do negócio', () => {
    const wednesday = new Date('2026-10-14T15:00:00-03:00');
    const weekStart = startOfWeekTz(wednesday, TZ);
    expect(formatInTz(weekStart, 'yyyy-MM-dd HH:mm', TZ)).toBe('2026-10-12 00:00');
    expect(dayOfWeekTz(weekStart, TZ)).toBe(1);
  });

  it('classifica o dia da semana pelo fuso do negócio', () => {
    const sundayNightSp = new Date('2026-10-11T22:00:00-03:00');
    expect(dayOfWeekTz(sundayNightSp, TZ)).toBe(0);
    const mondayMidnightSp = new Date('2026-10-12T00:30:00-03:00');
    expect(dayOfWeekTz(mondayMidnightSp, TZ)).toBe(1);
  });

  it('dayKey permanece estável independente do runtime', () => {
    expect(dayKey(new Date('2026-10-12T01:00:00-03:00'), TZ)).toBe('2026-10-12');
  });
});
