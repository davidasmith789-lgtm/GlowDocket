import process from "node:process";

export const PRIVATE_ASSISTANT_MODEL = "gpt-5-mini";
const MAX_MESSAGES = 7;
const MAX_USER_LENGTH = 3000;
const MAX_ASSISTANT_LENGTH = 10000;
const INSTRUCTIONS = "You are GlowDocket's private AI assistant. Help with studying, planning, explanations, writing, and general questions. Be accurate, clear, and appropriately concise. Support learning and respect school rules. Be honest about uncertainty, and never imply you have access to the user's ChatGPT account, saved chats, planner, files, internet, or additional tools. Do not request passwords, session tokens, or API keys. Use plain text with readable headings and lists.";

const normalizedEmail = (value) => String(value || "").trim().toLowerCase();

export function canAccessPrivateAssistant(user, allowedEmail) {
  const owner = normalizedEmail(allowedEmail);
  return Boolean(owner && user?.id && user.email_confirmed_at && normalizedEmail(user.email) === owner);
}

export function validateMessages(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES || messages.length % 2 !== 1) return null;
  const clean = [];
  for (const [index, message] of messages.entries()) {
    const role = index % 2 === 0 ? "user" : "assistant";
    if (!message || message.role !== role || typeof message.content !== "string") return null;
    const content = message.content.trim();
    const limit = role === "user" ? MAX_USER_LENGTH : MAX_ASSISTANT_LENGTH;
    if (!content || content.length > limit) return null;
    clean.push({ role, content });
  }
  return clean;
}

// An additional, best-effort per-function-instance guard. Configure a dedicated
// API project with its own usage limits; this is not a distributed spend limit.
export function createRequestGuard(now = Date.now) {
  let requests = [];
  return () => {
    const time = now();
    requests = requests.filter((previous) => previous > time - 86400000);
    if (requests.length >= 100 || requests.filter((previous) => previous > time - 60000).length >= 8) return false;
    requests.push(time);
    return true;
  };
}

export function extractReply(payload) {
  const messages = Array.isArray(payload?.output) ? payload.output : [];
  return messages.filter((item) => item?.type === "message" && item.role === "assistant")
    .flatMap((item) => Array.isArray(item.content) ? item.content : [])
    .map((part) => part?.type === "output_text" ? part.text : part?.type === "refusal" ? part.refusal : "")
    .filter((part) => typeof part === "string" && part.trim())
    .join("\n\n").trim().slice(0, MAX_ASSISTANT_LENGTH);
}

export function createPrivateAssistantHandler({ authenticate, env = process.env, fetchImpl = globalThis.fetch, allowRequest = createRequestGuard() }) {
  return async function privateAssistant(req, res) {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method not allowed." });
    }

    const token = /^Bearer\s+(\S+)$/i.exec(String(req.headers?.authorization || ""))?.[1];
    if (!token) return res.status(401).json({ error: "Sign in to continue." });
    if (!normalizedEmail(env.PRIVATE_ASSISTANT_EMAIL)) return res.status(404).json({ error: "Not found." });

    let user;
    try { user = await authenticate(token); }
    catch { return res.status(401).json({ error: "Sign in again to continue." }); }
    if (!user) return res.status(401).json({ error: "Sign in again to continue." });
    if (!canAccessPrivateAssistant(user, env.PRIVATE_ASSISTANT_EMAIL)) return res.status(404).json({ error: "Not found." });

    let body;
    try { body = typeof req.body === "string" ? JSON.parse(req.body) : req.body; }
    catch { return res.status(400).json({ error: "Invalid request." }); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "Invalid request." });

    const apiKey = String(env.PRIVATE_ASSISTANT_OPENAI_API_KEY || "").trim();
    if (body.action === "status") return res.status(200).json({ enabled: true, configured: Boolean(apiKey) });
    if (body.action !== "chat") return res.status(400).json({ error: "Invalid request." });
    if (!apiKey) return res.status(503).json({ error: "The assistant still needs to be configured." });
    const input = validateMessages(body.messages);
    if (!input) return res.status(400).json({ error: "The message or conversation is too long or invalid." });
    if (!allowRequest()) return res.status(429).json({ error: "Assistant request limit reached. Try again later." });

    try {
      const response = await fetchImpl("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: PRIVATE_ASSISTANT_MODEL,
          instructions: INSTRUCTIONS,
          input,
          store: false,
          reasoning: { effort: "minimal" },
          max_output_tokens: 1800,
          tools: [],
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!response.ok) return res.status(502).json({ error: "The AI service is temporarily unavailable. Try again later." });
      const payload = await response.json();
      const reply = extractReply(payload);
      if (!reply) return res.status(502).json({ error: "The AI service did not return a reply. Try again." });
      return res.status(200).json({ reply, truncated: payload.status === "incomplete" });
    } catch {
      // Never log tokens, prompts, model output, or upstream response bodies.
      return res.status(502).json({ error: "The AI service could not respond. Try again later." });
    }
  };
}
