import { extractDeliveryTime } from '@quality10/shared';
import type { InterpretationInput, MessageInterpretation } from './message-interpretation.js';

type VehicleProposal = MessageInterpretation['vehicles'][number];
type Interpreter = (input: InterpretationInput) => Promise<MessageInterpretation>;

function emptyProposal(action: VehicleProposal['action'], sourceMessageKeys: string[]): VehicleProposal {
  return {
    action, sourceMessageKeys, uncertain: false, plate: null, vin: null, vinSuffix: null,
    model: null, color: null, predictedDeliveryAt: null, notes: null,
  };
}

const completion = /^(?:(?:teste?\s+drive)\s+(?:feito|pronto)|pront[oa])(?:\s*(?:[!.✅]|✔\uFE0F?))*$/iu;
const finishRequest = /^(\d{4,8}|[A-HJ-NPR-Z]{2}\d{6})\s*[-–:]?\s+(finalizar para entrega)[.!]?$/iu;
const clockCaption = /^(?:[01]?\d|2[0-3])\s*[:h]\s*[0-5]\d\s*h?$/iu;

export async function interpretOperationalMessage(input: InterpretationInput, interpret: Interpreter): Promise<MessageInterpretation> {
  const body = input.message.body?.trim() ?? '';
  const sources = [input.message.key];
  const quote = input.message.quotedKey;
  if (quote && input.context.some(message => message.key === quote)) sources.push(quote);

  const requested = finishRequest.exec(body);
  if (requested) {
    return { uncertain: false, vehicles: [{
      ...emptyProposal('upsert', sources), vinSuffix: requested[1]!.toUpperCase(), notes: requested[2]!,
    }] };
  }

  const isCompletion = completion.test(body);
  const hasImage = Boolean(input.image || input.loadImage);
  if (isCompletion && (!hasImage || quote)) {
    // SQL resolves a direct quote in its own group. An unidentified confirmation goes to review.
    return { uncertain: false, vehicles: [emptyProposal('ready', sources)] };
  }

  const result = await interpret(input);
  if (isCompletion) {
    const [vehicle] = result.vehicles;
    if (result.vehicles.length !== 1 || !vehicle) {
      return { uncertain: true, vehicles: [{ ...emptyProposal('ready', sources), uncertain: true }] };
    }
    // For a completion only the identity from the photo participates in matching.
    return { uncertain: result.uncertain, vehicles: [{
      ...emptyProposal('ready', vehicle.sourceMessageKeys), plate: vehicle.plate,
      vin: vehicle.vin, vinSuffix: vehicle.vinSuffix, uncertain: vehicle.uncertain,
    }] };
  }
  if (hasImage && clockCaption.test(body) && result.vehicles.length === 1 && result.vehicles[0]?.action === 'upsert') {
    const delivery = extractDeliveryTime(body, new Date(input.message.timestamp), { tz: input.timezone });
    if (delivery) return { ...result, vehicles: [{ ...result.vehicles[0], predictedDeliveryAt: delivery.toISOString() }] };
  }
  return result;
}
