import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { NATIVE_TEMPLATES } from '../data/nativeTemplates';
import type {
  AuditLog,
  CalculationRecord,
  Client,
  DossierSnapshot,
  InspectionFinding,
  InspectionRecord,
  JobPhoto,
  MarketSample,
  MemberRole,
  OrgMember,
  Organization,
  Professional,
  Property,
  PropertyDocument,
  PropertyEvidence,
  PropertyHistoryEvent,
  PropertyHistoryEventType,
  ReportTemplate,
  ReportVersion,
  TechnicalJob,
  TechnicalReport,
  UserProfile,
} from '../types/domain';
import { removeOriginalFile } from './fileStorage';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { evaluateMemberChange } from './governance';

function makeId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 16);
  return `${prefix}_${rand}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export async function logAudit(
  orgId: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const logId = makeId('log');
  const path = `organizations/${orgId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'organizations', orgId, 'auditLogs', logId), {
      actorUid: user.uid,
      actorEmail: (user.email ?? '').slice(0, 180),
      action: action.slice(0, 80),
      entityType: entityType.slice(0, 60),
      entityId: entityId.slice(0, 128),
      summary: summary.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Do not break user flow if secondary audit write fails offline
    console.warn('Audit log write skipped:', path);
  }
}

const inFlightUserProfiles = new Map<string, Promise<UserProfile | null>>();

export async function getOrCreateUserProfile(): Promise<UserProfile | null> {
  const user = auth.currentUser;
  if (!user) return null;

  const existingPromise = inFlightUserProfiles.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async (): Promise<UserProfile | null> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }

    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const profile: UserProfile = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Profissional').slice(0, 120),
      email: (user.email || '').slice(0, 180),
      orgIds: [],
    };

    try {
      await setDoc(ref, {
        ...profile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return profile;
    } catch (err) {
      // Cross-tab race: if another tab just created /users/{uid}, re-read instead of failing
      try {
        const retrySnap = await getDoc(ref);
        if (retrySnap.exists()) {
          return retrySnap.data() as UserProfile;
        }
      } catch {
        // Fall through to report original error
      }
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  })();

  inFlightUserProfiles.set(user.uid, run);
  try {
    return await run;
  } finally {
    inFlightUserProfiles.delete(user.uid);
  }
}

