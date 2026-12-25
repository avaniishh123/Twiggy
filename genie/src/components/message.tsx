"use client";
import { CircleAlert } from "lucide-react";
import { motion } from "framer-motion";
import { Fragment, type ReactNode } from "react";
import type { ChatMessage, Part, ToolPart } from "@/lib/types";
import { FoodCards } from "./food-cards";
import { ApprovalCard, OrderCard, PreviewCard } from "./order-cards";
import { ToolTrace } from "./tool-trace";
import type { Genie } from "./use-genie";

export function Message({ message, genie, details, live }: { message: ChatMessage; genie: Genie; details: boolean; live: boolean }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-leaf px-4 py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {message.parts.map((p) => (p.type === "text" ? p.text : null))}
        </p>
      </div>
    );
  }
  const last = message.parts.at(-1);
  const waiting = live && (last?.type !== "text" || Boolean(genie.note));
  return (
    <motion.article aria-label="Genie" className="space-y-3" initial={live ? { opacity: 0, y: 6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
      {group(message.parts).map((g) =>
        Array.isArray(g) ? <ToolTrace key={g[0]!.id} tools={g} details={details} /> : <PartView key={g.id} part={g} genie={genie} />)}
      {waiting && (
        <p className="flex items-center gap-2.5 text-sm text-subtle">
          <span aria-hidden className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-pulse rounded-full bg-primary" style={{ animationDelay: `${i * 200}ms` }} />)}</span>
          {genie.note || "Genie is thinking"}
        </p>
      )}
    </motion.article>
  );
}

/** Neighbouring tool calls share one box. */
function group(parts: Part[]): (Exclude<Part, ToolPart> | ToolPart[])[] {
  const out: (Exclude<Part, ToolPart> | ToolPart[])[] = [];
  for (const part of parts) {
    const last = out.at(-1);
    if (part.type !== "tool") out.push(part);
    else if (Array.isArray(last)) last.push(part);
    else out.push([part]);
  }
  return out;
}

function PartView({ part, genie }: { part: Exclude<Part, ToolPart>; genie: Genie }) {
  switch (part.type) {
    case "text": return <Prose text={part.text} />;
    case "cards": return <FoodCards cards={part.cards} genie={genie} />;
    case "preview": return <PreviewCard preview={part.preview} genie={genie} />;
    case "approval": return <ApprovalCard approval={part} genie={genie} />;
    case "order": return <OrderCard order={part.order} />;
    case "error":
      return (
        <p role="alert" className="flex items-start gap-2.5 rounded-xl bg-chili-soft px-4 py-3 text-[15px] text-chili">
          <CircleAlert className="mt-0.5 size-4 shrink-0" /> {part.message}
        </p>
      );
  }
}

/** Bold text and simple lists. Everything stays text, so a reply can never add HTML or links. */
function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length} className="list-disc space-y-1 pl-5">{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    list = [];
  };
  for (const line of text.trim().split("\n")) {
    const item = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
    if (item) list.push(item[1]!);
    else {
      flush();
      if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>);
    }
  }
  flush();
  return blocks.length ? <div className="max-w-[65ch] space-y-2 leading-relaxed [overflow-wrap:anywhere]">{blocks}</div> : null;
}

const inline = (line: string) =>
  line.split(/(\*\*[^*]+\*\*)/).map((s, i) => (s.startsWith("**") && s.endsWith("**") && s.length > 4 ? <strong key={i}>{s.slice(2, -2)}</strong> : <Fragment key={i}>{s}</Fragment>));
