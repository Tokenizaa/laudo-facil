import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  createAiAuthMiddleware,
  createSlidingWindowRateLimiter,
  safeParseJsonObject,
  type AiAuthContext,
} from './src/server/aiSecurity';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no ambiente do servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ENGINEERING_SYSTEM_INSTRUCTION = `
Você é o Assistente Técnico da plataforma BaseTécnica, especializado em apoio à organização documental e redação técnica para engenharia de avaliações (ABNT NBR 14653-1, 14653-2, 14653-3) e vistorias/perícias de engenharia (ABNT NBR 13752).

REGRAS INEGOCIÁVEIS:
1. Trabalhe EXCLUSIVAMENTE com os dados fornecidos pelo usuário nesta requisição.
2. NUNCA invente amostras de mercado, preços, coordenadas, áreas, medições, idades aparentes, datas ou resultados estatísticos.
3. NUNCA fabrique referências normativas, números de itens ou textos literais de normas ABNT. Se precisar citar norma, indique que o profissional deve conferir a edição vigente diretamente na fonte oficial.
4. NUNCA transforme hipóteses em constatações ou conclusões definitivas. Separe explicitamente "Constatação (fato informado)" de "Hipótese técnica (a verificar)".
5. NUNCA aprove laudos, declare conformidade normativa integral ou assuma responsabilidade técnica.
6. Responda sempre em português brasileiro técnico, objetivo, claro e revisável pelo profissional habilitado (CREA/CAU).
7. Ao final de qualquer sugestão de redação ou análise, lembre brevemente em uma linha que o texto requer revisão e validação do responsável técnico.
`.trim();

const aiAssistAuth = createAiAuthMiddleware({
  allowedRoles: ['admin', 'revisor', 'profissional', 'avaliador', 'perito'],
  limiter: createSlidingWindowRateLimiter({ maxRequests: 20, windowMs: 60_000 }),
});

