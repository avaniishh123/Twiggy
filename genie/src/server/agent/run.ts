import "server-only";
import { randomUUID } from "node:crypto";
import type { Cart, ChatEvent, ChatInput, ChatMessage, Order, Part, Profile, Usual } from "@/lib/types";
import { addUsage, askGemini, emptyUsage, type Message } from "@/server/gemini";
import { type Conversation, getCart, getCities, getOrders, getProfile, getUsuals, saveConversation } from "@/server/commerce";
import { GenieError } from "@/server/errors";
import { log } from "@/server/log";
import { type ToolRefusal, TwiggyMcp } from "@/server/mcp";
import { Catalog, MarkerFilter } from "./cards";
import { readYes } from "./confirm";
import { friendlyFailure, friendlyRefusal } from "./friendly";
import { clearPending, getPending, type Pending, setPending, viewOf } from "./pending";
import { SYSTEM_PROMPT } from "./prompt";
import { asksAboutWeather, getWeather, type Weather, WEATHER_DISHES } from "@/server/weather";
import { ToolRunner, toolsForModel, type TurnContext } from "./tools";

const MAX_STEPS = 12;
const MAX_SEARCHES = 5; // for one message
const STOP_SEARCHING = `<app_note>
The search limit for this message is reached. Do not search again. If you already found exactly what the user wants to order, carry on with that. Otherwise answer the user now, in words, with what you have.
</app_note>`;
const ANSWER_NOW = `<app_note>
The limit of tool calls for this message is reached. Call no more tools. Answer the user now, in words, with what you have.
</app_note>`;
/** Far below the model's limit. A food chat this long is lost, slow and expensive. */
const MAX_CONTEXT_TOKENS = 150_000;

interface Turn {
  token: string;
  userId: string;
  conversation: Conversation;
  input: ChatInput["input"];
  emit: (event: ChatEvent) => void;
  signal: AbortSignal;
  kept?: { city: string; weather: Weather } | null;
}

