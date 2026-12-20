import type { MarketSample, ValuationMethod } from '../types/domain';

export interface ResidualPoint {
  code: string;
  observed: number;
  predicted: number;
  residual: number;
  standardizedResidual: number;
  isOutlier: boolean;
}

export interface RegressionCoefficient {
  name: string;
  estimate: number;
  stdError: number;
  tStatistic: number;
  significantAt90: boolean;
}

export interface ComparativeDirectResult {
  method: 'comparativo_direto';
  mode: 'homogeneizacao_fatores' | 'regressao_linear';
  modelName: string;
  validSamplesCount: number;
  excludedSamplesCount: number;
  warnings: string[];
  canReportCentralEstimate: boolean;
  sanitizationRange: { min: number; max: number; mean: number; amplitudePct: number };
  estimatedUnitValue: number;
  estimatedTotalValue: number;
  interval80: { min: number; max: number; amplitudePct: number };
  arbitrio15: { min: number; max: number };
  rSquared?: number;
  adjustedRSquared?: number;
  fStatistic?: number;
  stdError?: number;
  coefficients?: RegressionCoefficient[];
  residuals?: ResidualPoint[];
  homogenizedSamples: Array<{
    code: string;
    rawUnitPrice: number;
    homogenizedUnitPrice: number;
    totalFactor: number;
    excluded: boolean;
    withinSanitization: boolean;
  }>;
  framingGrade: string;
  precisionGrade: string;
  formulaTrace: string[];
  inputHash: string;
  calculatedAt: string;
}

export interface EvolutivoInput {
  landValue: number;
  builtArea: number;
  unitConstructionCost: number;
  apparentAge: number;
  usefulLife: number;
  heideckeCode: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
  commercializationFactor: number;
}

export interface EvolutivoResult {
  method: 'evolutivo';
  modelName: string;
  landValue: number;
  reproductionCostNew: number;
  depreciationCoeff: number;
  depreciatedBuildingValue: number;
  commercializationFactor: number;
  estimatedTotalValue: number;
  estimatedUnitValue: number;
  warnings: string[];
  formulaTrace: string[];
  inputHash: string;
  calculatedAt: string;
}

export interface InvolutivoInput {
  vgvTotal: number;
  builtArea: number;
  constructionCostPerSqm: number;
  bdiPct: number;
  taxesAndSalesPct: number;
  developerMarginPct: number;
  projectMonths: number;
  monthlyDiscountRatePct: number;
}

export interface InvolutivoResult {
  method: 'involutivo';
  modelName: string;
  vgvTotal: number;
  hardCost: number;
  bdiCost: number;
  taxesAndSalesCost: number;
  developerMargin: number;
  nominalResidualLand: number;
  presentResidualLand: number;
  estimatedUnitValue: number;
  warnings: string[];
  formulaTrace: string[];
  inputHash: string;
  calculatedAt: string;
}

export interface CapitalizacaoInput {
  monthlyGrossRent: number;
  vacancyRatePct: number;
  operatingExpensesPct: number;
  monthlyCapRatePct: number;
  projectionMonths: number;
  discountRateMonthlyPct: number;
  residualSaleValue: number;
}

export interface CapitalizacaoResult {
  method: 'capitalizacao_renda';
  modelName: string;
  annualNetOperatingIncome: number;
  monthlyNetOperatingIncome: number;
  annualCapRatePct: number;
  directCapitalizationValue: number;
  dcfPresentValue: number;
  sensitivity: Array<{ annualRatePct: number; value: number }>;
  warnings: string[];
  formulaTrace: string[];
  inputHash: string;
  calculatedAt: string;
}

