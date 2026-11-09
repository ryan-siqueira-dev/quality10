interface ChassisReading { vin: string | null; vinSuffix: string | null }
interface ChassisChoice extends ChassisReading { uncertain: boolean }
const valid = /^[A-HJ-NPR-Z0-9]{4,17}$/;
const compatible = (a: string, b: string) => a.endsWith(b) || b.endsWith(a);
const normalized = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Choose only supplied, compatible characters; never assemble or pad a chassis. */
export function mostCompleteChassis(text: ChassisReading, image: ChassisReading): ChassisChoice {
  const readings = [text.vin, text.vinSuffix, image.vin, image.vinSuffix]
    .filter((value): value is string => Boolean(value)).map(normalized);
  const fallback = { vin: text.vin ?? image.vin, vinSuffix: text.vinSuffix ?? image.vinSuffix };
  if (readings.some(value => !valid.test(value)) || readings.some(a => readings.some(b => !compatible(a, b)))) {
    return { ...fallback, uncertain: true };
  }
  const longest = readings.sort((a, b) => b.length - a.length)[0];
  if (!longest) return { ...fallback, uncertain: false };
  return longest.length > 8
    ? { vin: longest, vinSuffix: longest.slice(-8), uncertain: false }
    : { vin: null, vinSuffix: longest, uncertain: false };
}

/** Expand a model's suffix only from a unique whole identifier in current text. */
export function preserveTextChassis(reading: ChassisReading, body: string | null): ChassisChoice {
  const readings = [reading.vin, reading.vinSuffix].filter((value): value is string => Boolean(value)).map(normalized);
  if (!readings.length || readings.some(value => !valid.test(value))) return { ...reading, uncertain: false };
  const text = (body ?? '').toUpperCase();
  const explicit = new Set([...text.matchAll(/\b(?:CHASSI|CHASSIS|VIN|VID)\s*[:#-]?\s*\*?([A-Z0-9]{4,17})\b/g)].map(match => match[1]));
  const alone = text.trim().replace(/^\*|\*$/g, '');
  if (valid.test(alone)) explicit.add(alone);
  const supplied = [...new Set(text.match(/[A-Z0-9]+/g) ?? [])]
    .filter(token => valid.test(token) && ((/[A-Z]/.test(token) && /\d/.test(token)) || explicit.has(token))
      && token.length >= Math.max(...readings.map(value => value.length))
      && readings.every(value => compatible(token, value)));
  if (supplied.length > 1 && supplied.some(a => supplied.some(b => !compatible(a, b)))) return { ...reading, uncertain: true };
  const longest = supplied.sort((a, b) => b.length - a.length)[0];
  return longest ? mostCompleteChassis(reading, longest.length > 8 ? { vin: longest, vinSuffix: null } : { vin: null, vinSuffix: longest }) : { ...reading, uncertain: false };
}
