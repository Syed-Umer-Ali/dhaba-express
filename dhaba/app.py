"""The screen: show the menu, take the order, show the answer."""
import asyncio
import logging
from getpass import getpass

from dhaba import accounts, config, orders
from dhaba.database import create_tables
from dhaba.decorators import COMMANDS, command
from dhaba.errors import BadOrder, DhabaError, LoginRequired
from dhaba.kitchen import process_all
from dhaba.logs import setup_logging
from dhaba.models import User
from dhaba.report import build_report, save_report

logger = logging.getLogger(__name__)

LINE = "=" * 50


class Session:
    """Remembers who is logged in."""

    def __init__(self):
        self.user: User | None = None

    def require_user(self) -> User:
        if self.user is None:
            raise LoginRequired()
        return self.user


# ---------------------------------------------------------------------------
# Command layer. Every function here can be called by name through handle(),
# for example handle(session, "order chai 2"). The tests use this layer.
# ---------------------------------------------------------------------------


@command("register")
async def register(session: Session, username: str) -> str:
    password = await asyncio.to_thread(getpass, "Password: ")
    # Hashing is slow on purpose, so run it in a thread
    session.user = await asyncio.to_thread(accounts.register, username, password)
    return f"Welcome, {username}!"


@command("login")
async def login(session: Session, username: str) -> str:
    password = await asyncio.to_thread(getpass, "Password: ")
    session.user = await asyncio.to_thread(accounts.login, username, password)
    return f"Welcome back, {username}!"


@command("menu")
async def menu(session: Session) -> str:
    dishes = orders.get_menu().values()
    return "\n".join(f"{d.name:<10} Rs {d.price}" for d in dishes)


@command("order")
async def order(session: Session, dish: str, quantity: str = "1") -> str:
    user = session.require_user()
    if not quantity.isdigit():
        raise BadOrder("Quantity must be a number")
    new = orders.place_order(user, dish, int(quantity))
    return f"Order {new.id}: {new.quantity} x {new.dish}, Rs {new.total}"


@command("my-orders")
async def my_orders(session: Session) -> str:
    user = session.require_user()
    mine = orders.orders_of(user)
    if not mine:
        return "No orders yet"
    return "\n".join(
        f"Order {o.id}: {o.quantity} x {o.dish}, Rs {o.total} ({o.status})"
        for o in mine
    )


@command("cook")
async def cook(session: Session) -> str:
    session.require_user()
    done, minutes = await process_all()
    lines = [f"Order {o.id} {o.dish}: {o.status}" for o in done]
    lines.append(f"Delivery time today: {minutes} minutes")
    return "\n".join(lines)


@command("report")
async def report(session: Session) -> str:
    session.require_user()
    data = build_report(orders.all_orders())
    save_report(data)
    return (
        f"orders: {data['orders']}\n"
        f"by_status: {data['by_status']}\n"
        f"revenue: {data['revenue']}\n"
        f"best_seller: {data['best_seller']}"
    )


async def handle(session: Session, line: str) -> str:
    """Find the command, run it and turn errors into friendly messages."""
    name, *args = line.split()
    if name not in COMMANDS:
        return "Commands: " + ", ".join(COMMANDS) + ", quit"
    try:
        return await COMMANDS[name](session, *args)
    except DhabaError as error:
        return f"Sorry: {error}"
    except TypeError:
        logger.exception("Bad arguments for %s", name)
        return f"Please check what you typed after {name}"
    except Exception:
        logger.exception("Unexpected error in %s", name)
        return "Something went wrong. The details are in the log file."


# ---------------------------------------------------------------------------
# Customer-friendly menu card screen. This is what `uv run main.py` shows.
# ---------------------------------------------------------------------------


async def _ask(prompt: str) -> str:
    return (await asyncio.to_thread(input, prompt)).strip()


def _menu_card(dishes: dict) -> str:
    lines = [
        LINE,
        "                    MENU CARD",
        LINE,
        f"  {'#':<4}{'Dish':<12}{'Price':<12}{'Cook time'}",
        "-" * 50,
    ]
    for number, dish in enumerate(dishes.values(), start=1):
        lines.append(
            f"  {number:<4}{dish.name:<12}Rs {dish.price:<9}{dish.cook_seconds:.1f}s"
        )
    lines.append(LINE)
    return "\n".join(lines)


async def _do_register(session: Session) -> None:
    username = await _ask("Choose a username: ")
    if not username:
        print("Username cannot be empty.")
        return
    password = await asyncio.to_thread(getpass, "Choose a password (min 8 characters): ")
    session.user = await asyncio.to_thread(accounts.register, username, password)
    print(f"Welcome, {username}! You are now logged in.")


