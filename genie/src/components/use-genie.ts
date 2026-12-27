"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useShop } from "./shop";
import { readsAloud, speak } from "./use-voice";
import { api, chat } from "@/lib/api";
import { play } from "@/lib/sound";
import type { ChatInput, ChatMessage, ConversationSummary, Part, PendingView } from "@/lib/types";

const uid = () => crypto.randomUUID();
const problem = (e: unknown) => toast.error(e instanceof Error ? e.message : "That didn't work. Please try again.");

/** Browser state. The cart, the pending order and the messages always come from the server. */
export function useGenie() {
  const { cart, setCart, setProfile, refreshCart, followOrder, cartBusy } = useShop();
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<PendingView | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController>(null);

  const refreshConversations = useCallback(
    () => api<{ items: ConversationSummary[] }>("/api/conversations").then((r) => setConversations(r.items), () => setConversations((c) => c ?? [])),
    [],
  );
  useEffect(() => void refreshConversations(), [refreshConversations]);

  const changeReply = (change: (parts: Part[]) => Part[]) =>
    setMessages((all) => all.map((m, i) => (i === all.length - 1 ? { ...m, parts: change(m.parts) } : m)));

  const send = useCallback(async (input: ChatInput["input"]) => {
    if (abort.current) return;
    const controller = (abort.current = new AbortController());
    setStreaming(true);
    const at = new Date().toISOString();
    // Shown at once. The server's own copy replaces it when the stream starts.
    const text = input.kind === "message" ? input.text : input.kind === "confirm" ? "Confirm order" : "Review my order";
    const temporary: ChatMessage[] = [
      { id: uid(), role: "user", at, parts: [{ type: "text", id: uid(), text }] },
      { id: uid(), role: "assistant", at, parts: [] },
    ];
    setMessages((all) => [...all, ...temporary]);
    let started = false;
    let finished = false;
    let said = "";
    try {
      for await (const event of chat({ conversation_id: conversationId, input }, controller.signal)) {
        switch (event.type) {
          case "start":
            started = true;
            setConversationId(event.conversation_id);
            setMessages((all) => [...all.slice(0, -2), event.user, { ...all.at(-1)!, id: event.assistant_id }]);
            break;
          case "text":
            said += event.delta;
            changeReply((parts) => {
              const i = parts.findIndex((p) => p.id === event.id);
              const old = parts[i];
              if (old?.type !== "text") return [...parts, { type: "text", id: event.id, text: event.delta }];
              return parts.with(i, { ...old, text: old.text + event.delta });
            });
            break;
          case "discard":
            said = "";
            changeReply((parts) => parts.filter((p) => p.id !== event.id));
            break;
          case "part":
            if (event.part.type === "text") said += ` ${event.part.text}`;
            if (event.part.type === "order") {
              followOrder(event.part.order);
              if (event.part.order.status === "PLACED") play("placed");
            }
            changeReply((parts) => {
              const i = parts.findIndex((p) => p.id === event.part.id);
              return i === -1 ? [...parts, event.part] : parts.with(i, event.part);
            });
            break;
          case "cart":
            setCart(event.cart);
            break;
          case "profile":
            setProfile(event.profile);
            break;
          case "pending":
            setPending(event.pending);
            break;
          case "failed":
            toast.error(event.message);
            finished = true;
            break;
          case "done":
            finished = true;
            if (readsAloud()) speak(said);
        }
      }
      if (!finished) throw new Error("The connection dropped. Reload the page to see how far Genie got.");
    } catch (error) {
      if (!started) setMessages((all) => all.slice(0, -2));
      if (!controller.signal.aborted) problem(error);
    } finally {
      changeReply((parts) => parts.map((p) => (p.type === "tool" && p.status === "running" ? { ...p, status: "error", summary: "Stopped" } : p)));
      abort.current = null;
      setStreaming(false);
      void refreshConversations();
      if (!finished) void refreshCart();
    }
  }, [conversationId, refreshCart, refreshConversations, setCart, setProfile, followOrder]);

  // A preview shows the old cart. The server has already dropped it when the cart was changed by hand.
  const shown = useRef(cart);
  useEffect(() => {
    if (shown.current !== cart && !abort.current) setPending(null);
    shown.current = cart;
  }, [cart]);

  const openConversation = useCallback(async (id: string | undefined) => {
    if (abort.current) return void toast("Genie is still answering. Stop it first, or wait a moment.");
    setPending(null);
    setConversationId(id);
    setMessages([]);
    if (!id) return;
    setLoading(true);
    try {
      const c = await api<{ messages: ChatMessage[]; pending: PendingView | null }>(`/api/conversations/${id}`);
      setMessages(c.messages);
      setPending(c.pending);
    } catch (e) {
      problem(e);
      setConversationId(undefined);
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteConversation = useCallback(async (id: string) => {
    try {
      await api(`/api/conversations/${id}`, "DELETE");
      if (id === conversationId) void openConversation(undefined);
      await refreshConversations();
    } catch (e) {
      problem(e);
    }
  }, [conversationId, openConversation, refreshConversations]);

  return {
    conversations, conversationId, messages, pending, cart, streaming, cartBusy, loading,
    send, stop: () => abort.current?.abort(), openConversation, deleteConversation,
  };
}
export type Genie = ReturnType<typeof useGenie>;
