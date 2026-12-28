import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "clareza_session";
export const SESSION_SECONDS = 8 * 60 * 60;

const sha256 = (value: string) => createHash("sha256").update(value).digest();
const same = (left: string, right: string) => timingSafeEqual(sha256(left), sha256(right));

function authSecret() {
  const secret = process.env.SESSION_SECRET;
  const password = process.env.APP_ACCESS_PASSWORD;
  if (!secret || secret.trim().length < 32 || !password || password.trim().length < 12) return null;
  return createHmac("sha256", secret).update(sha256(password)).digest();
}

export function authConfigured() {
  return authSecret() !== null;
}

export function passwordMatches(candidate: string) {
  const password = process.env.APP_ACCESS_PASSWORD;
  return password !== undefined && same(candidate, password);
}

function sign(key: Buffer, purpose: string, payload: string) {
  return createHmac("sha256", key).update(purpose + "\0" + payload).digest("base64url");
}

export function createSession() {
  const key = authSecret();
  if (!key) throw new Error("Access is not configured");
  const payload = randomBytes(24).toString("base64url") + "." + (Math.floor(Date.now() / 1000) + SESSION_SECONDS);
  return payload + "." + sign(key, "session", payload);
}

export function sessionId(cookie?: string) {
  if (!cookie || !/^[\w-]{32}\.\d{10}\.[\w-]{43}$/.test(cookie)) return null;
  const key = authSecret();
  const [id, expiry, signature] = cookie.split(".");
  if (!key || !signature || Number(expiry) <= Date.now() / 1000) return null;
  return same(signature, sign(key, "session", id + "." + expiry)) ? id : null;
}

export function signBatch(activeSession: string, result: unknown) {
  const key = authSecret();
  if (!key) throw new Error("Access is not configured");
  return sign(key, "batch", JSON.stringify([activeSession, result]));
}

export function checkBatch(activeSession: string, result: unknown, proof: string) {
  return same(proof, signBatch(activeSession, result));
}
