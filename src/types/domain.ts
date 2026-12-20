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
  landArea?: number;
  builtArea?: number;
  privateArea?: number;
  constructiveStandard?: string;
  apparentAge?: number;
  conservationState?: string;
  bedrooms?: number;
  bathrooms?: number;
  parkingSpaces?: number;
  floors?: number;
  infrastructure?: string;
  surroundings?: string;
  notes?: string;
  coverPhotoUrl?: string;
  clientId?: string;
  isDemo?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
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
