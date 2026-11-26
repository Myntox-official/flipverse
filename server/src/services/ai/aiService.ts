import { RATE_LIMITS } from '../../config/rbac.js';
import { AuthError, ForbiddenError, NotFoundError, RateLimitError, ValidationError } from '../../errors/AppError.js';
import {
  callCloudflareAI,
  isCloudflareAIConfigured,
  retrieveVectorContext
} from '../../integrations/cloudflareAi.js';
import { logger } from '../../lib/logger.js';
import { checkServerRateLimit } from '../../lib/rateLimiter.js';
import { flipbookRepository } from '../../repositories/flipbookRepository.js';
import type { AuthContext } from '../../types/index.js';
import { sha256 } from '../../utils/crypto.js';
import {
  askHeuristicQuestion,
  extractJsonFromText,
  generateHeuristicSummary,
  parseContextPages,
  type PageContent,
  type PublicationAnswer,
  type PublicationSummary
} from '../../utils/text.js';
import { canManageFlipbook, hasUnlockedBookReadAccess } from '../flipbooks/permissionService.js';

export {
  askHeuristicQuestion,
  generateHeuristicSummary,
  isCloudflareAIConfigured,
  parseContextPages,
  type PageContent,
  type PublicationAnswer,
  type PublicationSummary
};

const aiSummaryCache = new Map<string, PublicationSummary>();