/** Simple deterministic FNV-1a hex hash for reproducible calculation memory logs. */
export function computeInputHash(payload: unknown): string {
  const str = JSON.stringify(payload);
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `BT-${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/** Ross-Heidecke state coefficients (Heidecke c-factor table). */
const HEIDECKE_TABLE: Record<EvolutivoInput['heideckeCode'], number> = {
  A: 0.0,
  B: 0.0032,
  C: 0.0252,
  D: 0.0809,
  E: 0.181,
  F: 0.332,
  G: 0.526,
  H: 0.752,
};

/** Invert a square matrix via Gauss-Jordan elimination with partial pivoting. */
function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(aug[pivotRow][col]) < 1e-10) {
      return null; // Singular / collinear matrix
    }
    [aug[col], aug[pivotRow]] = [aug[pivotRow], aug[col]];
    const pivot = aug[col][col];
    for (let j = 0; j < 2 * n; j++) {
      aug[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      for (let j = 0; j < 2 * n; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }
  return aug.map((row) => row.slice(n));
}

function multiplyMatrixVector(M: number[][], v: number[]): number[] {
  return M.map((row) => row.reduce((sum, val, idx) => sum + val * v[idx], 0));
}

function transpose(M: number[][]): number[][] {
  return M[0].map((_, col) => M.map((row) => row[col]));
}

function multiplyMatrices(A: number[][], B: number[][]): number[][] {
  const rows = A.length;
  const cols = B[0].length;
  const mid = B.length;
  const out = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < mid; k++) {
      for (let j = 0; j < cols; j++) {
        out[i][j] += A[i][k] * B[k][j];
      }
    }
  }
  return out;
}

/** Approximate two-tailed Student-t critical value for 80% confidence (alpha=0.20) */
function tCritical80(df: number): number {
  if (df <= 1) return 3.078;
  if (df === 2) return 1.886;
  if (df === 3) return 1.638;
  if (df === 4) return 1.533;
  if (df === 5) return 1.476;
  if (df === 6) return 1.44;
  if (df === 7) return 1.415;
  if (df === 8) return 1.397;
  if (df === 9) return 1.383;
  if (df === 10) return 1.372;
  if (df <= 15) return 1.341;
  if (df <= 20) return 1.325;
  if (df <= 30) return 1.31;
  return 1.282;
}

/** Approximate two-tailed Student-t critical value for 90% confidence (alpha=0.10) */
function tCritical90(df: number): number {
  if (df <= 1) return 6.314;
  if (df === 2) return 2.92;
  if (df === 3) return 2.353;
  if (df === 4) return 2.132;
  if (df === 5) return 2.015;
  if (df === 6) return 1.943;
  if (df === 7) return 1.895;
  if (df === 8) return 1.86;
  if (df === 9) return 1.833;
  if (df === 10) return 1.812;
  if (df <= 15) return 1.753;
  if (df <= 20) return 1.725;
  if (df <= 30) return 1.697;
  return 1.645;
}

function classifyPrecision(intervalAmplitudePct: number): string {
  if (intervalAmplitudePct <= 30) return 'Grau III (referência ≤ 30%)';
  if (intervalAmplitudePct <= 40) return 'Grau II (referência ≤ 40%)';
  if (intervalAmplitudePct <= 50) return 'Grau I (referência ≤ 50%)';
  return 'Fora de precisão mínima (> 50%)';
}

export function runFactorHomogenization(
  samples: MarketSample[],
  subjectArea: number,
): ComparativeDirectResult {
  const warnings: string[] = [];
  const active = samples.filter((s) => !s.excluded && s.totalPrice > 0 && s.area > 0);
  const excludedCount = samples.length - active.length;

  const homogenizedAll = samples.map((s) => {
    const rawUnitPrice = s.area > 0 ? s.totalPrice / s.area : 0;
    const fOffer = s.factorOffer && s.factorOffer > 0 ? s.factorOffer : 1;
    const fLoc = s.factorLocation && s.factorLocation > 0 ? s.factorLocation : 1;
    const fCons = s.factorConservation && s.factorConservation > 0 ? s.factorConservation : 1;
    const fArea = s.factorArea && s.factorArea > 0 ? s.factorArea : 1;
    const totalFactor = fOffer * fLoc * fCons * fArea;
    return {
      code: s.code,
      rawUnitPrice,
      homogenizedUnitPrice: rawUnitPrice * totalFactor,
      totalFactor,
      excluded: Boolean(s.excluded),
      withinSanitization: true,
    };
  });

  if (active.length < 3) {
    warnings.push(
      'Quantidade insuficiente de amostras válidas (mínimo 3 para tratamento por fatores). Não foi produzida estimativa central técnica.',
    );
    return {
      method: 'comparativo_direto',
      mode: 'homogeneizacao_fatores',
      modelName: 'Tratamento por Fatores (Homogeneização)',
      validSamplesCount: active.length,
      excludedSamplesCount: excludedCount,
      warnings,
      canReportCentralEstimate: false,
      sanitizationRange: { min: 0, max: 0, mean: 0, amplitudePct: 0 },
      estimatedUnitValue: 0,
      estimatedTotalValue: 0,
      interval80: { min: 0, max: 0, amplitudePct: 0 },
      arbitrio15: { min: 0, max: 0 },
      homogenizedSamples: homogenizedAll,
      framingGrade: 'Não enquadrado (amostra insuficiente)',
      precisionGrade: 'Não aplicável',
      formulaTrace: [
        'PU_i = Preço_i / Área_i',
        'PU_hom,i = PU_i × F_oferta × F_localização × F_conservação × F_área',
        'Saneamento: descarte iterativo fora do intervalo [0,70 × μ ; 1,30 × μ]',
      ],
      inputHash: computeInputHash({ mode: 'fatores', subjectArea, samples: active.map((s) => [s.code, s.totalPrice, s.area, s.factorOffer, s.factorLocation, s.factorConservation, s.factorArea]) }),
      calculatedAt: new Date().toISOString(),
    };
  }

  const activeItems = homogenizedAll.filter((h) => !h.excluded);
  const initialMean =
    activeItems.reduce((sum, h) => sum + h.homogenizedUnitPrice, 0) / activeItems.length;
  const sanMin = initialMean * 0.7;
  const sanMax = initialMean * 1.3;

  homogenizedAll.forEach((h) => {
    if (!h.excluded) {
      h.withinSanitization = h.homogenizedUnitPrice >= sanMin && h.homogenizedUnitPrice <= sanMax;
      if (h.totalFactor < 0.5 || h.totalFactor > 2.0) {
        warnings.push(`Amostra ${h.code}: fator resultante ${h.totalFactor.toFixed(2)} fora da faixa recomendada (0,50 a 2,00).`);
      }
    }
  });

  const sanitized = homogenizedAll.filter((h) => !h.excluded && h.withinSanitization);
  if (sanitized.length < 3) {
    warnings.push(
      'Após saneamento (±30%), restaram menos de 3 amostras coerentes. Revise fatores ou amplie a pesquisa de mercado.',
    );
  }

  const base = sanitized.length >= 3 ? sanitized : activeItems;
  const n = base.length;
  const mean = base.reduce((sum, h) => sum + h.homogenizedUnitPrice, 0) / n;
  const variance =
    base.reduce((sum, h) => sum + Math.pow(h.homogenizedUnitPrice - mean, 2), 0) / (n - 1);
  const stdDev = Math.sqrt(variance);
  const seMean = stdDev / Math.sqrt(n);
  const t80 = tCritical80(n - 1);
  const halfWidth = t80 * seMean;
  const min80 = Math.max(0, mean - halfWidth);
  const max80 = mean + halfWidth;
  const amplitudePct = mean > 0 ? ((max80 - min80) / mean) * 100 : 0;

  let framingGrade = 'Grau I (referência estrutural — verificar requisitos NBR 14653-2)';
  if (n >= 12 && sanitized.length === activeItems.length && warnings.length === 0) {
    framingGrade = 'Grau III potencial (sujeito à validação integral do avaliador)';
  } else if (n >= 5 && warnings.length === 0) {
    framingGrade = 'Grau II potencial (sujeito à validação integral do avaliador)';
  } else {
    warnings.push('O enquadramento apresentado é indicativo e exige conferência integral dos demais critérios normativos pelo responsável técnico.');
  }

  const estTotal = mean * subjectArea;
  const cv = mean > 0 ? (stdDev / mean) * 100 : 0;
  if (cv > 30) {
    warnings.push(`Coeficiente de variação elevado (${cv.toFixed(1)}%). Amostra heterogênea — recomenda-se tratamento por inferência estatística.`);
  }

  return {
    method: 'comparativo_direto',
    mode: 'homogeneizacao_fatores',
    modelName: 'Tratamento por Fatores (Homogeneização)',
    validSamplesCount: n,
    excludedSamplesCount: excludedCount + (activeItems.length - sanitized.length),
    warnings,
    canReportCentralEstimate: sanitized.length >= 3,
    sanitizationRange: { min: sanMin, max: sanMax, mean: initialMean, amplitudePct: cv },
    estimatedUnitValue: mean,
    estimatedTotalValue: estTotal,
    interval80: { min: min80 * subjectArea, max: max80 * subjectArea, amplitudePct },
    arbitrio15: { min: estTotal * 0.85, max: estTotal * 1.15 },
    stdError: stdDev,
    homogenizedSamples: homogenizedAll,
    framingGrade,
    precisionGrade: classifyPrecision(amplitudePct),
    formulaTrace: [
      `n efetivo saneado = ${n} (excluídas/fora faixa = ${excludedCount + (activeItems.length - sanitized.length)})`,
      `PU_hom,i = (Preço_i / Área_i) × F_oferta × F_localização × F_conservação × F_área`,
      `Intervalo saneamento inicial: [R$ ${sanMin.toFixed(2)} ; R$ ${sanMax.toFixed(2)}]/m²`,
      `Estimativa pontual unitária = R$ ${mean.toFixed(2)}/m² (DP = R$ ${stdDev.toFixed(2)}, CV = ${cv.toFixed(1)}%)`,
      `IC 80% (t = ${t80.toFixed(3)}, gl = ${n - 1}): amplitude = ${amplitudePct.toFixed(1)}%`,
      `Valor Total (${subjectArea.toFixed(2)} m²) = R$ ${estTotal.toFixed(2)}`,
    ],
    inputHash: computeInputHash({ mode: 'fatores', subjectArea, base }),
    calculatedAt: new Date().toISOString(),
  };
}

export interface RegressionSubjectInput {
  area: number;
  locationIndex: number;
  ageYears: number;
}

export function runMultipleLinearRegression(
  samples: MarketSample[],
  subject: RegressionSubjectInput,
): ComparativeDirectResult {
  const warnings: string[] = [];
  const active = samples.filter((s) => !s.excluded && s.totalPrice > 0 && s.area > 0);
  const excludedCount = samples.length - active.length;

  const baseHom = samples.map((s) => ({
    code: s.code,
    rawUnitPrice: s.area > 0 ? s.totalPrice / s.area : 0,
    homogenizedUnitPrice: s.area > 0 ? s.totalPrice / s.area : 0,
    totalFactor: 1,
    excluded: Boolean(s.excluded),
    withinSanitization: true,
  }));

  // Variables: intercept, area, locationIndex, ageYears (k = 3 regressors -> requires n >= 6)
  const useAge = active.some((s) => typeof s.ageYears === 'number' && s.ageYears > 0);
  const useLoc = active.some((s) => typeof s.locationIndex === 'number' && s.locationIndex !== 1);
  const varNames = ['Intercepto'];
  if (active.some((s) => s.area !== active[0]?.area)) varNames.push('Área (m²)');
  if (useLoc) varNames.push('Índice Localização');
  if (useAge) varNames.push('Idade (anos)');

  const p = varNames.length;
  const k = p - 1;
  const n = active.length;

  if (n < Math.max(5, 3 * (k + 1) - 1) && n < p + 2) {
    warnings.push(
      `Graus de liberdade insuficientes para regressão múltipla (n=${n}, parâmetros=${p}). Inclua mais amostras válidas ou reduza variáveis.`,
    );
    return {
      method: 'comparativo_direto',
      mode: 'regressao_linear',
      modelName: 'Inferência Estatística — Regressão Linear Múltipla (OLS)',
      validSamplesCount: n,
      excludedSamplesCount: excludedCount,
      warnings,
      canReportCentralEstimate: false,
      sanitizationRange: { min: 0, max: 0, mean: 0, amplitudePct: 0 },
      estimatedUnitValue: 0,
      estimatedTotalValue: 0,
      interval80: { min: 0, max: 0, amplitudePct: 0 },
      arbitrio15: { min: 0, max: 0 },
      homogenizedSamples: baseHom,
      framingGrade: 'Não enquadrado (n insuficiente)',
      precisionGrade: 'Não aplicável',
      formulaTrace: ['Modelo OLS: Y = Xβ + ε (mínimo n ≥ p + 2 para cálculo de variância residual)'],
      inputHash: computeInputHash({ mode: 'ols', subject, samples: active.map((s) => s.code) }),
      calculatedAt: new Date().toISOString(),
    };
  }

  const X: number[][] = active.map((s) => {
    const row = [1];
    if (varNames.includes('Área (m²)')) row.push(s.area);
    if (varNames.includes('Índice Localização')) row.push(s.locationIndex ?? 1);
    if (varNames.includes('Idade (anos)')) row.push(s.ageYears ?? 0);
    return row;
  });
  const Y: number[] = active.map((s) => s.totalPrice / s.area);

  const Xt = transpose(X);
  const XtX = multiplyMatrices(Xt, X);
  const XtXInv = invertMatrix(XtX);

  if (!XtXInv) {
    warnings.push(
      'Matriz XᵀX singular (multicolinearidade perfeita entre variáveis explicativas). Ajuste os dados ou utilize o método por fatores.',
    );
    return {
      method: 'comparativo_direto',
      mode: 'regressao_linear',
      modelName: 'Inferência Estatística — Regressão Linear Múltipla (OLS)',
      validSamplesCount: n,
      excludedSamplesCount: excludedCount,
      warnings,
      canReportCentralEstimate: false,
      sanitizationRange: { min: 0, max: 0, mean: 0, amplitudePct: 0 },
      estimatedUnitValue: 0,
      estimatedTotalValue: 0,
      interval80: { min: 0, max: 0, amplitudePct: 0 },
      arbitrio15: { min: 0, max: 0 },
      homogenizedSamples: baseHom,
      framingGrade: 'Rejeitado (multicolinearidade)',
      precisionGrade: 'Não aplicável',
      formulaTrace: ['β = (XᵀX)⁻¹ XᵀY — falhou por determinância nula'],
      inputHash: computeInputHash({ mode: 'ols-singular', X, Y }),
      calculatedAt: new Date().toISOString(),
    };
  }

  const XtY = multiplyMatrixVector(Xt, Y);
  const beta = multiplyMatrixVector(XtXInv, XtY);
  const yMean = Y.reduce((a, b) => a + b, 0) / n;

  const yHat = X.map((row) => row.reduce((sum, xj, j) => sum + xj * beta[j], 0));
  const rawResiduals = Y.map((yi, i) => yi - yHat[i]);
  const sse = rawResiduals.reduce((sum, e) => sum + e * e, 0);
  const sst = Y.reduce((sum, yi) => sum + Math.pow(yi - yMean, 2), 0);
  const ssr = Math.max(0, sst - sse);
  const dfRes = n - p;
  const mse = dfRes > 0 ? sse / dfRes : 0;
  const stdError = Math.sqrt(mse);

  const rSquared = sst > 0 ? Math.max(0, Math.min(1, ssr / sst)) : 0;
  const adjustedRSquared =
    dfRes > 0 && sst > 0 ? 1 - (sse / dfRes) / (sst / (n - 1)) : 0;
  const fStatistic = k > 0 && mse > 0 ? ssr / k / mse : 0;

  const t90 = tCritical90(dfRes);
  const coefficients: RegressionCoefficient[] = varNames.map((name, j) => {
    const se = Math.sqrt(Math.max(0, mse * XtXInv[j][j]));
    const tStat = se > 0 ? beta[j] / se : 0;
    return {
      name,
      estimate: beta[j],
      stdError: se,
      tStatistic: tStat,
      significantAt90: Math.abs(tStat) >= t90,
    };
  });

  const residuals: ResidualPoint[] = active.map((s, i) => {
    const stdRes = stdError > 0 ? rawResiduals[i] / stdError : 0;
    return {
      code: s.code,
      observed: Y[i],
      predicted: yHat[i],
      residual: rawResiduals[i],
      standardizedResidual: stdRes,
      isOutlier: Math.abs(stdRes) > 2.0,
    };
  });

  const outlierCount = residuals.filter((r) => r.isOutlier).length;
  if (outlierCount > 0) {
    warnings.push(`${outlierCount} dado(s) com resíduo padronizado |z| > 2,0 (possível outlier). Avaliar justificativa técnica.`);
  }
  if (rSquared < 0.7) {
    warnings.push(`Coeficiente de determinação R² = ${rSquared.toFixed(3)} abaixo de 0,70. Poder explicativo moderado/baixo.`);
  }
  if (n < 3 * (k + 1)) {
    warnings.push(`Amostra abaixo da referência de 3×(k+1) = ${3 * (k + 1)} dados para maior robustez inferencial.`);
  }

  const x0 = [1];
  if (varNames.includes('Área (m²)')) x0.push(subject.area);
  if (varNames.includes('Índice Localização')) x0.push(subject.locationIndex);
  if (varNames.includes('Idade (anos)')) x0.push(subject.ageYears);

  const estUnit = x0.reduce((sum, xj, j) => sum + xj * beta[j], 0);
  const leverageVec = multiplyMatrixVector(XtXInv, x0);
  const leverage = x0.reduce((sum, xj, j) => sum + xj * leverageVec[j], 0);
  const predSeMean = stdError * Math.sqrt(Math.max(0, leverage));
  const t80 = tCritical80(dfRes);
  const halfWidthUnit = t80 * predSeMean;
  const estTotal = estUnit * subject.area;
  const minTotal80 = Math.max(0, (estUnit - halfWidthUnit) * subject.area);
  const maxTotal80 = (estUnit + halfWidthUnit) * subject.area;
  const amplitudePct = estTotal > 0 ? ((maxTotal80 - minTotal80) / estTotal) * 100 : 0;

  // Check extrapolation
  const areas = active.map((s) => s.area);
  if (subject.area < Math.min(...areas) || subject.area > Math.max(...areas)) {
    warnings.push(
      `Extrapolação detectada: área do avaliando (${subject.area} m²) fora da fronteira amostral [${Math.min(...areas)} ; ${Math.max(...areas)} m²].`,
    );
  }

  let framingGrade = 'Grau I (inferência básica — sujeito à validação integral)';
  if (n >= 6 * (k + 1) && rSquared >= 0.75 && outlierCount === 0 && warnings.length === 0) {
    framingGrade = 'Grau III potencial (verificar significância F, p-valores e pressupostos)';
  } else if (n >= 4 * (k + 1) && rSquared >= 0.65) {
    framingGrade = 'Grau II potencial (verificar pressupostos e resíduos)';
  }

  return {
    method: 'comparativo_direto',
    mode: 'regressao_linear',
    modelName: `Regressão Linear Múltipla (OLS — ${varNames.slice(1).join(', ') || 'Intercepto'})`,
    validSamplesCount: n,
    excludedSamplesCount: excludedCount,
    warnings,
    canReportCentralEstimate: estUnit > 0 && dfRes >= 2,
    sanitizationRange: {
      min: Math.min(...Y),
      max: Math.max(...Y),
      mean: yMean,
      amplitudePct: yMean > 0 ? ((Math.max(...Y) - Math.min(...Y)) / yMean) * 100 : 0,
    },
    estimatedUnitValue: Math.max(0, estUnit),
    estimatedTotalValue: Math.max(0, estTotal),
    interval80: { min: minTotal80, max: maxTotal80, amplitudePct },
    arbitrio15: { min: Math.max(0, estTotal * 0.85), max: Math.max(0, estTotal * 1.15) },
    rSquared,
    adjustedRSquared,
    fStatistic,
    stdError,
    coefficients,
    residuals,
    homogenizedSamples: baseHom,
    framingGrade,
    precisionGrade: classifyPrecision(amplitudePct),
    formulaTrace: [
      `Equação estimada: PU = ${coefficients.map((c, idx) => `${idx === 0 ? '' : c.estimate >= 0 ? ' + ' : ' - '}${Math.abs(c.estimate).toFixed(2)}${idx === 0 ? '' : ` × [${c.name}]`}`).join('')}`,
      `R² = ${rSquared.toFixed(4)} | R² ajust. = ${adjustedRSquared.toFixed(4)} | F = ${fStatistic.toFixed(2)} | gl = ${dfRes}`,
      `Erro padrão da regressão (s) = R$ ${stdError.toFixed(2)}/m²`,
      `Estimativa pontual unitária = R$ ${estUnit.toFixed(2)}/m² | IC 80% amplitude = ${amplitudePct.toFixed(1)}%`,
      `Valor Total estimado = R$ ${estTotal.toFixed(2)}`,
    ],
    inputHash: computeInputHash({ mode: 'ols', X, Y, subject }),
    calculatedAt: new Date().toISOString(),
  };
}

export function runEvolutivo(input: EvolutivoInput): EvolutivoResult {
  const warnings: string[] = [];
  const ageRatio = Math.min(1, Math.max(0, input.apparentAge / Math.max(1, input.usefulLife)));
  const rRoss = 0.5 * (ageRatio + ageRatio * ageRatio);
  const cHeidecke = HEIDECKE_TABLE[input.heideckeCode];
  // Ross-Heidecke depreciation factor: D = r + (1 - r) * c
  const depCoeff = Math.min(0.95, Math.max(0, rRoss + (1 - rRoss) * cHeidecke));
  const reproductionCostNew = input.builtArea * input.unitConstructionCost;
  const depreciatedBuildingValue = reproductionCostNew * (1 - depCoeff);
  const estimatedTotalValue = (input.landValue + depreciatedBuildingValue) * input.commercializationFactor;

  if (input.commercializationFactor < 0.7 || input.commercializationFactor > 1.35) {
    warnings.push('Fator de comercialização fora da faixa usual (0,70 a 1,35). Justificar tecnicamente com pesquisa de mercado.');
  }
  if (input.apparentAge > input.usefulLife) {
    warnings.push('Idade aparente superior à vida útil referencial — coeficiente limitado para evitar depreciação total.');
  }

  return {
    method: 'evolutivo',
    modelName: 'Método Evolutivo (Ross-Heidecke)',
    landValue: input.landValue,
    reproductionCostNew,
    depreciationCoeff: depCoeff,
    depreciatedBuildingValue,
    commercializationFactor: input.commercializationFactor,
    estimatedTotalValue,
    estimatedUnitValue: input.builtArea > 0 ? estimatedTotalValue / input.builtArea : 0,
    warnings,
    formulaTrace: [
      `CRN (Custo Reedição Novo) = ${input.builtArea.toFixed(2)} m² × R$ ${input.unitConstructionCost.toFixed(2)} = R$ ${reproductionCostNew.toFixed(2)}`,
      `Razão de idade (x) = ${input.apparentAge}/${input.usefulLife} = ${ageRatio.toFixed(3)} | r(Ross) = ${rRoss.toFixed(4)}`,
      `Heidecke (${input.heideckeCode}) c = ${cHeidecke.toFixed(4)} | D = r + (1 - r)·c = ${(depCoeff * 100).toFixed(2)}%`,
      `VB (Benfeitoria depreciada) = R$ ${depreciatedBuildingValue.toFixed(2)}`,
      `V_total = (V_T + V_B) × F_C = (R$ ${input.landValue.toFixed(2)} + R$ ${depreciatedBuildingValue.toFixed(2)}) × ${input.commercializationFactor.toFixed(2)} = R$ ${estimatedTotalValue.toFixed(2)}`,
    ],
    inputHash: computeInputHash(input),
    calculatedAt: new Date().toISOString(),
  };
}

export function runInvolutivo(input: InvolutivoInput): InvolutivoResult {
  const warnings: string[] = [];
  const hardCost = input.builtArea * input.constructionCostPerSqm;
  const bdiCost = hardCost * (input.bdiPct / 100);
  const taxesAndSalesCost = input.vgvTotal * (input.taxesAndSalesPct / 100);
  const developerMargin = input.vgvTotal * (input.developerMarginPct / 100);
  const nominalResidualLand = input.vgvTotal - hardCost - bdiCost - taxesAndSalesCost - developerMargin;

  const rate = input.monthlyDiscountRatePct / 100;
  const discountFactor = Math.pow(1 + rate, Math.max(0, input.projectMonths));
  const presentResidualLand = nominalResidualLand / discountFactor;

  if (nominalResidualLand <= 0) {
    warnings.push('Valor residual do terreno negativo ou nulo. Empreendimento inviável sob as premissas informadas.');
  }
  if (input.projectMonths <= 0) {
    warnings.push('Prazo do empreendimento deve ser superior a zero meses para desconto adequado do fluxo.');
  }

  return {
    method: 'involutivo',
    modelName: 'Método Involutivo (Residual Estático / Descontado)',
    vgvTotal: input.vgvTotal,
    hardCost,
    bdiCost,
    taxesAndSalesCost,
    developerMargin,
    nominalResidualLand,
    presentResidualLand,
    estimatedUnitValue: input.builtArea > 0 ? presentResidualLand / input.builtArea : 0,
    warnings,
    formulaTrace: [
      `VGV total = R$ ${input.vgvTotal.toFixed(2)}`,
      `Custo direto de obra = R$ ${hardCost.toFixed(2)} | BDI (${input.bdiPct}%) = R$ ${bdiCost.toFixed(2)}`,
      `Tributos e comercialização (${input.taxesAndSalesPct}%) = R$ ${taxesAndSalesCost.toFixed(2)}`,
      `Lucro/margem do incorporador (${input.developerMarginPct}%) = R$ ${developerMargin.toFixed(2)}`,
      `Residual nominal = R$ ${nominalResidualLand.toFixed(2)} | Desconto (${input.monthlyDiscountRatePct}% a.m., ${input.projectMonths} m) → R$ ${presentResidualLand.toFixed(2)}`,
    ],
    inputHash: computeInputHash(input),
    calculatedAt: new Date().toISOString(),
  };
}

export function runCapitalizacaoRenda(input: CapitalizacaoInput): CapitalizacaoResult {
  const warnings: string[] = [];
  const monthlyEffective = input.monthlyGrossRent * (1 - input.vacancyRatePct / 100);
  const monthlyNOI = monthlyEffective * (1 - input.operatingExpensesPct / 100);
  const annualNOI = monthlyNOI * 12;

  const monthlyCap = Math.max(0.0001, input.monthlyCapRatePct / 100);
  const annualCapRatePct = (Math.pow(1 + monthlyCap, 12) - 1) * 100;
  const directCapitalizationValue = monthlyNOI / monthlyCap;

  const disc = Math.max(0.0001, input.discountRateMonthlyPct / 100);
  let pvCashflows = 0;
  for (let m = 1; m <= input.projectionMonths; m++) {
    pvCashflows += monthlyNOI / Math.pow(1 + disc, m);
  }
  const pvResidual =
    input.residualSaleValue / Math.pow(1 + disc, Math.max(0, input.projectionMonths));
  const dcfPresentValue = pvCashflows + pvResidual;

  if (monthlyNOI <= 0) {
    warnings.push('Renda operacional líquida nula ou negativa. Verificar vacância e despesas operacionais.');
  }

  const sensitivity = [-1.5, -0.75, 0, 0.75, 1.5].map((delta) => {
    const rateAnnual = Math.max(2, annualCapRatePct + delta);
    return {
      annualRatePct: rateAnnual,
      value: annualNOI / (rateAnnual / 100),
    };
  });

  return {
    method: 'capitalizacao_renda',
    modelName: 'Método da Capitalização da Renda (Direta + FCD)',
    annualNetOperatingIncome: annualNOI,
    monthlyNetOperatingIncome: monthlyNOI,
    annualCapRatePct,
    directCapitalizationValue,
    dcfPresentValue,
    sensitivity,
    warnings,
    formulaTrace: [
      `Aluguel bruto mensal = R$ ${input.monthlyGrossRent.toFixed(2)} | Vacância = ${input.vacancyRatePct}% | Despesas = ${input.operatingExpensesPct}%`,
      `NOI mensal = R$ ${monthlyNOI.toFixed(2)} | NOI anual = R$ ${annualNOI.toFixed(2)}`,
      `Capitalização direta (i = ${input.monthlyCapRatePct}% a.m. ≈ ${annualCapRatePct.toFixed(2)}% a.a.) = R$ ${directCapitalizationValue.toFixed(2)}`,
      `FCD (${input.projectionMonths} meses a ${input.discountRateMonthlyPct}% a.m. + residual) = R$ ${dcfPresentValue.toFixed(2)}`,
    ],
    inputHash: computeInputHash(input),
    calculatedAt: new Date().toISOString(),
  };
}

export function getValuationMethodSummary(method: ValuationMethod): string {
  switch (method) {
    case 'comparativo_direto':
      return 'Indicado quando há dados de mercado contemporâneos e semelhantes suficientes.';
    case 'evolutivo':
      return 'Indicado quando o imóvel possui benfeitorias singulares sem comparáveis diretos completos.';
    case 'involutivo':
      return 'Indicado para glebas e terrenos com potencial de aproveitamento/incorporação eficiente.';
    case 'capitalizacao_renda':
      return 'Indicado para ativos geradores de renda (comerciais, industriais, locação estruturada).';
  }
}

export function formatBRL(value: number | undefined | null): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

export function formatNumber(value: number | undefined | null, decimals = 2): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
