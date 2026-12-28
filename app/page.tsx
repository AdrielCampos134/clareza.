import { cookies } from "next/headers";
import { Dashboard } from "@/components/dashboard";
import { Login } from "@/components/login";
import { authConfigured, sessionId, SESSION_COOKIE } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function Page() {
  const session = sessionId((await cookies()).get(SESSION_COOKIE)?.value);
  return session ? <Dashboard /> : <Login configured={authConfigured()} />;
}
