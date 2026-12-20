import { Send } from 'lucide-react';
import { useState } from 'react';
import { auth } from '../lib/firebase';
import type {
  CalculationRecord,
  InspectionFinding,
  MarketSample,
  Property,
  TechnicalJob,
} from '../types/domain';

interface AssistantPanelProps {
  orgId: string;
  job: TechnicalJob;
  property?: Property;
  samples: MarketSample[];
  calculations: CalculationRecord[];
  findings: InspectionFinding[];
}

const TASKS = [
  { id: 'verificar_lacunas', label: 'Verificar informações ausentes' },
  { id: 'redigir_descricao', label: 'Redigir descrição do imóvel' },
  { id: 'organizar_amostras', label: 'Revisar consistência das amostras' },
  { id: 'classificar_ocorrencia', label: 'Organizar ocorrências (fato vs. hipótese)' },
  { id: 'rascunhar_conclusao', label: 'Estruturar minuta de conclusão' },
];

export function AssistantPanel({ orgId, job, property, samples, calculations, findings }: AssistantPanelProps) {
  const [task, setTask] = useState('verificar_lacunas');
  const [prompt, setPrompt] = useState(
    'Analise exclusivamente os dados cadastrados deste trabalho e liste informações ausentes ou pontos que exigem revisão técnica antes da emissão do laudo.',
  );
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setError('Sessão expirada. Faça login novamente para usar o assistente técnico.');
        return;
      }
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          orgId,
          task,
          prompt,
          context: {
            trabalho: {
              titulo: job.title,
              modalidade: job.modality,
              status: job.status,
              finalidade: job.purpose,
              objetivo: job.objective,
              dataReferencia: job.referenceDate,
              norma: job.normativeEdition,
            },
            imovel: property
              ? {
                  titulo: property.title,
                  categoria: property.category,
                  tipo: property.propertyType,
                  cidade: property.city,
                  uf: property.state,
                  areaTerreno: property.landArea,
                  areaConstruida: property.builtArea,
                  areaPrivativa: property.privateArea,
                  padrao: property.constructiveStandard,
                  idadeAparente: property.apparentAge,
                  conservacao: property.conservationState,
                  matricula: property.matricula,
                }
              : null,
            amostrasCount: samples.length,
            amostrasResumo: samples.slice(0, 15).map((s) => ({
              codigo: s.code,
              fonte: s.source,
              tipo: s.transactionType,
              preco: s.totalPrice,
              area: s.area,
              excluida: s.excluded,
            })),
            ultimoCalculo: calculations[0]
              ? {
                  modelo: calculations[0].modelName,
                  valorEstimado: calculations[0].estimatedValue,
                  r2: calculations[0].rSquared,
                  enquadramento: calculations[0].framingGrade,
                  alertas: calculations[0].warnings,
                }
              : null,
            ocorrencias: findings.slice(0, 20).map((f) => ({
              ambiente: f.room,
              elemento: f.element,
              categoria: f.category,
              severidade: f.severity,
              natureza: f.statementType,
              descricao: f.description,
            })),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Falha ao consultar o assistente técnico.');
        return;
      }
      setResult(data.text);
    } catch {
      setError('Erro de comunicação com o servidor do assistente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-900">Assistente técnico revisável</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Opera exclusivamente sobre os dados fornecidos neste trabalho. Não inventa amostras, medições ou referências normativas e não aprova laudos automaticamente.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {TASKS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTask(t.id);
              setPrompt(
                t.id === 'redigir_descricao'
                  ? 'Elabore uma proposta de texto técnico para a seção de Caracterização do Imóvel usando somente os campos preenchidos.'
                  : t.id === 'organizar_amostras'
                    ? 'Revise as amostras informadas quanto a possíveis lacunas de fonte, dispersão evidente ou exclusões a justificar.'
                    : t.id === 'classificar_ocorrencia'
                      ? 'Organize as ocorrências listadas separando rigorosamente constatações observadas de hipóteses pendentes.'
                      : t.id === 'rascunhar_conclusao'
                        ? 'Sugira uma minuta estruturada de conclusão mantendo ressalvas técnicas e revisão obrigatória.'
                        : 'Analise exclusivamente os dados cadastrados deste trabalho e liste informações ausentes ou pontos que exigem revisão técnica.',
              );
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              task === t.id
                ? 'border-blue-700 bg-blue-50 text-blue-800'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleRun} className="space-y-3">
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            {loading ? 'Analisando dados...' : 'Gerar sugestão revisável'}
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
          <p className="text-[11px] font-medium text-slate-500">
            Rascunho assistido — revisão e responsabilidade exclusiva do profissional (CREA/CAU)
          </p>
          <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">{result}</div>
        </div>
      )}
    </div>
  );
}