const aiTemplateAuth = createAiAuthMiddleware({
  allowedRoles: ['admin'],
  limiter: createSlidingWindowRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
});

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'basetecnica', timestamp: new Date().toISOString() });
  });

  // Technical AI assistant (strictly server-side, authenticated, org/RBAC-checked & rate-limited)
  app.post('/api/ai/assist', aiAssistAuth, async (req: Request, res: Response) => {
    try {
      const authCtx = res.locals.aiAuth as AiAuthContext | undefined;
      if (!authCtx) {
        res.status(401).json({ error: 'Contexto de autenticação ausente.' });
        return;
      }

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const task = typeof body.task === 'string' ? body.task : undefined;
      const context =
        body.context && typeof body.context === 'object' && !Array.isArray(body.context)
          ? (body.context as Record<string, unknown>)
          : undefined;
      const prompt = typeof body.prompt === 'string' ? body.prompt : undefined;

      if (!prompt || prompt.trim().length === 0) {
        res.status(400).json({ error: 'Informe uma solicitação para o assistente.' });
        return;
      }

      if (prompt.length > 6000) {
        res.status(400).json({ error: 'A solicitação excede o limite de 6.000 caracteres.' });
        return;
      }

      const ai = getGeminiClient();
      const allowedTasks: Record<string, string> = {
        redigir_descricao: 'Apoio à redação técnica da descrição do imóvel com base apenas nos dados informados.',
        organizar_amostras: 'Organização e verificação de inconsistências nos dados de mercado fornecidos (sem inventar amostras).',
        classificar_ocorrencia: 'Sugestão revisável de classificação de ocorrência/patologia mantendo distinção entre constatação e hipótese.',
        verificar_lacunas: 'Auditoria de informações ausentes e potenciais inconsistências documentais no trabalho informado.',
        rascunhar_conclusao: 'Apoio à estruturação de minuta de conclusão técnica sem emitir veredito definitivo.',
        livre: 'Apoio técnico contextualizado exclusivamente nos dados enviados.',
      };

      const taskLabel = allowedTasks[task ?? 'livre'] ?? allowedTasks.livre;
      const safeContext = context ? JSON.stringify(context).slice(0, 12000) : '{}';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: ENGINEERING_SYSTEM_INSTRUCTION,
        input: [
          `Tarefa solicitada: ${taskLabel}`,
          `Dados fornecidos pelo profissional (fonte exclusiva):\n${safeContext}`,
          `Instrução do profissional:\n${prompt.trim()}`,
        ].join('\n\n'),
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const output = interaction.output_text?.trim();
      if (!output) {
        res.status(502).json({ error: 'O assistente não retornou texto para a solicitação.' });
        return;
      }

      res.json({
        text: output,
        disclaimer: 'Sugestão gerada exclusivamente a partir dos dados informados. Revisão obrigatória do responsável técnico (CREA/CAU).',
      });
    } catch (error: unknown) {
      console.error('Erro em /api/ai/assist:', error);
      const message = error instanceof Error ? error.message : 'Erro ao processar solicitação de IA.';
      if (message.includes('API_KEY') || message.includes('GEMINI_API_KEY') || message.includes('PERMISSION_DENIED')) {
        res.status(502).json({ error: 'Serviço de assistência indisponível. Verifique a configuração de credenciais no servidor.' });
        return;
      }
      res.status(500).json({ error: 'Não foi possível concluir a assistência técnica no momento.' });
    }
  });

  // Custom Template Blueprint Analyzer (admin-only, authenticated, org/RBAC-checked & rate-limited)
  app.post('/api/ai/analyze-template', aiTemplateAuth, async (req: Request, res: Response) => {
    try {
      const authCtx = res.locals.aiAuth as AiAuthContext | undefined;
      if (!authCtx) {
        res.status(401).json({ error: 'Contexto de autenticação ausente.' });
        return;
      }

      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const rawText = typeof body.rawText === 'string' ? body.rawText : undefined;
      const documentName = typeof body.documentName === 'string' ? body.documentName : undefined;
      const targetModality = typeof body.targetModality === 'string' ? body.targetModality : undefined;

      if (!rawText || rawText.trim().length < 20) {
        res.status(400).json({ error: 'Cole ao menos 20 caracteres de texto extraído do documento para análise estrutural.' });
        return;
      }

      if (rawText.length > 24000) {
        res.status(400).json({ error: 'O texto enviado excede o limite de 24.000 caracteres.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'Extraia a estrutura de capítulos e campos de um documento técnico enviado pelo usuário. NÃO invente cláusulas normativas nem altere o conteúdo técnico. Retorne apenas JSON válido conforme o esquema.',
        input: `Documento: ${String(documentName || 'Sem nome').slice(0, 120)}\nModalidade alvo: ${String(targetModality || 'avaliacao_urbana').slice(0, 60)}\n\nTexto extraído:\n${rawText.slice(0, 12000)}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedName: { type: 'string' },
              sections: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    number: { type: 'string' },
                    title: { type: 'string' },
                    content: { type: 'string' },
                    required: { type: 'boolean' },
                  },
                  required: ['number', 'title', 'content'],
                },
              },
              notes: { type: 'string' },
            },
            required: ['suggestedName', 'sections', 'notes'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const rawJson = interaction.output_text?.trim() || '';
      const parsed = safeParseJsonObject(rawJson);
      if (!parsed || !Array.isArray(parsed.sections)) {
        res.status(502).json({ error: 'O serviço de IA retornou uma estrutura inválida. Tente novamente.' });
        return;
      }
      res.json({ proposal: parsed });
    } catch (error: unknown) {
      console.error('Erro em /api/ai/analyze-template:', error);
      const message = error instanceof Error ? error.message : '';
      if (message.includes('API_KEY') || message.includes('GEMINI_API_KEY') || message.includes('PERMISSION_DENIED')) {
        res.status(502).json({ error: 'Serviço de análise indisponível. Verifique a configuração de credenciais no servidor.' });
        return;
      }
      res.status(500).json({ error: 'Falha ao analisar estrutura do documento.' });
    }
  });

  if (!isProduction) {
    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // Vite 8 middlewareMode still emits /@vite/client that tries ws://host:24678 even when hmr/ws are false.
    // Serve a WebSocket-free client shim preserving style injection and HMR context APIs.
    const viteClientShim = `
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const search = (url.match(/\\?([^#]*)/) || [])[1] || '';
  const hash = (url.match(/(#.*)$/) || [])[1] || '';
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search : ''}\${hash}\`;
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}

export class ErrorOverlay {}
`.trim();

    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(viteClientShim);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BaseTécnica server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
