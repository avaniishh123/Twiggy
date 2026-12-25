"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, chat } from "@/lib/api";
import type { Cart, ChatInput, ChatMessage, ConversationSummary, Part, PendingView } from "@/lib/types";

const uid = () => crypto.randomUUID();
const problem = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong.");

/** Browser state. The cart, the pending order and the messages always come from the server. */
export function useGenie() {
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [conversationId, setConversationId] = useState<string>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<PendingView | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [note, setNote] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const abort = useRef<AbortController>(null);

  const refreshConversations = useCallback(
    () => api<{ items: ConversationSummary[] }>("/api/conversations").then((r) => setConversations(r.items), () => setConversations((c) => c ?? [])),
    [],
  );
  const refreshCart = useCallback(() => api<Cart>("/api/cart").then(setCart, problem), []);
  useEffect(() => {
    void refreshConversations();
    void refreshCart();
  }, [refreshConversations, refreshCart]);

  const changeReply = (change: (parts: Part[]) => Part[]) =>
    setMessages((all) => all.map((m, i) => (i === all.length - 1 ? { ...m, parts: change(m.parts) } : m)));

  const send = useCallback(async (input: ChatInput["input"]) => {
    if (abort.current) return;
    const controller = (abort.current = new AbortController());
    setStreaming(true);
    setNote("");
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
    try {
      for await (const event of chat({ conversation_id: conversationId, input }, controller.signal)) {
        switch (event.type) {
          case "start":
            started = true;
            setConversationId(event.conversation_id);
            setMessages((all) => [...all.slice(0, -2), event.user, { ...all.at(-1)!, id: event.assistant_id }]);
            break;
          case "text":
            setNote("");
            changeReply((parts) => {
              const i = parts.findIndex((p) => p.id === event.id);
              const old = parts[i];
              if (old?.type !== "text") return [...parts, { type: "text", id: event.id, text: event.delta }];
              return parts.with(i, { ...old, text: old.text + event.delta });
            });
            break;
          case "discard":
            changeReply((parts) => parts.filter((p) => p.id !== event.id));
            break;
          case "note":
            setNote(event.text);
            break;
          case "part":
            changeReply((parts) => {
              const i = parts.findIndex((p) => p.id === event.part.id);
              return i === -1 ? [...parts, event.part] : parts.with(i, event.part);
            });
            break;
          case "cart":
            setCart(event.cart);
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
        }
      }
      if (!finished) throw new Error("The connection was lost. Reload the page to see how far Genie got.");
    } catch (error) {
      if (!started) setMessages((all) => all.slice(0, -2));
      if (!controller.signal.aborted) problem(error);
    } finally {
      changeReply((parts) => parts.map((p) => (p.type === "tool" && p.status === "running" ? { ...p, status: "error", summary: "Stopped" } : p)));
      abort.current = null;
      setStreaming(false);
      setNote("");
      void refreshConversations();
      if (!finished) void refreshCart();
    }
  }, [conversationId, refreshCart, refreshConversations]);

  const changeCart = useCallback(async (dish_id: string, quantity: number, mode: "add" | "set") => {
    setCartBusy(true);
    try {
      setCart(await api<Cart>("/api/cart", "POST", { dish_id, quantity, mode }));
      setPending(null);
      if (mode === "add") toast.success("Added to your cart");
    } catch (e) {
      problem(e);
    } finally {
      setCartBusy(false);
    }
  }, []);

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
    conversations, conversationId, messages, pending, cart, note, streaming, cartBusy, loading,
    send, stop: () => abort.current?.abort(), changeCart, openConversation, deleteConversation, refreshCart,
  };
}
export type Genie = ReturnType<typeof useGenie>;
