# Dhaba Express

An order system for a small restaurant: accounts, menu, orders, payments, a
kitchen with a limited number of stoves, delivery time from live weather, and
a sales report.

## Run it

```
uv sync
cp .env.example .env      # Windows: copy .env.example .env
uv run main.py
```

You do not need to remember any command. The program shows a numbered menu:

```
  1. Register          5. My orders
  2. Login             6. Cook orders (kitchen)
  3. View menu         7. Sales report
  4. Place order       8. Logout
  0. Exit
```

Pick `1`, choose a username and password (8+ characters). Then pick `4`: the
menu card opens, you enter the dish number and the quantity, and the order is
saved. Pick `6` to cook and deliver, and `7` to see the report.

The same commands also work by name through `handle()` (for example
`order chai 2`), which is what the tests use.

## Test it

```
uv run pytest                              # everything
uv run pytest tests/test_1_database.py     # one milestone
```

Needs Python 3.11 or newer. Weather data: Open-Meteo.com (CC BY 4.0), free for
non-commercial use. The payment company is pretend: no real money moves.