/** One user message or button press, from start to saved conversation. */
export async function runTurn({ token, userId, conversation, input, emit, signal, kept }: Turn): Promise<void> {
  const messages = conversation.messages as ChatMessage[];
  // Conversations from before the change to Gemini have another format. They go on without that memory.
  const transcript = (conversation.transcript as Message[]).filter((m) => Array.isArray(m.parts));
  conversation.transcript = transcript;
  const last = messages.at(-1);
  const pending = getPending(userId, conversation.id);
  const typed = input.kind === "message" ? input.text : input.kind === "confirm"
    ? (pending?.stage === "high_value" ? `Approve ₹${pending.total}` : "Confirm order")
    : "Review my order";

  const now = () => new Date().toISOString();
  const user: ChatMessage = { id: randomUUID(), role: "user", at: now(), parts: [{ type: "text", id: randomUUID(), text: typed }] };
  const reply: ChatMessage = { id: randomUUID(), role: "assistant", at: now(), parts: [] };
  if (messages.length === 0 && input.kind === "message") conversation.title = input.text.replace(/\s+/g, " ").slice(0, 60);
  messages.push(user, reply);
  emit({ type: "start", conversation_id: conversation.id, title: conversation.title, user, assistant_id: reply.id });

  const usage = emptyUsage();
  const addPart = (part: Part) => {
    const at = reply.parts.findIndex((p) => p.id === part.id);
    if (at === -1) reply.parts.push(part);
    else reply.parts[at] = part;
    emit({ type: "part", part });
  };
  const say = (text: string) => {
    addPart({ type: "text", id: randomUUID(), text });
    return text;
  };

  let mcp: TwiggyMcp | undefined;
  let runner: ToolRunner | undefined;
  const turnStart = transcript.length;
  try {
    const [opened, cart] = await Promise.all([TwiggyMcp.open(token), getCart(token)]);
    mcp = opened;
    const ctx: TurnContext = {
      token, userId, conversationId: conversation.id, assistantId: reply.id, cart, emit, addPart,
      userTexts: messages.filter((m) => m.role === "user").map(textOf),
      previousReply: last?.role === "assistant" ? textOf(last) : "",
      catalog: catalogOf(transcript),
    };
    runner = new ToolRunner(mcp, ctx);
    const yes = pending && input.kind === "message" ? readYes(input.text, pending.total) : null;
    const confirmed = input.kind === "confirm" ? pending?.ref === input.ref
      : yes === "explicit" || (yes === "plain" && pending?.askedIn === last?.id);

    if (confirmed && pending) {
      remember(transcript, typed, await place(pending, runner, ctx, say, token));
    } else if (input.kind === "confirm") {
      const lead = "That confirmation is no longer valid, so nothing new was ordered.";
      remember(transcript, typed, ctx.cart.items.length > 0 ? await preview(runner, say, lead) : say(lead));
    } else if (input.kind === "checkout") {
      remember(transcript, typed, await preview(runner, say));
    } else {
      const [profile, orders, usuals, cities] = await Promise.all([
        getProfile(token), getOrders(token, 3), getUsuals(token).catch(() => []), getCities().catch(() => []),
      ]);
      const home = cities.find((c) => c.name === profile.city);
      const served = home?.served ?? null;
      const about = cities.find((c) => c.served && input.text.toLowerCase().includes(c.name.toLowerCase())) ?? home;
      const weather = about && asksAboutWeather(input.text) ? (kept?.city === about.name ? kept.weather : await getWeather(about)) : null;
      transcript.push({
        role: "user",
        parts: [{ text: input.text }, { text: appState(profile, served, cart, orders, usuals, pending) + weatherNote(about?.name, weather) + friendsNote(input.text) }],
      });
      const tools = toolsForModel(await mcp.tools());
      await think({ transcript, turnStart, tools, runner, ctx, usage, signal, say, reply });
    }
  } catch (error) {
    const failure = error instanceof GenieError ? error : new GenieError("INTERNAL_ERROR", "Something went wrong on our side. Please try again.", 500);
    if (!(error instanceof GenieError)) {
      log("error", "turn_crashed", { kind: error instanceof Error ? error.name : "unknown", at: error instanceof Error ? error.stack?.split("\n")[1]?.trim() : undefined });
    }
    // A call without a result would make the saved conversation unusable, so forget such a turn.
    const end = transcript.at(-1);
    if (end?.role === "model" && end.parts?.some((p) => p.functionCall)) {
      transcript.length = turnStart;
    }
    if (failure.code !== "CANCELLED") {
      log("warn", "turn_failed", { code: failure.code });
      addPart({ type: "error", id: randomUUID(), code: failure.code, ...friendlyFailure(failure.code) });
    }
  } finally {
    await mcp?.close();
  }

  // Parts that were still running when the turn ended would spin forever.
  reply.parts = reply.parts.map((p) => (p.type === "tool" && p.status === "running" ? { ...p, status: "error", summary: "Stopped" } : p));
  await saveConversation(token, conversation);
  const tools = reply.parts.filter((p) => p.type === "tool");
  log("info", "turn", {
    kind: input.kind, state: runner?.state, tools: tools.map((t) => `${t.name}:${t.code ?? t.status}`).join(","),
    ai_calls: usage.calls, input_tokens: usage.input_tokens, output_tokens: usage.output_tokens,
    cache_read_tokens: usage.cache_read_tokens, ms: Date.now() - Date.parse(reply.at),
  });
  emit({ type: "done", usage, state: runner?.state ?? "IDLE" });
}

// ---------- the model loop ----------
interface Thinking {
  transcript: Message[];
  turnStart: number;
  tools: ReturnType<typeof toolsForModel>;
  runner: ToolRunner;
  ctx: TurnContext;
  usage: ReturnType<typeof emptyUsage>;
  signal: AbortSignal;
  say: (text: string) => string;
  reply: ChatMessage;
}

