# How to test Genie by hand

Start the three programs as described in [README.md](README.md#run), with `GENIE_EVAL_LOGIN=true` in `.env`,
and open http://localhost:3000. In the real dataset most restaurants are open from 10:00 to 23:00 IST.

| Do this | Expect this |
| --- | --- |
| **Test profile**: vegetarian, peanut allergy, Bengaluru, budget 500 | The chat opens, preferences show on the left |
| "Something nice" | One question, cart stays empty |
| "Something spicy under 300, for one" | Tool calls appear while they run, then dish cards. No meat, no peanut |
| Press **Add** on a card | The cart on the right changes |
| "Make it two" | Quantity 2, new total |
| "Swap it for something milder" | The old dish is gone, the new one is in |
| **Review order** | Preview with dishes, total, address, time. Nothing ordered |
| "Looks nice" | Still nothing ordered |
| Change a quantity, then try the old **Confirm order** button | It is gone. Ask for a new preview |
| **Review order**, then **Confirm order** | Order card with an id, cart is empty |
| Wait 30 seconds | The status moves on by itself |
| "Cancel my order", soon after placing one | Cancelled, unless cooking has started |
| New test profile without a budget, order more than ₹2,000, confirm | A second question for the exact amount |
| Reload the page | The conversation is in the list on the left |
| Narrow the window to phone width | Menu and cart open from buttons at the top |

Automated tests: `npm test` in `genie/`. Evaluation with the real model: `npm run eval`.
