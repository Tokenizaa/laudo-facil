import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import fs from 'fs';
import path from 'path';
import type { MemberRole } from '../types/domain';

const VALID_ROLES: ReadonlySet<string> = new Set<MemberRole>([
  'admin',
  'revisor',
  'profissional',
  'avaliador',
  'perito',
  'colaborador',
]);

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface FirebaseServerConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

export type MemberLookupResult =
  | { ok: true; role: MemberRole }
  | { ok: false; status: number; error: string };

export interface AiAuthContext {
  uid: string;
  email: string;
  orgId: string;
  role: MemberRole;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface SlidingWindowRateLimiter {
  check(key: string, now?: number): RateLimitResult;
}

let cachedConfig: FirebaseServerConfig | null = null;

export function getFirebaseServerConfig(): FirebaseServerConfig {
  if (cachedConfig) return cachedConfig;

  let fileProjectId = '';
  let fileDatabaseId = '';
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      fileProjectId = parsed.projectId || '';
      fileDatabaseId = parsed.firestoreDatabaseId || '';
    } catch {
      // Fallback to environment variables below
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || fileProjectId;
  const firestoreDatabaseId =
    process.env.FIRESTORE_DATABASE_ID || fileDatabaseId || '(default)';

  if (!projectId) {
    throw new Error('Configuração do projeto Firebase ausente no servidor.');
  }

  cachedConfig = { projectId, firestoreDatabaseId };
  return cachedConfig;
}

function getAdminAuth() {
  const { projectId } = getFirebaseServerConfig();
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

export function isValidFirestoreId(value: unknown): value is string {
  return typeof value === 'string' && VALID_ID_REGEX.test(value);
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 && token.length <= 8192 ? token : null;
}

/**
 * Verifies a Firebase ID token via Firebase Admin SDK.
 * Uses only verifyIdToken(token) without checkRevoked, which does not require IAM privileges.
 */
export async function defaultVerifyFirebaseToken(idToken: string): Promise<VerifiedCaller> {
  const decoded: DecodedIdToken = await getAdminAuth().verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : '',
    emailVerified: decoded.email_verified === true,
    idToken,
  };
}

/**
 * Validates active organization membership and role using the caller's own Firebase ID token
 * against the Firestore REST API so firestore.rules remain strictly enforced without IAM keys.
 */
export async function defaultFetchActiveMemberRole(params: {
  orgId: string;
  uid: string;
  idToken: string;
}): Promise<MemberLookupResult> {
  const { projectId, firestoreDatabaseId } = getFirebaseServerConfig();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(
    firestoreDatabaseId,
  )}/documents/organizations/${encodeURIComponent(
    params.orgId,
  )}/members/${encodeURIComponent(params.uid)}`;

  let response: globalThis.Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.idToken}`,
        Accept: 'application/json',
      },
    });
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Não foi possível validar o vínculo com a organização no momento.',
    };
  }

  if (response.status === 401) {
    return {
      ok: false,
      status: 401,
      error: 'Sessão inválida ou expirada. Faça login novamente.',
    };
  }

  if (response.status === 403 || response.status === 404) {
    return {
      ok: false,
      status: 403,
      error: 'Acesso negado: usuário sem vínculo ativo com esta organização.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: 502,
      error: 'Falha ao consultar permissões da organização.',
    };
  }

  let payload: {
    fields?: {
      status?: { stringValue?: string };
      role?: { stringValue?: string };
    };
  };
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    return {
      ok: false,
      status: 502,
      error: 'Resposta inválida ao consultar permissões da organização.',
    };
  }

  const status = payload.fields?.status?.stringValue;
  const role = payload.fields?.role?.stringValue;

  if (status !== 'ativo') {
    return {
      ok: false,
      status: 403,
      error: 'Acesso negado: vínculo do usuário com a organização está suspenso ou inativo.',
    };
  }

  if (!role || !VALID_ROLES.has(role)) {
    return {
      ok: false,
      status: 403,
      error: 'Acesso negado: papel do usuário não autorizado.',
    };
  }

  return { ok: true, role: role as MemberRole };
}

export function createSlidingWindowRateLimiter(options: {
  maxRequests: number;
  windowMs: number;
}): SlidingWindowRateLimiter {
  const hits = new Map<string, number[]>();
  let lastCleanup = 0;

  return {
    check(key: string, now = Date.now()): RateLimitResult {
      const windowStart = now - options.windowMs;

      // Bound memory growth for long-running servers
      if (now - lastCleanup > options.windowMs) {
        for (const [entryKey, timestamps] of hits.entries()) {
          const active = timestamps.filter((ts) => ts > windowStart);
          if (active.length === 0) {
            hits.delete(entryKey);
          } else {
            hits.set(entryKey, active);
          }
        }
        lastCleanup = now;
      }

      const existing = hits.get(key) ?? [];
      const recent = existing.filter((ts) => ts > windowStart);

      if (recent.length >= options.maxRequests) {
        const oldestInWindow = recent[0] ?? now;
        const retryAfterMs = Math.max(1000, oldestInWindow + options.windowMs - now);
        hits.set(key, recent);
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }

      recent.push(now);
      hits.set(key, recent);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}

export function createAiAuthMiddleware(options: {
  allowedRoles: ReadonlyArray<MemberRole>;
  limiter: SlidingWindowRateLimiter;
  verifyToken?: (idToken: string) => Promise<VerifiedCaller>;
  lookupMember?: (params: {
    orgId: string;
    uid: string;
    idToken: string;
  }) => Promise<MemberLookupResult>;
  requireVerifiedEmail?: boolean;
}) {
  const verifyToken = options.verifyToken ?? defaultVerifyFirebaseToken;
  const lookupMember = options.lookupMember ?? defaultFetchActiveMemberRole;
  const allowedRoleSet = new Set<MemberRole>(options.allowedRoles);
  const requireVerifiedEmail = options.requireVerifiedEmail ?? true;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'Autenticação obrigatória. Faça login para usar este recurso.' });
      return;
    }

    let caller: VerifiedCaller;
    try {
      caller = await verifyToken(token);
    } catch {
      res.status(401).json({ error: 'Token de autenticação inválido ou expirado.' });
      return;
    }

    if (requireVerifiedEmail && !caller.emailVerified) {
      res.status(403).json({ error: 'E-mail não verificado. Confirme sua conta antes de continuar.' });
      return;
    }

    const rateKey = caller.uid || req.ip || 'anonymous';
    const rate = options.limiter.check(rateKey);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `Limite de requisições excedido. Tente novamente em ${rate.retryAfterSeconds}s.`,
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawOrgId =
      body && typeof body === 'object' ? body.orgId : undefined;
    const headerOrgId = req.headers['x-org-id'];
    const candidateOrgId =
      rawOrgId ?? (typeof headerOrgId === 'string' ? headerOrgId : undefined);

    if (!isValidFirestoreId(candidateOrgId)) {
      res.status(400).json({ error: 'Organização ativa inválida ou não informada.' });
      return;
    }

    const membership = await lookupMember({
      orgId: candidateOrgId,
      uid: caller.uid,
      idToken: caller.idToken,
    });

    if (!membership.ok) {
      res.status(membership.status).json({ error: membership.error });
      return;
    }

    if (!allowedRoleSet.has(membership.role)) {
      res.status(403).json({
        error: 'Seu papel na organização não possui permissão para executar esta operação de IA.',
      });
      return;
    }

    const authContext: AiAuthContext = {
      uid: caller.uid,
      email: caller.email,
      orgId: candidateOrgId,
      role: membership.role,
    };
    res.locals.aiAuth = authContext;
    next();
  };
}

export function safeParseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}
