import { type Card, MenuReply, SearchReply } from "@/lib/types";

/** Everything the tools returned in this conversation, by id. A card can only show what is in here. */
export class Catalog {
  private readonly cards = new Map<string, Card>();

  add(tool: string, data: unknown): void {
    if (tool === "search_restaurants") {
      const found = SearchReply.safeParse(data);
      for (const r of found.data?.restaurants ?? []) {
        const { matching_dishes, ...restaurant } = r;
        this.cards.set(r.restaurant_id, { kind: "restaurant", ...restaurant });
        for (const d of matching_dishes) {
          this.cards.set(d.dish_id, { kind: "dish", ...d, restaurant_id: r.restaurant_id, restaurant_name: r.name });
        }
      }
    } else if (tool === "get_menu") {
      const menu = MenuReply.safeParse(data).data;
      for (const d of menu?.dishes ?? []) {
        const known = this.cards.get(d.dish_id);
        this.cards.set(d.dish_id, {
          kind: "dish", ...d, restaurant_id: menu!.restaurant_id, restaurant_name: menu!.restaurant_name,
          delivery_eta_minutes: known?.kind === "dish" ? known.delivery_eta_minutes : null,
        });
      }
    }
  }

  get(id: string): Card | undefined {
    return this.cards.get(id);
  }
}

/**
 * Takes [[D0123]] markers out of a stream of text, even when one is split over two chunks. In a
 * sentence like "try the soup from [[R001]]" the name goes there, so that no gap is left.
 */
export class MarkerFilter {
  readonly ids: string[] = [];
  private held = "";
  private shown = "";

  constructor(private readonly nameOf: (id: string) => string | undefined = () => undefined) {}

  push(chunk: string): string {
    this.held += chunk;
    this.held = this.held.replace(/ *\[\[\s*([DR]\d{3,4})\s*\]\]/g, (_all, id: string, at: number, text: string) => {
      if (!this.ids.includes(id)) this.ids.push(id);
      const needsName = /\b(?:from|at|by|with|try|the|and|or)$/i.test(this.shown + text.slice(0, at));
      const name = needsName ? this.nameOf(id) : undefined;
      return name ? ` **${name}**` : "";
    });
    // Keep back what may be the start of a marker. A real one is never longer than this.
    const open = this.held.search(/ *(?:\[(?:\[[^\]]{0,10}\]?)?)?$/);
    const ready = this.held.slice(0, open);
    this.held = this.held.slice(open);
    this.shown = (this.shown + ready).slice(-20);
    return ready;
  }

  end(): string {
    const rest = this.held;
    this.held = "";
    return rest;
  }
}
