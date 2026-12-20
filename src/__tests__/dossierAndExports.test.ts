import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  buildDossierZip,
  generateConsolidatedDossierPdf,
  mapDocumentCategoryToFolder,
  type StandaloneDocType,
} from '../engine/dossierExportEngine';
import {
  computeSha256Hex,
  formatFileSize,
  sanitizeFileName,
} from '../lib/fileStorage';
import type {
  Organization,
  Property,
  PropertyDocument,
  PropertyDocumentCategory,
  PropertyEvidence,
  TechnicalJob,
} from '../types/domain';

const sampleOrg: Organization = {
  id: 'org_test',
  name: 'BaseTécnica Engenharia Teste',
  cnpj: '00.000.000/0001-00',
  city: 'São Paulo',
  state: 'SP',
  ownerUid: 'uid_owner',
};

const sampleProperty: Property = {
  id: 'prop_01',
  code: 'IMV-101',
  title: 'Edifício Paulista — Apto 82',
  category: 'urbano',
  propertyType: 'Apartamento',
  address: 'Alameda Exemplo, 420',
  city: 'São Paulo',
  state: 'SP',
  matricula: '123.456',
  landArea: 0,
  builtArea: 142,
  privateArea: 118,
  constructiveStandard: 'Alto',
  structuralSystem: 'Concreto armado',
  roofType: 'Laje impermeabilizada',
  conservationState: 'Bom (C)',
  fieldVerification: {
    matricula: 'confirmado_documentalmente',
    address: 'confirmado_documentalmente',
    ownerName: 'declarado',
  },
  createdBy: 'uid_owner',
};

const sampleJobs: TechnicalJob[] = [
  {
    id: 'job_01',
    code: 'AV-01',
    title: 'Avaliação de Mercado',
    modality: 'avaliacao_urbana',
    status: 'analise',
    propertyId: 'prop_01',
    referenceDate: '2026-11-01',
    valuationMethod: 'comparativo_direto',
    estimatedValue: 1380000,
    createdBy: 'uid_owner',
  },
];

