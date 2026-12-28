# Dhaba Express

An order system for a small restaurant: accounts, menu, orders, payments, a
kitchen with a limited number of stoves, delivery time from live weather, and
a sales report.

It runs two ways on the same SQLite database and the same `dhaba` logic:

- a **web UI** (FastAPI + HTML/CSS/JS) — recommended
- the original **terminal menu** (pure Python)

## Run the web UI

```
uv sync
cp .env.example .env      # Windows: copy .env.example .env
uv run web.py             # opens http://127.0.0.1:8000 in your browser
```

`uv run web.py` starts the FastAPI server with uvicorn and opens the browser
for you. To start it without opening a browser (or on another port):

```
uv run uvicorn dhaba.web:app --host 127.0.0.1 --port 8000
```

What you can do on the page:

- **Menu** — the menu card with price and stove time for every dish. Pick a
  quantity, add to cart, and place the order from the cart bar at the bottom.
- **Register / Login** — accounts are stored in SQLite; passwords are kept only
  as Argon2 hashes and the session lives in an HttpOnly cookie.
- **My orders** — your orders with live status badges (placed, paid, cooked,
  delivered, failed).
- **Kitchen** — the placed orders waiting for a stove. "Cook placed orders"
  runs the async kitchen: payment first, then 2 stoves at a time, then the
  rider. You see the final result of every order and today's delivery time.
- **Report** — total orders, revenue (delivered only), best seller, and a
  per-status breakdown. Each report is also saved to `report.json`.

Interactive API docs come for free with FastAPI at `http://127.0.0.1:8000/docs`.

```
dhaba/
  web.py          FastAPI app: JSON API + serves the page
  static/
    index.html    the page
    style.css     warm dhaba theme (responsive)
    app.js        vanilla JS frontend (cart, auth modal, kitchen, report)
web.py            `uv run web.py` launcher
```

## Run the terminal menu

```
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

## Deploy on Vercel

The repo is ready for Vercel's FastAPI preset:

- `[tool.vercel] entrypoint = "dhaba.web:app"` in `pyproject.toml` tells Vercel
  to run the FastAPI app in `dhaba/web.py` (the root `main.py` is the terminal
  app, not the web app).
- On Vercel the project folder is read-only (only `/tmp` is writable). At
  startup `dhaba/config.py` checks if the project folder can be written to and
  otherwise puts the database, `dhaba.log` and `report.json` in the system temp
  folder (`/tmp`). `/tmp` belongs to one function instance, so on Vercel the
  data is a demo: it can reset when Vercel starts a fresh instance. Locally
  everything stays in the project folder as before. You can also set `DB_PATH`,
  `LOG_FILE` and `REPORT_FILE` environment variables to override.

Import the GitHub repo in Vercel (framework preset: FastAPI, root directory:
the folder with `pyproject.toml`) or run `vercel deploy` from the project root.

## Test it

```
uv run pytest                              # everything
uv run pytest tests/test_1_database.py     # one milestone
```

Needs Python 3.11 or newer. Weather data: Open-Meteo.com (CC BY 4.0), free for
non-commercial use. The payment company is pretend: no real money moves.
