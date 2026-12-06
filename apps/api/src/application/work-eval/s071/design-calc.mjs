export const scriptVersion = "1.0.0";
const density = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);

// Integrate the Gaussian independent-increment process that has survived all earlier looks.
function crossingProbability(boundary, looks, twoSided) {
  const bins = 240;
  let densityAt = density;
  let previousGrid;
  let previousWeights;
  let previousStep;
  for (let look = 1; look <= looks; look++) {
    const t = look / looks;
    const upper = boundary / Math.sqrt(t);
    const lower = twoSided ? -upper : -9;
    const step = (upper - lower) / bins;
    if (previousGrid) {
      const meanScale = Math.sqrt((look - 1) / look);
      const sigma = Math.sqrt(1 / look);
      const grid = previousGrid;
      const weights = previousWeights;
      const scale = previousStep / 3 / sigma;
      densityAt = z => {
        let sum = 0;
        for (let i = 0; i <= bins; i++) sum += weights[i] * density((z - meanScale * grid[i]) / sigma);
        return sum * scale;
      };
    }
    previousGrid = Array.from({ length: bins + 1 }, (_, i) => lower + step * i);
    previousWeights = previousGrid.map((z, i) => densityAt(z) * (i === 0 || i === bins ? 1 : i % 2 ? 4 : 2));
    previousStep = step;
  }
  return 1 - previousWeights.reduce((sum, weight) => sum + weight, 0) * previousStep / 3;
}

const calibrated = new Map();
export function sequentialBounds(alpha, looks, twoSided) {
  const key = `${alpha}:${looks}:${twoSided}`;
  const cached = calibrated.get(key);
  if (cached) return cached;
  let low = 0.1;
  let high = 8;
  for (let i = 0; i < 32; i++) {
    const middle = (low + high) / 2;
    if (crossingProbability(middle, looks, twoSided) > alpha) low = middle;
    else high = middle;
  }
  const bounds = Object.freeze(Array.from({ length: looks }, (_, i) => high / Math.sqrt((i + 1) / looks)));
  if (calibrated.size < 128) calibrated.set(key, bounds);
  return bounds;
}

export function sizeExperiment({ primary, alpha, power, controlWeight, treatmentWeight, treatmentIds, clusterEffect, dilution, eligiblePerDay,
  daysCap, minDays, twoSided, fixedZ, finalSequentialZ, analysisPopulation }) {
  const { baseline, practicalThreshold, direction, kind, sd } = primary;
  const p2 = baseline + (direction === "increase" ? practicalThreshold : -practicalThreshold);
  const variance = kind === "proportion" ? baseline * (1 - baseline) + p2 * (1 - p2) : 2 * sd * sd;
  const allocation = (1 / controlWeight + 1 / treatmentWeight) / 4;
  const z = (finalSequentialZ ?? fixedZ(twoSided ? alpha / 2 : alpha)) + fixedZ(1 - power);
  const coefficient = z * z * variance * allocation * clusterEffect;
  const totalRequired = 2 * coefficient / (practicalThreshold * dilution) ** 2;
  if (!Number.isFinite(totalRequired) || !Number.isFinite(coefficient) || coefficient <= 0 || !Number.isFinite(eligiblePerDay)) return null;
  const perArm = Object.fromEntries([[treatmentIds[0], Math.ceil(totalRequired * controlWeight)], [treatmentIds[1], Math.ceil(totalRequired * treatmentWeight)]]);
  const total = Object.values(perArm).reduce((sum, count) => sum + count, 0);
  if (!Number.isSafeInteger(total) || total < 2) return null;
  const rawDays = Math.ceil(total / eligiblePerDay);
  const days = Math.ceil(Math.max(rawDays, minDays) / 7) * 7;
  const availableUnits = Math.floor(daysCap / 7) * 7 * eligiblePerDay;
  if (!Number.isSafeInteger(days) || availableUnits <= 0) return null;
  return {
    sampleSize: { perArm, total, mdeAbsolute: practicalThreshold, mdeRelative: baseline ? practicalThreshold / Math.abs(baseline) : null,
      analysisPopulation, dilutionFactor: dilution },
    duration: { days, wholeWeeks: days / 7, ...(days > daysCap && { achievableMdeAtMax: Math.sqrt(2 * coefficient / availableUnits) / dilution }) },
  };
}