async function think({ transcript, turnStart, tools, runner, ctx, usage, signal, say, reply }: Thinking): Promise<void> {
  const cardIds: string[] = [];
  const nameOf = (id: string) => ctx.catalog.get(id)?.name;
  let searches = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    let id = randomUUID();
    let filter = new MarkerFilter(nameOf);
    let text = "";
    const show = (delta: string) => {
      if (!delta) return;
      text += delta;
      const at = reply.parts.findIndex((p) => p.id === id);
      if (at === -1) reply.parts.push({ type: "text", id, text });
      else reply.parts[at] = { type: "text", id, text };
      ctx.emit({ type: "text", id, delta });
    };
    const answer = await askGemini({
      system: SYSTEM_PROMPT, messages: transcript, tools, signal,
      onText: (delta) => show(filter.push(delta)),
      onRestart: () => {
        reply.parts = reply.parts.filter((p) => p.id !== id);
        ctx.emit({ type: "discard", id });
        id = randomUUID();
        filter = new MarkerFilter(nameOf);
        text = "";
      },
    });
    show(filter.end());
    cardIds.push(...filter.ids);
    addUsage(usage, answer);

    if (answer.stop === "refused") {
      // Forget the whole turn. The cart is read again next time, so nothing real is lost.
      transcript.length = turnStart;
      say("I can't help with that one. I'm happy to find you something to eat, though.");
      return;
    }
    if (answer.content.parts?.length) transcript.push(answer.content);
    const { calls } = answer;
    if (answer.stop === "done" && calls.length > 0) {
      searches += calls.filter((c) => c.name === "search_restaurants").length;
      // Always finished, even when the user pressed stop: a call needs its result in the history.
      const parts: NonNullable<Message["parts"]> = await runner.runForModel(calls);
      // The model can keep searching for food that is not there, even when it is offered no tools at all.
      // Words next to the last result do stop it.
      if (step >= MAX_STEPS - 3) parts.push({ text: ANSWER_NOW });
      else if (searches >= MAX_SEARCHES) parts.push({ text: STOP_SEARCHING });
      transcript.push({ role: "user", parts });
      if (signal.aborted) throw new GenieError("CANCELLED", "Stopped.", 499);
    } else {
      if (calls.length > 0) {
        // Cut off in the middle, so the input may be incomplete and must not run.
        transcript.push({
          role: "user",
          parts: calls.map((c) => ({ functionResponse: { id: c.id, name: c.name, response: { error: "This call was cut off and did not run." } } })),
        });
        say("I got cut off there. Could you say that again?");
      }
      break;
    }
    const size = answer.usage.promptTokenCount ?? 0;
    if (step === MAX_STEPS - 1 || size > MAX_CONTEXT_TOKENS) {
      say(size > MAX_CONTEXT_TOKENS
        ? "This conversation has become very long. Please start a new one. Your cart comes with you."
        : "I'm going around in circles on this one. Could you tell me a bit more about what you'd like?");
    }
    if (size > MAX_CONTEXT_TOKENS) break;
  }
  const cards = [...new Set(cardIds)].flatMap((c) => ctx.catalog.get(c) ?? []).slice(0, 6);
  if (cards.length > 0) ctx.addPart({ type: "cards", id: randomUUID(), cards });
  if (!reply.parts.some((p) => p.type !== "tool")) say("Done. What would you like next?");
}

// ---------- confirming: no language model involved ----------
type Say = (text: string) => string;
const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

async function preview(runner: ToolRunner, say: Say, lead = ""): Promise<string> {
  const result = await runner.run("preview_order", {});
  const text = result.ok
    ? 'Here is your order. Nothing is placed yet. Press **Confirm order** or reply "confirm" if it looks right.'
    : result.error.code === "ADDRESS_REQUIRED" ? "Your cart is ready. Where should I send it? Fill in the form, or just type your full address here."
      : `I can't prepare this order yet. ${friendlyRefusal(result.error)}`;
  return say(`${lead} ${text}`.trim());
}

/** Runs only after an explicit yes to this exact preview, which the caller has checked. */
async function place(pending: Pending, runner: ToolRunner, ctx: TurnContext, say: Say, token: string): Promise<string> {
  const result = await runner.run("place_order", {
    confirmation_id: pending.confirmationId,
    ...(pending.additionalId && { additional_confirmation_id: pending.additionalId }),
  });
  if (result.ok) {
    clearPending(ctx.userId);
    ctx.emit({ type: "pending", pending: null });
    ctx.emit({ type: "cart", cart: await getCart(token) });
    const order = result.data as Order;
    const eta = order.estimated_delivery_time ? ` It should arrive in about ${Math.max(1, Math.round((Date.parse(order.estimated_delivery_time) - Date.now()) / 60_000))} minutes.` : "";
    return say(`Your order from **${order.restaurant.name}** is placed.${eta} You can follow it here or under Orders.`);
  }
  const { code, details } = result.error;
  if (code === "ADDITIONAL_CONFIRMATION_REQUIRED") {
    const total = Number(details?.total);
    const threshold = Number(details?.threshold);
    const next = setPending(ctx.userId, {
      ...pending, stage: "high_value", total, askedIn: ctx.assistantId,
      additionalId: String(details?.additional_confirmation_id),
    });
    runner.state = "AWAITING_USER_CONFIRMATION";
    ctx.emit({ type: "pending", pending: viewOf(next) });
    const text = say(`Nothing is ordered yet. The total is **${rupees(total)}**, which is above ${rupees(threshold)}, so I need a second approval for this exact amount.`);
    ctx.addPart({ type: "approval", id: randomUUID(), ref: next.ref, total, threshold });
    return text;
  }
  if (code === "TOOL_UNAVAILABLE" || code === "COMMERCE_API_UNAVAILABLE") {
    // The preview stays. Its id works once, so confirming again can never order twice.
    const kept = setPending(ctx.userId, { ...pending, askedIn: ctx.assistantId });
    ctx.emit({ type: "pending", pending: viewOf(kept) });
    return say('Twiggy did not answer, so I don\'t know if this order went through. Look under Orders first. If it is not there, reply "confirm" to try again. The same preview can\'t be ordered twice.');
  }
  clearPending(ctx.userId);
  ctx.emit({ type: "pending", pending: null });
  if (code === "CONFIRMATION_ALREADY_USED") {
    await runner.run("track_order", { order_id: details?.order_id });
    return say("This order was already placed. I did not place it a second time.");
  }
  if (["CART_CHANGED", "CONFIRMATION_EXPIRED", "INVALID_CONFIRMATION_ID"].includes(code)) {
    return preview(runner, say, code === "CONFIRMATION_EXPIRED"
      ? "Nothing was ordered, because the preview had expired."
      : "Nothing was ordered, because the cart, a price or the address changed after the preview.");
  }
  return say(`Nothing was ordered. ${friendlyRefusal(result.error)}`);
}

