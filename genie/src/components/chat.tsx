"use client";
import { ArrowUp, Mic, PackageCheck, Square } from "lucide-react";
import { motion } from "framer-motion";
import { type FormEvent, Fragment, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cravings, WEATHER_IDEA } from "@/lib/ideas";
import type { ChatMessage, Profile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { GenieMark } from "./marks";
import { Message } from "./message";
import { type OrderNews, useShop } from "./shop";
import type { Genie } from "./use-genie";
import { useListening } from "./use-voice";

const textOf = (m?: ChatMessage) => m?.parts.map((p) => (p.type === "text" ? p.text : "")).join("") ?? "";

export function Chat({ genie, profile, details, onEditDiet }: { genie: Genie; profile: Profile; details: boolean; onEditDiet: () => void }) {
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const { messages, streaming, send } = genie;
  const { news } = useShop();
  const [notes, setNotes] = useState<(OrderNews & { after: string | undefined })[]>([]);
  const [ideas, setIdeas] = useState<string[]>([]);
  useEffect(() => {
    const [first, , hinglish] = cravings(new Date().getHours());
    setIdeas([first!, hinglish!, WEATHER_IDEA, "Where is my order?"]);
  }, []);
  const lastId = messages.at(-1)?.id;
  const lastSeen = useRef(lastId);
  lastSeen.current = lastId;
  // News about an order goes into the chat, below what was said last.
  useEffect(() => {
    if (news) setNotes((all) => (all.some((n) => n.id === news.id) ? all : [...all, { ...news, after: lastSeen.current }]));
  }, [news]);
  const warn = useCallback((message: string) => void toast(message), []);
  const voice = useListening(setText, warn);

  useEffect(() => {
    const el = scroller.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages, notes]);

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
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]"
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
                {ideas.map((idea) => (
                  <li key={idea}>
                    <button type="button" onClick={() => void send({ kind: "message", text: idea })}
                      className="h-full w-full rounded-xl border bg-surface px-4 py-3 text-left text-[15px] transition hover:-translate-y-0.5 hover:border-primary active:scale-[.98]">{idea}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="space-y-6">
            {messages.map((m, i) => (
              <Fragment key={m.id}>
                <Message message={m} genie={genie} details={details} live={streaming && i === messages.length - 1} latest={i === messages.length - 1} request={textOf(messages[i - 1])} />
                {notes.filter((n) => n.after === m.id).map((n) => <News key={n.id} text={n.text} />)}
              </Fragment>
            ))}
            {notes.filter((n) => !messages.some((m) => m.id === n.after)).slice(-1).map((n) => <News key={n.id} text={n.text} />)}
          </div>
        </div>
      </div>
      <form onSubmit={submit} className="mx-auto w-full max-w-3xl px-4 pt-1 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="flex items-end gap-2 rounded-2xl border bg-surface p-2 shadow-sm focus-within:border-primary">
          <textarea ref={input} rows={1} value={text} maxLength={2000} aria-label="Message Genie" placeholder={voice.listening ? "Listening…" : "Tell Genie what you'd like"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
            className="field-sizing-content max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 outline-none placeholder:text-subtle" />
          {voice.supported && !streaming && (
            <Button size="icon" variant="ghost" aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your message"} onClick={voice.toggle} className={cn(voice.listening && "animate-pulse bg-chili-soft text-chili")}><Mic /></Button>
          )}
          {streaming
            ? <Button size="icon" variant="outline" aria-label="Stop" onClick={genie.stop}><Square /></Button>
            : <Button size="icon" type="submit" aria-label="Send" disabled={!text.trim()}><ArrowUp /></Button>}
        </div>
      </form>
    </>
  );
}

const News = ({ text }: { text: string }) => (
  <motion.p role="status" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex w-fit items-center gap-2.5 rounded-xl bg-leaf px-4 py-2.5 text-[15px] font-medium">
    <PackageCheck aria-hidden className="size-4 shrink-0 text-primary" /> {text}
  </motion.p>
);
