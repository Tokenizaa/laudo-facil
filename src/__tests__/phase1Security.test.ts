import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { countActiveAdmins, evaluateMemberChange } from '../lib/governance';
import { hasPermission } from '../lib/rbac';
import {
  createAiAuthMiddleware,
  createSlidingWindowRateLimiter,
  extractBearerToken,
  isValidFirestoreId,
  safeParseJsonObject,
  type MemberLookupResult,
  type VerifiedCaller,
} from '../server/aiSecurity';
import type { OrgMember } from '../types/domain';

function createMockReq(params: {
  authorization?: string;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  ip?: string;
}): Request {
  const headers: Record<string, string | undefined> = {
    ...(params.headers ?? {}),
    authorization: params.authorization,
  };
  return {
    headers,
    body: params.body ?? {},
    ip: params.ip ?? '127.0.0.1',
  } as unknown as Request;
}

function createMockRes() {
  let statusCode = 200;
  let jsonBody: unknown = undefined;
  const responseHeaders: Record<string, string> = {};
  const res = {
    locals: {} as Record<string, unknown>,
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      jsonBody = payload;
      return res;
    },
    setHeader(name: string, value: string) {
      responseHeaders[name.toLowerCase()] = value;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => jsonBody,
    getHeader: (name: string) => responseHeaders[name.toLowerCase()],
  };
}

async function runMiddleware(
  mw: ReturnType<typeof createAiAuthMiddleware>,
  req: Request,
) {
  const mock = createMockRes();
  const next = vi.fn() as unknown as NextFunction;
  await mw(req, mock.res, next);
  return {
    ...mock,
    nextCalled: (next as unknown as ReturnType<typeof vi.fn>).mock.calls.length > 0,
  };
}

const makeMember = (
  uid: string,
  role: OrgMember['role'],
  status: OrgMember['status'] = 'ativo',
): OrgMember => ({
  uid,
  displayName: `Usuário ${uid}`,
  email: `${uid}@exemplo.local`,
  role,
  status,
});