// ---------- context ----------
function remember(transcript: Message[], typed: string, answer: string): void {
  transcript.push(
    { role: "user", parts: [{ text: typed }] },
    { role: "model", parts: [{ text: answer }] },
  );
}

export const textOf = (m: ChatMessage) => m.parts.flatMap((p) => (p.type === "text" ? p.text : [])).join("\n");

/** Tool results of earlier turns, so a card can still show a dish that was found before. */
function catalogOf(transcript: Message[]): Catalog {
  const catalog = new Catalog();
  for (const { functionResponse } of transcript.flatMap((m) => m.parts ?? [])) {
    // A refusal has another shape, so nothing of it is added.
    if (functionResponse) catalog.add(functionResponse.name ?? "", functionResponse.response);
  }
  return catalog;
}

/** Facts for the model. No name, email or street address: it does not need them. */
/** Group orders are a page, not a tool, so the model can only point to them. */
function friendsNote(text: string): string {
  if (!/\bgroup (order|cart)|\b(with|for) (my )?(friends|colleagues|flatmates|roommates)\b|\bdosto\b|\b(invite|share)\b.*\b(link|friends?)\b/i.test(text)) return "";
  return `\n<app_note>
Twiggy has group orders. The button "Order with friends" is on each restaurant's menu page and in a cart that has food. It makes a link, and everyone who opens it picks their own dishes. The user then orders for all. You cannot make the link yourself. If the user wants others to pick for themselves, tell them about this button in one sentence. Otherwise go on as usual.
</app_note>`;
}

/** What the weather is and which dishes suit it. Whether one can be had is for the search to say. */
function weatherNote(city: string | undefined, weather: Weather | null): string {
  if (!city || !weather) return "";
  const { mood, sky, temperature, feels_like } = weather;
  return `\n<app_note>
Weather in ${city} now: ${sky}, ${temperature}°C, feels like ${feels_like}°C. Dishes that suit it: ${WEATHER_DISHES[mood].join(", ")}.
If the user asks what suits the weather, that is a real direction: mention the weather in a few words, search for one or two of these dishes that fit their diet, and recommend what the search finds. Do not touch the cart unless they ask to order.
</app_note>`;
}

function appState(profile: Profile, served: boolean | null, cart: Cart, orders: Order[], usuals: Usual[], pending: Pending | undefined): string {
  const pref = profile.diet_preference;
  const state = {
    time_in_india: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", hour: "numeric", minute: "2-digit" }),
    profile: {
      diet: pref?.diet ?? "not saved", allergens: pref?.allergens ?? "not saved",
      default_budget: pref?.default_budget ?? null, city: profile.city, restaurants_deliver_in_city: served,
      has_delivery_address: Boolean(profile.address),
    },
    cart: cart.items.length === 0 ? "empty" : {
      restaurant: cart.restaurant, total: cart.final_total, budget: cart.budget,
      items: cart.items.map(({ dish_id, name, quantity, unit_price }) => ({ dish_id, name, quantity, unit_price })),
    },
    preview_waiting_for_confirmation: pending ? { total: pending.total, needs: pending.stage === "high_value" ? "second approval" : "confirmation" } : null,
    usual_dishes: usuals.slice(0, 6).map(({ dish_id, name, restaurant_id, restaurant_name, times_ordered, usual_quantity }) => ({ dish_id, name, restaurant_id, restaurant_name, times_ordered, usual_quantity })),
    recent_orders: orders.map((o) => ({
      order_id: o.order_id, status: o.status, placed_at: o.placed_at, restaurant: o.restaurant, total: o.final_total,
      items: o.items.map(({ dish_id, name, quantity }) => ({ dish_id, name, quantity })),
    })),
  };
  // "<" is escaped so that no name in the data can close the block.
  return `<app_state>\n${JSON.stringify(state).replaceAll("<", "\\u003c")}\n</app_state>`;
}
