import { describe, expect, it } from 'vitest';
import {
  computeInputHash,
  runCapitalizacaoRenda,
  runEvolutivo,
  runFactorHomogenization,
  runInvolutivo,
  runMultipleLinearRegression,
} from '../engine/valuationEngine';
import type { MarketSample } from '../types/domain';

const sampleSet: MarketSample[] = [
  { id: '1', code: 'A1', source: 'S1', totalPrice: 1000000, area: 100, locationIndex: 1.0, ageYears: 10, factorOffer: 0.9, factorLocation: 1, factorConservation: 1, factorArea: 1, createdBy: 'u1' },
  { id: '2', code: 'A2', source: 'S2', totalPrice: 1188000, area: 120, locationIndex: 1.05, ageYears: 8, factorOffer: 0.9, factorLocation: 1, factorConservation: 1, factorArea: 1, createdBy: 'u1' },
  { id: '3', code: 'A3', source: 'S3', totalPrice: 891000, area: 90, locationIndex: 0.98, ageYears: 12, factorOffer: 0.9, factorLocation: 1, factorConservation: 1, factorArea: 1, createdBy: 'u1' },
  { id: '4', code: 'A4', source: 'S4', totalPrice: 1320000, area: 130, locationIndex: 1.06, ageYears: 6, factorOffer: 0.92, factorLocation: 1, factorConservation: 1, factorArea: 1, createdBy: 'u1' },
  { id: '5', code: 'A5', source: 'S5', totalPrice: 1080000, area: 108, locationIndex: 1.01, ageYears: 9, factorOffer: 0.9, factorLocation: 1, factorConservation: 1, factorArea: 1, createdBy: 'u1' },
  { id: '6', code: 'A6', source: 'S6', totalPrice: 1250000, area: 125, locationIndex: 1.04, ageYears: 7, factorOffer: 1.0, factorLocation: 1, factorConservation: 1, factorArea: 1, createdBy: 'u1' },
];

describe('valuationEngine (ABNT NBR 14653)', () => {
  it('blocks factor estimation when fewer than 3 valid samples exist', () => {
    const res = runFactorHomogenization(sampleSet.slice(0, 2), 110);
    expect(res.canReportCentralEstimate).toBe(false);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('computes factor homogenization, sanitization range, and IC 80%', () => {
    const res = runFactorHomogenization(sampleSet, 110);
    expect(res.canReportCentralEstimate).toBe(true);
    expect(res.estimatedUnitValue).toBeGreaterThan(8000);
    expect(res.estimatedTotalValue).toBeCloseTo(res.estimatedUnitValue * 110, 2);
    expect(res.interval80.max).toBeGreaterThan(res.interval80.min);
    expect(res.inputHash.startsWith('BT-')).toBe(true);
  });

  it('runs multiple linear regression (OLS) with R², residuals, and deterministic hash', () => {
    const res = runMultipleLinearRegression(sampleSet, { area: 115, locationIndex: 1.03, ageYears: 9 });
    expect(res.rSquared).toBeDefined();
    expect(res.rSquared!).toBeGreaterThan(0.5);
    expect(res.coefficients?.length).toBeGreaterThanOrEqual(2);
    expect(res.residuals?.length).toBe(6);
    expect(computeInputHash({ a: 1 })).toBe(computeInputHash({ a: 1 }));
  });

  it('computes Ross-Heidecke Evolutivo method accurately', () => {
    const res = runEvolutivo({
      landValue: 400000,
      builtArea: 200,
      unitConstructionCost: 3000,
      apparentAge: 15,
      usefulLife: 60,
      heideckeCode: 'C',
      commercializationFactor: 1.05,
    });
    expect(res.reproductionCostNew).toBe(600000);
    expect(res.depreciationCoeff).toBeGreaterThan(0);
    expect(res.depreciationCoeff).toBeLessThan(0.5);
    expect(res.estimatedTotalValue).toBeGreaterThan(400000);
  });

  it('computes Involutivo residual value and warns on unfeasible scenarios', () => {
    const feasible = runInvolutivo({
      vgvTotal: 5000000,
      builtArea: 1000,
      constructionCostPerSqm: 2500,
      bdiPct: 15,
      taxesAndSalesPct: 8,
      developerMarginPct: 15,
      projectMonths: 24,
      monthlyDiscountRatePct: 0.8,
    });
    expect(feasible.presentResidualLand).toBeGreaterThan(0);

    const unfeasible = runInvolutivo({
      vgvTotal: 1000000,
      builtArea: 1000,
      constructionCostPerSqm: 3000,
      bdiPct: 15,
      taxesAndSalesPct: 8,
      developerMarginPct: 15,
      projectMonths: 12,
      monthlyDiscountRatePct: 0.8,
    });
    expect(unfeasible.warnings.length).toBeGreaterThan(0);
  });

  it('computes Income Capitalization and DCF sensitivity curve', () => {
    const res = runCapitalizacaoRenda({
      monthlyGrossRent: 20000,
      vacancyRatePct: 10,
      operatingExpensesPct: 10,
      monthlyCapRatePct: 0.6,
      projectionMonths: 60,
      discountRateMonthlyPct: 0.8,
      residualSaleValue: 2500000,
    });
    expect(res.monthlyNetOperatingIncome).toBeCloseTo(16200, 2);
    expect(res.directCapitalizationValue).toBeCloseTo(2700000, 2);
    expect(res.sensitivity.length).toBe(5);
  });
});