describe('fileStorage helpers', () => {
  it('sanitizes accented and special characters in filenames', () => {
    expect(sanitizeFileName('Matrícula nº 123/456 (cópia).pdf')).toBe(
      'Matricula_n_123_456_copia_.pdf',
    );
    expect(sanitizeFileName('')).toBe('arquivo');
  });

  it('formats file sizes cleanly', () => {
    expect(formatFileSize(undefined)).toBe('—');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.00 MB');
  });

  it('computes SHA-256 hex digest deterministically', async () => {
    const blob = new Blob(['BaseTecnica'], { type: 'text/plain' });
    const hash = await computeSha256Hex(blob);
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('mapDocumentCategoryToFolder', () => {
  it('maps every PropertyDocumentCategory to the structured dossier folder', () => {
    const expected: Record<PropertyDocumentCategory, string> = {
      matricula_registro: '02_DOCUMENTACAO',
      certidao: '02_DOCUMENTACAO',
      escritura: '02_DOCUMENTACAO',
      alvara_licenca: '02_DOCUMENTACAO',
      habite_se: '02_DOCUMENTACAO',
      documento_municipal: '02_DOCUMENTACAO',
      documento_ambiental: '02_DOCUMENTACAO',
      planta: '03_PLANTAS_E_PROJETOS',
      projeto_arquitetonico: '03_PLANTAS_E_PROJETOS',
      projeto_complementar: '03_PLANTAS_E_PROJETOS',
      vistoria: '05_VISTORIAS',
      avaliacao: '06_AVALIACOES',
      pericia: '07_PERICIAS',
      laudo_parecer: '08_LAUDOS_E_PARECERES',
      memoria_calculo: '09_MEMORIAS_DE_CALCULO',
      outro: '02_DOCUMENTACAO',
    };
    (Object.keys(expected) as PropertyDocumentCategory[]).forEach((cat) => {
      expect(mapDocumentCategoryToFolder(cat)).toBe(expected[cat]);
    });
  });
});

describe('buildDossierZip', () => {
  it('creates a valid ZIP containing only non-empty folders and INDICE_DOSSIE.txt', async () => {
    const metadataOnlyDoc: PropertyDocument = {
      id: 'd_meta',
      propertyId: 'prop_01',
      name: 'Certidão sem anexo',
      category: 'certidao',
      conferenceStatus: 'pendente',
      storageBackend: 'metadata_only',
      createdBy: 'uid_owner',
    };

    const res = await buildDossierZip({
      property: sampleProperty,
      documents: [metadataOnlyDoc],
      evidence: [],
      includeIdentificationSummary: true,
    });

    expect(res.packedCount).toBe(1);
    expect(res.foldersCreated).toEqual(['01_IDENTIFICACAO']);
    expect(res.skippedItems).toHaveLength(1);
    expect(res.skippedItems[0].name).toBe('Certidão sem anexo');

    const loaded = await JSZip.loadAsync(await res.blob.arrayBuffer());
    const files = Object.keys(loaded.files);
    expect(files).toContain('DOSSIE_IMOVEL/01_IDENTIFICACAO/FICHA_IDENTIFICACAO.txt');
    expect(files).toContain('DOSSIE_IMOVEL/INDICE_DOSSIE.txt');
    // Must NOT create empty folders for absent categories
    expect(files.some((f) => f.includes('03_PLANTAS_E_PROJETOS'))).toBe(false);
    expect(files.some((f) => f.includes('04_EVIDENCIAS'))).toBe(false);
    expect(files.some((f) => f.includes('06_AVALIACOES'))).toBe(false);

    const manifest = await loaded.file('DOSSIE_IMOVEL/INDICE_DOSSIE.txt')!.async('string');
    expect(manifest).toContain('IMV-101');
    expect(manifest).toContain('[IGNORADO] Certidão sem anexo');
  });

  it('throws honestly when nothing has an attached binary or summary', async () => {
    const metadataOnlyEv: PropertyEvidence = {
      id: 'e_meta',
      propertyId: 'prop_01',
      title: 'Anotação de campo',
      kind: 'registro_vistoria',
      statementNature: 'observacao_direta',
      storageBackend: 'metadata_only',
      createdBy: 'uid_owner',
    };

    await expect(
      buildDossierZip({
        property: sampleProperty,
        documents: [],
        evidence: [metadataOnlyEv],
        includeIdentificationSummary: false,
      }),
    ).rejects.toThrow(/Nenhum arquivo binário/);
  });
});

describe('generateConsolidatedDossierPdf', () => {
  const docTypes: StandaloneDocType[] = [
    'dossie_completo',
    'ficha_cadastral',
    'relatorio_fotografico',
    'resumo_executivo',
    'anexos_tecnicos',
  ];

  it.each(docTypes)('generates a non-empty valid PDF for docType=%s', async (docType) => {
    const docs: PropertyDocument[] = [
      {
        id: 'd1',
        propertyId: 'prop_01',
        name: 'Matrícula Atualizada',
        category: 'matricula_registro',
        conferenceStatus: 'conferido',
        storageBackend: 'metadata_only',
        createdBy: 'uid_owner',
      },
    ];
    const evs: PropertyEvidence[] = [
      {
        id: 'e1',
        propertyId: 'prop_01',
        title: 'Fachada Leste',
        kind: 'fotografia',
        statementNature: 'observacao_direta',
        recordedDate: '2026-11-02',
        description: 'Registro geral da fachada.',
        storageBackend: 'metadata_only',
        createdBy: 'uid_owner',
      },
    ];

    const pdf = await generateConsolidatedDossierPdf({
      organization: sampleOrg,
      property: sampleProperty,
      docType,
      documents: docs,
      evidence: evs,
      jobs: sampleJobs,
    });

    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    const bytes = pdf.output('arraybuffer');
    expect(bytes.byteLength).toBeGreaterThan(2000);
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe('%PDF-');
  });
});

describe('Security rules static checks for dossier subcollections', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const storageRulesText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');

  it('defines all 4 dossier subcollections inside properties', () => {
    expect(rulesText).toContain('match /documents/{docId}');
    expect(rulesText).toContain('match /evidence/{evId}');
    expect(rulesText).toContain('match /history/{eventId}');
    expect(rulesText).toContain('match /dossierSnapshots/{snapId}');
  });

  it('guards emitido/retificado documents against unauthorized creation or overwrite', () => {
    expect(rulesText).toContain("!(existing().conferenceStatus in ['emitido', 'retificado'])");
    expect(rulesText).toContain("isReviewerOrAdmin(orgId) || !(incoming().conferenceStatus in ['emitido', 'retificado'])");
  });

  it('keeps history and dossierSnapshots strictly append-only and evidence immutable', () => {
    const historyBlock = rulesText.slice(rulesText.indexOf('match /history/{eventId}'));
    expect(historyBlock.slice(0, 800)).toContain('allow update: if false;');
    expect(historyBlock.slice(0, 800)).toContain('allow delete: if false;');

    const snapshotBlock = rulesText.slice(rulesText.indexOf('match /dossierSnapshots/{snapId}'));
    expect(snapshotBlock.slice(0, 800)).toContain('allow update: if false;');
    expect(snapshotBlock.slice(0, 800)).toContain('allow delete: if false;');

    const evidenceBlock = rulesText.slice(rulesText.indexOf('match /evidence/{evId}'));
    expect(evidenceBlock.slice(0, 800)).toContain('allow update: if false;');
  });

  it('references the named Firestore database ID in storage.rules', () => {
    expect(storageRulesText).toContain('ai-studio-115300b3-bb8c-4773-aea3-6dd2b792eadd');
    expect(storageRulesText).toContain('request.resource.size < 50 * 1024 * 1024');
  });
});
