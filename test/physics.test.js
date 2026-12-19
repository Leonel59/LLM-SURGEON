import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUANT_PROFILES,
  calculateKvCacheGiB,
  calculateWeightsGiB,
  evaluateModelOnHardware,
} from '../src/engine/inference-physics.js';

const sampleModel = {
  id: 'sample-8b',
  name: 'Sample 8B GQA',
  section: 'general',
  paramsTotalB: 8,
  paramsActiveB: 8,
  layers: 32,
  kvHeads: 8,
  headDim: 128,
  defaultContext: 8192,
  maxContext: 32768,
  aaIndex: 50,
  modality: 'text',
};

const sampleHardware8GB = {
  cpu: { model: 'Ryzen 5', cores: 6, threads: 12, avx512: false, avx2: true },
  ram: { totalGiB: 16, availableGiB: 10, bandwidthGBs: 45, channels: 2, type: 'DDR5' },
  gpu: {
    name: 'RTX 4060 Laptop',
    vendor: 'nvidia',
    vramTotalGiB: 8,
    vramFreeLiveGiB: 6.8,
    vramCleanGiB: 7.4,
    bandwidthGBs: 256,
    pcieGen: 4,
    pcieLanes: 8,
    isUnified: false,
  },
};

test('QUANT_PROFILES are strictly ordered by decreasing bits-per-weight', () => {
  assert.ok(QUANT_PROFILES.length >= 6);
  for (let i = 1; i < QUANT_PROFILES.length; i++) {
    assert.ok(
      QUANT_PROFILES[i - 1].bpw > QUANT_PROFILES[i].bpw,
      `Expected ${QUANT_PROFILES[i - 1].id} bpw > ${QUANT_PROFILES[i].id} bpw`
    );
    assert.ok(QUANT_PROFILES[i - 1].qualityRetention > QUANT_PROFILES[i].qualityRetention);
  }
});

test('calculateKvCacheGiB matches analytical GQA formula (FP16)', () => {
  const ctx = 8192;
  const expected = Number(((2 * 32 * 8 * 128 * ctx * 2) / 1024 ** 3).toFixed(3));
  assert.equal(calculateKvCacheGiB(sampleModel, ctx, 2), expected);
});

test('calculateKvCacheGiB scales linearly from 4K to 32K and shrinks with Q8_0', () => {
  const kv4kFp16 = calculateKvCacheGiB(sampleModel, 4096, 2);
  const kv32kFp16 = calculateKvCacheGiB(sampleModel, 32768, 2);
  const kv32kQ8 = calculateKvCacheGiB(sampleModel, 32768, 1.05);

  assert.ok(Math.abs(kv32kFp16 / kv4kFp16 - 8) < 0.05);
  assert.ok(kv32kQ8 < kv32kFp16);
});

test('calculateKvCacheGiB returns safe fallback when model lacks geometry metadata', () => {
  assert.equal(calculateKvCacheGiB({ paramsTotalB: 7 }, 8192, 2), 0.15);
});

test('calculateWeightsGiB decreases monotonically across quantizations and adds vision projector', () => {
  const q8 = QUANT_PROFILES.find((q) => q.id === 'Q8_0');
  const q4 = QUANT_PROFILES.find((q) => q.id === 'Q4_K_M');
  const q3 = QUANT_PROFILES.find((q) => q.id === 'Q3_K_M');

  const w8 = calculateWeightsGiB(sampleModel, q8);
  const w4 = calculateWeightsGiB(sampleModel, q4);
  const w3 = calculateWeightsGiB(sampleModel, q3);
  assert.ok(w8 > w4 && w4 > w3);

  const withVision = calculateWeightsGiB({ ...sampleModel, visionProjectorGiB: 0.6 }, q4);
  assert.ok(Math.abs(withVision - (w4 + 0.6)) < 0.02);
});

test('evaluateModelOnHardware produces structured output without crashing', () => {
  const result = evaluateModelOnHardware(sampleModel, sampleHardware8GB, []);
  assert.equal(typeof result, 'object');
  assert.ok(result !== null);
  assert.equal(result.model.id, sampleModel.id);
});