export async function createOrganization(input: {
  name: string;
  cnpj?: string;
  city?: string;
  state?: string;
}): Promise<Organization> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const orgId = makeId('org');
  const batch = writeBatch(db);
  const orgRef = doc(db, 'organizations', orgId);
  const memberRef = doc(db, 'organizations', orgId, 'members', user.uid);
  const userRef = doc(db, 'users', user.uid);

  const userSnap = await getDoc(userRef);
  const currentOrgIds = Array.isArray(userSnap.data()?.orgIds)
    ? (userSnap.data()?.orgIds as string[])
    : [];
  const nextOrgIds = Array.from(new Set([...currentOrgIds, orgId])).slice(0, 10);

  const orgPayload = stripUndefined({
    name: input.name.trim().slice(0, 160),
    cnpj: input.cnpj?.trim().slice(0, 32),
    city: input.city?.trim().slice(0, 100),
    state: input.state?.trim().slice(0, 10),
    ownerUid: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(orgRef, orgPayload);
  batch.set(memberRef, {
    uid: user.uid,
    displayName: (user.displayName || user.email?.split('@')[0] || 'Administrador').slice(0, 120),
    email: (user.email || '').slice(0, 180),
    role: 'admin',
    status: 'ativo',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (userSnap.exists()) {
    batch.update(userRef, {
      defaultOrgId: orgId,
      orgIds: nextOrgIds,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Administrador').slice(0, 120),
      email: (user.email || '').slice(0, 180),
      defaultOrgId: orgId,
      orgIds: nextOrgIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await logAudit(orgId, 'create', 'organization', orgId, `Organização "${input.name}" criada.`);
    return { id: orgId, name: input.name, cnpj: input.cnpj, city: input.city, state: input.state, ownerUid: user.uid };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `organizations/${orgId}`);
  }
}

export async function fetchOrganization(orgId: string): Promise<Organization | null> {
  const path = `organizations/${orgId}`;
  try {
    const snap = await getDoc(doc(db, 'organizations', orgId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Organization, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updateOrganization(
  orgId: string,
  patch: Partial<Pick<Organization, 'name' | 'cnpj' | 'city' | 'state'>>,
): Promise<void> {
  const path = `organizations/${orgId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      ...stripUndefined(patch),
      updatedAt: serverTimestamp(),
    });
    await logAudit(orgId, 'update', 'organization', orgId, 'Dados cadastrais da organização atualizados.');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listMembers(orgId: string): Promise<OrgMember[]> {
  const path = `organizations/${orgId}/members`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'members'));
    return snap.docs.map((d) => d.data() as OrgMember);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateMemberRole(
  orgId: string,
  memberUid: string,
  role: MemberRole,
  status: 'ativo' | 'suspenso' = 'ativo',
): Promise<void> {
  const path = `organizations/${orgId}/members/${memberUid}`;
  const currentMembers = await listMembers(orgId);
  const check = evaluateMemberChange(
    currentMembers,
    auth.currentUser?.uid,
    memberUid,
    role,
    status,
  );
  if (!check.allowed) {
    throw new Error(check.reason || 'Alteração administrativa não permitida.');
  }
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'members', memberUid), {
      role,
      status,
      updatedAt: serverTimestamp(),
    });
    await logAudit(orgId, 'update_role', 'member', memberUid, `Papel alterado para ${role} (${status}).`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// Generic helper for bounded org subcollection reads
async function listOrgCollection<T extends { id: string }>(
  orgId: string,
  sub: string,
  maxItems = 100,
): Promise<T[]> {
  const path = `organizations/${orgId}/${sub}`;
  try {
    const q = await getDocs(collection(db, 'organizations', orgId, sub));
    return q.docs.slice(0, maxItems).map((d) => ({ ...d.data(), id: d.id } as T));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Professionals ---
export const listProfessionals = (orgId: string) => listOrgCollection<Professional>(orgId, 'professionals');

export async function saveProfessional(
  orgId: string,
  data: Omit<Professional, 'id' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const id = existingId || makeId('prof');
  const path = `organizations/${orgId}/professionals/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'professionals', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'update', 'professional', id, `Profissional "${data.name}" atualizado.`);
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'professionals', id), {
        ...stripUndefined(data as Record<string, unknown>),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'create', 'professional', id, `Profissional "${data.name}" (${data.councilType} ${data.registrationNumber}) cadastrado.`);
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteProfessional(orgId: string, profId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'professionals', profId));
    await logAudit(orgId, 'delete', 'professional', profId, 'Profissional removido.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `organizations/${orgId}/professionals/${profId}`);
  }
}

// --- Clients ---
export const listClients = (orgId: string) => listOrgCollection<Client>(orgId, 'clients');

export async function saveClient(
  orgId: string,
  data: Omit<Client, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('cli');
  const path = `organizations/${orgId}/clients/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'clients', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'update', 'client', id, `Cliente "${data.name}" atualizado.`);
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'clients', id), {
        ...stripUndefined(data as Record<string, unknown>),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'create', 'client', id, `Cliente "${data.name}" (${data.type}) cadastrado.`);
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteClient(orgId: string, clientId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'clients', clientId));
    await logAudit(orgId, 'delete', 'client', clientId, 'Cliente removido.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `organizations/${orgId}/clients/${clientId}`);
  }
}

// --- Properties ---
export const listProperties = (orgId: string) => listOrgCollection<Property>(orgId, 'properties');

export async function saveProperty(
  orgId: string,
  data: Omit<Property, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('prop');
  const path = `organizations/${orgId}/properties/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'properties', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'update', 'property', id, `Imóvel "${data.title}" atualizado.`);
      await logPropertyHistory(orgId, id, {
        eventType: 'alteracao_cadastral',
        title: 'Dados do imóvel atualizados',
        summary: `Cadastro ou caracterização técnica de "${data.title}" atualizado.`,
        entityType: 'property',
        entityId: id,
      });
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'properties', id), {
        ...stripUndefined(data as Record<string, unknown>),
        code: data.code || `IMV-${String(Date.now()).slice(-5)}`,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'create', 'property', id, `Imóvel "${data.title}" (${data.category}) cadastrado.`);
      await logPropertyHistory(orgId, id, {
        eventType: 'criacao_imovel',
        title: 'Imóvel cadastrado no acervo',
        summary: `${data.category === 'urbano' ? 'Urbano' : 'Rural'} · ${data.propertyType} · ${data.city}/${data.state}`,
        entityType: 'property',
        entityId: id,
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteProperty(orgId: string, propertyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'properties', propertyId));
    await logAudit(orgId, 'delete', 'property', propertyId, 'Imóvel removido.');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `organizations/${orgId}/properties/${propertyId}`);
  }
}

// --- Jobs ---
export const listJobs = (orgId: string) => listOrgCollection<TechnicalJob>(orgId, 'jobs');

export async function saveJob(
  orgId: string,
  data: Omit<TechnicalJob, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('job');
  const path = `organizations/${orgId}/jobs/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'jobs', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'update', 'job', id, `Trabalho "${data.title}" atualizado (${data.status}).`);
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'jobs', id), {
        ...stripUndefined(data as Record<string, unknown>),
        code: data.code || `TRB-${String(Date.now()).slice(-5)}`,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit(orgId, 'create', 'job', id, `Trabalho "${data.title}" (${data.modality}) criado.`);
      if (data.propertyId) {
        const eventType: PropertyHistoryEventType = data.modality.startsWith('avaliacao')
          ? 'avaliacao'
          : data.modality === 'pericia' || data.modality === 'exame_tecnico'
            ? 'pericia'
            : 'vistoria';
        await logPropertyHistory(orgId, data.propertyId, {
          eventType,
          title: `Novo trabalho vinculado: ${data.title}`,
          summary: `Trabalho técnico aberto na modalidade ${data.modality}.`,
          entityType: 'job',
          entityId: id,
          jobId: id,
        });
      }
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateJobPatch(orgId: string, jobId: string, patch: Partial<TechnicalJob>): Promise<void> {
  const path = `organizations/${orgId}/jobs/${jobId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'jobs', jobId), {
      ...stripUndefined(patch as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
    await logAudit(orgId, 'update', 'job', jobId, `Status/dados do trabalho atualizados.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Market Samples ---
export async function listSamples(orgId: string, jobId: string): Promise<MarketSample[]> {
  const path = `organizations/${orgId}/jobs/${jobId}/samples`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'jobs', jobId, 'samples'));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MarketSample, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveSample(
  orgId: string,
  jobId: string,
  data: Omit<MarketSample, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('smp');
  const path = `organizations/${orgId}/jobs/${jobId}/samples/${id}`;
  const unitPrice = data.area > 0 ? data.totalPrice / data.area : 0;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'samples', id), {
        ...stripUndefined({ ...data, unitPrice } as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'samples', id), {
        ...stripUndefined({ ...data, unitPrice } as Record<string, unknown>),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSample(orgId: string, jobId: string, sampleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'samples', sampleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `organizations/${orgId}/jobs/${jobId}/samples/${sampleId}`);
  }
}

// --- Calculations (Immutable versions) ---
export async function listCalculations(orgId: string, jobId: string): Promise<CalculationRecord[]> {
  const path = `organizations/${orgId}/jobs/${jobId}/calculations`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'jobs', jobId, 'calculations'));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<CalculationRecord, 'id'>) }))
      .sort((a, b) => (b.versionNumber ?? 0) - (a.versionNumber ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCalculation(
  orgId: string,
  jobId: string,
  data: Omit<CalculationRecord, 'id' | 'createdBy' | 'createdAt'>,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = makeId('calc');
  const path = `organizations/${orgId}/jobs/${jobId}/calculations/${id}`;
  try {
    await setDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'calculations', id), {
      ...stripUndefined(data as Record<string, unknown>),
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    if (typeof data.estimatedValue === 'number' && data.estimatedValue > 0) {
      await updateDoc(doc(db, 'organizations', orgId, 'jobs', jobId), {
        estimatedValue: data.estimatedValue,
        valuationMethod: data.method,
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit(orgId, 'create', 'calculation', id, `Memória de cálculo v${data.versionNumber} (${data.modelName}) registrada.`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Inspections ---
export async function listInspections(orgId: string, jobId: string): Promise<InspectionRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'jobs', jobId, 'inspections'));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InspectionRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `organizations/${orgId}/jobs/${jobId}/inspections`);
  }
}

export async function saveInspection(
  orgId: string,
  jobId: string,
  data: Omit<InspectionRecord, 'id' | 'updatedBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('insp');
  const path = `organizations/${orgId}/jobs/${jobId}/inspections/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'inspections', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'inspections', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Findings ---
export async function listFindings(orgId: string, jobId: string): Promise<InspectionFinding[]> {
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'jobs', jobId, 'findings'));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<InspectionFinding, 'id'>) }))
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `organizations/${orgId}/jobs/${jobId}/findings`);
  }
}

