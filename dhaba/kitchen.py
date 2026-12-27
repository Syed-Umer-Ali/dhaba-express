"""Pay, cook and deliver many orders at the same time."""
import asyncio
import logging

import httpx2

from dhaba import config
from dhaba.decorators import async_timer
from dhaba.errors import PaymentFailed
from dhaba.models import Dish, Order
from dhaba.orders import get_menu, orders_with_status, set_status
from dhaba.services import delivery_minutes, take_payment

logger = logging.getLogger(__name__)

# The very first httpx2 client loads the system certificates and is slow.
# Build one now, at import time, so the first order does not pay for it.
_warm_client = httpx2.AsyncClient(timeout=5)


async def process_order(
    order: Order, dish: Dish, stoves: asyncio.Semaphore
) -> None:
    """Take one order from placed to delivered, or to failed."""
    try:
        await take_payment(order)
    except PaymentFailed as error:
        logger.warning("Order %s failed payment: %s", order.id, error)
        set_status(order, "failed")
        return

    set_status(order, "paid")
    async with stoves:                     # wait for a free stove
        await asyncio.sleep(dish.cook_seconds)
    set_status(order, "cooked")
    await asyncio.sleep(0.2)               # the rider
    set_status(order, "delivered")


@async_timer
async def process_all() -> tuple[list[Order], int]:
    """Process every waiting order. Return the orders and delivery time."""
    waiting = orders_with_status("placed")
    menu = get_menu()
    stoves = asyncio.Semaphore(config.STOVES)
    async with httpx2.AsyncClient(timeout=5) as client:
        async with asyncio.TaskGroup() as tg:
            minutes = tg.create_task(delivery_minutes(client))
            for order in waiting:
                tg.create_task(
                    process_order(order, menu[order.dish], stoves)
                )
    return waiting, minutes.result()
