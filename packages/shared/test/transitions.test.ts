import { describe, expect, it } from 'vitest';
import {
  VEHICLE_TRANSITIONS,
  availableTransitions,
  canTransition,
} from '../src/transitions.js';
import type { VehicleStatus } from '../src/types.js';

const ALL: VehicleStatus[] = ['waiting', 'washing', 'ready', 'processing_error'];

describe('transições de status do veículo', () => {
  it('permite exatamente as transições declaradas', () => {
    const expected: Record<VehicleStatus, VehicleStatus[]> = {
      waiting: ['washing', 'ready', 'processing_error'],
      washing: ['waiting', 'ready', 'processing_error'],
      ready: ['washing', 'waiting'],
      processing_error: ['waiting', 'washing', 'ready'],
    };
    for (const from of ALL) {
      for (const to of ALL) {
        expect(canTransition(from, to)).toBe(expected[from].includes(to));
      }
    }
  });

  it('não permite transição para o mesmo status', () => {
    for (const status of ALL) {
      expect(canTransition(status, status)).toBe(false);
    }
  });

  it('não permite sair de pronto para erro de processamento', () => {
    expect(canTransition('ready', 'processing_error')).toBe(false);
  });

  it('permite recuperar de erro de processamento para qualquer status', () => {
    expect(canTransition('processing_error', 'waiting')).toBe(true);
    expect(canTransition('processing_error', 'washing')).toBe(true);
    expect(canTransition('processing_error', 'ready')).toBe(true);
  });

  it('permite ciclo waiting <-> washing e conclusão a partir de ambos', () => {
    expect(canTransition('waiting', 'washing')).toBe(true);
    expect(canTransition('washing', 'waiting')).toBe(true);
    expect(canTransition('waiting', 'ready')).toBe(true);
    expect(canTransition('washing', 'ready')).toBe(true);
  });

  it('availableTransitions expõe as saídas de cada status', () => {
    expect(availableTransitions('waiting')).toEqual(['washing', 'ready', 'processing_error']);
    expect(availableTransitions('ready')).toEqual(['washing', 'waiting']);
    expect(availableTransitions('processing_error')).toEqual(['waiting', 'washing', 'ready']);
    expect(availableTransitions('washing')).toEqual(['waiting', 'ready', 'processing_error']);
  });

  it('a tabela de transições cobre todos os status', () => {
    for (const status of ALL) {
      expect(VEHICLE_TRANSITIONS[status]).toBeDefined();
      for (const to of VEHICLE_TRANSITIONS[status]) {
        expect(ALL).toContain(to);
      }
    }
  });
});
