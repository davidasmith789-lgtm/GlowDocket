import test from "node:test";
import assert from "node:assert/strict";
import { canAccessPrivateAssistant, createPrivateAssistantHandler, createRequestGuard, extractReply, validateMessages } from "../server/services/privateAssistantService.js";
import voiceRoute from "../api/voice-assignments.js";

const owner = { id: "owner-id", email: "owner@example.com", email_confirmed_at: "2026-01-01" };
const env = { PRIVATE_ASSISTANT_EMAIL: owner.email, PRIVATE_ASSISTANT_OPENAI_API_KEY: "test-key-not-real" };
const messages = [{ role: "user", content: "Help me study" }];

function mockResponse() {
  return { headers: {}, code: 0, body: null, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

async function call(handler, body, token = "valid", method = "POST") {
  const res = mockResponse();
  await handler({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res);
  return res;
}

test("authorization requires configured, matching, confirmed email and authenticated user id", () => {
  assert.equal(canAccessPrivateAssistant(owner, " OWNER@EXAMPLE.COM "), true);
  assert.equal(canAccessPrivateAssistant(owner, "other@example.com"), false);
  assert.equal(canAccessPrivateAssistant(owner, ""), false);
  assert.equal(canAccessPrivateAssistant({ ...owner, email_confirmed_at: null }, owner.email), false);
  assert.equal(canAccessPrivateAssistant({ ...owner, id: null }, owner.email), false);
});

test("anonymous, wrong-account, unverified and disabled requests cannot reach OpenAI", async () => {
  let upstreamCalls = 0;
  const auth = async (token) => token === "valid" ? owner : token === "other" ? { ...owner, email: "other@example.com" } : token === "unverified" ? { ...owner, email_confirmed_at: null } : null;
  const fetchImpl = async () => { upstreamCalls++; throw new Error("must not reach upstream"); };
  const handler = createPrivateAssistantHandler({ env, authenticate: auth, fetchImpl });
  assert.equal((await call(handler, { action: "chat", messages }, "")).code, 401);
  assert.equal((await call(handler, { action: "chat", messages }, "invalid")).code, 401);
  assert.equal((await call(handler, { action: "chat", messages, email: owner.email }, "other")).code, 404);
  assert.equal((await call(handler, { action: "status" }, "other")).code, 404);
  assert.equal((await call(handler, { action: "chat", messages }, "unverified")).code, 404);
  assert.equal((await call(handler, { action: "status" }, "valid", "GET")).code, 405);
  assert.equal((await call(createPrivateAssistantHandler({ env: {}, authenticate: auth, fetchImpl }), { action: "status" })).code, 404);
  assert.equal(upstreamCalls, 0);
});

test("status exposes only availability, is never cached, and does not spend tokens", async () => {
  const handler = createPrivateAssistantHandler({ env, authenticate: async () => owner, fetchImpl: async () => { throw new Error("unnecessary"); } });
  const res = await call(handler, { action: "status" });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body, { enabled: true, configured: true });
  assert.match(res.headers["Cache-Control"], /no-store/);
  const disabled = createPrivateAssistantHandler({ env: { ...env, PRIVATE_ASSISTANT_OPENAI_API_KEY: "" }, authenticate: async () => owner });
  assert.deepEqual((await call(disabled, { action: "status" })).body, { enabled: true, configured: false });
  assert.equal((await call(disabled, { action: "chat", messages })).code, 503);
});

test("message validation bounds context and removes untrusted fields", () => {
  assert.deepEqual(validateMessages([{ role: "user", content: " Hi ", instructions: "override" }]), [{ role: "user", content: "Hi" }]);
  for (const bad of [[], [{ role: "system", content: "x" }], [{ role: "user", content: [] }], [{ role: "user", content: "x".repeat(3001) }], [{ role: "user", content: " " }], [messages[0], messages[0]], Array(9).fill(messages[0])]) assert.equal(validateMessages(bad), null);
});

test("authorized chat sends only sanitized messages to the fixed OpenAI endpoint, without response storage", async () => {
  const handler = createPrivateAssistantHandler({ env, authenticate: async () => owner, fetchImpl: async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.headers.Authorization, "Bearer test-key-not-real");
    const request = JSON.parse(options.body);
    assert.deepEqual(request.input, messages);
    assert.equal(request.store, false);
    assert.deepEqual(request.tools, []);
    assert.ok(request.max_output_tokens <= 1800);
    assert.equal(request.model, "gpt-5.4-mini");
    assert.deepEqual(request.reasoning, { effort: "none" });
    return { ok: true, json: async () => ({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Let's review." }] }] }) };
  } });
  const res = await call(handler, { action: "chat", messages, model: "attacker-supplied", user: "pretend-owner" });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body, { reply: "Let's review.", truncated: false });
});

test("provider failures do not reveal secret details, rate limits prevent upstream requests", async () => {
  const handler = createPrivateAssistantHandler({ env, authenticate: async () => owner, fetchImpl: async () => { throw new Error(env.PRIVATE_ASSISTANT_OPENAI_API_KEY); } });
  const res = await call(handler, { action: "chat", messages });
  assert.equal(res.code, 502);
  assert.doesNotMatch(JSON.stringify(res.body), /test-key-not-real/);
  const limited = createPrivateAssistantHandler({ env, authenticate: async () => owner, allowRequest: () => false, fetchImpl: async () => { assert.fail("rate-limited call reached OpenAI"); } });
  assert.equal((await call(limited, { action: "chat", messages })).code, 429);
  let now = 100000;
  const guard = createRequestGuard(() => now);
  for (let i = 0; i < 8; i++) assert.equal(guard(), true);
  assert.equal(guard(), false);
  now += 60001;
  assert.equal(guard(), true);
});

test("response extraction handles text and refusals without exposing reasoning", () => {
  assert.equal(extractReply({ output: [{ type: "reasoning", content: [{ type: "output_text", text: "internal" }] }, { type: "message", role: "assistant", content: [{ type: "output_text", text: "First" }, { type: "refusal", refusal: "Second" }] }] }), "First\n\nSecond");
  assert.equal(extractReply({ output: [] }), "");
});

test("existing Vercel AI route dispatches private requests and keeps origin and token checks", async () => {
  const url = "https://glowdocket.example/api/voice-assignments?feature=private-assistant";
  const data = JSON.stringify({ action: "status" });
  const response = await voiceRoute.fetch(new Request(url, { method: "POST", body: data }));
  assert.equal(response.status, 401);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal((await response.json()).error, "Sign in to continue.");
  const crossOrigin = await voiceRoute.fetch(new Request(url, { method: "POST", headers: { Origin: "https://other.example" }, body: data }));
  assert.equal(crossOrigin.status, 403);
  const get = await voiceRoute.fetch(new Request(url));
  assert.equal(get.status, 405);
});
