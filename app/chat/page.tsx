"use client";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown";

type Msg = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Compare Shorewood, Whitefish Bay and Wauwatosa on rent, income and renter share.",
  "Which municipalities had the fastest Zillow rent growth over the last year?",
  "Where were the most units in 5+ unit buildings permitted over the last five years?",
  "Summarize the 2-mile radius around 2500 N Downer Ave, Milwaukee, WI.",
];

export default function ChatPage() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" }); }, [messages, busy]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    const next: Msg[] = [...messages, { role: "user", content: text.trim() }];
    setMessages(next); setInput(""); setBusy(true); setError(null);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
      setMessages([...next, { role: "assistant", content: j.reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat">
      <div className="chat-log" ref={log}>
        {messages.length === 0 && (
          <div style={{ textAlign: "center", marginTop: "var(--space-5)" }}>
            <h2 className="lab-h2">Ask the market data</h2>
            <span className="lab-gold-rule" style={{ margin: "12px auto 16px" }} />
            <p className="lab-lead lab-muted" style={{ marginBottom: "var(--space-4)" }}>
              Answers come from the Census, Zillow, HUD, BLS and permit data loaded into this tool, by municipality, tract or radius, with sources cited.
            </p>
            <div className="suggestions">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>{m.role === "assistant" ? <Markdown text={m.content} /> : m.content}</div>
        ))}
        {busy && <div className="msg assistant meta">Pulling the data…</div>}
        {error && <div className="msg error">{error}</div>}
      </div>
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
          placeholder="Ask about a municipality, tract, ZIP or address…"
          aria-label="Message"
        />
        <button className="lab-btn lab-btn-primary" type="submit" disabled={busy || !input.trim()}>Send</button>
      </form>
    </div>
  );
}
