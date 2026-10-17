import type { VehicleStatus } from './types.js';

export const VEHICLE_TRANSITIONS: Record<VehicleStatus, readonly VehicleStatus[]> = {
  waiting: ['washing', 'ready', 'processing_error'],
  washing: ['waiting', 'ready', 'processing_error'],
  ready: ['washing', 'waiting'],
  processing_error: ['waiting', 'washing', 'ready'],
};

export function canTransition(from: VehicleStatus, to: VehicleStatus): boolean {
  return VEHICLE_TRANSITIONS[from].includes(to);
}

export function availableTransitions(from: VehicleStatus): readonly VehicleStatus[] {
  return VEHICLE_TRANSITIONS[from];
}
