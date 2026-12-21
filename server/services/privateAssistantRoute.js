import { createClient } from "@supabase/supabase-js";
import process from "node:process";
import { createPrivateAssistantHandler } from "./privateAssistantService.js";

const handler = createPrivateAssistantHandler({
  async authenticate(token) {
    const url = String(process.env.SUPABASE_URL || "").trim();
    const secret = String(process.env.SUPABASE_SECRET_KEY || "").trim();
    if (!url || !secret) return null;
    const client = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.auth.getUser(token);
    return error ? null : data?.user || null;
  },
});

// Adapt the existing Vercel AI function's Web Request/Response interface.
// Keep this outside /api so the deployment does not gain a function slot.
export async function privateAssistantRoute(request) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" });
  let status = 200;
  if (Number(request.headers.get("content-length")) > 200000) {
    headers.set("Cache-Control", "private, no-store");
    return new Response(JSON.stringify({ error: "Request is too large." }), { status: 413, headers });
  }
  let body;
  try { body = request.method === "POST" ? await request.text() : undefined; }
  catch { body = null; }
  if (body?.length > 60000) {
    headers.set("Cache-Control", "private, no-store");
    return new Response(JSON.stringify({ error: "Request is too large." }), { status: 413, headers });
  }
  return handler({ method: request.method, headers: { authorization: request.headers.get("authorization") }, body }, {
    setHeader(name, value) { headers.set(name, value); },
    status(code) { status = code; return this; },
    json(payload) { return new Response(JSON.stringify(payload), { status, headers }); },
  });
}
