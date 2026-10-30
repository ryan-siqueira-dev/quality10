import type { VehicleStatus } from '@quality10/shared';
import { canTransition as canTransitionDomain, availableTransitions as domainTransitions } from '@quality10/shared';

// Existing washing records can still leave that state, but the UI never offers it as a destination.
export function canTransition(from: VehicleStatus, to: VehicleStatus): boolean {
  return to !== 'washing' && canTransitionDomain(from, to);
}

export function availableTransitions(from: VehicleStatus): VehicleStatus[] {
  return domainTransitions(from).filter((target) => target !== 'washing');
}
