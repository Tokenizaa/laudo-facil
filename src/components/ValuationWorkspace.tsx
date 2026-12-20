import { Plus, Save, Trash2, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatBRL,
  formatNumber,
  runCapitalizacaoRenda,
  runEvolutivo,
  runFactorHomogenization,
  runInvolutivo,
  runMultipleLinearRegression,
  type EvolutivoInput,
} from '../engine/valuationEngine';
import { deleteSample, saveCalculation, saveSample } from '../lib/dataService';
import type { CalculationRecord, MarketSample, Property, TechnicalJob } from '../types/domain';

interface ValuationWorkspaceProps {
  orgId: string;
  job: TechnicalJob;
  property?: Property;
  samples: MarketSample[];
  calculations: CalculationRecord[];
  canWrite: boolean;
  onRefresh: () => Promise<void>;
}

type SubTab = 'amostras' | 'comparativo' | 'metodos' | 'memoria';

export function ValuationWorkspace({
  orgId,
  job,
  property,
  samples,
  calculations,
  canWrite,
  onRefresh,
}: ValuationWorkspaceProps) {
  const [subTab, setSubTab] = useState<SubTab>('amostras');
  const [compMode, setCompMode] = useState<'homogeneizacao_fatores' | 'regressao_linear'>('regressao_linear');
  const [subjectArea, setSubjectArea] = useState(
    String(property?.privateArea || property?.builtArea || property?.landArea || 120),
  );
  const [subjectLoc, setSubjectLoc] = useState('1.02');
  const [subjectAge, setSubjectAge] = useState(String(property?.apparentAge ?? 10));

  // New sample form
  const [smp, setSmp] = useState({
    code: `AM-${String(samples.length + 1).padStart(2, '0')}`,
    source: '',
    transactionType: 'oferta' as 'oferta' | 'transacao',
    totalPrice: '',
    area: '',
    locationIndex: '1.0',
    ageYears: '10',
    factorOffer: '0.90',
    factorLocation: '1.0',
    factorConservation: '1.0',
    factorArea: '1.0',
    notes: '',
  });
  const [csvText, setCsvText] = useState('');
  const [showCsv, setShowCsv] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Alternative methods state
  const [evol, setEvol] = useState({
    landValue: '450000',
    builtArea: String(property?.builtArea || 180),
    unitConstructionCost: '3200',
    apparentAge: String(property?.apparentAge ?? 10),
    usefulLife: '60',
    heideckeCode: 'C' as EvolutivoInput['heideckeCode'],
    commercializationFactor: '1.0',
  });
  const [invol, setInvol] = useState({
    vgvTotal: '6000000',
    builtArea: '1200',
    constructionCostPerSqm: '2800',
    bdiPct: '18',
    taxesAndSalesPct: '10',
    developerMarginPct: '18',
    projectMonths: '24',
    monthlyDiscountRatePct: '0.9',
  });
  const [renda, setRenda] = useState({
    monthlyGrossRent: '18000',
    vacancyRatePct: '8',
    operatingExpensesPct: '12',
    monthlyCapRatePct: '0.65',
    projectionMonths: '60',
    discountRateMonthlyPct: '0.85',
    residualSaleValue: '2400000',
  });

  const num = (v: string, fallback = 0) => {
    const parsed = Number(v.replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  const comparativeResult = useMemo(() => {
    const area = Math.max(1, num(subjectArea, 120));
    if (compMode === 'homogeneizacao_fatores') {
      return runFactorHomogenization(samples, area);
    }
    return runMultipleLinearRegression(samples, {
      area,
      locationIndex: num(subjectLoc, 1),
      ageYears: num(subjectAge, 0),
    });
  }, [samples, compMode, subjectArea, subjectLoc, subjectAge]);

  const evolResult = useMemo(
    () =>
      runEvolutivo({
        landValue: num(evol.landValue),
        builtArea: Math.max(1, num(evol.builtArea, 1)),
        unitConstructionCost: num(evol.unitConstructionCost),
        apparentAge: num(evol.apparentAge),
        usefulLife: Math.max(1, num(evol.usefulLife, 60)),
        heideckeCode: evol.heideckeCode,
        commercializationFactor: num(evol.commercializationFactor, 1),
      }),
    [evol],
  );

  const involResult = useMemo(
    () =>
      runInvolutivo({
        vgvTotal: num(invol.vgvTotal),
        builtArea: Math.max(1, num(invol.builtArea, 1)),
        constructionCostPerSqm: num(invol.constructionCostPerSqm),
        bdiPct: num(invol.bdiPct),
        taxesAndSalesPct: num(invol.taxesAndSalesPct),
        developerMarginPct: num(invol.developerMarginPct),
        projectMonths: Math.max(1, num(invol.projectMonths, 1)),
        monthlyDiscountRatePct: num(invol.monthlyDiscountRatePct),
      }),
    [invol],
  );

  const rendaResult = useMemo(
    () =>
      runCapitalizacaoRenda({
        monthlyGrossRent: num(renda.monthlyGrossRent),
        vacancyRatePct: num(renda.vacancyRatePct),
        operatingExpensesPct: num(renda.operatingExpensesPct),
        monthlyCapRatePct: num(renda.monthlyCapRatePct, 0.6),
        projectionMonths: Math.max(1, num(renda.projectionMonths, 12)),
        discountRateMonthlyPct: num(renda.discountRateMonthlyPct, 0.8),
        residualSaleValue: num(renda.residualSaleValue),
      }),
    [renda],
  );

  const handleAddSample = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalPrice = num(smp.totalPrice);
    const area = num(smp.area);
    if (!smp.source.trim() || totalPrice <= 0 || area <= 0) {
      setFeedback('Informe fonte, preço total (> 0) e área (> 0).');
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveSample(orgId, job.id, {
        code: smp.code.trim() || `AM-${samples.length + 1}`,
        source: smp.source.trim(),
        collectionDate: new Date().toISOString().slice(0, 10),
        transactionType: smp.transactionType,
        totalPrice,
        area,
        locationIndex: num(smp.locationIndex, 1),
        ageYears: num(smp.ageYears, 0),
        factorOffer: num(smp.factorOffer, 1),
        factorLocation: num(smp.factorLocation, 1),
        factorConservation: num(smp.factorConservation, 1),
        factorArea: num(smp.factorArea, 1),
        notes: smp.notes.trim() || undefined,
        excluded: false,
      });
      setSmp({
        ...smp,
        code: `AM-${String(samples.length + 2).padStart(2, '0')}`,
        source: '',
        totalPrice: '',
        area: '',
        notes: '',
      });
      setFeedback('Amostra registrada com sucesso.');
      await onRefresh();
    } catch (err) {
      console.error(err);
      setFeedback('Falha ao registrar amostra.');
    } finally {
      setSaving(false);
    }
  };

  const handleImportCsv = async () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    setSaving(true);
    let imported = 0;
    try {
      for (const line of lines) {
        const cols = line.split(/[;\t,]/).map((c) => c.trim());
        if (cols.length < 4) continue;
        const totalPrice = Number(cols[2].replace(/\./g, '').replace(',', '.'));
        const area = Number(cols[3].replace(',', '.'));
        if (!Number.isFinite(totalPrice) || !Number.isFinite(area) || totalPrice <= 0 || area <= 0) {
          continue;
        }
        await saveSample(orgId, job.id, {
          code: cols[0] || `IMP-${imported + 1}`,
          source: cols[1] || 'Planilha importada',
          collectionDate: new Date().toISOString().slice(0, 10),
          transactionType: cols[4]?.toLowerCase().includes('trans') ? 'transacao' : 'oferta',
          totalPrice,
          area,
          locationIndex: cols[5] ? Number(cols[5].replace(',', '.')) || 1 : 1,
          ageYears: cols[6] ? Number(cols[6].replace(',', '.')) || 0 : 0,
          factorOffer: cols[4]?.toLowerCase().includes('trans') ? 1.0 : 0.9,
          factorLocation: 1.0,
          factorConservation: 1.0,
          factorArea: 1.0,
          excluded: false,
        });
        imported++;
      }
      setCsvText('');
      setShowCsv(false);
      setFeedback(`${imported} amostra(s) importada(s) da planilha.`);
      await onRefresh();
    } catch (err) {
      console.error(err);
      setFeedback('Erro ao importar planilha.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveComparative = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const nextVer = (calculations[0]?.versionNumber ?? 0) + 1;
      await saveCalculation(orgId, job.id, {
        versionNumber: nextVer,
        method: 'comparativo_direto',
        modelName: comparativeResult.modelName,
        summary: `Hash ${comparativeResult.inputHash} · ${comparativeResult.formulaTrace.join(' | ')}`.slice(0, 1950),
        estimatedValue: comparativeResult.canReportCentralEstimate
          ? comparativeResult.estimatedTotalValue
          : undefined,
        estimatedUnitValue: comparativeResult.canReportCentralEstimate
          ? comparativeResult.estimatedUnitValue
          : undefined,
        minInterval80: comparativeResult.canReportCentralEstimate
          ? comparativeResult.interval80.min
          : undefined,
        maxInterval80: comparativeResult.canReportCentralEstimate
          ? comparativeResult.interval80.max
          : undefined,
        rSquared: comparativeResult.rSquared,
        adjustedRSquared: comparativeResult.adjustedRSquared,
        fStatistic: comparativeResult.fStatistic,
        stdError: comparativeResult.stdError,
        framingGrade: comparativeResult.framingGrade,
        precisionGrade: comparativeResult.precisionGrade,
        parameters: {
          mode: comparativeResult.mode,
          subjectArea: num(subjectArea),
          subjectLoc: num(subjectLoc),
          subjectAge: num(subjectAge),
          inputHash: comparativeResult.inputHash,
        },
        results: {
          formulaTrace: comparativeResult.formulaTrace,
          validSamplesCount: comparativeResult.validSamplesCount,
          excludedSamplesCount: comparativeResult.excludedSamplesCount,
        },
        warnings: comparativeResult.warnings.slice(0, 20),
      });
      setFeedback(`Memória de cálculo v${nextVer} salva com hash ${comparativeResult.inputHash}.`);
      await onRefresh();
    } catch (err) {
      console.error(err);
      setFeedback('Erro ao salvar memória de cálculo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveMethodCalc = async (
    method: 'evolutivo' | 'involutivo' | 'capitalizacao_renda',
    modelName: string,
    estimatedValue: number,
    trace: string[],
    warnings: string[],
    hash: string,
  ) => {
    setSaving(true);
    setFeedback(null);
    try {
      const nextVer = (calculations[0]?.versionNumber ?? 0) + 1;
      await saveCalculation(orgId, job.id, {
        versionNumber: nextVer,
        method,
        modelName,
        summary: `Hash ${hash} · ${trace.join(' | ')}`.slice(0, 1950),
        estimatedValue,
        parameters: { hash },
        results: { formulaTrace: trace },
        warnings: warnings.slice(0, 20),
      });
      setFeedback(`Cálculo v${nextVer} (${modelName}) registrado.`);
      await onRefresh();
    } catch (err) {
      console.error(err);
      setFeedback('Erro ao salvar cálculo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100">
          {([
            ['amostras', `Pesquisa de mercado (${samples.length})`],
            ['comparativo', 'Comparativo Direto'],
            ['metodos', 'Evolutivo / Involutivo / Renda'],
            ['memoria', `Memória (${calculations.length})`],
          ] as Array<[SubTab, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                subTab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {feedback && <p className="text-xs font-medium text-blue-700">{feedback}</p>}
      </div>

      {/* TAB 1: MARKET SAMPLES */}
      {subTab === 'amostras' && (
        <div className="space-y-5">
          {canWrite && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-slate-900">Cadastrar amostra de mercado</h3>
                <button
                  type="button"
                  onClick={() => setShowCsv(!showCsv)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Importar planilha (CSV/TSV)
                </button>
              </div>

              {showCsv && (
                <div className="mb-5 p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                  <p className="text-xs text-slate-600">
                    Cole linhas no formato: <code className="font-mono">codigo;fonte;preco_total;area_m2;oferta_ou_transacao;indice_localizacao;idade</code>
                  </p>
                  <textarea
                    rows={4}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder="AM-10;Portal X;950000;95;oferta;1.02;12"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCsv(false)}
                      className="text-xs text-slate-600 px-3 py-1.5 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleImportCsv}
                      className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                    >
                      Processar importação
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleAddSample} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Código</label>
                  <input
                    value={smp.code}
                    onChange={(e) => setSmp({ ...smp, code: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[11px] text-slate-600 mb-1">Fonte *</label>
                  <input
                    required
                    value={smp.source}
                    onChange={(e) => setSmp({ ...smp, source: e.target.value })}
                    placeholder="Portal / Cartório / Imobiliária"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Tipo</label>
                  <select
                    value={smp.transactionType}
                    onChange={(e) =>
                      setSmp({
                        ...smp,
                        transactionType: e.target.value as 'oferta' | 'transacao',
                        factorOffer: e.target.value === 'transacao' ? '1.0' : '0.90',
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="oferta">Oferta</option>
                    <option value="transacao">Transação</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Preço total (R$) *</label>
                  <input
                    required
                    value={smp.totalPrice}
                    onChange={(e) => setSmp({ ...smp, totalPrice: e.target.value })}
                    placeholder="1250000"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Área (m²) *</label>
                  <input
                    required
                    value={smp.area}
                    onChange={(e) => setSmp({ ...smp, area: e.target.value })}
                    placeholder="110"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Índ. localiz.</label>
                  <input
                    value={smp.locationIndex}
                    onChange={(e) => setSmp({ ...smp, locationIndex: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Idade (anos)</label>
                  <input
                    value={smp.ageYears}
                    onChange={(e) => setSmp({ ...smp, ageYears: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">F. oferta</label>
                  <input
                    value={smp.factorOffer}
                    onChange={(e) => setSmp({ ...smp, factorOffer: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">F. localiz.</label>
                  <input
                    value={smp.factorLocation}
                    onChange={(e) => setSmp({ ...smp, factorLocation: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">F. conserv.</label>
                  <input
                    value={smp.factorConservation}
                    onChange={(e) => setSmp({ ...smp, factorConservation: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">Código</th>
                  <th className="px-3.5 py-2.5 font-medium">Fonte</th>
                  <th className="px-3.5 py-2.5 font-medium">Tipo</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Preço total</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Área (m²)</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Unitário (R$/m²)</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Localiz.</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Idade</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Situação</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {samples.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                      Nenhuma amostra cadastrada. Insira amostras reais ou importe uma planilha acima.
                    </td>
                  </tr>
                ) : (
                  samples.map((s) => (
                    <tr key={s.id} className={s.excluded ? 'bg-slate-50/70 text-slate-400' : 'hover:bg-slate-50/60'}>
                      <td className="px-3.5 py-2.5 font-mono font-medium">{s.code}</td>
                      <td className="px-3.5 py-2.5">{s.source}</td>
                      <td className="px-3.5 py-2.5">{s.transactionType === 'transacao' ? 'Transação' : 'Oferta'}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatBRL(s.totalPrice)}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatNumber(s.area)}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                        {formatBRL(s.area > 0 ? s.totalPrice / s.area : 0)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatNumber(s.locationIndex ?? 1)}</td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{s.ageYears ?? '—'}</td>
                      <td className="px-3.5 py-2.5 text-right">
                        {s.excluded ? 'Excluída' : 'Válida'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {canWrite && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await saveSample(
                                  orgId,
                                  job.id,
                                  {
                                    code: s.code,
                                    source: s.source,
                                    totalPrice: s.totalPrice,
                                    area: s.area,
                                    excluded: !s.excluded,
                                    exclusionReason: !s.excluded ? 'Desativada manualmente para análise de saneamento' : undefined,
                                  },
                                  s.id,
                                );
                                await onRefresh();
                              }}
                              className="text-blue-700 hover:underline cursor-pointer"
                            >
                              {s.excluded ? 'Reativar' : 'Saneamento'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteSample(orgId, job.id, s.id);
                                await onRefresh();
                              }}
                              className="text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: COMPARATIVE DIRECT (FACTORS & OLS) */}
      {subTab === 'comparativo' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100">
                <button
                  type="button"
                  onClick={() => setCompMode('regressao_linear')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    compMode === 'regressao_linear' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Regressão Linear Múltipla (OLS)
                </button>
                <button
                  type="button"
                  onClick={() => setCompMode('homogeneizacao_fatores')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    compMode === 'homogeneizacao_fatores' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Homogeneização por Fatores
                </button>
              </div>
              {canWrite && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveComparative}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  Salvar memória de cálculo
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-3 border-t border-slate-100 pt-4">
              <div>
                <label className="block text-xs text-slate-600 mb-1">Área do imóvel avaliando (m²)</label>
                <input
                  value={subjectArea}
                  onChange={(e) => setSubjectArea(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Índice de localização do avaliando</label>
                <input
                  value={subjectLoc}
                  onChange={(e) => setSubjectLoc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">Idade aparente do avaliando (anos)</label>
                <input
                  value={subjectAge}
                  onChange={(e) => setSubjectAge(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
          </div>

          {/* Warnings */}
          {comparativeResult.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-1.5">
              <p className="text-xs font-semibold text-amber-900">Alertas técnicos e pressupostos</p>
              {comparativeResult.warnings.map((w, idx) => (
                <p key={idx} className="text-xs text-amber-800">• {w}</p>
              ))}
            </div>
          )}

          {/* KPI Output */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            <div className="bg-white p-4">
              <p className="text-xs text-slate-500">Valor total estimado</p>
              <p className="mt-1.5 font-display text-xl font-semibold text-slate-900 tabular-nums">
                {comparativeResult.canReportCentralEstimate ? formatBRL(comparativeResult.estimatedTotalValue) : 'Insuficiente'}
              </p>
            </div>
            <div className="bg-white p-4">
              <p className="text-xs text-slate-500">Valor unitário estimado</p>
              <p className="mt-1.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {comparativeResult.canReportCentralEstimate ? `${formatBRL(comparativeResult.estimatedUnitValue)}/m²` : '—'}
              </p>
            </div>
            <div className="bg-white p-4">
              <p className="text-xs text-slate-500">IC 80% (amplitude)</p>
              <p className="mt-1.5 font-mono text-sm font-medium text-slate-900 tabular-nums">
                {comparativeResult.canReportCentralEstimate
                  ? `${formatBRL(comparativeResult.interval80.min)} – ${formatBRL(comparativeResult.interval80.max)} (${comparativeResult.interval80.amplitudePct.toFixed(1)}%)`
                  : '—'}
              </p>
            </div>
            <div className="bg-white p-4">
              <p className="text-xs text-slate-500">Campo de arbítrio (±15%)</p>
              <p className="mt-1.5 font-mono text-sm font-medium text-slate-900 tabular-nums">
                {comparativeResult.canReportCentralEstimate
                  ? `${formatBRL(comparativeResult.arbitrio15.min)} – ${formatBRL(comparativeResult.arbitrio15.max)}`
                  : '—'}
              </p>
            </div>
          </div>

          {/* Framing & Precision */}
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Enquadramento indicativo (requer validação técnica)</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{comparativeResult.framingGrade}</p>
              <p className="mt-2 text-xs text-slate-600">
                Precisão: {comparativeResult.precisionGrade} · Amostras válidas: {comparativeResult.validSamplesCount} · Excluídas: {comparativeResult.excludedSamplesCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Rastreabilidade determinística</p>
              <p className="mt-1 font-mono text-xs text-slate-900">{comparativeResult.inputHash}</p>
              {comparativeResult.rSquared !== undefined && (
                <p className="mt-2 font-mono text-xs text-slate-700 tabular-nums">
                  R² = {comparativeResult.rSquared.toFixed(4)} · R² ajust. = {(comparativeResult.adjustedRSquared ?? 0).toFixed(4)} · F = {(comparativeResult.fStatistic ?? 0).toFixed(2)}
                </p>
              )}
            </div>
          </div>

          {/* OLS Charts & Coefficients */}
          {compMode === 'regressao_linear' && comparativeResult.residuals && comparativeResult.residuals.length > 0 && (
            <div className="grid lg:grid-cols-2 gap-5">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h4 className="text-xs font-semibold text-slate-900 mb-3">Aderência: Observado vs. Previsto (R$/m²)</h4>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="observed" name="Observado" tick={{ fontSize: 11 }} />
                      <YAxis dataKey="predicted" name="Previsto" tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val) => formatBRL(Number(val))} />
                      <Scatter data={comparativeResult.residuals} fill="#1d4ed8" />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h4 className="text-xs font-semibold text-slate-900 mb-3">Resíduos padronizados (alerta |z| &gt; 2,0)</h4>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparativeResult.residuals} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                      <YAxis domain={[-3, 3]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <ReferenceLine y={2} stroke="#b91c1c" strokeDasharray="4 4" />
                      <ReferenceLine y={-2} stroke="#b91c1c" strokeDasharray="4 4" />
                      <Bar dataKey="standardizedResidual" name="Resíduo z" fill="#0f172a" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {comparativeResult.coefficients && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Variável</th>
                    <th className="px-4 py-2.5 font-medium text-right">Coeficiente (β)</th>
                    <th className="px-4 py-2.5 font-medium text-right">Erro padrão</th>
                    <th className="px-4 py-2.5 font-medium text-right">Estatística t</th>
                    <th className="px-4 py-2.5 font-medium text-right">Signif. 90%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparativeResult.coefficients.map((c) => (
                    <tr key={c.name}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{c.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.estimate.toFixed(4)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.stdError.toFixed(4)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{c.tStatistic.toFixed(3)}</td>
                      <td className="px-4 py-2.5 text-right">{c.significantAt90 ? 'Sim' : 'Não'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: EVOLUTIVO, INVOLUTIVO, RENDA */}
      {subTab === 'metodos' && (
        <div className="grid lg:grid-cols-3 gap-5">
          {/* Evolutivo */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
            <h3 className="text-sm font-semibold text-slate-900">Método Evolutivo (Ross-Heidecke)</h3>
            <div className="mt-4 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label>Terreno (R$)<input value={evol.landValue} onChange={(e) => setEvol({ ...evol, landValue: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
                <label>Área constr. (m²)<input value={evol.builtArea} onChange={(e) => setEvol({ ...evol, builtArea: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
                <label>Custo unit. (R$/m²)<input value={evol.unitConstructionCost} onChange={(e) => setEvol({ ...evol, unitConstructionCost: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
                <label>Idade / Vida útil<div className="flex gap-1 mt-1"><input value={evol.apparentAge} onChange={(e) => setEvol({ ...evol, apparentAge: e.target.value })} className="w-1/2 rounded border border-slate-300 px-2 py-1.5 font-mono" /><input value={evol.usefulLife} onChange={(e) => setEvol({ ...evol, usefulLife: e.target.value })} className="w-1/2 rounded border border-slate-300 px-2 py-1.5 font-mono" /></div></label>
                <label>Conservação Heidecke
                  <select value={evol.heideckeCode} onChange={(e) => setEvol({ ...evol, heideckeCode: e.target.value as EvolutivoInput['heideckeCode'] })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5">
                    {(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const).map((k) => <option key={k} value={k}>Estado {k}</option>)}
                  </select>
                </label>
                <label>Fator comercializ.<input value={evol.commercializationFactor} onChange={(e) => setEvol({ ...evol, commercializationFactor: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              </div>
            </div>
            <div className="mt-auto pt-4 border-t border-slate-100 space-y-2">
              <p className="text-xs text-slate-500">Depreciação: {(evolResult.depreciationCoeff * 100).toFixed(1)}% · CRN: {formatBRL(evolResult.reproductionCostNew)}</p>
              <p className="font-display text-lg font-semibold text-slate-900 tabular-nums">{formatBRL(evolResult.estimatedTotalValue)}</p>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleSaveMethodCalc('evolutivo', evolResult.modelName, evolResult.estimatedTotalValue, evolResult.formulaTrace, evolResult.warnings, evolResult.inputHash)}
                  className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  Registrar memória v{(calculations[0]?.versionNumber ?? 0) + 1}
                </button>
              )}
            </div>
          </div>

          {/* Involutivo */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
            <h3 className="text-sm font-semibold text-slate-900">Método Involutivo (Residual)</h3>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <label className="col-span-2">VGV Total (R$)<input value={invol.vgvTotal} onChange={(e) => setInvol({ ...invol, vgvTotal: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Área obra (m²)<input value={invol.builtArea} onChange={(e) => setInvol({ ...invol, builtArea: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Custo obra/m²<input value={invol.constructionCostPerSqm} onChange={(e) => setInvol({ ...invol, constructionCostPerSqm: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>BDI (%)<input value={invol.bdiPct} onChange={(e) => setInvol({ ...invol, bdiPct: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Impostos/Vendas (%)<input value={invol.taxesAndSalesPct} onChange={(e) => setInvol({ ...invol, taxesAndSalesPct: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Margem (%)<input value={invol.developerMarginPct} onChange={(e) => setInvol({ ...invol, developerMarginPct: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Prazo / Taxa % a.m.<div className="flex gap-1 mt-1"><input value={invol.projectMonths} onChange={(e) => setInvol({ ...invol, projectMonths: e.target.value })} className="w-1/2 rounded border border-slate-300 px-2 py-1.5 font-mono" /><input value={invol.monthlyDiscountRatePct} onChange={(e) => setInvol({ ...invol, monthlyDiscountRatePct: e.target.value })} className="w-1/2 rounded border border-slate-300 px-2 py-1.5 font-mono" /></div></label>
            </div>
            <div className="mt-auto pt-4 border-t border-slate-100 space-y-2">
              <p className="text-xs text-slate-500">Residual nominal: {formatBRL(involResult.nominalResidualLand)}</p>
              <p className="font-display text-lg font-semibold text-slate-900 tabular-nums">{formatBRL(involResult.presentResidualLand)}</p>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleSaveMethodCalc('involutivo', involResult.modelName, involResult.presentResidualLand, involResult.formulaTrace, involResult.warnings, involResult.inputHash)}
                  className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  Registrar memória v{(calculations[0]?.versionNumber ?? 0) + 1}
                </button>
              )}
            </div>
          </div>

          {/* Capitalização da Renda */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
            <h3 className="text-sm font-semibold text-slate-900">Capitalização da Renda (FCD)</h3>
            <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
              <label className="col-span-2">Aluguel bruto mensal (R$)<input value={renda.monthlyGrossRent} onChange={(e) => setRenda({ ...renda, monthlyGrossRent: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Vacância (%)<input value={renda.vacancyRatePct} onChange={(e) => setRenda({ ...renda, vacancyRatePct: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Despesas (%)<input value={renda.operatingExpensesPct} onChange={(e) => setRenda({ ...renda, operatingExpensesPct: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Cap rate % a.m.<input value={renda.monthlyCapRatePct} onChange={(e) => setRenda({ ...renda, monthlyCapRatePct: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
              <label>Meses / Desc. %<div className="flex gap-1 mt-1"><input value={renda.projectionMonths} onChange={(e) => setRenda({ ...renda, projectionMonths: e.target.value })} className="w-1/2 rounded border border-slate-300 px-2 py-1.5 font-mono" /><input value={renda.discountRateMonthlyPct} onChange={(e) => setRenda({ ...renda, discountRateMonthlyPct: e.target.value })} className="w-1/2 rounded border border-slate-300 px-2 py-1.5 font-mono" /></div></label>
              <label className="col-span-2">Valor residual (R$)<input value={renda.residualSaleValue} onChange={(e) => setRenda({ ...renda, residualSaleValue: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono" /></label>
            </div>
            <div className="mt-auto pt-4 border-t border-slate-100 space-y-2">
              <p className="text-xs text-slate-500">NOI anual: {formatBRL(rendaResult.annualNetOperatingIncome)} · Cap. direta: {formatBRL(rendaResult.directCapitalizationValue)}</p>
              <p className="font-display text-lg font-semibold text-slate-900 tabular-nums">{formatBRL(rendaResult.dcfPresentValue)}</p>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => handleSaveMethodCalc('capitalizacao_renda', rendaResult.modelName, rendaResult.dcfPresentValue, rendaResult.formulaTrace, rendaResult.warnings, rendaResult.inputHash)}
                  className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                >
                  Registrar memória v{(calculations[0]?.versionNumber ?? 0) + 1}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: IMMUTABLE CALCULATION MEMORY */}
      {subTab === 'memoria' && (
        <div className="space-y-3">
          {calculations.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Nenhuma versão de memória de cálculo registrada ainda. Execute um modelo e salve a memória para auditoria reproduzível.
            </div>
          ) : (
            calculations.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Versão v{c.versionNumber} — {c.modelName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {c.framingGrade || 'Sem enquadramento adicional'} · {c.precisionGrade || ''}
                    </p>
                  </div>
                  <p className="font-display text-lg font-semibold text-slate-900 tabular-nums">
                    {formatBRL(c.estimatedValue)}
                  </p>
                </div>
                {c.summary && (
                  <p className="font-mono text-[11px] bg-slate-50 border border-slate-100 rounded-lg p-3 text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {c.summary}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
