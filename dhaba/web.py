"""FastAPI version of Dhaba Express: the same kitchen, served as a web app.

Run it with:  uv run web.py      (or:  uv run uvicorn dhaba.web:app)
"""
import asyncio
import logging
import secrets
from contextlib import asynccontextmanager
from dataclasses import asdict
from pathlib import Path

import httpx2
from fastapi import Depends, FastAPI, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from dhaba import accounts, config, orders
from dhaba.database import create_tables
from dhaba.errors import (
    DhabaError,
    LoginFailed,
    LoginRequired,
    PaymentFailed,
    UsernameTaken,
)
from dhaba.kitchen import process_all
from dhaba.logs import setup_logging
from dhaba.models import User
from dhaba.report import build_report, save_report
from dhaba.services import delivery_minutes

logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).parent / "static"
COOKIE_NAME = "dhaba_session"
COOK_LOCK = asyncio.Lock()

# token -> logged-in user. Tokens are random and kept out of the browser JS
# with an HttpOnly cookie.
SESSIONS: dict[str, User] = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    create_tables()
    yield


app = FastAPI(title="Dhaba Express", lifespan=lifespan)


# --------------------------------------------------------------------------
# Request bodies
# --------------------------------------------------------------------------


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=40)
    password: str


class NewOrder(BaseModel):
    dish: str
    quantity: int = 1


# --------------------------------------------------------------------------
# Errors and login
# --------------------------------------------------------------------------


@app.exception_handler(DhabaError)
async def dhaba_error(request: Request, error: DhabaError) -> JSONResponse:
    """DhabaError becomes a clean JSON reply with a useful HTTP status."""
    status = 400
    if isinstance(error, LoginRequired):
        status = 401
    elif isinstance(error, LoginFailed):
        status = 401
    elif isinstance(error, UsernameTaken):
        status = 409
    elif isinstance(error, PaymentFailed):
        status = 502
    return JSONResponse(status_code=status, content={"detail": str(error)})


def current_user(request: Request) -> User | None:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    return SESSIONS.get(token)


def require_user(user: User | None = Depends(current_user)) -> User:
    if user is None:
        raise LoginRequired()
    return user


def start_session(user: User, response: Response) -> None:
    token = secrets.token_urlsafe(24)
    SESSIONS[token] = user
    response.set_cookie(
        COOKIE_NAME, token, httponly=True, samesite="lax", max_age=86400
    )


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------


@app.get("/api/menu")
def api_menu() -> dict:
    return {"dishes": [asdict(dish) for dish in orders.get_menu().values()]}


@app.get("/api/delivery")
async def api_delivery() -> dict:
    """Today's estimate from the live weather (30 min, or 50 when it rains)."""
    async with httpx2.AsyncClient(timeout=5) as client:
        minutes = await delivery_minutes(client)
    return {"minutes": minutes}


@app.get("/api/auth/me")
def api_me(user: User | None = Depends(current_user)) -> dict:
    return {"user": asdict(user) if user else None}


@app.post("/api/auth/register")
async def api_register(body: Credentials, response: Response) -> dict:
    username = body.username.strip()
    if not username:
        raise DhabaError("Please choose a username")
    # Argon2 hashing is slow on purpose, so keep it off the event loop
    user = await asyncio.to_thread(accounts.register, username, body.password)
    start_session(user, response)
    return {"user": asdict(user)}


@app.post("/api/auth/login")
async def api_login(body: Credentials, response: Response) -> dict:
    user = await asyncio.to_thread(
        accounts.login, body.username.strip(), body.password
    )
    start_session(user, response)
    return {"user": asdict(user)}


@app.post("/api/auth/logout")
def api_logout(request: Request, response: Response) -> dict:
    token = request.cookies.get(COOKIE_NAME)
    if token:
        SESSIONS.pop(token, None)
    response.delete_cookie(COOKIE_NAME)
    return {"ok": True}


@app.get("/api/orders")
def api_orders(user: User = Depends(require_user)) -> dict:
    return {"orders": [asdict(order) for order in orders.orders_of(user)]}


@app.post("/api/orders", status_code=201)
def api_place_order(body: NewOrder, user: User = Depends(require_user)) -> dict:
    new = orders.place_order(user, body.dish, body.quantity)
    return {"order": asdict(new)}


@app.post("/api/cook")
async def api_cook(user: User = Depends(require_user)) -> dict:
    async with COOK_LOCK:
        waiting = orders.orders_with_status("placed")
        if not waiting:
            return {
                "cooked": [],
                "delivery_minutes": None,
                "message": "No orders are waiting in the kitchen",
            }
        done, minutes = await process_all()
    return {
        "cooked": [asdict(order) for order in done],
        "delivery_minutes": minutes,
    }


@app.get("/api/report")
def api_report(user: User = Depends(require_user)) -> dict:
    report = build_report(orders.all_orders())
    save_report(report, config.REPORT_FILE)
    return {"report": report}


# --------------------------------------------------------------------------
# The web page itself
# --------------------------------------------------------------------------

# Relative path on purpose: Vercel reads the StaticFiles(directory=...) call
# at build time so it can serve these files from its CDN (and keep them in
# the function bundle). Both point at the same folder when run from the
# project root.
app.mount("/static", StaticFiles(directory="dhaba/static"), name="static")


@app.get("/", include_in_schema=False)
def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")
