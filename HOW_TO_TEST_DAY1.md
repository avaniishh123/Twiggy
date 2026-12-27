# How to test Day 1 (Commerce API)

## Quick check

With the API running (`.\start.ps1` in another terminal):

```powershell
.venv\Scripts\Activate.ps1
.\validate_day1.ps1
```

It checks the server, the database, the dataset (120 restaurants, 3,000 dishes, 840 opening hours) and runs
all 145 tests. It takes about a minute and ends with `DAY 1 FULLY OPERATIONAL`.

Only the tests:

```powershell
. .\load_env.ps1
.venv\Scripts\python -m pytest
```

A full order against the running server, including delivery (about 2 minutes, while restaurants are open):

```powershell
. .\load_env.ps1
.venv\Scripts\python -m scripts.smoke
```

## By hand in the API docs

Open http://127.0.0.1:8000/docs. Press **Try it out**, fill in the body and press **Execute**.
Restaurants are closed between 02:00 and 10:00 IST, and then ordering is refused.

1. **Sign up**, `POST /api/auth/signup`. Copy the `access_token` from the answer.
   ```json
   { "email": "test@example.com", "password": "password123", "name": "Test User" }
   ```
2. **Authorize**: press the button at the top right and paste the token, without the word "Bearer".
3. **Address**, `PATCH /api/me`
   ```json
   { "address": "1 MG Road", "city": "Bengaluru", "lat": 12.9716, "lng": 77.5946 }
   ```
4. **Diet**, `PUT /api/me/diet-preferences`
   ```json
   { "diet": "veg", "allergens": ["peanut"], "default_budget": 1000 }
   ```
5. **Search**, `GET /api/me/restaurants`. The profile is applied. Every dish is vegetarian and has no peanut.
6. **Menu**, `GET /api/me/restaurants/{restaurant_id}/menu`, with an `id` from the search, such as `R001`.
7. **Add to cart**, `POST /api/cart/items`, with a dish `id` from the menu
   ```json
   { "dish_id": "PASTE_DISH_ID", "quantity": 2 }
   ```
8. **View the cart**, `GET /api/cart`
9. **Preview**, `POST /api/orders/preview`. The body can be `{}`. Copy the `confirmation_id`, which works for five minutes.
10. **Order**, `POST /api/orders`
    ```json
    { "confirmation_id": "PASTE_CONFIRMATION_ID" }
    ```
11. **Track**, `GET /api/orders/{order_id}`, with the `id` of the order. About every 30 seconds it moves on:
    PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED. `POST /api/orders/{order_id}/advance` does it at once.

## What must be refused

| Do this | Answer |
| --- | --- |
| Log in with a wrong password | 401 |
| Open the cart without a token | 401 |
| Add a dish from a restaurant with `is_open: false` | 409 `RESTAURANT_CLOSED` |
| Add a non-vegetarian dish as a vegetarian | 409 `DIETARY_RESTRICTION` |
| Add a dish with your allergen | 409 `ALLERGEN_CONFLICT` |
| Preview an empty cart | 409 `CART_EMPTY` |
| Use a confirmation id twice | 409 `CONFIRMATION_ALREADY_USED` |
| Open the menu of a restaurant that does not exist | 404 `RESTAURANT_NOT_FOUND` |

## Problems

- **Database errors in a new terminal:** a `DATABASE_URL` from another project wins over `.env`. Run
  `. .\load_env.ps1` first. `start.ps1` already handles it.
- **No restaurants:** load the dataset with `.venv\Scripts\python -m scripts.seed`. It is safe to repeat.
