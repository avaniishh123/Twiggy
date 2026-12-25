"use client";
import { ArrowUp, Square } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Profile } from "@/lib/types";
import { GenieMark } from "./marks";
import { Message } from "./message";
import type { Genie } from "./use-genie";

const IDEAS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "Find me the best-rated biryani",
  "A light lunch, nothing fried",
  "Where is my order?",
];

export function Chat({ genie, profile, details, onEditDiet }: { genie: Genie; profile: Profile; details: boolean; onEditDiet: () => void }) {
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const { messages, streaming, send } = genie;

  useEffect(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages, genie.note]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const message = text.trim();
    if (!message || streaming) return;
    follow.current = true;
    setText("");
    void send({ kind: "message", text: message });
  };

  return (
    <>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]"
        onScroll={(e) => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6" role="log" aria-live="polite" aria-busy={streaming}>
          {genie.loading && <div className="space-y-4" aria-label="Loading conversation">{[70, 45, 60].map((w) => <div key={w} className="h-5 animate-pulse rounded bg-muted" style={{ width: `${w}%` }} />)}</div>}
          {!genie.loading && messages.length === 0 && (
            <div className="pt-[8vh]">
              <GenieMark className="size-12" />
              <h1 className="mt-5 text-3xl font-semibold text-balance sm:text-4xl">What are you hungry for, {profile.name.split(" ")[0]}?</h1>
              <p className="mt-2 max-w-lg text-subtle">Describe it in your own words. I check every dish against your diet and allergies, and I only order after you confirm.</p>
              {!profile.diet_preference && (
                <p className="mt-4 rounded-xl bg-marigold-soft px-4 py-3 text-sm">
                  I don&apos;t know your diet or allergies yet.{" "}
                  <button type="button" onClick={onEditDiet} className="font-semibold underline underline-offset-4">Add them</button> so that I can leave out unsafe dishes.
                </p>
              )}
              <ul className="mt-7 grid gap-2 sm:grid-cols-2">
                {IDEAS.map((idea) => (
                  <li key={idea}>
                    <button type="button" onClick={() => void send({ kind: "message", text: idea })}
                      className="h-full w-full rounded-xl border bg-surface px-4 py-3 text-left text-[15px] transition-colors hover:border-primary">{idea}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="space-y-6">
            {messages.map((m, i) => (
              <Message key={m.id} message={m} genie={genie} details={details} live={streaming && i === messages.length - 1} />
            ))}
          </div>
        </div>
      </div>
      <form onSubmit={submit} className="mx-auto w-full max-w-3xl px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="flex items-end gap-2 rounded-2xl border bg-surface p-2 shadow-sm focus-within:border-primary">
          <textarea ref={input} rows={1} value={text} maxLength={2000} aria-label="Message Genie" placeholder="Tell Genie what you'd like"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
            className="field-sizing-content max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 outline-none placeholder:text-subtle" />
          {streaming
            ? <Button size="icon" variant="outline" aria-label="Stop" onClick={genie.stop}><Square /></Button>
            : <Button size="icon" type="submit" aria-label="Send" disabled={!text.trim()}><ArrowUp /></Button>}
        </div>
      </form>
    </>
  );
}
