export type MemberRole =
  | 'admin'
  | 'profissional'
  | 'avaliador'
  | 'perito'
  | 'revisor'
  | 'colaborador';

export type JobModality =
  | 'avaliacao_urbana'
  | 'avaliacao_rural'
  | 'vistoria_constatacao'
  | 'vistoria_conformidade'
  | 'vistoria_causalidade'
  | 'exame_tecnico'
  | 'pericia';

export type JobStatus =
  | 'planejamento'
  | 'campo'
  | 'analise'
  | 'revisao'
  | 'aprovado'
  | 'emitido'
  | 'retificado';

export type ReportStatus =
  | 'rascunho'
  | 'em_revisao'
  | 'aprovado'
  | 'emitido'
  | 'retificado';

export type ValuationMethod =
  | 'comparativo_direto'
  | 'evolutivo'
  | 'involutivo'
  | 'capitalizacao_renda';

export type SeverityLevel = 'baixa' | 'media' | 'alta' | 'critica';
export type StatementType = 'constatacao' | 'hipotese';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  defaultOrgId?: string;
  orgIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  name: string;
  cnpj?: string;
  city?: string;
  state?: string;
  ownerUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrgMember {
  uid: string;
  displayName: string;
  email: string;
  role: MemberRole;
  status: 'ativo' | 'suspenso';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Professional {
  id: string;
  name: string;
  formation: string;
  councilType: 'CREA' | 'CAU' | 'OUTRO';
  registrationNumber: string;
  email?: string;
  phone?: string;
  defaultArtRrt?: string;
  specialties?: string[];
  linkedUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Client {
  id: string;
  type: 'PF' | 'PJ';
  name: string;
  document?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  state?: string;
  notes?: string;
  isDemo?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type InformationVerification =
  | 'confirmado_documentalmente'
  | 'declarado'
  | 'nao_verificado';

export type StatementNature =
  | 'informacao_documental'
  | 'declarado_terceiro'
  | 'observacao_direta'
  | 'medicao'
  | 'hipotese'
  | 'analise'
  | 'conclusao_tecnica';

export type PropertyDocumentCategory =
  | 'matricula_registro'
  | 'certidao'
  | 'escritura'
  | 'planta'
  | 'projeto_arquitetonico'
  | 'projeto_complementar'
  | 'alvara_licenca'
  | 'habite_se'
  | 'documento_municipal'
  | 'documento_ambiental'
  | 'vistoria'
  | 'avaliacao'
  | 'pericia'
  | 'laudo_parecer'
  | 'memoria_calculo'
  | 'outro';

export type DocumentConferenceStatus =
  | 'conferido'
  | 'pendente'
  | 'inconsistente'
  | 'rascunho'
  | 'emitido'
  | 'retificado';

export type StorageBackend = 'firebase_storage' | 'indexeddb_local' | 'metadata_only';

export type EvidenceKind =
  | 'fotografia'
  | 'video'
  | 'medicao'
  | 'documento_campo'
  | 'registro_vistoria'
  | 'outro';

export type PropertyHistoryEventType =
  | 'criacao_imovel'
  | 'alteracao_cadastral'
  | 'inclusao_documento'
  | 'inclusao_evidencia'
  | 'vistoria'
  | 'avaliacao'
  | 'pericia'
  | 'emissao_documento'
  | 'retificacao'
  | 'snapshot_dossie'
  | 'atualizacao_tecnica';

export interface Property {
  id: string;
  code?: string;
  title: string;
  category: 'urbano' | 'rural';
  propertyType: string;
  address?: string;
  neighborhood?: string;
  city: string;
  state: string;
  zipCode?: string;
  latitude?: number;
  longitude?: number;
  matricula?: string;
  cartorio?: string;
  inscricaoImobiliaria?: string;
  ownerName?: string;
  landArea?: number;
  builtArea?: number;
  privateArea?: number;
  topography?: string;
  constructiveStandard?: string;
  structuralSystem?: string;
  roofType?: string;
  facadeMaterial?: string;
  windowFrames?: string;
  finishes?: string;
  installations?: string;
  apparentAge?: number;
  conservationState?: string;
  bedrooms?: number;
  bathrooms?: number;
  parkingSpaces?: number;
  floors?: number;
  infrastructure?: string;
  surroundings?: string;
  regionCharacteristics?: string;
  fieldVerification?: Record<string, InformationVerification>;
  notes?: string;
  coverPhotoUrl?: string;
  clientId?: string;
  isDemo?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PropertyDocument {
  id: string;
  propertyId: string;
  name: string;
  category: PropertyDocumentCategory;
  issueDate?: string;
  includedDate?: string;
  sourceOrigin?: string;
  notes?: string;
  conferenceStatus: DocumentConferenceStatus;
  originalFileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  sha256?: string;
  storageBackend: StorageBackend;
  storagePath?: string;
  jobId?: string;
  reportId?: string;
  versionNumber?: number;
  previousDocId?: string;
  statementNature?: StatementNature;
  isDemo?: boolean;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PropertyEvidence {
  id: string;
  propertyId: string;
  title: string;
  kind: EvidenceKind;
  description?: string;
  origin?: string;
  recordedDate?: string;
  statementNature: StatementNature;
  originalFileName?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  sha256?: string;
  storageBackend: StorageBackend;
  storagePath?: string;
  jobId?: string;
  findingId?: string;
  isDemo?: boolean;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
}

export interface PropertyHistoryEvent {
  id: string;
  propertyId: string;
  eventType: PropertyHistoryEventType;
  title: string;
  summary: string;
  entityType?: string;
  entityId?: string;
  jobId?: string;
  actorUid: string;
  actorName?: string;
  createdAt?: unknown;
}

export interface DossierSnapshot {
  id: string;
  propertyId: string;
  versionNumber: number;
  title: string;
  reason?: string;
  exportType: 'zip' | 'pdf_consolidado' | 'documento_independente';
  selectedDocumentIds: string[];
  selectedEvidenceIds: string[];
  selectedJobIds: string[];
  itemCount: number;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
}

export interface TechnicalJob {
  id: string;
  code?: string;
  title: string;
  modality: JobModality;
  status: JobStatus;
  clientId?: string;
  propertyId?: string;
  responsibleProfId?: string;
  reviewerName?: string;
  purpose?: string;
  objective?: string;
  referenceDate?: string;
  dueDate?: string;
  artRrtNumber?: string;
  templateId?: string;
  templateVersion?: string;
  normativeEdition?: string;
  valuationMethod?: ValuationMethod;
  notes?: string;
  estimatedValue?: number;
  isDemo?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MarketSample {
  id: string;
  code: string;
  source: string;
  collectionDate?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  transactionType?: 'oferta' | 'transacao';
  totalPrice: number;
  area: number;
  unitPrice?: number;
  standard?: string;
  conservation?: string;
  locationIndex?: number;
  ageYears?: number;
  factorOffer?: number;
  factorLocation?: number;
  factorConservation?: number;
  factorArea?: number;
  homogenizedUnitPrice?: number;
  notes?: string;
  excluded?: boolean;
  exclusionReason?: string;
  isDemo?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CalculationRecord {
  id: string;
  versionNumber: number;
  method: ValuationMethod;
  modelName: string;
  summary?: string;
  estimatedValue?: number;
  estimatedUnitValue?: number;
  minInterval80?: number;
  maxInterval80?: number;
  rSquared?: number;
  adjustedRSquared?: number;
  fStatistic?: number;
  stdError?: number;
  framingGrade?: string;
  precisionGrade?: string;
  parameters?: Record<string, unknown>;
  results?: Record<string, unknown>;
  warnings?: string[];
  createdBy: string;
  createdAt?: unknown;
}

export interface ChecklistItem {
  id: string;
  label: string;
  category: string;
  checked: boolean;
  note?: string;
}

export interface InspectionRecord {
  id: string;
  title: string;
  inspectionDate?: string;
  weather?: string;
  participants?: string;
  environments?: string[];
  checklist?: ChecklistItem[];
  measurements?: string;
  generalNotes?: string;
  syncVersion: number;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InspectionFinding {
  id: string;
  number?: number;
  room: string;
  element: string;
  category: string;
  severity: SeverityLevel;
  statementType: StatementType;
  description: string;
  technicalNote?: string;
  recommendation?: string;
  measurements?: string;
  photoIds?: string[];
  syncVersion?: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JobPhoto {
  id: string;
  number?: number;
  room: string;
  caption: string;
  takenDate?: string;
  findingId?: string;
  dataUrl: string;
  mimeType?: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface ReportSectionContent {
  id: string;
  number: string;
  title: string;
  content: string;
  autoSource?: string;
  required?: boolean;
}

export interface TechnicalReport {
  id: string;
  title: string;
  templateId: string;
  templateVersion: string;
  normativeEdition?: string;
  status: ReportStatus;
  activeVersion: number;
  locked: boolean;
  sections?: ReportSectionContent[];
  responsibleName?: string;
  responsibleCouncil?: string;
  artRrtNumber?: string;
  reviewerName?: string;
  executiveSummary?: string;
  conclusions?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReportVersion {
  id: string;
  versionNumber: number;
  status: 'emitido' | 'retificado';
  snapshotReason?: string;
  templateId?: string;
  templateVersion?: string;
  normativeEdition?: string;
  contentSnapshot?: Record<string, unknown>;
  issuedBy: string;
  createdAt?: unknown;
}

export interface ReportTemplate {
  id: string;
  code: string;
  name: string;
  modality: JobModality;
  version: string;
  normativeEdition?: string;
  normativeCodes?: string[];
  description?: string;
  sections: ReportSectionContent[];
  sourceType: 'nativo' | 'personalizado_upload';
  isActive?: boolean;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: unknown;
}

export interface NormativeReference {
  code: string;
  title: string;
  edition: string;
  scope: string;
  applicableModalities: JobModality[];
  checklistNotes: string[];
  copyrightNotice: string;
}

export const MODALITY_LABELS: Record<JobModality, string> = {
  avaliacao_urbana: 'Avaliação Urbana',
  avaliacao_rural: 'Avaliação Rural',
  vistoria_constatacao: 'Vistoria de Constatação',
  vistoria_conformidade: 'Análise de Conformidade',
  vistoria_causalidade: 'Análise de Causalidade',
  exame_tecnico: 'Exame Técnico',
  pericia: 'Perícia de Engenharia',
};

export const STATUS_LABELS: Record<JobStatus, string> = {
  planejamento: 'Planejamento',
  campo: 'Em campo',
  analise: 'Em análise',
  revisao: 'Em revisão',
  aprovado: 'Aprovado',
  emitido: 'Emitido',
  retificado: 'Retificado',
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  rascunho: 'Rascunho',
  em_revisao: 'Em revisão',
  aprovado: 'Aprovado',
  emitido: 'Emitido',
  retificado: 'Retificado',
};

export const ROLE_LABELS: Record<MemberRole, string> = {
  admin: 'Administrador',
  profissional: 'Profissional',
  avaliador: 'Avaliador',
  perito: 'Perito',
  revisor: 'Revisor',
  colaborador: 'Colaborador',
};

export const SEVERITY_LABELS: Record<SeverityLevel, string> = {
  baixa: 'Baixa',
  media: 'Média',
  alta: 'Alta',
  critica: 'Crítica',
};

export const METHOD_LABELS: Record<ValuationMethod, string> = {
  comparativo_direto: 'Comparativo Direto de Dados de Mercado',
  evolutivo: 'Método Evolutivo',
  involutivo: 'Método Involutivo',
  capitalizacao_renda: 'Capitalização da Renda',
};

export const DOCUMENT_CATEGORY_LABELS: Record<PropertyDocumentCategory, string> = {
  matricula_registro: 'Matrículas e registros',
  certidao: 'Certidões',
  escritura: 'Escrituras',
  planta: 'Plantas',
  projeto_arquitetonico: 'Projetos arquitetônicos',
  projeto_complementar: 'Projetos complementares',
  alvara_licenca: 'Alvarás e licenças',
  habite_se: 'Habite-se',
  documento_municipal: 'Documentos municipais',
  documento_ambiental: 'Documentos ambientais',
  vistoria: 'Vistorias',
  avaliacao: 'Avaliações',
  pericia: 'Perícias',
  laudo_parecer: 'Laudos e pareceres',
  memoria_calculo: 'Memórias de cálculo',
  outro: 'Outros documentos',
};

export const DOCUMENT_CONFERENCE_LABELS: Record<DocumentConferenceStatus, string> = {
  conferido: 'Conferido',
  pendente: 'Pendente de conferência',
  inconsistente: 'Inconsistência identificada',
  rascunho: 'Rascunho',
  emitido: 'Emitido',
  retificado: 'Retificado',
};

export const VERIFICATION_LABELS: Record<InformationVerification, string> = {
  confirmado_documentalmente: 'Confirmado documentalmente',
  declarado: 'Declarado',
  nao_verificado: 'Não verificado',
};

export const STATEMENT_NATURE_LABELS: Record<StatementNature, string> = {
  informacao_documental: 'Informação documental',
  declarado_terceiro: 'Declarado por terceiros',
  observacao_direta: 'Observação direta',
  medicao: 'Medição',
  hipotese: 'Hipótese',
  analise: 'Análise',
  conclusao_tecnica: 'Conclusão técnica',
};

export const EVIDENCE_KIND_LABELS: Record<EvidenceKind, string> = {
  fotografia: 'Fotografia',
  video: 'Vídeo',
  medicao: 'Medição',
  documento_campo: 'Documento de campo',
  registro_vistoria: 'Registro de vistoria',
  outro: 'Outro arquivo técnico',
};

export const HISTORY_EVENT_LABELS: Record<PropertyHistoryEventType, string> = {
  criacao_imovel: 'Inclusão do imóvel',
  alteracao_cadastral: 'Alteração cadastral',
  inclusao_documento: 'Inclusão de documento',
  inclusao_evidencia: 'Inclusão de evidência',
  vistoria: 'Vistoria',
  avaliacao: 'Avaliação',
  pericia: 'Perícia',
  emissao_documento: 'Emissão de documento',
  retificacao: 'Retificação',
  snapshot_dossie: 'Snapshot do dossiê',
  atualizacao_tecnica: 'Atualização técnica',
};

export const STORAGE_BACKEND_LABELS: Record<StorageBackend, string> = {
  firebase_storage: 'Firebase Storage (nuvem)',
  indexeddb_local: 'Cofre local (aguarda Storage)',
  metadata_only: 'Somente registro',
};
