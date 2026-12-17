import { NextRequest, NextResponse } from "next/server";

export const MAX_TEXT_LENGTH = 50_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 40;
const MAX_TRACKED_IPS = 2_000;

const requestLog = new Map<string, number[]>();

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function pruneStaleEntries(cutoff: number): void {
  if (requestLog.size <= MAX_TRACKED_IPS) return;
  for (const [ip, timestamps] of requestLog) {
    const fresh = timestamps.filter((ts) => ts > cutoff);
    if (fresh.length === 0) {
      requestLog.delete(ip);
    } else {
      requestLog.set(ip, fresh);
    }
  }
}

/**
 * Applies a lightweight per-IP sliding-window rate limit for API routes.
 * Returns a 429 NextResponse when exceeded, or null when allowed.
 */
export function enforceRateLimit(
  request: NextRequest,
  now = Date.now()
): NextResponse | null {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  pruneStaleEntries(cutoff);

  const ip = getClientIp(request);
  const recent = (requestLog.get(ip) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((recent[0] + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    return NextResponse.json(
      {
        error:
          "Muitas requisições em pouco tempo. Aguarde alguns segundos e tente novamente.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSec) },
      }
    );
  }

  recent.push(now);
  requestLog.set(ip, recent);
  return null;
}

/**
 * Parses JSON request body safely, returning a 400 response on malformed JSON.
 */
export async function parseJsonBody<T>(
  request: NextRequest
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  try {
    const data = (await request.json()) as T;
    if (!data || typeof data !== "object") {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Corpo da requisição inválido." },
          { status: 400 }
        ),
      };
    }
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "JSON inválido na requisição." },
        { status: 400 }
      ),
    };
  }
}

/**
 * Validates that the input text is a non-empty string within MAX_TEXT_LENGTH.
 */
export function validateTextInput(
  rawText: unknown,
  emptyMessage: string
): { ok: true; text: string } | { ok: false; response: NextResponse } {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return {
      ok: false,
      response: NextResponse.json({ error: emptyMessage }, { status: 400 }),
    };
  }

  if (rawText.length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `O texto excede o limite máximo de ${MAX_TEXT_LENGTH.toLocaleString("pt-BR")} caracteres.`,
        },
        { status: 413 }
      ),
    };
  }

  return { ok: true, text: rawText };
}
