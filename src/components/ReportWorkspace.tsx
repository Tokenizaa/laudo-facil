import { Download, FileCheck2, Lock, RotateCcw, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getDefaultTemplateForModality } from '../data/nativeTemplates';
import { generateTechnicalReportPdf } from '../engine/reportPdfEngine';
import { issueReportVersion, listReportVersions, saveReport } from '../lib/dataService';
import { hasPermission } from '../lib/rbac';
import {
  REPORT_STATUS_LABELS,
  type CalculationRecord,
  type Client,
  type InspectionFinding,
  type JobPhoto,
  type MarketSample,
  type MemberRole,
  type Organization,
  type Professional,
  type Property,
  type ReportSectionContent,
  type ReportTemplate,
  type ReportVersion,
  type TechnicalJob,
  type TechnicalReport,
} from '../types/domain';

interface ReportWorkspaceProps {
  org: Organization;
  role: MemberRole;
  job: TechnicalJob;
  client?: Client;
  property?: Property;
  responsible?: Professional;
  templates: ReportTemplate[];
  reports: TechnicalReport[];
  samples: MarketSample[];
  calculations: CalculationRecord[];
  findings: InspectionFinding[];
  photos: JobPhoto[];
  onRefresh: () => Promise<void>;
}

export function ReportWorkspace({
  org,
  role,
  job,
  client,
  property,
  responsible,
  templates,
  reports,
  samples,
  calculations,
  findings,
  photos,
  onRefresh,
}: ReportWorkspaceProps) {
  const existing = reports[0];
  const defaultTemplate =
    templates.find((t) => t.id === (existing?.templateId || job.templateId)) ||
    getDefaultTemplateForModality(job.modality);

  const [selectedTemplateId, setSelectedTemplateId] = useState(defaultTemplate.id);
  const [title, setTitle] = useState(existing?.title ?? `${defaultTemplate.name} — ${job.title}`);
  const [sections, setSections] = useState<ReportSectionContent[]>(
    existing?.sections ?? defaultTemplate.sections,
  );
  const [conclusions, setConclusions] = useState(existing?.conclusions ?? '');
  const [artRrt, setArtRrt] = useState(existing?.artRrtNumber ?? job.artRrtNumber ?? responsible?.defaultArtRrt ?? '');
  const [versions, setVersions] = useState<ReportVersion[]>([]);
  const [rectifyReason, setRectifyReason] = useState('');
  const [showRectify, setShowRectify] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const canEditDraft = hasPermission(role, 'reports.edit_draft') && !existing?.locked;
  const canIssue = hasPermission(role, 'reports.approve_issue');

  useEffect(() => {
    if (existing) {
      setTitle(existing.title);
      setSections(existing.sections ?? defaultTemplate.sections);
      setConclusions(existing.conclusions ?? '');
      setArtRrt(existing.artRrtNumber ?? '');
      listReportVersions(org.id, job.id, existing.id).then(setVersions).catch(() => {});
    }
  }, [existing?.id, existing?.activeVersion, org.id, job.id]);

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl && !existing?.locked) {
      setSections(tpl.sections.map((s) => ({ ...s })));
      setTitle(`${tpl.name} — ${job.title}`);
    }
  };

  const handleSaveDraft = async (nextStatus?: TechnicalReport['status']) => {
    const tpl = templates.find((t) => t.id === selectedTemplateId) || defaultTemplate;
    setSaving(true);
    setFeedback(null);
    try {
      await saveReport(
        org.id,
        job.id,
        {
          title: title.trim(),
          templateId: existing?.templateId || tpl.id,
          templateVersion: existing?.templateVersion || tpl.version,
          normativeEdition: existing?.normativeEdition || tpl.normativeEdition,
          status: nextStatus ?? existing?.status ?? 'rascunho',
          activeVersion: existing?.activeVersion ?? 1,
          locked: existing?.locked ?? false,
          sections,
          responsibleName: responsible?.name || existing?.responsibleName || '',
          responsibleCouncil: responsible
            ? `${responsible.councilType} ${responsible.registrationNumber}`
            : existing?.responsibleCouncil || '',
          artRrtNumber: artRrt.trim() || undefined,
          conclusions,
        },
        existing?.id,
      );
      setFeedback(nextStatus === 'em_revisao' ? 'Laudo enviado para revisão técnica.' : 'Rascunho do laudo salvo.');
      await onRefresh();
    } catch (err) {
      console.error(err);
      setFeedback('Erro ao salvar laudo.');
    } finally {
      setSaving(false);
    }
  };

  const handleIssue = async (nextStatus: 'emitido' | 'retificado', reason: string) => {
    if (!existing) {
      setFeedback('Salve o rascunho antes de emitir a versão imutável.');
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await issueReportVersion(org.id, job.id, existing, nextStatus, reason);
      setShowRectify(false);
      setRectifyReason('');
      setFeedback(
        nextStatus === 'emitido'
          ? 'Laudo emitido em versão imutável.'
          : 'Nova versão retificadora emitida e preservada.',
      );
      await onRefresh();
    } catch (err) {
      console.error(err);
      setFeedback('Sem permissão ou erro ao emitir versão do laudo.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportPdf = () => {
    const tpl = templates.find((t) => t.id === selectedTemplateId) || defaultTemplate;
    const reportObj: TechnicalReport = existing ?? {
      id: 'preview',
      title,
      templateId: tpl.id,
      templateVersion: tpl.version,
      normativeEdition: tpl.normativeEdition,
      status: 'rascunho',
      activeVersion: 1,
      locked: false,
      sections,
      responsibleName: responsible?.name,
      responsibleCouncil: responsible ? `${responsible.councilType} ${responsible.registrationNumber}` : undefined,
      artRrtNumber: artRrt,
      conclusions,
      createdBy: '',
    };
    const pdf = generateTechnicalReportPdf({
      organization: org,
      job,
      report: reportObj,
      client,
      property,
      samples,
      calculations,
      findings,
      photos,
    });
    const safeName = (job.code || 'laudo').replace(/[^a-zA-Z0-9_-]/g, '_');
    pdf.save(`${safeName}_v${reportObj.activeVersion}.pdf`);
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-slate-500">
            Status: {existing ? REPORT_STATUS_LABELS[existing.status] : 'Não salvo'} · Versão v{existing?.activeVersion ?? 1} · Modelo {existing?.templateId || selectedTemplateId}
            {existing?.locked ? ' · Bloqueado (imutável)' : ''}
          </p>
          <p className="text-xs text-slate-600">{existing?.normativeEdition || defaultTemplate.normativeEdition}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEditDraft && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveDraft()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                Salvar rascunho
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveDraft('em_revisao')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                Enviar para revisão
              </button>
            </>
          )}
          {canIssue && existing && !existing.locked && (
            <button
              type="button"
              disabled={saving}
              onClick={() => handleIssue('emitido', 'Emissão oficial aprovada pelo revisor/administrador.')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 cursor-pointer"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              Emitir versão imutável
            </button>
          )}
          {canIssue && existing?.locked && (
            <button
              type="button"
              onClick={() => setShowRectify(!showRectify)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retificar
            </button>
          )}
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar PDF
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900">
          {feedback}
        </div>
      )}

      {showRectify && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <p className="text-xs font-semibold text-amber-900">Registrar retificação em nova versão imutável</p>
          <input
            value={rectifyReason}
            onChange={(e) => setRectifyReason(e.target.value)}
            placeholder="Justificativa técnica da retificação *"
            className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowRectify(false)} className="text-xs text-slate-600 px-3 py-1.5 cursor-pointer">Cancelar</button>
            <button
              type="button"
              disabled={!rectifyReason.trim() || saving}
              onClick={() => handleIssue('retificado', rectifyReason.trim())}
              className="rounded-lg bg-amber-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
            >
              Emitir retificação v{(existing?.activeVersion ?? 1) + 1}
            </button>
          </div>
        </div>
      )}

      {/* Header fields */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 grid sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-xs text-slate-600 mb-1">Modelo documental</label>
          <select
            disabled={!!existing}
            value={selectedTemplateId}
            onChange={(e) => handleApplyTemplate(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} (v{t.version})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-600 mb-1">Título do documento</label>
          <input
            disabled={!canEditDraft}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-600 mb-1">ART / RRT</label>
          <input
            disabled={!canEditDraft}
            value={artRrt}
            onChange={(e) => setArtRrt(e.target.value)}
            placeholder="Número da anotação"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-50"
          />
        </div>
      </div>

      {/* Sections editor */}
      <div className="space-y-3">
        {sections.map((sec, idx) => (
          <div key={sec.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-slate-900">
                {sec.number}. {sec.title}
              </h4>
              {sec.autoSource && (
                <span className="text-[11px] text-slate-500">
                  Preenchimento automático no PDF ({sec.autoSource.replace(/_/g, ' ')})
                </span>
              )}
            </div>
            <textarea
              rows={3}
              disabled={!canEditDraft}
              value={sec.content}
              onChange={(e) => {
                const copy = [...sections];
                copy[idx] = { ...sec, content: e.target.value };
                setSections(copy);
              }}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 leading-relaxed disabled:bg-slate-50"
            />
          </div>
        ))}

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
          <h4 className="text-sm font-semibold text-slate-900">Síntese conclusiva final</h4>
          <textarea
            rows={4}
            disabled={!canEditDraft}
            value={conclusions}
            onChange={(e) => setConclusions(e.target.value)}
            placeholder="Redija a conclusão técnica fundamentada exclusiva do responsável técnico..."
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 leading-relaxed disabled:bg-slate-50"
          />
        </div>
      </div>

      {/* Immutable Version History */}
      {versions.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <h4 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-500" />
            Histórico imutável de versões emitidas
          </h4>
          <div className="divide-y divide-slate-100">
            {versions.map((v) => (
              <div key={v.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <p className="font-medium text-slate-900">
                    Versão v{v.versionNumber} · {v.status === 'emitido' ? 'Emitido' : 'Retificado'}
                  </p>
                  <p className="text-slate-500">{v.snapshotReason || 'Emissão registrada'}</p>
                </div>
                <span className="font-mono text-slate-500">{v.templateId} v{v.templateVersion}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
