import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clientIp, errorResponse, HttpError, rateLimit, readJson, requireSameOrigin } from "@/lib/server/http";
import { authConfigured, createSession, passwordMatches, SESSION_COOKIE, SESSION_SECONDS } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 10;

const inputSchema = z.strictObject({ password: z.string().min(1).max(512) });

function sessionResponse(request: NextRequest, value: string, maxAge: number) {
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(SESSION_COOKIE, value, {
    maxAge, path: "/", httpOnly: true, sameSite: "strict",
    secure: process.env.VERCEL === "1" || request.nextUrl.protocol === "https:",
  });
  return response;
}

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    if (!authConfigured()) throw new HttpError(503, "auth_config", "O acesso ainda precisa ser configurado no servidor.");
    rateLimit("login:" + clientIp(request), 6, 300);
    rateLimit("login:global", 80, 300);
    const { input } = await readJson(request, 4_096);
    const result = inputSchema.safeParse(input);
    if (!result.success || !passwordMatches(result.data.password)) {
      throw new HttpError(401, "password", "Senha incorreta. Confira e tente novamente.");
    }
    return sessionResponse(request, createSession(), SESSION_SECONDS);
  } catch (error) {
    return errorResponse(error);
  }
}

export function DELETE(request: NextRequest) {
  try {
    requireSameOrigin(request);
    return sessionResponse(request, "", 0);
  } catch (error) {
    return errorResponse(error);
  }
}