export async function saveFinding(
  orgId: string,
  jobId: string,
  data: Omit<InspectionFinding, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('fnd');
  const path = `organizations/${orgId}/jobs/${jobId}/findings/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'findings', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'findings', id), {
        ...stripUndefined(data as Record<string, unknown>),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteFinding(orgId: string, jobId: string, findingId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'findings', findingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `organizations/${orgId}/jobs/${jobId}/findings/${findingId}`);
  }
}

// --- Photos ---
export async function listPhotos(orgId: string, jobId: string): Promise<JobPhoto[]> {
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'jobs', jobId, 'photos'));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPhoto, 'id'>) }))
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `organizations/${orgId}/jobs/${jobId}/photos`);
  }
}

export async function savePhoto(
  orgId: string,
  jobId: string,
  data: Omit<JobPhoto, 'id' | 'createdBy' | 'createdAt'>,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = makeId('pho');
  const path = `organizations/${orgId}/jobs/${jobId}/photos/${id}`;
  try {
    await setDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'photos', id), {
      ...stripUndefined(data as Record<string, unknown>),
      dataUrl: data.dataUrl.slice(0, 340000),
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deletePhoto(orgId: string, jobId: string, photoId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'photos', photoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `organizations/${orgId}/jobs/${jobId}/photos/${photoId}`);
  }
}

// --- Reports & Immutable Versions ---
export async function listReports(orgId: string, jobId: string): Promise<TechnicalReport[]> {
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'jobs', jobId, 'reports'));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TechnicalReport, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `organizations/${orgId}/jobs/${jobId}/reports`);
  }
}

export async function saveReport(
  orgId: string,
  jobId: string,
  data: Omit<TechnicalReport, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('rep');
  const path = `organizations/${orgId}/jobs/${jobId}/reports/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'reports', id), {
        ...stripUndefined(data as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'jobs', jobId, 'reports', id), {
        ...stripUndefined(data as Record<string, unknown>),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function issueReportVersion(
  orgId: string,
  jobId: string,
  report: TechnicalReport,
  nextStatus: 'emitido' | 'retificado',
  reason: string,
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const nextVer = report.status === 'emitido' || report.status === 'retificado' ? report.activeVersion + 1 : report.activeVersion;
  const verId = makeId('ver');
  const batch = writeBatch(db);
  batch.set(doc(db, 'organizations', orgId, 'jobs', jobId, 'reports', report.id, 'versions', verId), {
    versionNumber: nextVer,
    status: nextStatus,
    snapshotReason: reason.slice(0, 400),
    templateId: report.templateId,
    templateVersion: report.templateVersion,
    normativeEdition: report.normativeEdition || '',
    contentSnapshot: {
      title: report.title,
      sections: report.sections ?? [],
      conclusions: report.conclusions ?? '',
      responsibleName: report.responsibleName ?? '',
      artRrtNumber: report.artRrtNumber ?? '',
    },
    issuedBy: user.uid,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'organizations', orgId, 'jobs', jobId, 'reports', report.id), {
    status: nextStatus,
    locked: true,
    activeVersion: nextVer,
    reviewerName: user.displayName || user.email || '',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'organizations', orgId, 'jobs', jobId), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    await logAudit(orgId, nextStatus, 'report', report.id, `Laudo ${nextStatus} na versão v${nextVer}: ${reason}`);
    // Secondary sync: register emitted/rectified deliverable metadata into linked property dossier
    try {
      const jobSnap = await getDoc(doc(db, 'organizations', orgId, 'jobs', jobId));
      const jobData = jobSnap.exists() ? (jobSnap.data() as TechnicalJob) : null;
      if (jobData?.propertyId) {
        const cat = jobData.modality.startsWith('avaliacao')
          ? 'avaliacao'
          : jobData.modality === 'pericia' || jobData.modality === 'exame_tecnico'
            ? 'pericia'
            : 'vistoria';
        const docId = makeId('pdoc');
        await setDoc(doc(db, 'organizations', orgId, 'properties', jobData.propertyId, 'documents', docId), {
          propertyId: jobData.propertyId,
          name: `${report.title} (v${nextVer})`.slice(0, 200),
          category: cat,
          issueDate: new Date().toISOString().slice(0, 10),
          includedDate: new Date().toISOString().slice(0, 10),
          sourceOrigin: `Trabalho ${jobData.code || jobId}`,
          notes: `Registrado automaticamente na ${nextStatus === 'emitido' ? 'emissão' : 'retificação'}: ${reason}`.slice(0, 1500),
          conferenceStatus: nextStatus,
          storageBackend: 'metadata_only',
          jobId,
          reportId: report.id,
          versionNumber: nextVer,
          statementNature: 'conclusao_tecnica',
          createdBy: user.uid,
          createdByName: (user.displayName || user.email || '').slice(0, 140),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logPropertyHistory(orgId, jobData.propertyId, {
          eventType: nextStatus === 'emitido' ? 'emissao_documento' : 'retificacao',
          title: `Laudo ${nextStatus === 'emitido' ? 'emitido' : 'retificado'} (v${nextVer})`,
          summary: `${report.title} — ${reason}`,
          entityType: 'report',
          entityId: report.id,
          jobId,
        });
      }
    } catch (syncErr) {
      console.warn('Sincronização secundária no dossiê do imóvel ignorada:', syncErr);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `organizations/${orgId}/jobs/${jobId}/reports/${report.id}`);
  }
}

export async function listReportVersions(
  orgId: string,
  jobId: string,
  reportId: string,
): Promise<ReportVersion[]> {
  try {
    const snap = await getDocs(
      collection(db, 'organizations', orgId, 'jobs', jobId, 'reports', reportId, 'versions'),
    );
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ReportVersion, 'id'>) }))
      .sort((a, b) => b.versionNumber - a.versionNumber);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `organizations/${orgId}/jobs/${jobId}/reports/${reportId}/versions`);
  }
}