async def _do_login(session: Session) -> None:
    username = await _ask("Username: ")
    password = await asyncio.to_thread(getpass, "Password: ")
    session.user = await asyncio.to_thread(accounts.login, username, password)
    print(f"Welcome back, {username}!")


async def _do_order(session: Session) -> None:
    user = session.require_user()
    dishes = orders.get_menu()
    names = list(dishes)
    print(_menu_card(dishes))
    while True:
        choice = await _ask("Dish (number or name, 0 to cancel): ")
        if choice in ("0", "cancel", ""):
            print("Order cancelled.")
            return
        if choice.isdigit() and 1 <= int(choice) <= len(names):
            dish_name = names[int(choice) - 1]
        else:
            dish_name = choice.lower()
        if dish_name not in dishes:
            print(f"Sorry: We do not sell {dish_name}. Please pick from the menu.")
            continue

        quantity_text = await _ask("Quantity [1]: ")
        if quantity_text == "":
            quantity = 1
        elif quantity_text.isdigit() and 1 <= int(quantity_text) <= 20:
            quantity = int(quantity_text)
        else:
            print("Quantity must be a number from 1 to 20. Let's try again.")
            continue

        try:
            new = orders.place_order(user, dish_name, quantity)
        except BadOrder as error:
            print(f"Sorry: {error}")
            continue

        print(f"Added: Order {new.id} -> {new.quantity} x {new.dish}, Rs {new.total}")
        again = await _ask("Order something else? (y/n): ")
        if again.lower() not in ("y", "yes"):
            return


async def _do_my_orders(session: Session) -> None:
    user = session.require_user()
    mine = orders.orders_of(user)
    if not mine:
        print("You have no orders yet.")
        return
    print(f"  {'#':<4}{'Dish':<12}{'Qty':<5}{'Total':<11}Status")
    print("-" * 50)
    for o in mine:
        print(f"  {o.id:<4}{o.dish:<12}{o.quantity:<5}Rs {o.total:<8}{o.status}")


async def _do_cook(session: Session) -> None:
    session.require_user()
    waiting = orders.orders_with_status("placed")
    if not waiting:
        print("No orders are waiting in the kitchen.")
        return
    print(
        f"Kitchen started: {len(waiting)} order(s), "
        f"{config.STOVES} stove(s) working..."
    )
    done, minutes = await process_all()
    for o in done:
        print(f"  Order {o.id} {o.dish}: {o.status}")
    print(f"Delivery time today: {minutes} minutes")


async def _do_report(session: Session) -> None:
    session.require_user()
    data = build_report(orders.all_orders())
    save_report(data)
    print(f"  orders:      {data['orders']}")
    print(f"  by_status:   {data['by_status']}")
    print(f"  revenue:     Rs {data['revenue']}")
    print(f"  best_seller: {data['best_seller']}")
    print("Saved to report.json")


OPTIONS = {
    "1": "Register",
    "2": "Login",
    "3": "View menu",
    "4": "Place order",
    "5": "My orders",
    "6": "Cook orders (kitchen)",
    "7": "Sales report",
    "8": "Logout",
    "0": "Exit",
}


async def run() -> None:
    setup_logging()
    create_tables()
    session = Session()
    print(LINE)
    print("        DHABA EXPRESS - Order System")
    print(LINE)
    while True:
        who = (
            f"Logged in as: {session.user.username}"
            if session.user
            else "Not logged in"
        )
        print(f"\n[{who}]")
        for key, label in OPTIONS.items():
            print(f"  {key}. {label}")
        choice = await _ask("Choose an option: ")
        try:
            if choice in ("0", "q", "quit", "exit"):
                print("Thank you for visiting Dhaba Express!")
                return
            if choice == "1":
                await _do_register(session)
            elif choice == "2":
                await _do_login(session)
            elif choice == "3":
                print(_menu_card(orders.get_menu()))
            elif choice == "4":
                await _do_order(session)
            elif choice == "5":
                await _do_my_orders(session)
            elif choice == "6":
                await _do_cook(session)
            elif choice == "7":
                await _do_report(session)
            elif choice == "8":
                if session.user is None:
                    print("You are not logged in.")
                else:
                    print(f"Goodbye, {session.user.username}!")
                    session.user = None
            else:
                print("Please choose a number from the menu.")
        except DhabaError as error:
            print(f"Sorry: {error}")
        except (EOFError, KeyboardInterrupt):
            print("\nThank you for visiting Dhaba Express!")
            return
        except Exception:
            logger.exception("Unexpected error in menu option %s", choice)
            print("Something went wrong. The details are in the log file.")