export async function generatePublicationSummary(text: string, flipbookId?: string): Promise<PublicationSummary> {
  if (!text || !text.trim()) {
    return {
      summary: 'No text content available in this publication.',
      keyTakeaways: ['Visual document format without extracted text.'],
      readingTimeMinutes: 1
    };
  }

  const cacheKey = flipbookId ? `${flipbookId}:${sha256(text).slice(0, 16)}` : null;
  if (cacheKey) {
    const cached = aiSummaryCache.get(cacheKey);
    if (cached) return cached;
  }

  let result: PublicationSummary | null = null;

  if (isCloudflareAIConfigured()) {
    try {
      const truncatedText = text.length > 25000 ? text.slice(0, 25000) + '... [truncated]' : text;
      const systemPrompt = `You are an expert publication analyst. Given the text of a publication, analyze its contents and generate:
1. "summary": A concise, engaging, executive summary paragraph (2-4 sentences).
2. "keyTakeaways": An array of 3 to 5 clear, insightful bullet points.
3. "readingTimeMinutes": An integer estimating the reading time in minutes (based on 200 words per minute).

Respond ONLY with a valid JSON object matching this schema without any markdown wrapping or explanation:
{
  "summary": "...",
  "keyTakeaways": ["...", "..."],
  "readingTimeMinutes": 3
}`;

      const raw = await callCloudflareAI(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Publication Content:\n\n${truncatedText}` }
        ],
        1024,
        0.2
      );

      const parsed = extractJsonFromText(raw);
      if (
        typeof parsed.summary === 'string' &&
        Array.isArray(parsed.keyTakeaways) &&
        typeof parsed.readingTimeMinutes === 'number'
      ) {
        result = {
          summary: parsed.summary.trim(),
          keyTakeaways: parsed.keyTakeaways.map((item: unknown) => String(item).trim()).filter(Boolean),
          readingTimeMinutes: Math.max(1, Math.round(parsed.readingTimeMinutes))
        };
      }
    } catch (err: unknown) {
      logger.warn('aiService', 'Cloudflare summary generation failed, using heuristic fallback', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  if (!result) {
    result = generateHeuristicSummary(text);
  }

  if (cacheKey) {
    if (aiSummaryCache.size > 500) aiSummaryCache.clear();
    aiSummaryCache.set(cacheKey, result);
  }
  return result;
}

export async function askPublicationQuestion(
  context: string,
  question: string,
  flipbookId?: string
): Promise<PublicationAnswer> {
  if (!question || !question.trim()) {
    return {
      answer: 'Please enter a question to ask about this publication.',
      relevantPages: []
    };
  }

  let effectiveContext = context;
  if (flipbookId && isCloudflareAIConfigured()) {
    const vectorContext = await retrieveVectorContext(flipbookId, question);
    if (vectorContext) effectiveContext = vectorContext;
  }

  if (!effectiveContext || !effectiveContext.trim()) {
    return {
      answer: 'No publication content was provided to answer this question.',
      relevantPages: []
    };
  }

  if (isCloudflareAIConfigured()) {
    try {
      const truncatedContext =
        effectiveContext.length > 25000 ? effectiveContext.slice(0, 25000) + '... [truncated]' : effectiveContext;
      const systemPrompt = `You are an intelligent reading assistant for an interactive flipbook.
Answer the user's question accurately based STRICTLY on the publication context provided.
The context includes page markers like [Page X] or --- Page X ---.
Identify which page numbers directly support or contain the answer, and include them in "relevantPages" as an array of integers.

Respond ONLY with a valid JSON object matching this schema without any markdown wrapping:
{
  "answer": "Direct, informative answer to the user's question.",
  "relevantPages": [1, 2]
}`;

      const raw = await callCloudflareAI(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: `Publication Content:\n${truncatedContext}\n\nUser Question:\n${question.trim()}` }
        ],
        1024,
        0.2
      );

      try {
        const parsed = extractJsonFromText(raw);
        if (typeof parsed.answer === 'string') {
          const relevantPages = Array.isArray(parsed.relevantPages)
            ? parsed.relevantPages.map((p: unknown) => parseInt(String(p), 10)).filter((p: number) => !isNaN(p) && p > 0)
            : [];
          return {
            answer: parsed.answer.trim(),
            relevantPages: Array.from(new Set<number>(relevantPages)).sort((a: number, b: number) => a - b)
          };
        }
      } catch {
        const pageMatches = raw.match(/(?:page|p\.)\s*(\d+)/gi);
        const pages: number[] = [];
        if (pageMatches) {
          for (const m of pageMatches) {
            const num = parseInt(m.replace(/\D/g, ''), 10);
            if (!isNaN(num)) pages.push(num);
          }
        }
        return {
          answer: raw,
          relevantPages: Array.from(new Set<number>(pages)).sort((a: number, b: number) => a - b)
        };
      }
    } catch (err: unknown) {
      logger.warn('aiService', 'Cloudflare Q&A failed, using heuristic fallback', {
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  return askHeuristicQuestion(context, question);
}

async function assertAiAccessAndQuota(
  id: string,
  ipHash: string,
  cookieHeader: string | undefined,
  auth: AuthContext
) {
  if (!auth.authenticated) {
    const pubIpRl = checkServerRateLimit(
      `ai-pub-ip:${ipHash}:${id}`,
      RATE_LIMITS.aiPublicIpBook.max,
      RATE_LIMITS.aiPublicIpBook.windowSeconds
    );
    const pubBookRl = checkServerRateLimit(
      `ai-pub-book:${id}`,
      RATE_LIMITS.aiPublicGlobalBook.max,
      RATE_LIMITS.aiPublicGlobalBook.windowSeconds
    );
    if (!pubIpRl.allowed || !pubBookRl.allowed) {
      throw new RateLimitError(
        'Public AI rate limit exceeded. Sign in or try again later.',
        Math.max(pubIpRl.retryAfterSeconds, pubBookRl.retryAfterSeconds)
      );
    }
  } else {
    const rl = checkServerRateLimit(`ai:${ipHash}`, RATE_LIMITS.aiAuthIp.max, RATE_LIMITS.aiAuthIp.windowSeconds);
    if (!rl.allowed) {
      throw new RateLimitError('AI rate limit exceeded. Please slow down.', rl.retryAfterSeconds);
    }
  }

  const flipbook = flipbookRepository.findById(id);
  if (!flipbook) throw new NotFoundError('Flipbook not found');

  const isManager = await canManageFlipbook(auth, flipbook);
  if (!isManager && !(await hasUnlockedBookReadAccess(cookieHeader, flipbook, auth))) {
    if (!auth.authenticated) throw new AuthError('Access denied to this publication.');
    throw new ForbiddenError('Access denied to this publication.');
  }
  if (!isManager && flipbook.allowAiAssistant === false) {
    throw new ForbiddenError('AI Assistant is disabled for this publication.');
  }
  return flipbook;
}

export async function summarizeFlipbookForRequest(
  id: string,
  ipHash: string,
  cookieHeader: string | undefined,
  auth: AuthContext
): Promise<PublicationSummary> {
  const flipbook = await assertAiAccessAndQuota(id, ipHash, cookieHeader, auth);
  const fullText = flipbook.pages.map((p) => `[Page ${p.pageNumber}]\n${p.text || ''}`).join('\n\n');
  return generatePublicationSummary(fullText, id);
}

export async function chatFlipbookForRequest(
  id: string,
  question: unknown,
  ipHash: string,
  cookieHeader: string | undefined,
  auth: AuthContext
): Promise<PublicationAnswer> {
  if (!question || typeof question !== 'string') {
    throw new ValidationError('Question is required');
  }
  const flipbook = await assertAiAccessAndQuota(id, ipHash, cookieHeader, auth);
  const fullText = flipbook.pages.map((p) => `[Page ${p.pageNumber}]\n${p.text || ''}`).join('\n\n');
  return askPublicationQuestion(fullText, question, id);
}