// --- Templates Library ---
export async function listOrgTemplates(orgId: string): Promise<ReportTemplate[]> {
  const custom = await listOrgCollection<ReportTemplate>(orgId, 'templates');
  // Always keep native templates accessible and never overwritten silently
  const customIds = new Set(custom.map((t) => t.id));
  const merged = [...custom, ...NATIVE_TEMPLATES.filter((t) => !customIds.has(t.id))];
  return merged;
}

export async function saveOrgTemplate(
  orgId: string,
  data: Omit<ReportTemplate, 'id' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const id = existingId || makeId('tpl');
  const path = `organizations/${orgId}/templates/${id}`;
  try {
    const existingSnap = existingId ? await getDoc(doc(db, 'organizations', orgId, 'templates', id)) : null;
    if (existingSnap?.exists()) {
      await updateDoc(doc(db, 'organizations', orgId, 'templates', id), {
        ...stripUndefined({ ...data, updatedBy: user.uid } as Record<string, unknown>),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'organizations', orgId, 'templates', id), {
        ...stripUndefined({ ...data, updatedBy: user.uid } as Record<string, unknown>),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAudit(orgId, 'save', 'template', id, `Modelo "${data.name}" v${data.version} salvo.`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Audit Logs ---
export async function listAuditLogs(orgId: string): Promise<AuditLog[]> {
  const path = `organizations/${orgId}/auditLogs`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'auditLogs'));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
      .sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return bt - at;
      })
      .slice(0, 100);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Explicit Opt-In Demo Seed (clearly labeled as isDemo: true, <= 10 docs) ---
export async function seedExplicitDemoData(orgId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');

  const cli1Id = makeId('cli');
  const cli2Id = makeId('cli');
  const prop1Id = makeId('prop');
  const prop2Id = makeId('prop');
  const job1Id = makeId('job');
  const job2Id = makeId('job');

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'organizations', orgId, 'clients', cli1Id), {
    type: 'PJ',
    name: '[DEMO] Construtora Horizonte Ltda.',
    document: '00.000.000/0001-00',
    email: 'contato@exemplo-demo.local',
    phone: '(11) 3000-0000',
    city: 'São Paulo',
    state: 'SP',
    notes: 'Registro demonstrativo para validação de fluxos.',
    isDemo: true,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'organizations', orgId, 'clients', cli2Id), {
    type: 'PF',
    name: '[DEMO] Condomínio Edifício Parque Central',
    document: '11.111.111/0001-11',
    email: 'sindico@exemplo-demo.local',
    city: 'Campinas',
    state: 'SP',
    notes: 'Registro demonstrativo para fluxo de perícia.',
    isDemo: true,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'organizations', orgId, 'properties', prop1Id), {
    code: 'DEMO-U01',
    title: '[DEMO] Apartamento Residencial Jardim Paulista',
    category: 'urbano',
    propertyType: 'Apartamento',
    address: 'Alameda Exemplo, 420 — Apto 82',
    neighborhood: 'Jardim Paulista',
    city: 'São Paulo',
    state: 'SP',
    latitude: -23.5642,
    longitude: -46.6548,
    matricula: '123.456 (Demo)',
    cartorio: '4º Oficial de Registro de Imóveis',
    landArea: 0,
    builtArea: 142,
    privateArea: 118,
    constructiveStandard: 'Alto',
    apparentAge: 12,
    conservationState: 'Bom (C)',
    bedrooms: 3,
    bathrooms: 3,
    parkingSpaces: 2,
    floors: 12,
    infrastructure: 'Pavimentação, rede de água, esgoto, energia, gás canalizado e fibra.',
    surroundings: 'Bairro consolidado com comércio, serviços e transporte coletivo.',
    clientId: cli1Id,
    isDemo: true,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'organizations', orgId, 'properties', prop2Id), {
    code: 'DEMO-R01',
    title: '[DEMO] Fazenda Santa Clara (Gleba Demonstrativa)',
    category: 'rural',
    propertyType: 'Fazenda',
    address: 'Estrada Municipal Km 14',
    city: 'Ribeirão Preto',
    state: 'SP',
    latitude: -21.1704,
    longitude: -47.8103,
    landArea: 420000,
    builtArea: 680,
    constructiveStandard: 'Médio',
    apparentAge: 18,
    conservationState: 'Regular (E)',
    infrastructure: 'Energia rural trifásica, poço artesiano e galpão metálico.',
    clientId: cli1Id,
    isDemo: true,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'organizations', orgId, 'jobs', job1Id), {
    code: 'DEMO-AV-01',
    title: '[DEMO] Avaliação de Mercado — Apto Jardim Paulista',
    modality: 'avaliacao_urbana',
    status: 'analise',
    clientId: cli1Id,
    propertyId: prop1Id,
    purpose: 'Garantia / Referência patrimonial (Demonstração)',
    objective: 'Determinação do valor de mercado na data de referência.',
    referenceDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    templateId: 'tpl-avaliacao-urbana',
    templateVersion: '1.0.0',
    normativeEdition: 'ABNT NBR 14653-1 (ref. 2019) · NBR 14653-2 (ref. 2011)',
    valuationMethod: 'comparativo_direto',
    isDemo: true,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'organizations', orgId, 'jobs', job2Id), {
    code: 'DEMO-PE-01',
    title: '[DEMO] Vistoria e Perícia de Fissuras em Fachada',
    modality: 'pericia',
    status: 'campo',
    clientId: cli2Id,
    propertyId: prop1Id,
    purpose: 'Diagnóstico técnico de manifestações patológicas (Demonstração)',
    objective: 'Constatar fissuras e investigar hipóteses causais em fachada.',
    referenceDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10),
    templateId: 'tpl-pericia-engenharia',
    templateVersion: '1.0.0',
    normativeEdition: 'ABNT NBR 13752 (ref. 2024)',
    isDemo: true,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  // Add 6 illustrative market samples to job1 so OLS regression works right away!
  const demoSamples = [
    { code: 'AM-01', source: '[DEMO] Portal Imobiliário A', totalPrice: 1290000, area: 112, loc: 1.0, age: 14, offer: 0.9 },
    { code: 'AM-02', source: '[DEMO] Cartório / Registro (ref)', totalPrice: 1380000, area: 124, loc: 1.05, age: 10, offer: 1.0 },
    { code: 'AM-03', source: '[DEMO] Imobiliária Local B', totalPrice: 1180000, area: 102, loc: 0.98, age: 15, offer: 0.9 },
    { code: 'AM-04', source: '[DEMO] Portal Imobiliário C', totalPrice: 1520000, area: 132, loc: 1.08, age: 8, offer: 0.92 },
    { code: 'AM-05', source: '[DEMO] Imobiliária Local D', totalPrice: 1345000, area: 116, loc: 1.02, age: 11, offer: 0.9 },
    { code: 'AM-06', source: '[DEMO] Transação informada E', totalPrice: 1410000, area: 120, loc: 1.03, age: 9, offer: 1.0 },
  ];

  demoSamples.forEach((s) => {
    const sid = makeId('smp');
    batch.set(doc(db, 'organizations', orgId, 'jobs', job1Id, 'samples', sid), {
      code: s.code,
      source: s.source,
      collectionDate: new Date().toISOString().slice(0, 10),
      transactionType: s.offer === 1.0 ? 'transacao' : 'oferta',
      totalPrice: s.totalPrice,
      area: s.area,
      unitPrice: s.totalPrice / s.area,
      standard: 'Alto',
      conservation: 'Bom',
      locationIndex: s.loc,
      ageYears: s.age,
      factorOffer: s.offer,
      factorLocation: 1.0,
      factorConservation: 1.0,
      factorArea: 1.0,
      excluded: false,
      isDemo: true,
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
    });
  });

  // Add 1 illustrative finding to job2
  const fndId = makeId('fnd');
  batch.set(doc(db, 'organizations', orgId, 'jobs', job2Id, 'findings', fndId), {
    number: 1,
    room: 'Fachada Leste — Junto ao vão da janela',
    element: 'Verga / Revestimento em argamassa',
    category: 'Fissura / Trinca',
    severity: 'media',
    statementType: 'constatacao',
    description: '[DEMO] Fissura diagonal com abertura estimada de 0,4 mm partindo do canto superior direito da esquadria.',
    technicalNote: 'Hipótese em avaliação (não definitiva): concentração de tensões no canto de abertura por ausência/insuficiência de verga.',
    recommendation: 'Monitorar evolução com selo de gesso ou fissurômetro por 30 dias antes de reparo definitivo.',
    measurements: 'Comprimento ~42 cm; abertura média ~0,4 mm',
    syncVersion: 1,
    createdBy: user.uid,
    createdAt: now,
    updatedAt: now,
  });

  await batch.commit();
  await logAudit(orgId, 'seed_demo', 'organization', orgId, 'Dados demonstrativos explicitamente carregados pelo usuário.');
}

// --- Property Technical Dossier (Documents, Evidence, History, Snapshots) ---
export async function logPropertyHistory(
  orgId: string,
  propertyId: string,
  input: {
    eventType: PropertyHistoryEventType;
    title: string;
    summary: string;
    entityType?: string;
    entityId?: string;
    jobId?: string;
  },
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !propertyId) return;
  const eventId = makeId('his');
  try {
    await setDoc(
      doc(db, 'organizations', orgId, 'properties', propertyId, 'history', eventId),
      stripUndefined({
        propertyId,
        eventType: input.eventType,
        title: input.title.slice(0, 180),
        summary: input.summary.slice(0, 600),
        entityType: input.entityType?.slice(0, 60),
        entityId: input.entityId?.slice(0, 128),
        jobId: input.jobId?.slice(0, 128),
        actorUid: user.uid,
        actorName: (user.displayName || user.email || '').slice(0, 140),
        createdAt: serverTimestamp(),
      }),
    );
  } catch (err) {
    console.warn('Registro no histórico do imóvel ignorado:', err);
  }
}

export async function listPropertyDocuments(
  orgId: string,
  propertyId: string,
): Promise<PropertyDocument[]> {
  const path = `organizations/${orgId}/properties/${propertyId}/documents`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'properties', propertyId, 'documents'));
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<PropertyDocument, 'id'>), id: d.id }))
      .sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return bt - at;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createPropertyDocument(
  orgId: string,
  propertyId: string,
  data: Omit<PropertyDocument, 'id' | 'propertyId' | 'createdBy' | 'createdAt' | 'updatedAt'>,
  explicitId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const docId = explicitId || makeId('pdoc');
  const path = `organizations/${orgId}/properties/${propertyId}/documents/${docId}`;
  try {
    await setDoc(
      doc(db, 'organizations', orgId, 'properties', propertyId, 'documents', docId),
      stripUndefined({
        ...data,
        propertyId,
        name: data.name.trim().slice(0, 200),
        includedDate: data.includedDate || new Date().toISOString().slice(0, 10),
        createdBy: user.uid,
        createdByName: (user.displayName || user.email || '').slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await logAudit(orgId, 'create', 'property_document', docId, `Documento "${data.name}" incluído no imóvel ${propertyId}.`);
    await logPropertyHistory(orgId, propertyId, {
      eventType: 'inclusao_documento',
      title: `Documento incluído: ${data.name}`,
      summary: `Categoria: ${data.category} · Armazenamento: ${data.storageBackend}`,
      entityType: 'property_document',
      entityId: docId,
      jobId: data.jobId,
    });
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePropertyDocumentMeta(
  orgId: string,
  propertyId: string,
  docId: string,
  patch: Partial<
    Pick<
      PropertyDocument,
      'name' | 'category' | 'issueDate' | 'sourceOrigin' | 'notes' | 'conferenceStatus' | 'statementNature'
    >
  >,
): Promise<void> {
  const path = `organizations/${orgId}/properties/${propertyId}/documents/${docId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'properties', propertyId, 'documents', docId), {
      ...stripUndefined(patch as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
    await logAudit(orgId, 'update', 'property_document', docId, `Metadados do documento atualizados.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePropertyDocument(
  orgId: string,
  propertyId: string,
  docRecord: PropertyDocument,
): Promise<void> {
  if (docRecord.conferenceStatus === 'emitido' || docRecord.conferenceStatus === 'retificado') {
    throw new Error('Documentos emitidos ou retificados são imutáveis e não podem ser excluídos.');
  }
  const path = `organizations/${orgId}/properties/${propertyId}/documents/${docRecord.id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'properties', propertyId, 'documents', docRecord.id));
    await removeOriginalFile({
      storageBackend: docRecord.storageBackend,
      storagePath: docRecord.storagePath,
    });
    await logAudit(orgId, 'delete', 'property_document', docRecord.id, `Documento "${docRecord.name}" removido do dossiê.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listPropertyEvidence(
  orgId: string,
  propertyId: string,
): Promise<PropertyEvidence[]> {
  const path = `organizations/${orgId}/properties/${propertyId}/evidence`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'properties', propertyId, 'evidence'));
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<PropertyEvidence, 'id'>), id: d.id }))
      .sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return bt - at;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createPropertyEvidence(
  orgId: string,
  propertyId: string,
  data: Omit<PropertyEvidence, 'id' | 'propertyId' | 'createdBy' | 'createdAt'>,
  explicitId?: string,
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const evId = explicitId || makeId('ev');
  const path = `organizations/${orgId}/properties/${propertyId}/evidence/${evId}`;
  try {
    await setDoc(
      doc(db, 'organizations', orgId, 'properties', propertyId, 'evidence', evId),
      stripUndefined({
        ...data,
        propertyId,
        title: data.title.trim().slice(0, 200),
        recordedDate: data.recordedDate || new Date().toISOString().slice(0, 10),
        createdBy: user.uid,
        createdByName: (user.displayName || user.email || '').slice(0, 140),
        createdAt: serverTimestamp(),
      }),
    );
    await logAudit(orgId, 'create', 'property_evidence', evId, `Evidência "${data.title}" registrada no imóvel ${propertyId}.`);
    await logPropertyHistory(orgId, propertyId, {
      eventType: 'inclusao_evidencia',
      title: `Evidência registrada: ${data.title}`,
      summary: `Tipo: ${data.kind} · Natureza: ${data.statementNature}`,
      entityType: 'property_evidence',
      entityId: evId,
      jobId: data.jobId,
    });
    return evId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deletePropertyEvidence(
  orgId: string,
  propertyId: string,
  evRecord: PropertyEvidence,
): Promise<void> {
  const path = `organizations/${orgId}/properties/${propertyId}/evidence/${evRecord.id}`;
  try {
    await deleteDoc(doc(db, 'organizations', orgId, 'properties', propertyId, 'evidence', evRecord.id));
    await removeOriginalFile({
      storageBackend: evRecord.storageBackend,
      storagePath: evRecord.storagePath,
    });
    await logAudit(orgId, 'delete', 'property_evidence', evRecord.id, `Evidência "${evRecord.title}" removida.`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listPropertyHistory(
  orgId: string,
  propertyId: string,
): Promise<PropertyHistoryEvent[]> {
  const path = `organizations/${orgId}/properties/${propertyId}/history`;
  try {
    const snap = await getDocs(collection(db, 'organizations', orgId, 'properties', propertyId, 'history'));
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<PropertyHistoryEvent, 'id'>), id: d.id }))
      .sort((a, b) => {
        const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return bt - at;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listDossierSnapshots(
  orgId: string,
  propertyId: string,
): Promise<DossierSnapshot[]> {
  const path = `organizations/${orgId}/properties/${propertyId}/dossierSnapshots`;
  try {
    const snap = await getDocs(
      collection(db, 'organizations', orgId, 'properties', propertyId, 'dossierSnapshots'),
    );
    return snap.docs
      .map((d) => ({ ...(d.data() as Omit<DossierSnapshot, 'id'>), id: d.id }))
      .sort((a, b) => (b.versionNumber ?? 0) - (a.versionNumber ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createDossierSnapshot(
  orgId: string,
  propertyId: string,
  data: {
    versionNumber: number;
    title: string;
    reason?: string;
    exportType: DossierSnapshot['exportType'];
    selectedDocumentIds: string[];
    selectedEvidenceIds: string[];
    selectedJobIds: string[];
    itemCount: number;
  },
): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Usuário não autenticado.');
  const snapId = makeId('snap');
  const path = `organizations/${orgId}/properties/${propertyId}/dossierSnapshots/${snapId}`;
  try {
    await setDoc(
      doc(db, 'organizations', orgId, 'properties', propertyId, 'dossierSnapshots', snapId),
      stripUndefined({
        propertyId,
        versionNumber: data.versionNumber,
        title: data.title.slice(0, 200),
        reason: data.reason?.slice(0, 400),
        exportType: data.exportType,
        selectedDocumentIds: data.selectedDocumentIds.slice(0, 200),
        selectedEvidenceIds: data.selectedEvidenceIds.slice(0, 200),
        selectedJobIds: data.selectedJobIds.slice(0, 100),
        itemCount: data.itemCount,
        createdBy: user.uid,
        createdByName: (user.displayName || user.email || '').slice(0, 140),
        createdAt: serverTimestamp(),
      }),
    );
    await logPropertyHistory(orgId, propertyId, {
      eventType: 'snapshot_dossie',
      title: `Snapshot v${data.versionNumber}: ${data.title}`,
      summary: `Exportação (${data.exportType}) com ${data.itemCount} item(ns).`,
      entityType: 'dossier_snapshot',
      entityId: snapId,
    });
    return snapId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAllOrgDocuments(
  orgId: string,
  properties: Property[],
): Promise<PropertyDocument[]> {
  if (properties.length === 0) return [];
  const results = await Promise.all(
    properties.slice(0, 40).map(async (p) => {
      try {
        return await listPropertyDocuments(orgId, p.id);
      } catch {
        return [] as PropertyDocument[];
      }
    }),
  );
  return results.flat().sort((a, b) => {
    const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
    const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
    return bt - at;
  });
}

export async function listAllOrgEvidence(
  orgId: string,
  properties: Property[],
): Promise<PropertyEvidence[]> {
  if (properties.length === 0) return [];
  const results = await Promise.all(
    properties.slice(0, 40).map(async (p) => {
      try {
        return await listPropertyEvidence(orgId, p.id);
      } catch {
        return [] as PropertyEvidence[];
      }
    }),
  );
  return results.flat().sort((a, b) => {
    const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
    const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
    return bt - at;
  });
}

// Re-export helpers to satisfy type checks across views
export type { DocumentData };
export { limit, orderBy };
