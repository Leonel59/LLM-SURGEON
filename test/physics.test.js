import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUANT_PROFILES,
  calculateKvCacheGiB,
  calculateWeightsGiB,
  evaluateModelOnHardware,
} from '../src/engine/inference-physics.js';
import { SOTA_MODELS, SOTA_CATEGORIES } from '../src/catalog/sota-models.js';
import { formatTierBadge, stripAnsi } from '../src/ui/ascii-renderer.js';

const sampleModelDense8B = {
  id: 'sample-8b',
  name: 'Sample 8B GQA',
  category: 'general',
  isMoE: false,
  paramsTotalB: 8,
  paramsActiveB: 8,
  layers: 32,
  kvHeads: 8,
  headDim: 128,
  maxNativeCtx: 32768,
  sotaQualityScore: 90,
};

const sampleModelMoE = {
  id: 'sample-moe-36b-a4b',
  name: 'Sample MoE 36B-A4B',
  category: 'aa_frontier',
  isMoE: true,
  paramsTotalB: 36,
  paramsActiveB: 4,
  layers: 48,
  kvHeads: 4,
  headDim: 128,
  maxNativeCtx: 65536,
  sotaQualityScore: 96,
};

const sampleModelHuge = {
  id: 'sample-huge-260b',
  name: 'Sample Huge 260B',
  category: 'aa_heavy_frontier',
  isMoE: true,
  paramsTotalB: 260,
  paramsActiveB: 24,
  layers: 64,
  kvHeads: 8,
  headDim: 128,
  maxNativeCtx: 131072,
  sotaQualityScore: 100,
};

/**
 * Matches the exact object schema emitted by src/telemetry/hardware-probe.js
 */
const sampleHardware8GB = {
  cpu: {
    model: 'Test x86_64 6C/12T',
    physicalCores: 6,
    logicalThreads: 12,
    hasAvx512: false,
  },
  ram: {
    physicalHardwareGB: 16,
    osVisibleGB: 15.2,
    osFreeGB: 10.0,
    memType: 'DDR5',
    speedMTs: 4800,
    channels: 2,
    channelTopology: 'Dual-Channel (2x 8GB)',
    theoreticalBandwidthGBs: 76.8,
    effectiveLlmBandwidthGBs: 50.7,
  },
  gpu: {
    detected: true,
    vendor: 'NVIDIA',
    name: 'Test GPU 8GB',
    totalGiB: 8.0,
    freeGiB: 6.8,
    usedGiB: 1.2,
    cleanModeFreeGiB: 7.4,
    reclaimableMiB: 614,
    bandwidthGBs: 256,
    effectiveBandwidthGBs: 220.2,
    pcieBandwidthGBs: 15.8,
    fp16Tflops: 22.5,
    closableApps: ['browser.exe'],
  },
};

function assertFiniteMetrics(ev) {
  assert.ok(Number.isFinite(ev.weightsGiB) && ev.weightsGiB > 0, 'weightsGiB must be finite > 0');
  assert.ok(Number.isFinite(ev.kv8kFp16GiB) && ev.kv8kFp16GiB > 0, 'kv8kFp16GiB must be finite > 0');
  assert.ok(Number.isFinite(ev.kv8kQ8GiB) && ev.kv8kQ8GiB > 0, 'kv8kQ8GiB must be finite > 0');
  assert.ok(Number.isFinite(ev.surgicalFitPct) && ev.surgicalFitPct >= 0 && ev.surgicalFitPct <= 100);
  assert.ok(Number.isFinite(ev.cleanState.decodeTokPerSec) && ev.cleanState.decodeTokPerSec > 0);
  assert.ok(Number.isFinite(ev.liveState.decodeTokPerSec) && ev.liveState.decodeTokPerSec > 0);
  assert.ok(Number.isFinite(ev.cleanState.prefillTokPerSec) && ev.cleanState.prefillTokPerSec > 0);
  assert.ok(Number.isFinite(ev.cleanState.ttftSeconds) && ev.cleanState.ttftSeconds > 0);
  assert.ok(Number.isFinite(ev.cleanState.totalFootprintGiB) && ev.cleanState.totalFootprintGiB > 0);
  assert.ok(Number.isFinite(ev.cleanState.gpuLayerPct) && ev.cleanState.gpuLayerPct >= 0 && ev.cleanState.gpuLayerPct <= 100);
  assert.ok(Number.isFinite(ev.cleanState.vramUsedGiB) && ev.cleanState.vramUsedGiB >= 0);
  assert.ok(Number.isFinite(ev.cleanState.ramSpillGiB) && ev.cleanState.ramSpillGiB >= 0);
}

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

