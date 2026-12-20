import {
  ArrowLeft,
  Download,
  Eye,
  FileArchive,
  FilePlus2,
  FileText,
  FolderOpen,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildDossierZip,
  generateConsolidatedDossierPdf,
  type StandaloneDocType,
} from '../engine/dossierExportEngine';
import { formatBRL, formatNumber } from '../engine/valuationEngine';
import {
  createDossierSnapshot,
  createPropertyDocument,
  createPropertyEvidence,
  deletePropertyDocument,
  deletePropertyEvidence,
  listDossierSnapshots,
  listFindings,
  listPropertyDocuments,
  listPropertyEvidence,
  listPropertyHistory,
  saveProperty,
  updatePropertyDocumentMeta,
} from '../lib/dataService';
import {
  formatFileSize,
  loadOriginalFileBlob,
  triggerBrowserDownload,
  uploadOriginalFile,
} from '../lib/fileStorage';
import {
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_CONFERENCE_LABELS,
  EVIDENCE_KIND_LABELS,
  HISTORY_EVENT_LABELS,
  METHOD_LABELS,
  MODALITY_LABELS,
  STATEMENT_NATURE_LABELS,
  STATUS_LABELS,
  STORAGE_BACKEND_LABELS,
  VERIFICATION_LABELS,
  type Client,
  type DocumentConferenceStatus,
  type DossierSnapshot,
  type EvidenceKind,
  type InformationVerification,
  type InspectionFinding,
  type JobModality,
  type MemberRole,
  type Organization,
  type Property,
  type PropertyDocument,
  type PropertyDocumentCategory,
  type PropertyEvidence,
  type PropertyHistoryEvent,
  type StatementNature,
  type TechnicalJob,
} from '../types/domain';

type DossierTab =
  | 'identificacao'
  | 'documentacao'
  | 'caracterizacao'
  | 'evidencias'
  | 'vistorias'
  | 'avaliacoes'
  | 'pericias'
  | 'historico';

const TABS: Array<{ key: DossierTab; label: string }> = [
  { key: 'identificacao', label: 'Identificação' },
  { key: 'documentacao', label: 'Documentação' },
  { key: 'caracterizacao', label: 'Caracterização' },
  { key: 'evidencias', label: 'Evidências' },
  { key: 'vistorias', label: 'Vistorias' },
  { key: 'avaliacoes', label: 'Avaliações' },
  { key: 'pericias', label: 'Perícias' },
  { key: 'historico', label: 'Histórico' },
];

const IDENTIFICATION_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'address', label: 'Endereço' },
  { key: 'city', label: 'Município / UF' },
  { key: 'coordinates', label: 'Coordenadas geográficas' },
  { key: 'matricula', label: 'Matrícula / Registro' },
  { key: 'inscricaoImobiliaria', label: 'Inscrição imobiliária' },
  { key: 'ownerName', label: 'Titularidade informada' },
  { key: 'areas', label: 'Áreas (terreno / construída / privativa)' },
];

function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  const secs = (ts as { seconds?: number })?.seconds;
  if (typeof secs === 'number') {
    return new Date(secs * 1000).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return '—';
}

interface PropertyDossierViewProps {
  org: Organization;
  role: MemberRole;
  property: Property;
  clients: Client[];
  jobs: TechnicalJob[];
  onBack: () => void;
  onPropertyUpdated: () => Promise<void>;
  onOpenJob: (job: TechnicalJob) => void;
  onCreateJobForProperty: (propertyId: string, modality: JobModality) => void;
  onOpenDocumentCenter: (propertyId: string) => void;
}

