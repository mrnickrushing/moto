"""PayPal Checkout (Orders v2): one set of buttons for PayPal, Venmo and cards.

The browser never decides what is charged. The server creates every order
from the registration it stored, and only a capture that PayPal reports as
COMPLETED, for that registration's exact amount in USD, confirms it.

Configuration (Railway variables):
  PAYPAL_CLIENT_ID      the REST app's client id (public: the browser loads it)
  PAYPAL_CLIENT_SECRET  the REST app's secret (server only)
  PAYPAL_ENV            "sandbox" (default) or "live"
"""

from __future__ import annotations

import asyncio
import os
import time
from decimal import Decimal
from typing import Optional

import httpx

_BASES = {
    "sandbox": "https://api-m.sandbox.paypal.com",
    "live": "https://api-m.paypal.com",
}


class PayPalError(Exception):
    def __init__(self, message: str, *, status: int = 0, issue: str = ""):
        super().__init__(message)
        self.status = status
        self.issue = issue


def client_id() -> str:
    return os.environ.get("PAYPAL_CLIENT_ID", "").strip()


def _secret() -> str:
    return os.environ.get("PAYPAL_CLIENT_SECRET", "").strip()


def environment() -> str:
    env = os.environ.get("PAYPAL_ENV", "sandbox").strip().lower()
    return env if env in _BASES else "sandbox"


def configured() -> bool:
    return bool(client_id() and _secret())


def _base() -> str:
    return _BASES[environment()]


_token: dict = {"value": "", "expires": 0.0}
_token_lock = asyncio.Lock()


async def _access_token(client: httpx.AsyncClient) -> str:
    async with _token_lock:
        if _token["value"] and time.monotonic() < _token["expires"]:
            return _token["value"]
        r = await client.post(
            f"{_base()}/v1/oauth2/token",
            auth=(client_id(), _secret()),
            data={"grant_type": "client_credentials"},
        )
        if r.status_code != 200:
            raise PayPalError("PayPal sign-in failed", status=r.status_code)
        body = r.json()
        _token["value"] = body["access_token"]
        # Renew a minute early rather than race the expiry.
        _token["expires"] = time.monotonic() + max(60, int(body.get("expires_in", 300)) - 60)
        return _token["value"]


def _issue(r: httpx.Response) -> str:
    try:
        details = r.json().get("details") or []
        return (details[0] or {}).get("issue", "") if details else ""
    except Exception:
        return ""


async def _call(method: str, path: str, *, json=None, request_id: Optional[str] = None) -> dict:
    async with httpx.AsyncClient(timeout=20) as client:
        token = await _access_token(client)
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        if request_id:
            # Makes a retried create or capture return the first result instead
            # of charging twice.
            headers["PayPal-Request-Id"] = request_id
        r = await client.request(method, f"{_base()}{path}", json=json, headers=headers)
        if r.status_code == 401:
            _token["value"] = ""
        if r.status_code >= 400:
            raise PayPalError(
                f"PayPal {method} {path} failed", status=r.status_code, issue=_issue(r)
            )
        return r.json() if r.content else {}


def money(amount) -> str:
    return f"{Decimal(str(amount)).quantize(Decimal('0.01'))}"


async def create_order(*, reference: str, amount, description: str, brand: str) -> dict:
    return await _call(
        "POST",
        "/v2/checkout/orders",
        json={
            "intent": "CAPTURE",
            "purchase_units": [
                {
                    "reference_id": reference,
                    "custom_id": reference,
                    "description": description[:127],
                    "amount": {"currency_code": "USD", "value": money(amount)},
                }
            ],
            "application_context": {
                "brand_name": brand[:127],
                "shipping_preference": "NO_SHIPPING",
                "user_action": "PAY_NOW",
            },
        },
    )


async def get_order(order_id: str) -> dict:
    return await _call("GET", f"/v2/checkout/orders/{order_id}")


async def capture_order(order_id: str) -> dict:
    """Capture an approved order. An order captured before (a retry, two tabs)
    is read back instead, so the caller always sees the order's final state."""
    try:
        return await _call(
            "POST", f"/v2/checkout/orders/{order_id}/capture", json={}, request_id=f"capture-{order_id}"
        )
    except PayPalError as e:
        if e.issue == "ORDER_ALREADY_CAPTURED":
            return await get_order(order_id)
        raise


def summarize(order: dict) -> dict:
    """The facts a capture result is checked against, from either the capture
    response or a fetched order."""
    unit = (order.get("purchase_units") or [{}])[0]
    captures = ((unit.get("payments") or {}).get("captures")) or []
    capture = captures[0] if captures else {}
    amount = capture.get("amount") or unit.get("amount") or {}
    source = order.get("payment_source") or {}
    method = "venmo" if "venmo" in source else "card" if "card" in source else "paypal"
    return {
        "order_status": order.get("status", ""),
        "capture_status": capture.get("status", ""),
        "capture_id": capture.get("id", ""),
        "reference": unit.get("reference_id", ""),
        "currency": amount.get("currency_code", ""),
        "value": amount.get("value", ""),
        "method": method,
    }
