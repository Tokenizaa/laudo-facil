import { deleteObject, getBlob, ref, uploadBytes } from 'firebase/storage';
import type { StorageBackend } from '../types/domain';
import { storage } from './firebase';

const IDB_NAME = 'basetecnica_files_v1';
const IDB_STORE = 'blobs';
const IDB_VERSION = 1;

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

export interface StoredFileMeta {
  storageBackend: StorageBackend;
  storagePath: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256: string;
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned || 'arquivo';
}

export async function computeSha256Hex(blob: Blob): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return '';
  }
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function formatFileSize(bytes?: number): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function openFileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function putLocalBlob(key: string, blob: Blob): Promise<void> {
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getLocalBlob(key: string): Promise<Blob | null> {
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function deleteLocalBlob(key: string): Promise<void> {
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function uploadOriginalFile(params: {
  orgId: string;
  propertyId: string;
  kind: 'documents' | 'evidence';
  itemId: string;
  file: File;
}): Promise<StoredFileMeta> {
  if (params.file.size > MAX_UPLOAD_SIZE_BYTES) {
    throw new Error('O arquivo excede o limite de 50 MB por envio.');
  }

  const safeName = sanitizeFileName(params.file.name);
  const storagePath = `organizations/${params.orgId}/properties/${params.propertyId}/${params.kind}/${params.itemId}_${safeName}`;
  const mimeType = params.file.type || 'application/octet-stream';
  const sha256 = await computeSha256Hex(params.file);

  // Primary: Firebase Storage (cloud, original untouched bytes)
  try {
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, params.file, {
      contentType: mimeType,
      customMetadata: {
        originalFileName: params.file.name.slice(0, 180),
        sha256,
        orgId: params.orgId,
        propertyId: params.propertyId,
      },
    });
    return {
      storageBackend: 'firebase_storage',
      storagePath,
      originalFileName: params.file.name,
      mimeType,
      fileSizeBytes: params.file.size,
      sha256,
    };
  } catch (err) {
    // Fallback: IndexedDB local vault (never store binaries inside Firestore).
    // storageBackend explicitly records 'indexeddb_local' so the UI is transparent.
    console.warn('Firebase Storage indisponível; preservando arquivo original no cofre local IndexedDB:', err);
    if (typeof indexedDB === 'undefined') {
      throw new Error(
        'Firebase Storage indisponível e armazenamento local IndexedDB não suportado neste navegador.',
      );
    }
    await putLocalBlob(storagePath, params.file);
    return {
      storageBackend: 'indexeddb_local',
      storagePath,
      originalFileName: params.file.name,
      mimeType,
      fileSizeBytes: params.file.size,
      sha256,
    };
  }
}

export async function loadOriginalFileBlob(params: {
  storageBackend: StorageBackend;
  storagePath?: string;
}): Promise<Blob> {
  if (!params.storagePath || params.storageBackend === 'metadata_only') {
    throw new Error('Este registro não possui arquivo binário anexado.');
  }

  if (params.storageBackend === 'firebase_storage') {
    const storageRef = ref(storage, params.storagePath);
    return await getBlob(storageRef);
  }

  if (typeof indexedDB === 'undefined') {
    throw new Error('Cofre local indisponível neste navegador.');
  }
  const local = await getLocalBlob(params.storagePath);
  if (!local) {
    throw new Error(
      'Arquivo original salvo apenas no cofre local do dispositivo de origem. Ative o Firebase Storage para acesso compartilhado entre dispositivos.',
    );
  }
  return local;
}

export async function removeOriginalFile(params: {
  storageBackend: StorageBackend;
  storagePath?: string;
}): Promise<void> {
  if (!params.storagePath || params.storageBackend === 'metadata_only') return;
  try {
    if (params.storageBackend === 'firebase_storage') {
      await deleteObject(ref(storage, params.storagePath));
    } else if (typeof indexedDB !== 'undefined') {
      await deleteLocalBlob(params.storagePath);
    }
  } catch (err) {
    console.warn('Não foi possível remover o binário associado:', err);
  }
}

export function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