export function PropertyDossierView({
  org,
  role,
  property,
  clients,
  jobs,
  onBack,
  onPropertyUpdated,
  onOpenJob,
  onCreateJobForProperty,
  onOpenDocumentCenter,
}: PropertyDossierViewProps) {
  const canWriteTech = role !== 'colaborador';
  const isAdmin = role === 'admin';
  const canIssue = role === 'admin' || role === 'revisor';

  const [tab, setTab] = useState<DossierTab>('identificacao');
  const [documents, setDocuments] = useState<PropertyDocument[]>([]);
  const [evidence, setEvidence] = useState<PropertyEvidence[]>([]);
  const [history, setHistory] = useState<PropertyHistoryEvent[]>([]);
  const [snapshots, setSnapshots] = useState<DossierSnapshot[]>([]);
  const [forensicFindings, setForensicFindings] = useState<Record<string, InspectionFinding[]>>({});
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Preview modal
  const [preview, setPreview] = useState<{
    title: string;
    mimeType: string;
    url: string;
    text?: string;
    fileName: string;
  } | null>(null);

  // Confirm delete inline modal
  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: 'document'; record: PropertyDocument }
    | { kind: 'evidence'; record: PropertyEvidence }
    | null
  >(null);

  // Property editable form state (Identificação + Caracterização)
  const [form, setForm] = useState<Partial<Property>>({});
  const [savingProp, setSavingProp] = useState(false);

  // New document upload form
  const [showDocForm, setShowDocForm] = useState(false);
  const [docName, setDocName] = useState('');
  const [docCategory, setDocCategory] = useState<PropertyDocumentCategory>('matricula_registro');
  const [docIssueDate, setDocIssueDate] = useState('');
  const [docOrigin, setDocOrigin] = useState('');
  const [docStatus, setDocStatus] = useState<DocumentConferenceStatus>('pendente');
  const [docNature, setDocNature] = useState<StatementNature>('informacao_documental');
  const [docNotes, setDocNotes] = useState('');
  const [docJobId, setDocJobId] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  // New evidence upload form
  const [showEvForm, setShowEvForm] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evKind, setEvKind] = useState<EvidenceKind>('fotografia');
  const [evNature, setEvNature] = useState<StatementNature>('observacao_direta');
  const [evDate, setEvDate] = useState(new Date().toISOString().slice(0, 10));
  const [evOrigin, setEvOrigin] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evJobId, setEvJobId] = useState('');
  const [evFile, setEvFile] = useState<File | null>(null);

  useEffect(() => {
    setForm({
      ...property,
      fieldVerification: { ...(property.fieldVerification ?? {}) },
    });
  }, [property]);

  const linkedJobs = useMemo(
    () => jobs.filter((j) => j.propertyId === property.id),
    [jobs, property.id],
  );
  const inspectionJobs = useMemo(
    () =>
      linkedJobs.filter((j) =>
        ['vistoria_constatacao', 'vistoria_conformidade', 'vistoria_causalidade'].includes(j.modality),
      ),
    [linkedJobs],
  );
  const valuationJobs = useMemo(
    () => linkedJobs.filter((j) => j.modality === 'avaliacao_urbana' || j.modality === 'avaliacao_rural'),
    [linkedJobs],
  );
  const forensicJobs = useMemo(
    () => linkedJobs.filter((j) => j.modality === 'pericia' || j.modality === 'exame_tecnico'),
    [linkedJobs],
  );

  const client = useMemo(
    () => clients.find((c) => c.id === property.clientId),
    [clients, property.clientId],
  );

  const loadDossier = useCallback(async () => {
    setLoading(true);
    try {
      const [docs, evs, his, snaps] = await Promise.all([
        listPropertyDocuments(org.id, property.id),
        listPropertyEvidence(org.id, property.id),
        listPropertyHistory(org.id, property.id),
        listDossierSnapshots(org.id, property.id),
      ]);
      setDocuments(docs);
      setEvidence(evs);
      setHistory(his);
      setSnapshots(snaps);

      // Load findings for inspection & forensic jobs linked to this property
      const relevant = jobs.filter(
        (j) => j.propertyId === property.id && !j.modality.startsWith('avaliacao'),
      );
      if (relevant.length > 0) {
        const entries = await Promise.all(
          relevant.slice(0, 12).map(async (j) => {
            try {
              const f = await listFindings(org.id, j.id);
              return [j.id, f] as const;
            } catch {
              return [j.id, [] as InspectionFinding[]] as const;
            }
          }),
        );
        setForensicFindings(Object.fromEntries(entries));
      } else {
        setForensicFindings({});
      }
    } catch (err) {
      console.error('Erro ao carregar dossiê:', err);
      setBanner({ type: 'err', text: 'Não foi possível carregar todos os dados do dossiê.' });
    } finally {
      setLoading(false);
    }
  }, [org.id, property.id, jobs]);

  useEffect(() => {
    loadDossier();
  }, [loadDossier]);

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const closePreview = () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  const setVerification = (field: string, value: InformationVerification) => {
    setForm((prev) => ({
      ...prev,
      fieldVerification: { ...(prev.fieldVerification ?? {}), [field]: value },
    }));
  };

  const handleSaveProperty = async () => {
    if (!canWriteTech) return;
    setSavingProp(true);
    setBanner(null);
    try {
      const payload: Omit<Property, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> = {
        code: form.code?.trim() || undefined,
        title: (form.title ?? property.title).trim(),
        category: form.category ?? property.category,
        propertyType: (form.propertyType ?? property.propertyType).trim(),
        address: form.address?.trim() || undefined,
        neighborhood: form.neighborhood?.trim() || undefined,
        city: (form.city ?? property.city).trim(),
        state: (form.state ?? property.state).trim().toUpperCase(),
        zipCode: form.zipCode?.trim() || undefined,
        latitude: form.latitude !== undefined && form.latitude !== null && String(form.latitude) !== '' ? Number(form.latitude) : undefined,
        longitude: form.longitude !== undefined && form.longitude !== null && String(form.longitude) !== '' ? Number(form.longitude) : undefined,
        matricula: form.matricula?.trim() || undefined,
        cartorio: form.cartorio?.trim() || undefined,
        inscricaoImobiliaria: form.inscricaoImobiliaria?.trim() || undefined,
        ownerName: form.ownerName?.trim() || undefined,
        landArea: form.landArea !== undefined && form.landArea !== null && String(form.landArea) !== '' ? Number(form.landArea) : undefined,
        builtArea: form.builtArea !== undefined && form.builtArea !== null && String(form.builtArea) !== '' ? Number(form.builtArea) : undefined,
        privateArea: form.privateArea !== undefined && form.privateArea !== null && String(form.privateArea) !== '' ? Number(form.privateArea) : undefined,
        topography: form.topography?.trim() || undefined,
        constructiveStandard: form.constructiveStandard?.trim() || undefined,
        structuralSystem: form.structuralSystem?.trim() || undefined,
        roofType: form.roofType?.trim() || undefined,
        facadeMaterial: form.facadeMaterial?.trim() || undefined,
        windowFrames: form.windowFrames?.trim() || undefined,
        finishes: form.finishes?.trim() || undefined,
        installations: form.installations?.trim() || undefined,
        apparentAge: form.apparentAge !== undefined && form.apparentAge !== null && String(form.apparentAge) !== '' ? Number(form.apparentAge) : undefined,
        conservationState: form.conservationState?.trim() || undefined,
        bedrooms: form.bedrooms !== undefined && form.bedrooms !== null && String(form.bedrooms) !== '' ? Number(form.bedrooms) : undefined,
        bathrooms: form.bathrooms !== undefined && form.bathrooms !== null && String(form.bathrooms) !== '' ? Number(form.bathrooms) : undefined,
        parkingSpaces: form.parkingSpaces !== undefined && form.parkingSpaces !== null && String(form.parkingSpaces) !== '' ? Number(form.parkingSpaces) : undefined,
        floors: form.floors !== undefined && form.floors !== null && String(form.floors) !== '' ? Number(form.floors) : undefined,
        infrastructure: form.infrastructure?.trim() || undefined,
        surroundings: form.surroundings?.trim() || undefined,
        regionCharacteristics: form.regionCharacteristics?.trim() || undefined,
        fieldVerification: form.fieldVerification,
        notes: form.notes?.trim() || undefined,
        clientId: form.clientId || undefined,
      };
      await saveProperty(org.id, payload, property.id);
      await onPropertyUpdated();
      await loadDossier();
      setBanner({ type: 'ok', text: 'Ficha do imóvel atualizada e registrada no histórico.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar imóvel.' });
    } finally {
      setSavingProp(false);
    }
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docName.trim()) {
      setBanner({ type: 'err', text: 'Informe o nome do documento.' });
      return;
    }
    setBusyAction('Adicionando documento ao dossiê...');
    setBanner(null);
    try {
      const explicitId = `pdoc_${Math.random().toString(36).slice(2, 12)}`;
      let fileMeta: {
        storageBackend: PropertyDocument['storageBackend'];
        storagePath?: string;
        originalFileName?: string;
        mimeType?: string;
        fileSizeBytes?: number;
        sha256?: string;
      } = { storageBackend: 'metadata_only' };

      if (docFile) {
        fileMeta = await uploadOriginalFile({
          orgId: org.id,
          propertyId: property.id,
          kind: 'documents',
          itemId: explicitId,
          file: docFile,
        });
      }

      await createPropertyDocument(
        org.id,
        property.id,
        {
          name: docName.trim(),
          category: docCategory,
          issueDate: docIssueDate || undefined,
          sourceOrigin: docOrigin.trim() || undefined,
          notes: docNotes.trim() || undefined,
          conferenceStatus: docStatus,
          statementNature: docNature,
          jobId: docJobId || undefined,
          ...fileMeta,
        },
        explicitId,
      );

      setDocName('');
      setDocIssueDate('');
      setDocOrigin('');
      setDocNotes('');
      setDocFile(null);
      setDocJobId('');
      setShowDocForm(false);
      await loadDossier();
      await onPropertyUpdated();
      setBanner({
        type: fileMeta.storageBackend === 'indexeddb_local' ? 'warn' : 'ok',
        text:
          fileMeta.storageBackend === 'indexeddb_local'
            ? 'Metadados salvos no Firestore e arquivo original preservado no cofre local (aguarda publicação das regras do Firebase Storage para acesso multi-dispositivo).'
            : docFile
              ? 'Documento e arquivo original preservados no dossiê.'
              : 'Registro documental salvo (sem arquivo binário anexado).',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Falha ao incluir documento.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) {
      setBanner({ type: 'err', text: 'Informe o título da evidência.' });
      return;
    }
    setBusyAction('Registrando evidência...');
    setBanner(null);
    try {
      const explicitId = `ev_${Math.random().toString(36).slice(2, 12)}`;
      let fileMeta: {
        storageBackend: PropertyEvidence['storageBackend'];
        storagePath?: string;
        originalFileName?: string;
        mimeType?: string;
        fileSizeBytes?: number;
        sha256?: string;
      } = { storageBackend: 'metadata_only' };

      if (evFile) {
        fileMeta = await uploadOriginalFile({
          orgId: org.id,
          propertyId: property.id,
          kind: 'evidence',
          itemId: explicitId,
          file: evFile,
        });
      }

      await createPropertyEvidence(
        org.id,
        property.id,
        {
          title: evTitle.trim(),
          kind: evKind,
          statementNature: evNature,
          recordedDate: evDate || undefined,
          origin: evOrigin.trim() || undefined,
          description: evDesc.trim() || undefined,
          jobId: evJobId || undefined,
          ...fileMeta,
        },
        explicitId,
      );

      setEvTitle('');
      setEvOrigin('');
      setEvDesc('');
      setEvFile(null);
      setEvJobId('');
      setShowEvForm(false);
      await loadDossier();
      await onPropertyUpdated();
      setBanner({
        type: fileMeta.storageBackend === 'indexeddb_local' ? 'warn' : 'ok',
        text:
          fileMeta.storageBackend === 'indexeddb_local'
            ? 'Evidência registrada com hash SHA-256 e arquivo preservado no cofre local (aguarda Firebase Storage para acesso em outros dispositivos).'
            : 'Evidência preservada no dossiê do imóvel.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Falha ao registrar evidência.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadFile = async (
    item: {
      name: string;
      originalFileName?: string;
      storageBackend: PropertyDocument['storageBackend'];
      storagePath?: string;
    },
  ) => {
    setBanner(null);
    try {
      const blob = await loadOriginalFileBlob({
        storageBackend: item.storageBackend,
        storagePath: item.storagePath,
      });
      triggerBrowserDownload(blob, item.originalFileName || item.name);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Arquivo indisponível.' });
    }
  };

  const handlePreviewFile = async (item: {
    name: string;
    originalFileName?: string;
    mimeType?: string;
    storageBackend: PropertyDocument['storageBackend'];
    storagePath?: string;
  }) => {
    setBanner(null);
    try {
      const blob = await loadOriginalFileBlob({
        storageBackend: item.storageBackend,
        storagePath: item.storagePath,
      });
      const mime = item.mimeType || blob.type || 'application/octet-stream';
      const url = URL.createObjectURL(blob);
      if (mime.startsWith('text/')) {
        const text = (await blob.text()).slice(0, 12000);
        setPreview({ title: item.name, mimeType: mime, url, text, fileName: item.originalFileName || item.name });
      } else {
        setPreview({ title: item.name, mimeType: mime, url, fileName: item.originalFileName || item.name });
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Não foi possível visualizar este arquivo.' });
    }
  };

  const handleUpdateConference = async (docRec: PropertyDocument, nextStatus: DocumentConferenceStatus) => {
    if (!canWriteTech) return;
    if ((nextStatus === 'emitido' || nextStatus === 'retificado') && !canIssue) {
      setBanner({ type: 'err', text: 'Apenas revisores e administradores podem marcar como emitido/retificado.' });
      return;
    }
    try {
      await updatePropertyDocumentMeta(org.id, property.id, docRec.id, { conferenceStatus: nextStatus });
      await loadDossier();
      await onPropertyUpdated();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao atualizar situação.' });
    }
  };

  const executeConfirmDelete = async () => {
    if (!confirmDelete) return;
    setBusyAction('Removendo registro...');
    try {
      if (confirmDelete.kind === 'document') {
        await deletePropertyDocument(org.id, property.id, confirmDelete.record);
      } else {
        await deletePropertyEvidence(org.id, property.id, confirmDelete.record);
      }
      setConfirmDelete(null);
      await loadDossier();
      await onPropertyUpdated();
      setBanner({ type: 'ok', text: 'Registro removido.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Falha ao remover registro.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStandalonePdf = async (docType: StandaloneDocType) => {
    setBusyAction('Gerando documento PDF consolidado...');
    setBanner(null);
    try {
      const pdf = await generateConsolidatedDossierPdf({
        organization: org,
        property,
        docType,
        documents,
        evidence,
        jobs: linkedJobs,
      });
      pdf.save(`${docType}_${property.code || property.id}_${new Date().toISOString().slice(0, 10)}.pdf`);
      await createDossierSnapshot(org.id, property.id, {
        versionNumber: snapshots.length + 1,
        title: `PDF independente (${docType.replace(/_/g, ' ')})`,
        exportType: docType === 'dossie_completo' ? 'pdf_consolidado' : 'documento_independente',
        selectedDocumentIds: documents.map((d) => d.id),
        selectedEvidenceIds: evidence.map((e) => e.id),
        selectedJobIds: linkedJobs.map((j) => j.id),
        itemCount: documents.length + evidence.length + linkedJobs.length,
      });
      await loadDossier();
      setBanner({ type: 'ok', text: 'Documento PDF gerado e snapshot registrado no histórico.' });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao gerar PDF.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickZip = async () => {
    setBusyAction('Empacotando dossiê completo em ZIP...');
    setBanner(null);
    try {
      const res = await buildDossierZip({
        property,
        documents,
        evidence,
        includeIdentificationSummary: true,
        onProgress: (label) => setBusyAction(label),
      });
      triggerBrowserDownload(res.blob, res.fileName);
      await createDossierSnapshot(org.id, property.id, {
        versionNumber: snapshots.length + 1,
        title: `Pacote ZIP do dossiê (${res.packedCount} arquivo(s))`,
        exportType: 'zip',
        selectedDocumentIds: documents.map((d) => d.id),
        selectedEvidenceIds: evidence.map((e) => e.id),
        selectedJobIds: linkedJobs.map((j) => j.id),
        itemCount: res.packedCount,
      });
      await loadDossier();
      if (res.skippedItems.length > 0) {
        setBanner({
          type: 'warn',
          text: `ZIP gerado com ${res.packedCount} arquivo(s). ${res.skippedItems.length} item(ns) não possuíam binário acessível (listados em INDICE_DOSSIE.txt).`,
        });
      } else {
        setBanner({ type: 'ok', text: `Pacote ZIP gerado com ${res.packedCount} arquivo(s) originais.` });
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao gerar pacote ZIP.' });
    } finally {
      setBusyAction(null);
    }
  };

  const pendingDocsCount = documents.filter(
    (d) => d.conferenceStatus === 'pendente' || d.conferenceStatus === 'inconsistente',
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="border-b border-slate-200 pb-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para imóveis
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenDocumentCenter(property.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Central de documentos
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={handleQuickZip}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileArchive className="h-3.5 w-3.5" />
              Exportar ZIP
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => handleStandalonePdf('dossie_completo')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              Gerar PDF consolidado
            </button>
          </div>
        </div>

        <div>
          <p className="font-mono text-xs text-slate-500 tabular-nums">
            {property.code || property.id} · {property.category === 'urbano' ? 'Urbano' : 'Rural'} · {property.propertyType}
            {property.isDemo ? ' · [DEMO]' : ''}
          </p>
          <h1 className="font-display text-2xl font-semibold text-slate-900 mt-1">
            {property.title}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {property.address ? `${property.address} · ` : ''}
            {property.city}/{property.state}
            {client ? ` · Contratante: ${client.name}` : ''}
          </p>
        </div>

        {/* Flat summary line */}
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-600 tabular-nums pt-1">
          <span>
            <strong className="font-semibold text-slate-900">{documents.length}</strong> documento(s)
            {pendingDocsCount > 0 ? ` (${pendingDocsCount} pendente${pendingDocsCount > 1 ? 's' : ''})` : ''}
          </span>
          <span>
            <strong className="font-semibold text-slate-900">{evidence.length}</strong> evidência(s)
          </span>
          <span>
            <strong className="font-semibold text-slate-900">{linkedJobs.length}</strong> trabalho(s) técnico(s)
          </span>
          <span>
            <strong className="font-semibold text-slate-900">{snapshots.length}</strong> snapshot(s) emitido(s)
          </span>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 overflow-x-auto pt-2 -mb-5">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`px-3 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feedback Banner */}
      {busyAction && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800">
          {busyAction}
        </div>
      )}
      {banner && (
        <div
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : banner.type === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Standalone Document Generators Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-500 mr-1">Gerar documento independente:</span>
        {(
          [
            ['ficha_cadastral', 'Ficha cadastral'],
            ['relatorio_fotografico', 'Relatório fotográfico'],
            ['resumo_executivo', 'Resumo executivo'],
            ['anexos_tecnicos', 'Caderno de anexos'],
          ] as Array<[StandaloneDocType, string]>
        ).map(([typeKey, label]) => (
          <button
            key={typeKey}
            type="button"
            disabled={Boolean(busyAction)}
            onClick={() => handleStandalonePdf(typeKey)}
            className="rounded border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Carregando dossiê técnico do imóvel...
        </div>
      ) : tab === 'identificacao' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Identificação e qualificação registral
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Diferencie explicitamente informações confirmadas documentalmente, declaradas ou não verificadas.
              </p>
            </div>
            {canWriteTech && (
              <button
                type="button"
                disabled={savingProp}
                onClick={handleSaveProperty}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingProp ? 'Salvando...' : 'Salvar alterações'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Código interno</label>
              <input
                disabled={!canWriteTech}
                value={form.code ?? ''}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Identificação / Título</label>
              <input
                disabled={!canWriteTech}
                value={form.title ?? ''}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Categoria</label>
              <select
                disabled={!canWriteTech}
                value={form.category ?? 'urbano'}
                onChange={(e) => setForm({ ...form, category: e.target.value as 'urbano' | 'rural' })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-50"
              >
                <option value="urbano">Urbano</option>
                <option value="rural">Rural</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Tipologia</label>
              <input
                disabled={!canWriteTech}
                value={form.propertyType ?? ''}
                onChange={(e) => setForm({ ...form, propertyType: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Cliente / Contratante</label>
              <select
                disabled={!canWriteTech}
                value={form.clientId ?? ''}
                onChange={(e) => setForm({ ...form, clientId: e.target.value || undefined })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-50"
              >
                <option value="">Sem vínculo direto</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Endereço / Localização</label>
              <input
                disabled={!canWriteTech}
                value={form.address ?? ''}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Bairro / Distrito</label>
              <input
                disabled={!canWriteTech}
                value={form.neighborhood ?? ''}
                onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Município</label>
              <input
                disabled={!canWriteTech}
                value={form.city ?? ''}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">UF</label>
              <input
                disabled={!canWriteTech}
                value={form.state ?? ''}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                maxLength={2}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">CEP</label>
              <input
                disabled={!canWriteTech}
                value={form.zipCode ?? ''}
                onChange={(e) => setForm({ ...form, zipCode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Matrícula</label>
              <input
                disabled={!canWriteTech}
                value={form.matricula ?? ''}
                onChange={(e) => setForm({ ...form, matricula: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Cartório / Ofício</label>
              <input
                disabled={!canWriteTech}
                value={form.cartorio ?? ''}
                onChange={(e) => setForm({ ...form, cartorio: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Inscrição imobiliária / SQL / CCIR</label>
              <input
                disabled={!canWriteTech}
                value={form.inscricaoImobiliaria ?? ''}
                onChange={(e) => setForm({ ...form, inscricaoImobiliaria: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Titularidade informada</label>
              <input
                disabled={!canWriteTech}
                value={form.ownerName ?? ''}
                onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Latitude / Longitude</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  disabled={!canWriteTech}
                  type="number"
                  step="any"
                  placeholder="Lat"
                  value={form.latitude ?? ''}
                  onChange={(e) => setForm({ ...form, latitude: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono tabular-nums disabled:bg-slate-50"
                />
                <input
                  disabled={!canWriteTech}
                  type="number"
                  step="any"
                  placeholder="Lng"
                  value={form.longitude ?? ''}
                  onChange={(e) => setForm({ ...form, longitude: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono tabular-nums disabled:bg-slate-50"
                />
              </div>
            </div>
          </div>

          {/* Qualification matrix */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Grau de verificação das informações cadastrais
            </h3>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {IDENTIFICATION_FIELDS.map(({ key, label }) => {
                const current = form.fieldVerification?.[key] ?? 'nao_verificado';
                return (
                  <div key={key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                    <span className="text-slate-700">{label}</span>
                    <select
                      disabled={!canWriteTech}
                      value={current}
                      onChange={(e) => setVerification(key, e.target.value as InformationVerification)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 disabled:bg-slate-50"
                    >
                      {(Object.keys(VERIFICATION_LABELS) as InformationVerification[]).map((v) => (
                        <option key={v} value={v}>
                          {VERIFICATION_LABELS[v]}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Observações gerais</label>
            <textarea
              disabled={!canWriteTech}
              rows={3}
              value={form.notes ?? ''}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
        </div>
      ) : tab === 'documentacao' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Documentação imobiliária
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Arquivos originais são preservados integralmente (com hash SHA-256). Nenhum binário é gravado dentro do Firestore.
              </p>
            </div>
            {canWriteTech && (
              <button
                type="button"
                onClick={() => setShowDocForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                {showDocForm ? 'Fechar formulário' : 'Incluir documento'}
              </button>
            )}
          </div>

          {showDocForm && canWriteTech && (
            <form
              onSubmit={handleAddDocument}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Nome do documento *</label>
                  <input
                    required
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    placeholder="Ex.: Matrícula atualizada nº 123.456"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Categoria</label>
                  <select
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value as PropertyDocumentCategory)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {(Object.keys(DOCUMENT_CATEGORY_LABELS) as PropertyDocumentCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {DOCUMENT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Data de emissão</label>
                  <input
                    type="date"
                    value={docIssueDate}
                    onChange={(e) => setDocIssueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Origem / Responsável</label>
                  <input
                    value={docOrigin}
                    onChange={(e) => setDocOrigin(e.target.value)}
                    placeholder="Ex.: 4º RI, Prefeitura, Contratante"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Situação de conferência</label>
                  <select
                    value={docStatus}
                    onChange={(e) => setDocStatus(e.target.value as DocumentConferenceStatus)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="pendente">Pendente de conferência</option>
                    <option value="conferido">Conferido</option>
                    <option value="inconsistente">Inconsistência identificada</option>
                    <option value="rascunho">Rascunho</option>
                    {canIssue && <option value="emitido">Emitido</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Natureza da informação</label>
                  <select
                    value={docNature}
                    onChange={(e) => setDocNature(e.target.value as StatementNature)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {(Object.keys(STATEMENT_NATURE_LABELS) as StatementNature[]).map((n) => (
                      <option key={n} value={n}>
                        {STATEMENT_NATURE_LABELS[n]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Vincular a trabalho</label>
                  <select
                    value={docJobId}
                    onChange={(e) => setDocJobId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Documento permanente do imóvel</option>
                    {linkedJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.code || j.id.slice(0, 6)} — {j.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Arquivo original (máx. 50 MB)</label>
                  <input
                    type="file"
                    onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                    className="w-full text-xs text-slate-600 file:mr-3 file:rounded file:border file:border-slate-300 file:bg-slate-50 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-700"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDocForm(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Salvar documento
                </button>
              </div>
            </form>
          )}

          {documents.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Nenhum documento cadastrado neste dossiê ainda. Inclua matrículas, certidões, plantas ou laudos.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200 overflow-hidden">
              {documents.map((d) => {
                const immutable = d.conferenceStatus === 'emitido' || d.conferenceStatus === 'retificado';
                return (
                  <div key={d.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-slate-900">{d.name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {DOCUMENT_CATEGORY_LABELS[d.category]}
                        {d.issueDate ? ` · Emissão ${d.issueDate}` : ''}
                        {d.sourceOrigin ? ` · ${d.sourceOrigin}` : ''}
                        {d.fileSizeBytes ? ` · ${formatFileSize(d.fileSizeBytes)}` : ''}
                        {` · ${STORAGE_BACKEND_LABELS[d.storageBackend]}`}
                      </p>
                      {d.sha256 && (
                        <p className="font-mono text-[10px] text-slate-400 truncate max-w-xl">
                          SHA-256: {d.sha256}
                        </p>
                      )}
                      {d.notes && <p className="text-xs text-slate-600">{d.notes}</p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canWriteTech && !immutable ? (
                        <select
                          aria-label="Situação do documento"
                          value={d.conferenceStatus}
                          onChange={(e) => handleUpdateConference(d, e.target.value as DocumentConferenceStatus)}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700"
                        >
                          <option value="pendente">Pendente</option>
                          <option value="conferido">Conferido</option>
                          <option value="inconsistente">Inconsistente</option>
                          <option value="rascunho">Rascunho</option>
                          {canIssue && <option value="emitido">Emitido</option>}
                        </select>
                      ) : (
                        <span className="text-xs font-medium text-slate-700">
                          {DOCUMENT_CONFERENCE_LABELS[d.conferenceStatus]}
                        </span>
                      )}

                      {d.storageBackend !== 'metadata_only' && d.storagePath && (
                        <>
                          <button
                            type="button"
                            onClick={() => handlePreviewFile(d)}
                            title="Visualizar"
                            className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadFile(d)}
                            title="Baixar original"
                            className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}

                      {isAdmin && !immutable && (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ kind: 'document', record: d })}
                          title="Excluir documento"
                          className="rounded border border-slate-200 p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'caracterizacao' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Caracterização técnica da edificação e terreno
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dados técnicos reutilizados em avaliações, vistorias, perícias e documentos independentes.
              </p>
            </div>
            {canWriteTech && (
              <button
                type="button"
                disabled={savingProp}
                onClick={handleSaveProperty}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {savingProp ? 'Salvando...' : 'Salvar caracterização'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Área do terreno (m²)</label>
              <input
                disabled={!canWriteTech}
                type="number"
                step="any"
                value={form.landArea ?? ''}
                onChange={(e) => setForm({ ...form, landArea: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Área construída (m²)</label>
              <input
                disabled={!canWriteTech}
                type="number"
                step="any"
                value={form.builtArea ?? ''}
                onChange={(e) => setForm({ ...form, builtArea: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Área privativa (m²)</label>
              <input
                disabled={!canWriteTech}
                type="number"
                step="any"
                value={form.privateArea ?? ''}
                onChange={(e) => setForm({ ...form, privateArea: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Idade aparente (anos)</label>
              <input
                disabled={!canWriteTech}
                type="number"
                value={form.apparentAge ?? ''}
                onChange={(e) => setForm({ ...form, apparentAge: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Topografia</label>
              <input
                disabled={!canWriteTech}
                value={form.topography ?? ''}
                onChange={(e) => setForm({ ...form, topography: e.target.value })}
                placeholder="Ex.: Plano, aclive leve"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Padrão construtivo</label>
              <input
                disabled={!canWriteTech}
                value={form.constructiveStandard ?? ''}
                onChange={(e) => setForm({ ...form, constructiveStandard: e.target.value })}
                placeholder="Ex.: Alto, Médio, Normal"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Estado de conservação</label>
              <input
                disabled={!canWriteTech}
                value={form.conservationState ?? ''}
                onChange={(e) => setForm({ ...form, conservationState: e.target.value })}
                placeholder="Ex.: Bom (C), Regular (E)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Pavimentos</label>
              <input
                disabled={!canWriteTech}
                type="number"
                value={form.floors ?? ''}
                onChange={(e) => setForm({ ...form, floors: e.target.value === '' ? undefined : Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Sistema estrutural</label>
              <input
                disabled={!canWriteTech}
                value={form.structuralSystem ?? ''}
                onChange={(e) => setForm({ ...form, structuralSystem: e.target.value })}
                placeholder="Ex.: Concreto armado"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Cobertura</label>
              <input
                disabled={!canWriteTech}
                value={form.roofType ?? ''}
                onChange={(e) => setForm({ ...form, roofType: e.target.value })}
                placeholder="Ex.: Laje impermeabilizada, metálica"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Fachadas</label>
              <input
                disabled={!canWriteTech}
                value={form.facadeMaterial ?? ''}
                onChange={(e) => setForm({ ...form, facadeMaterial: e.target.value })}
                placeholder="Ex.: Pastilha cerâmica, textura"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Esquadrias</label>
              <input
                disabled={!canWriteTech}
                value={form.windowFrames ?? ''}
                onChange={(e) => setForm({ ...form, windowFrames: e.target.value })}
                placeholder="Ex.: Alumínio anodizado, PVC"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Acabamentos internos</label>
              <input
                disabled={!canWriteTech}
                value={form.finishes ?? ''}
                onChange={(e) => setForm({ ...form, finishes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Instalações (elétrica, hidráulica, gás, SPDA)</label>
              <input
                disabled={!canWriteTech}
                value={form.installations ?? ''}
                onChange={(e) => setForm({ ...form, installations: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Infraestrutura disponível</label>
              <textarea
                disabled={!canWriteTech}
                rows={2}
                value={form.infrastructure ?? ''}
                onChange={(e) => setForm({ ...form, infrastructure: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Características da região / entorno</label>
              <textarea
                disabled={!canWriteTech}
                rows={2}
                value={form.regionCharacteristics ?? form.surroundings ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    regionCharacteristics: e.target.value,
                    surroundings: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>
      ) : tab === 'evidencias' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Evidências e acervo técnico
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Separação clara entre observação direta, medição, informação documental, declaração de terceiros e hipótese.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowEvForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              {showEvForm ? 'Fechar formulário' : 'Registrar evidência'}
            </button>
          </div>

          {showEvForm && (
            <form onSubmit={handleAddEvidence} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Título da evidência *</label>
                  <input
                    required
                    value={evTitle}
                    onChange={(e) => setEvTitle(e.target.value)}
                    placeholder="Ex.: Fissura diagonal junto à janela da sala"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Tipo</label>
                  <select
                    value={evKind}
                    onChange={(e) => setEvKind(e.target.value as EvidenceKind)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {(Object.keys(EVIDENCE_KIND_LABELS) as EvidenceKind[]).map((k) => (
                      <option key={k} value={k}>
                        {EVIDENCE_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Natureza técnica</label>
                  <select
                    value={evNature}
                    onChange={(e) => setEvNature(e.target.value as StatementNature)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {(Object.keys(STATEMENT_NATURE_LABELS) as StatementNature[]).map((n) => (
                      <option key={n} value={n}>
                        {STATEMENT_NATURE_LABELS[n]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Data do registro</label>
                  <input
                    type="date"
                    value={evDate}
                    onChange={(e) => setEvDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Origem / Local exato</label>
                  <input
                    value={evOrigin}
                    onChange={(e) => setEvOrigin(e.target.value)}
                    placeholder="Ex.: Fachada leste, 8º pavimento"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Trabalho vinculado</label>
                  <select
                    value={evJobId}
                    onChange={(e) => setEvJobId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Acervo geral do imóvel</option>
                    {linkedJobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.code || j.id.slice(0, 6)} — {j.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Arquivo original (foto, vídeo, PDF, planilha — máx. 50 MB)</label>
                  <input
                    type="file"
                    onChange={(e) => setEvFile(e.target.files?.[0] ?? null)}
                    className="w-full text-xs text-slate-600 file:mr-3 file:rounded file:border file:border-slate-300 file:bg-slate-50 file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-700"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Descrição técnica</label>
                <textarea
                  rows={2}
                  value={evDesc}
                  onChange={(e) => setEvDesc(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEvForm(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  Registrar evidência
                </button>
              </div>
            </form>
          )}

          {evidence.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Nenhuma evidência registrada para este imóvel ainda.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
              {evidence.map((ev) => (
                <div key={ev.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-slate-900">{ev.title}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {EVIDENCE_KIND_LABELS[ev.kind]} · {STATEMENT_NATURE_LABELS[ev.statementNature]}
                      {ev.recordedDate ? ` · ${ev.recordedDate}` : ''}
                      {ev.origin ? ` · ${ev.origin}` : ''}
                      {ev.fileSizeBytes ? ` · ${formatFileSize(ev.fileSizeBytes)}` : ''}
                      {` · ${STORAGE_BACKEND_LABELS[ev.storageBackend]}`}
                    </p>
                    {ev.description && <p className="text-xs text-slate-600">{ev.description}</p>}
                    {ev.sha256 && (
                      <p className="font-mono text-[10px] text-slate-400 truncate max-w-xl">
                        SHA-256: {ev.sha256}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {ev.storageBackend !== 'metadata_only' && ev.storagePath && (
                      <>
                        <button
                          type="button"
                          onClick={() => handlePreviewFile({ ...ev, name: ev.title })}
                          className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          title="Visualizar"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadFile({ ...ev, name: ev.title })}
                          className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                          title="Baixar original"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete({ kind: 'evidence', record: ev })}
                        className="rounded border border-slate-200 p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                        title="Excluir evidência"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'vistorias' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Vistorias e ocorrências
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Histórico de inspeções técnicas vinculadas a este imóvel.
              </p>
            </div>
            {canWriteTech && (
              <button
                type="button"
                onClick={() => onCreateJobForProperty(property.id, 'vistoria_constatacao')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova vistoria
              </button>
            )}
          </div>

          {inspectionJobs.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Nenhuma vistoria vinculada a este imóvel.
            </div>
          ) : (
            <div className="space-y-3">
              {inspectionJobs.map((j) => {
                const fList = forensicFindings[j.id] ?? [];
                return (
                  <div key={j.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          {j.code || j.id.slice(0, 8)} · {MODALITY_LABELS[j.modality]} · {STATUS_LABELS[j.status]}
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{j.title}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenJob(j)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Abrir trabalho
                      </button>
                    </div>
                    {fList.length > 0 && (
                      <div className="border-t border-slate-100 pt-3 divide-y divide-slate-100">
                        {fList.map((f) => (
                          <div key={f.id} className="py-2 text-xs">
                            <p className="font-medium text-slate-800">
                              {f.room} — {f.element} · {f.statementType === 'constatacao' ? 'Constatação' : 'Hipótese'}
                            </p>
                            <p className="text-slate-600 mt-0.5">{f.description}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'avaliacoes' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Avaliações do imóvel
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Histórico de avaliações urbanas e rurais vinculadas ao acervo do imóvel.
              </p>
            </div>
            {canWriteTech && (
              <button
                type="button"
                onClick={() =>
                  onCreateJobForProperty(
                    property.id,
                    property.category === 'rural' ? 'avaliacao_rural' : 'avaliacao_urbana',
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova avaliação
              </button>
            )}
          </div>

          {valuationJobs.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Nenhuma avaliação vinculada a este imóvel.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
              {valuationJobs.map((j) => (
                <div key={j.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {j.code || j.id.slice(0, 8)} · {MODALITY_LABELS[j.modality]} · {STATUS_LABELS[j.status]}
                      {j.referenceDate ? ` · Data-base ${j.referenceDate}` : ''}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">{j.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                      {j.valuationMethod ? `Método: ${METHOD_LABELS[j.valuationMethod]}` : 'Método a definir'}
                      {j.estimatedValue ? ` · Valor estimado: ${formatBRL(j.estimatedValue)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenJob(j)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Abrir avaliação
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'pericias' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Perícias e diagnósticos
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Constatações técnicas separadas de hipóteses causais em apuração.
              </p>
            </div>
            {canWriteTech && (
              <button
                type="button"
                onClick={() => onCreateJobForProperty(property.id, 'pericia')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova perícia
              </button>
            )}
          </div>

          {forensicJobs.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Nenhuma perícia ou exame técnico vinculado a este imóvel.
            </div>
          ) : (
            <div className="space-y-3">
              {forensicJobs.map((j) => {
                const fList = forensicFindings[j.id] ?? [];
                return (
                  <div key={j.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-slate-500 tabular-nums">
                          {j.code || j.id.slice(0, 8)} · {MODALITY_LABELS[j.modality]} · {STATUS_LABELS[j.status]}
                        </p>
                        <h3 className="text-sm font-semibold text-slate-900 mt-0.5">{j.title}</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenJob(j)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Abrir perícia
                      </button>
                    </div>
                    {fList.length > 0 && (
                      <div className="border-t border-slate-100 pt-3 divide-y divide-slate-100">
                        {fList.map((f) => (
                          <div key={f.id} className="py-2 text-xs space-y-0.5">
                            <p className="font-medium text-slate-900">
                              {f.room} — {f.element} ·{' '}
                              {f.statementType === 'constatacao'
                                ? 'Constatação observada'
                                : 'Hipótese técnica em avaliação'}
                            </p>
                            <p className="text-slate-600">{f.description}</p>
                            {f.technicalNote && (
                              <p className="text-slate-500">Nota técnica / hipótese: {f.technicalNote}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Linha do tempo do imóvel
            </h2>
            {history.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Nenhum evento registrado no histórico deste imóvel ainda.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {history.map((h) => (
                  <div key={h.id} className="p-4 space-y-1">
                    <p className="text-xs text-slate-500 tabular-nums">
                      {HISTORY_EVENT_LABELS[h.eventType]} · {formatTimestamp(h.createdAt)}
                      {h.actorName ? ` · ${h.actorName}` : ''}
                    </p>
                    <p className="text-sm font-medium text-slate-900">{h.title}</p>
                    <p className="text-xs text-slate-600">{h.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Snapshots do dossiê
            </h2>
            {snapshots.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
                Nenhum pacote ZIP ou PDF consolidado registrado ainda.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                {snapshots.map((s) => (
                  <div key={s.id} className="p-4 space-y-1 text-xs">
                    <p className="font-mono text-slate-500 tabular-nums">
                      v{s.versionNumber} · {s.exportType === 'zip' ? 'ZIP' : s.exportType === 'pdf_consolidado' ? 'PDF consolidado' : 'Doc. independente'} · {formatTimestamp(s.createdAt)}
                    </p>
                    <p className="font-medium text-slate-900">{s.title}</p>
                    <p className="text-slate-500 tabular-nums">
                      {formatNumber(s.itemCount, 0)} item(ns){s.createdByName ? ` · ${s.createdByName}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {preview && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{preview.title}</p>
                <p className="text-xs text-slate-500 truncate">{preview.fileName}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={preview.url}
                  download={preview.fileName}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Baixar
                </a>
                <button type="button" onClick={closePreview} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-50 flex items-center justify-center">
              {preview.mimeType.startsWith('image/') ? (
                <img src={preview.url} alt={preview.title} className="max-h-[70vh] object-contain rounded" />
              ) : preview.mimeType === 'application/pdf' ? (
                <iframe src={preview.url} title={preview.title} className="w-full h-[70vh] rounded border border-slate-200 bg-white" />
              ) : preview.text !== undefined ? (
                <pre className="w-full text-xs bg-white border border-slate-200 rounded p-4 whitespace-pre-wrap font-mono text-slate-800">
                  {preview.text}
                </pre>
              ) : (
                <div className="text-center space-y-2 text-sm text-slate-600 p-8">
                  <p>Pré-visualização não suportada pelo navegador para este formato ({preview.mimeType}).</p>
                  <p className="text-xs text-slate-500">Use o botão &quot;Baixar&quot; para abrir o arquivo original.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Confirmar exclusão
            </h3>
            <p className="text-sm text-slate-600">
              Deseja remover{' '}
              <strong>
                {confirmDelete.kind === 'document'
                  ? confirmDelete.record.name
                  : confirmDelete.record.title}
              </strong>{' '}
              do dossiê deste imóvel? O arquivo original associado também será removido do armazenamento.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={executeConfirmDelete}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-red-700 cursor-pointer"
              >
                Excluir registro
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