describe('Segurança das rotas /api/ai/* (middleware e utilitários)', () => {
  it('valida extração de Bearer token, IDs Firestore e parsing seguro de JSON', () => {
    expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(extractBearerToken('Basic 123')).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
    expect(isValidFirestoreId('org_abc-123')).toBe(true);
    expect(isValidFirestoreId('../hack')).toBe(false);
    expect(isValidFirestoreId('')).toBe(false);
    expect(safeParseJsonObject('{"sections":[]}')).toEqual({ sections: [] });
    expect(safeParseJsonObject('não é json')).toBeNull();
    expect(safeParseJsonObject('[1,2,3]')).toBeNull();
  });

  it('retorna 401 para usuário não autenticado', async () => {
    const mw = createAiAuthMiddleware({
      allowedRoles: ['admin', 'revisor', 'profissional', 'avaliador', 'perito'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      verifyToken: vi.fn(),
      lookupMember: vi.fn(),
    });

    const result = await runMiddleware(mw, createMockReq({ body: { orgId: 'org_1' } }));
    expect(result.nextCalled).toBe(false);
    expect(result.getStatus()).toBe(401);
  });

  it('retorna 401 para token inválido ou expirado', async () => {
    const mw = createAiAuthMiddleware({
      allowedRoles: ['admin', 'revisor'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      verifyToken: vi.fn().mockRejectedValue(new Error('expired')),
      lookupMember: vi.fn(),
    });

    const result = await runMiddleware(
      mw,
      createMockReq({ authorization: 'Bearer invalid', body: { orgId: 'org_1' } }),
    );
    expect(result.nextCalled).toBe(false);
    expect(result.getStatus()).toBe(401);
  });

  it('retorna 403 para usuário de outra organização (sem vínculo ativo)', async () => {
    const caller: VerifiedCaller = {
      uid: 'uid_outsider',
      email: 'out@exemplo.local',
      emailVerified: true,
      idToken: 'tok_out',
    };
    const lookup: MemberLookupResult = {
      ok: false,
      status: 403,
      error: 'Acesso negado: usuário sem vínculo ativo com esta organização.',
    };
    const mw = createAiAuthMiddleware({
      allowedRoles: ['admin', 'revisor', 'profissional', 'avaliador', 'perito'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      verifyToken: vi.fn().mockResolvedValue(caller),
      lookupMember: vi.fn().mockResolvedValue(lookup),
    });

    const result = await runMiddleware(
      mw,
      createMockReq({ authorization: 'Bearer tok_out', body: { orgId: 'org_other' } }),
    );
    expect(result.nextCalled).toBe(false);
    expect(result.getStatus()).toBe(403);
  });

  it('retorna 400 para orgId ausente ou inválido', async () => {
    const caller: VerifiedCaller = {
      uid: 'uid_ok',
      email: 'ok@exemplo.local',
      emailVerified: true,
      idToken: 'tok_ok',
    };
    const mw = createAiAuthMiddleware({
      allowedRoles: ['admin'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      verifyToken: vi.fn().mockResolvedValue(caller),
      lookupMember: vi.fn(),
    });

    const result = await runMiddleware(
      mw,
      createMockReq({ authorization: 'Bearer tok_ok', body: { orgId: '../invalido' } }),
    );
    expect(result.nextCalled).toBe(false);
    expect(result.getStatus()).toBe(400);
  });

  it('retorna 403 quando colaborador tenta acessar /api/ai/assist ou não-admin tenta /api/ai/analyze-template', async () => {
    const caller: VerifiedCaller = {
      uid: 'uid_colab',
      email: 'colab@exemplo.local',
      emailVerified: true,
      idToken: 'tok_colab',
    };
    const assistMw = createAiAuthMiddleware({
      allowedRoles: ['admin', 'revisor', 'profissional', 'avaliador', 'perito'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      verifyToken: vi.fn().mockResolvedValue(caller),
      lookupMember: vi.fn().mockResolvedValue({ ok: true, role: 'colaborador' }),
    });

    const r1 = await runMiddleware(
      assistMw,
      createMockReq({ authorization: 'Bearer tok_colab', body: { orgId: 'org_1' } }),
    );
    expect(r1.nextCalled).toBe(false);
    expect(r1.getStatus()).toBe(403);

    const templateMw = createAiAuthMiddleware({
      allowedRoles: ['admin'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      verifyToken: vi.fn().mockResolvedValue(caller),
      lookupMember: vi.fn().mockResolvedValue({ ok: true, role: 'revisor' }),
    });
    const r2 = await runMiddleware(
      templateMw,
      createMockReq({ authorization: 'Bearer tok_colab', body: { orgId: 'org_1' } }),
    );
    expect(r2.nextCalled).toBe(false);
    expect(r2.getStatus()).toBe(403);
  });

  it('permite revisor/perito/admin válidos em /api/ai/assist e aplica rate limit 429', async () => {
    const caller: VerifiedCaller = {
      uid: 'uid_rev',
      email: 'rev@exemplo.local',
      emailVerified: true,
      idToken: 'tok_rev',
    };
    const mw = createAiAuthMiddleware({
      allowedRoles: ['admin', 'revisor', 'profissional', 'avaliador', 'perito'],
      limiter: createSlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
      verifyToken: vi.fn().mockResolvedValue(caller),
      lookupMember: vi.fn().mockResolvedValue({ ok: true, role: 'revisor' }),
    });

    const req = createMockReq({ authorization: 'Bearer tok_rev', body: { orgId: 'org_1' } });
    const first = await runMiddleware(mw, req);
    const second = await runMiddleware(mw, req);
    const third = await runMiddleware(mw, req);

    expect(first.nextCalled).toBe(true);
    expect(second.nextCalled).toBe(true);
    expect(third.nextCalled).toBe(false);
    expect(third.getStatus()).toBe(429);
    expect(Number(third.getHeader('retry-after'))).toBeGreaterThanOrEqual(1);
  });
});

describe('Governança administrativa e proteção do último administrador', () => {
  it('bloqueia rebaixamento ou suspensão do último administrador ativo', () => {
    const soloAdmin = [makeMember('adm1', 'admin', 'ativo'), makeMember('rev1', 'revisor', 'ativo')];
    expect(countActiveAdmins(soloAdmin)).toBe(1);

    const demote = evaluateMemberChange(soloAdmin, 'adm_other', 'adm1', 'revisor', 'ativo');
    expect(demote.allowed).toBe(false);
    expect(demote.reason).toContain('último administrador ativo');

    const suspend = evaluateMemberChange(soloAdmin, 'adm_other', 'adm1', 'admin', 'suspenso');
    expect(suspend.allowed).toBe(false);
    expect(suspend.reason).toContain('último administrador ativo');
  });

  it('bloqueia auto-rebaixamento ou auto-suspensão pelo próprio administrador', () => {
    const twoAdmins = [makeMember('adm1', 'admin', 'ativo'), makeMember('adm2', 'admin', 'ativo')];
    const selfDemote = evaluateMemberChange(twoAdmins, 'adm1', 'adm1', 'revisor', 'ativo');
    expect(selfDemote.allowed).toBe(false);
    expect(selfDemote.reason).toContain('próprio papel');
  });

  it('permite administrador gerenciar outro membro e rebaixar outro admin quando há >= 2 ativos', () => {
    const twoAdmins = [
      makeMember('adm1', 'admin', 'ativo'),
      makeMember('adm2', 'admin', 'ativo'),
      makeMember('per1', 'perito', 'ativo'),
    ];
    expect(evaluateMemberChange(twoAdmins, 'adm1', 'adm2', 'revisor', 'ativo')).toEqual({
      allowed: true,
      isSensitive: true,
    });
    expect(evaluateMemberChange(twoAdmins, 'adm1', 'per1', 'avaliador', 'ativo')).toEqual({
      allowed: true,
      isSensitive: true,
    });
  });
});

describe('Alinhamento estático entre firestore.rules e rbac.ts (complementar ao Emulator)', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('mantém negação por padrão e restringe emissão/retificação e versões a revisor/admin', () => {
    expect(rulesText).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);

    const reportBlock = rulesText.slice(rulesText.indexOf('match /reports/{reportId}'));
    expect(reportBlock).toContain("incoming().status in ['rascunho', 'em_revisao']");
    expect(reportBlock).toContain('incoming().locked == false');
    expect(reportBlock).toContain('incoming().activeVersion == existing().activeVersion + 1');

    const versionsBlock = reportBlock.slice(reportBlock.indexOf('match /versions/{versionId}'));
    expect(versionsBlock).toContain('isReviewerOrAdmin(orgId)');
    expect(versionsBlock).not.toContain('canWriteTechnical(orgId)');

    expect(hasPermission('colaborador', 'reports.approve_issue')).toBe(false);
    expect(hasPermission('perito', 'reports.approve_issue')).toBe(false);
    expect(hasPermission('profissional', 'reports.rectify')).toBe(false);
    expect(hasPermission('revisor', 'reports.approve_issue')).toBe(true);
    expect(hasPermission('admin', 'members.manage')).toBe(true);
  });

  it('restringe amostras e cálculos a canWriteValuation (excluindo perito e colaborador)', () => {
    expect(rulesText).toMatch(
      /function canWriteValuation\(orgId\)[\s\S]*?\['admin', 'profissional', 'avaliador', 'revisor'\]/,
    );
    const samplesBlock = rulesText.slice(
      rulesText.indexOf('match /samples/{sampleId}'),
      rulesText.indexOf('match /inspections/{inspectionId}'),
    );
    expect(samplesBlock).toContain('canWriteValuation(orgId)');
    expect(samplesBlock).not.toContain('canWriteTechnical(orgId)');
    expect(hasPermission('perito', 'valuation.execute')).toBe(false);
    expect(hasPermission('colaborador', 'valuation.execute')).toBe(false);
  });

  it('protege auto-rebaixamento de admin e valida actorEmail em auditLogs', () => {
    expect(rulesText).toContain(
      'memberUid != request.auth.uid || (incoming().role == existing().role && incoming().status == existing().status)',
    );
    expect(rulesText).toContain('data.actorEmail == request.auth.token.email');
  });
});