test('calculateKvCacheGiB matches analytical GQA formula (FP16 & Q8_0)', () => {
  const ctx = 8192;
  const expectedFp16 = Number(((2 * 32 * 8 * 128 * ctx * 2) / 1024 ** 3).toFixed(3));
  const expectedQ8 = Number(((2 * 32 * 8 * 128 * ctx * 1.05) / 1024 ** 3).toFixed(3));
  assert.equal(calculateKvCacheGiB(sampleModelDense8B, ctx, 2), expectedFp16);
  assert.equal(calculateKvCacheGiB(sampleModelDense8B, ctx, 1.05), expectedQ8);
});

test('calculateKvCacheGiB scales linearly from 4K to 32K and shrinks with Q8_0', () => {
  const kv4kFp16 = calculateKvCacheGiB(sampleModelDense8B, 4096, 2);
  const kv32kFp16 = calculateKvCacheGiB(sampleModelDense8B, 32768, 2);
  const kv32kQ8 = calculateKvCacheGiB(sampleModelDense8B, 32768, 1.05);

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

  const w8 = calculateWeightsGiB(sampleModelDense8B, q8);
  const w4 = calculateWeightsGiB(sampleModelDense8B, q4);
  const w3 = calculateWeightsGiB(sampleModelDense8B, q3);
  assert.ok(w8 > w4 && w4 > w3);

  const withVision = calculateWeightsGiB({ ...sampleModelDense8B, visionProjectorGiB: 0.6 }, q4);
  assert.ok(Math.abs(withVision - (w4 + 0.6)) < 0.02);
});

test('evaluateModelOnHardware produces finite, consistent metrics for dense 8B model', () => {
  const result = evaluateModelOnHardware(sampleModelDense8B, sampleHardware8GB, []);
  assert.equal(result.model.id, sampleModelDense8B.id);
  assertFiniteMetrics(result);

  // Q8_0 KV cache must allow >= max VRAM context compared to FP16
  assert.ok(result.maxCtxQ8Clean >= result.maxCtxFp16Clean);

  // Context curve 4K -> 32K must monotonically increase total footprint
  assert.equal(result.contextCurve.length, 4);
  for (let i = 1; i < result.contextCurve.length; i++) {
    assert.ok(result.contextCurve[i].totalGiB > result.contextCurve[i - 1].totalGiB);
    assert.ok(result.contextCurve[i].kvCacheGiB > result.contextCurve[i - 1].kvCacheGiB);
  }
});

test('evaluateModelOnHardware avoids hardcoded GPU/RAM names in generated verdicts', () => {
  const denseRes = evaluateModelOnHardware(
    { ...sampleModelDense8B, paramsTotalB: 14, paramsActiveB: 14, layers: 48 },
    sampleHardware8GB,
    []
  );
  const sampleHardware32GB = {
    ...sampleHardware8GB,
    ram: { ...sampleHardware8GB.ram, physicalHardwareGB: 32, osVisibleGB: 31.3, osFreeGB: 22.0 },
  };
  const moeRes = evaluateModelOnHardware(sampleModelMoE, sampleHardware32GB, []);

  assert.equal(denseRes.behaviorVerdict.includes('RTX 5050'), false);
  assert.equal(moeRes.behaviorVerdict.includes('RTX 5050'), false);
  assert.equal(moeRes.behaviorVerdict.includes('32GB DDR5-5600'), false);
  assert.ok(moeRes.behaviorVerdict.includes('MoE HÍBRIDA'), `Expected MoE hybrid verdict, got: ${moeRes.behaviorVerdict}`);
  assert.ok(moeRes.behaviorVerdict.includes(sampleHardware32GB.gpu.name));
  assertFiniteMetrics(denseRes);
  assertFiniteMetrics(moeRes);
});

test('evaluateModelOnHardware flags memory overflow as Tier D and UI renders TIER D badge', () => {
  const hugeRes = evaluateModelOnHardware(sampleModelHuge, sampleHardware8GB, []);
  assertFiniteMetrics(hugeRes);
  assert.equal(hugeRes.tier, 'D');
  assert.ok(hugeRes.surgicalFitPct <= 38);

  const badge = stripAnsi(formatTierBadge('D', hugeRes.surgicalFitPct));
  assert.ok(badge.includes('TIER D'), `Expected TIER D badge, got: ${badge}`);
});

test('All curated SOTA_MODELS evaluate cleanly with finite values and valid categories', () => {
  const validCategories = new Set(SOTA_CATEGORIES.map((c) => c.id));
  assert.ok(SOTA_MODELS.length >= 28);
  assert.ok(SOTA_CATEGORIES.length >= 7);

  for (const model of SOTA_MODELS) {
    assert.ok(validCategories.has(model.category), `Invalid category ${model.category} on ${model.id}`);
    const ev = evaluateModelOnHardware(model, sampleHardware8GB, []);
    assertFiniteMetrics(ev);
    assert.equal(ev.allQuants.length, QUANT_PROFILES.length);
  }
});
