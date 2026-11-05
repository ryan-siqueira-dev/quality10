import { normalizePlate } from '@quality10/shared';
import type { OcrEngine } from '@quality10/shared/node';
import { z } from 'zod';
import {
  PHOTO_BUCKET,
  type JobRecord,
  type VehicleIdentity,
  type VehiclePatch,
  type VehicleRecord,
  type WorkerDb,
} from './db.js';
import { filterIdentityCandidatesByGroup, pickIdentityMatch, vehicleGroupJids } from './identity.js';
import { errorMessage, type Logger } from './logger.js';

const ocrJobPayloadSchema = z.object({
  messageId: z.string().min(1).optional(),
  vehicleId: z.string().min(1).optional(),
  mediaPath: z.string().min(1),
}).refine((payload) => Boolean(payload.messageId) !== Boolean(payload.vehicleId));

const MAX_ERROR_LENGTH = 500;

export async function processOcrJob(
  db: WorkerDb,
  job: JobRecord,
  engine: OcrEngine,
  logger: Logger,
  options: { isolateGroups?: boolean } = {},
): Promise<void> {
  try {
    const payload = ocrJobPayloadSchema.parse(job.payload);
    const image = await db.downloadStorage(PHOTO_BUCKET, payload.mediaPath);
    const result = await engine.recognize(image);
    const settings = await db.getBusinessSettings();
    const vehicle = payload.vehicleId
      ? await db.findVehicleById(payload.vehicleId)
      : await db.findVehicleByPhotoMessageId(payload.messageId!);

    const plateAccepted = result.plate !== null && result.confidence >= settings.lowOcrConfidence;
    const vinRead = result.vin ?? result.vinSuffix ?? null;
    const vinAccepted =
      vinRead !== null && (result.vinConfidence ?? 0) >= settings.lowOcrConfidence;
    const vin = vinAccepted ? (result.vin ?? null) : null;
    const vinSuffix = vinAccepted ? (result.vinSuffix ?? null) : null;
    const identityPlate = plateAccepted && result.plate ? normalizePlate(result.plate) : null;
    const identity: VehicleIdentity = { plate: identityPlate, vin, vinSuffix };
    const hasIdentity = identityPlate !== null || vin !== null || vinSuffix !== null;

    const summary = {
      plate: result.plate,
      confidence: result.confidence,
      engine: result.engine,
      accepted: plateAccepted,
      vin: result.vin ?? null,
      vinSuffix: result.vinSuffix ?? null,
      vinConfidence: result.vinConfidence ?? 0,
      vinAccepted,
      rawText: result.rawText.slice(0, 500),
      candidates: result.candidates.slice(0, 8).map((c) => ({
        label: c.label,
        confidence: c.confidence,
        text: c.text.slice(0, 200),
      })),
    };

    if (!vehicle) {
      await db.completeJob(job.id, { ...summary, vehicleId: null });
      logger.info('ocr_job_no_vehicle', { jobId: job.id });
      return;
    }

    let target: VehicleRecord = vehicle;
    let merged = false;
    let ambiguous = false;
    if (hasIdentity) {
      const others = (await db.findVehiclesByIdentity(identity)).filter(
        (candidate) => candidate.id !== vehicle.id,
      );
      const origins = options.isolateGroups ? await vehicleGroupJids(db, vehicle) : [];
      const candidates = options.isolateGroups
        ? await filterIdentityCandidatesByGroup(db, others, origins.length === 1 ? origins[0]! : null)
        : others;
      const match = pickIdentityMatch(candidates, identity);
      if (match?.ambiguous) {
        ambiguous = true;
      } else if (match) {
        // A foto identifica um veículo que já existe (ex.: vindo de lista): a foto migra para ele.
        await db.mergeVehicles(vehicle.id, match.vehicle.id);
        target = match.vehicle;
        merged = true;
      }
    }

    const patch: VehiclePatch = {};
    const existingPlateAccepted = target.plate !== null &&
      (target.plateStatus === 'confirmed' || target.plateStatus === 'ocr');
    const existingVinAccepted = target.vin !== null || target.vinSuffix !== null;
    const plateLocked = target.plateStatus === 'confirmed' || (existingPlateAccepted && !plateAccepted);
    const plateSkipped = plateLocked && result.plate !== null;
    if (result.plate !== null && !plateLocked) {
      patch.plate = normalizePlate(result.plate);
      patch.plateRaw = result.plate;
      patch.plateStatus = plateAccepted ? 'ocr' : 'needs_review';
      patch.ocrConfidence = result.confidence;
    } else if (result.plate === null && !plateLocked) {
      patch.ocrConfidence = result.confidence;
    }

    let vinConflict = false;
    if (vin && !target.vin) {
      if (target.vinSuffix && target.vinSuffix !== vinSuffix) {
        vinConflict = true;
      } else {
        patch.vin = vin;
      }
    } else if (vin && target.vin && target.vin !== vin) {
      vinConflict = true;
    } else if (vinSuffix && !target.vinSuffix) {
      patch.vinSuffix = vinSuffix;
    } else if (vinSuffix && target.vinSuffix !== vinSuffix) {
      vinConflict = true;
    }

    const recognizedIdentity = plateAccepted || vinAccepted;
    const existingIdentity = existingPlateAccepted || existingVinAccepted;
    // Existing review flags can reflect missing times or ambiguity, not just identification.
    patch.needsReview = vinConflict || ambiguous ||
      (!recognizedIdentity && (existingIdentity ? target.needsReview : true));
    await db.updateVehicle(target.id, patch);

    await db.completeJob(job.id, {
      ...summary,
      merged,
      ambiguous,
      plateSkipped,
      vinConflict,
      vehicleId: target.id,
    });
    logger.info('ocr_job_done', {
      jobId: job.id,
      accepted: plateAccepted,
      vinAccepted,
      merged,
      confidence: result.confidence,
      hasPlate: result.plate !== null,
      hasVin: vinRead !== null,
    });
  } catch (error) {
    const message = errorMessage(error).slice(0, MAX_ERROR_LENGTH);
    await db.failJob(job.id, message);
    logger.error('ocr_job_failed', { jobId: job.id, error: message });
  }
}
