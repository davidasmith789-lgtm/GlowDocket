import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "../supabaseClient.js";
import { SettingsCard } from "./AppDisplayComponents.jsx";
import "./PrivateAssistantSettings.css";

const MAX_PROMPT_LENGTH = 3000;

async function assistantRequest(accountId, body, signal) {
  const client = await getSupabaseBrowserClient();
  const { data } = await client.auth.getSession();
  if (!data?.session?.access_token || data.session.user?.id !== accountId) throw new Error("Sign in again to continue.");
  const response = await fetch("/api/voice-assignments?feature=private-assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${data.session.access_token}` },
    body: JSON.stringify(body),
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("Request limit reached. Try again later.");
    if (response.status === 401 || response.status === 404) throw new Error("Assistant access is unavailable. Sign in again and retry.");
    throw new Error("The assistant could not respond. Try again later.");
  }
  return response.json();
}

function PrivateAssistantChat({ accountId, onClose }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const requestRef = useRef(null);
  const messageEnd = useRef(null);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => { messageEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages, pending]);

  async function send(event) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || content.length > MAX_PROMPT_LENGTH || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setPending(content);
    setError("");
    const userMessage = { role: "user", content };
    try {
      const result = await assistantRequest(accountId, { action: "chat", messages: [...messages.slice(-6), userMessage] }, controller.signal);
      if (controller.signal.aborted) return;
      if (typeof result.reply !== "string" || !result.reply.trim()) throw new Error("No reply was received. Try again.");
      setMessages((previous) => [...previous, userMessage, { role: "assistant", content: result.reply, truncated: Boolean(result.truncated) }]);
      setDraft("");
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Try again later.");
    } finally {
      if (!controller.signal.aborted) {
        requestRef.current = null;
        setPending("");
      }
    }
  }

  return <div className="private-assistant-chat">
    <div className="private-assistant-actions">
      <strong>Conversation</strong>
      <button type="button" className="btn btn-secondary" disabled={Boolean(pending) || (!messages.length && !draft)} onClick={() => { setMessages([]); setDraft(""); setError(""); }}>New chat</button>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Close &amp; clear</button>
    </div>
    <p className="hint-text">Messages go to OpenAI for a response. This conversation is not connected to ChatGPT history. Closing the assistant or leaving Account Settings clears this conversation.</p>
    <div className="private-assistant-messages" role="log" aria-label="Conversation" aria-live="polite" tabIndex={0}>
      {!messages.length && !pending && <p className="hint-text">Ask a question, study a topic, or brainstorm an idea.</p>}
      {messages.map((message, index) => <div key={index} className={`private-assistant-message is-${message.role}`}><strong>{message.role === "user" ? "You" : "Assistant"}</strong><p>{message.content}</p>{message.truncated && <small>Reply was shortened. Ask to continue if needed.</small>}</div>)}
      {pending && <><div className="private-assistant-message is-user"><strong>You</strong><p>{pending}</p></div><p className="hint-text" role="status">Thinking…</p></>}
      <div ref={messageEnd} />
    </div>
    {error && <p role="alert" className="private-assistant-error">{error}</p>}
    <form className="private-assistant-compose" onSubmit={send}>
      <label htmlFor="private-assistant-message">Your message</label>
      <textarea id="private-assistant-message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={MAX_PROMPT_LENGTH} rows={3} disabled={Boolean(pending)} placeholder="Type a message…" />
      <button type="submit" className="btn btn-primary" disabled={Boolean(pending) || !draft.trim()}>{pending ? "Sending…" : "Send"}</button>
    </form>
  </div>;
}

export default function PrivateAssistantSettings({ accountId }) {
  const [availability, setAvailability] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    assistantRequest(accountId, { action: "status" }, controller.signal)
      .then((result) => { if (!controller.signal.aborted && result.enabled === true) setAvailability({ configured: result.configured === true }); })
      .catch(() => {});
    return () => controller.abort();
  }, [accountId]);

  if (!availability) return null;
  return <SettingsCard title="Private Assistant" className="settings-section-wide private-assistant-settings" collapsible={false}>
    {!availability.configured ? <p className="hint-text">The assistant is enabled for this account but still needs its server API key.</p> : open ? <PrivateAssistantChat accountId={accountId} onClose={() => setOpen(false)} /> : <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>Open assistant</button>}
  </SettingsCard>;
}
