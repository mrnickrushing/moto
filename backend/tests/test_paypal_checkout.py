"""Pay-before-registering, end to end against a real MongoDB with PayPal
stubbed out. Needs MONGO_URL to reach a throwaway database; skipped otherwise.

    MONGO_URL=mongodb://127.0.0.1:27017 python -m unittest tests.test_paypal_checkout
"""

import os
import unittest
from unittest.mock import AsyncMock, patch

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ["DB_NAME"] = "moto_paypal_checkout_test"
os.environ.setdefault("JWT_SECRET", "unit-test-secret-that-is-longer-than-thirty-two-bytes")
os.environ.setdefault("ADMIN_EMAIL", "admin@example.com")
os.environ.setdefault("ADMIN_PASSWORD", "unit-test-admin-password")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")
os.environ.setdefault("ALLOWED_HOSTS", "testserver,localhost")

from pymongo import MongoClient  # noqa: E402
from pymongo.errors import PyMongoError  # noqa: E402

import paypal  # noqa: E402

ORIGIN = {"Origin": os.environ["FRONTEND_URL"]}


def _mongo_up() -> bool:
    try:
        MongoClient(os.environ["MONGO_URL"], serverSelectionTimeoutMS=1500).admin.command("ping")
        return True
    except PyMongoError:
        return False


def rider(**over):
    body = {
        "rider_name": "Test Rider",
        "date_of_birth": "2014-05-01",
        "age": 11,
        "tshirt_size": "YL",
        "classes": ["65cc Class B (10–12 yrs)", "110cc Open (12 & Under)"],
        "parent_guardian": "Test Parent",
        "email": "rider@example.com",
        "phone": "555-111-2222",
        "emergency_name": "Emergency Contact",
        "emergency_relationship": "Parent",
        "emergency_phone": "555-333-4444",
    }
    body.update(over)
    return body


def sponsor(**over):
    body = {
        "business_name": "Test Feed & Tack",
        "contact_name": "Test Owner",
        "email": "owner@example.com",
        "phone": "555-444-5555",
        "tier": "Gold Sponsor",
        "message": "",
    }
    body.update(over)
    return body


def captured(reference, value, source="venmo", status="COMPLETED"):
    """The shape PayPal returns from a capture."""
    return {
        "id": "ORDER123",
        "status": "COMPLETED",
        "payment_source": {source: {}},
        "purchase_units": [
            {
                "reference_id": reference,
                "payments": {
                    "captures": [
                        {
                            "id": "CAPTURE9",
                            "status": status,
                            "amount": {"currency_code": "USD", "value": value},
                        }
                    ]
                },
            }
        ],
    }


@unittest.skipUnless(_mongo_up(), "needs a MongoDB at MONGO_URL")
class CheckoutTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient

        import server

        cls.server = server
        MongoClient(os.environ["MONGO_URL"]).drop_database(os.environ["DB_NAME"])
        cls.client_cm = TestClient(server.app)
        cls.client = cls.client_cm.__enter__()
        # Browsers send Origin on every POST; the CSRF check expects it.
        cls.client.headers.update(ORIGIN)
        r = cls.client.post(
            "/api/auth/login",
            json={"email": os.environ["ADMIN_EMAIL"], "password": os.environ["ADMIN_PASSWORD"]},
            headers=ORIGIN,
        )
        assert r.status_code == 200, r.text

    @classmethod
    def tearDownClass(cls):
        cls.client_cm.__exit__(None, None, None)
        MongoClient(os.environ["MONGO_URL"]).drop_database(os.environ["DB_NAME"])

    def setUp(self):
        # Every test starts with fresh rate-limit budgets.
        for name in dir(self.server):
            limiter = getattr(self.server, name)
            if isinstance(limiter, self.server.RateLimiter):
                for attr in ("_hits", "hits", "_buckets", "buckets"):
                    store = getattr(limiter, attr, None)
                    if hasattr(store, "clear"):
                        store.clear()
        self.paypal_on = patch.object(paypal, "configured", return_value=True)
        self.paypal_on.start()
        self.emails = patch.object(self.server, "_send_registration_emails", new=AsyncMock())
        self.sponsor_emails = patch.object(self.server, "_send_sponsor_emails", new=AsyncMock())
        self.sent = self.emails.start()
        self.sponsor_sent = self.sponsor_emails.start()

    def tearDown(self):
        patch.stopall()

    def admin_names(self):
        r = self.client.get("/api/admin/registrations", headers=ORIGIN)
        self.assertEqual(r.status_code, 200, r.text)
        return [d["rider_name"] for d in r.json()]

    def start(self, path="/api/registrations", body=None):
        r = self.client.post(path, json=body or rider())
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def order(self, token, order_id="ORDER123"):
        with patch.object(paypal, "create_order", new=AsyncMock(return_value={"id": order_id})) as create:
            r = self.client.post("/api/payments/paypal/orders", json={"token": token})
        self.assertEqual(r.status_code, 200, r.text)
        return create

    def capture(self, token, result, order_id="ORDER123"):
        with patch.object(paypal, "capture_order", new=AsyncMock(return_value=result)):
            return self.client.post(
                f"/api/payments/paypal/orders/{order_id}/capture", json={"token": token}
            )

    def test_registration_only_counts_after_payment(self):
        held = self.start(body=rider(rider_name="Pay First"))
        self.assertEqual(held["total"], 200)
        self.assertNotIn("Pay First", self.admin_names())
        self.sent.assert_not_called()

        summary = self.client.get(f"/api/registrations/checkout/{held['checkout_token']}").json()
        self.assertEqual(summary["status"], "awaiting_payment")
        self.assertEqual(summary["kind"], "registration")

        create = self.order(held["checkout_token"])
        # The server, not the browser, sets the amount.
        self.assertEqual(create.await_args.kwargs["amount"], 200)

        r = self.capture(held["checkout_token"], captured(held["id"], "200.00", "venmo"))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["payment_method"], "venmo")
        self.assertIn("Pay First", self.admin_names())
        self.sent.assert_called_once()

        regs = {d["rider_name"]: d for d in self.client.get("/api/admin/registrations", headers=ORIGIN).json()}
        self.assertEqual(regs["Pay First"]["payment_status"], "paid")
        self.assertNotIn("expires_at", regs["Pay First"])

        # Paying twice (a second tab) does nothing more.
        again = self.capture(held["checkout_token"], captured(held["id"], "200.00", "venmo"))
        self.assertEqual(again.status_code, 200)
        self.sent.assert_called_once()

    def test_amount_mismatch_is_not_confirmed(self):
        held = self.start(body=rider(rider_name="Wrong Amount"))
        self.order(held["checkout_token"])
        r = self.capture(held["checkout_token"], captured(held["id"], "1.00"))
        self.assertEqual(r.status_code, 409)
        self.assertNotIn("Wrong Amount", self.admin_names())

    def test_declined_card_asks_for_another_method(self):
        held = self.start(body=rider(rider_name="Declined"))
        self.order(held["checkout_token"])
        with patch.object(
            paypal, "capture_order",
            new=AsyncMock(side_effect=paypal.PayPalError("x", status=422, issue="INSTRUMENT_DECLINED")),
        ):
            r = self.client.post(
                "/api/payments/paypal/orders/ORDER123/capture", json={"token": held["checkout_token"]}
            )
        self.assertEqual(r.status_code, 402)
        self.assertNotIn("Declined", self.admin_names())

    def test_cannot_capture_an_order_from_elsewhere(self):
        held = self.start(body=rider(rider_name="Other Order"))
        self.order(held["checkout_token"], "ORDERAAA")
        r = self.capture(held["checkout_token"], captured(held["id"], "200.00"), order_id="ORDERBBB")
        self.assertEqual(r.status_code, 404)

    def test_unknown_token(self):
        r = self.client.get("/api/registrations/checkout/" + "x" * 32)
        self.assertEqual(r.status_code, 404)

    def test_sponsor_fixed_tier_price_comes_from_the_server(self):
        held = self.start("/api/sponsor-inquiry", sponsor(tier="Silver Sponsor", amount=5))
        self.assertEqual(held["total"], 250)
        create = self.order(held["checkout_token"])
        self.assertEqual(create.await_args.kwargs["amount"], 250)

    def test_sponsor_custom_amount(self):
        r = self.client.post("/api/sponsor-inquiry", json=sponsor(tier="Custom amount"))
        self.assertEqual(r.status_code, 422)
        r = self.client.post("/api/sponsor-inquiry", json=sponsor(tier="Custom amount", amount=10))
        self.assertEqual(r.status_code, 422)
        held = self.start("/api/sponsor-inquiry", sponsor(business_name="Custom Co", tier="Custom amount", amount=125))
        self.assertEqual(held["total"], 125)
        r = self.client.get("/api/admin/sponsor-inquiries", headers=ORIGIN)
        self.assertEqual(r.status_code, 200, r.text)
        listed = r.json()
        self.assertNotIn("Custom Co", [s["business_name"] for s in listed])

        summary = self.client.get(f"/api/registrations/checkout/{held['checkout_token']}").json()
        self.assertEqual(summary["kind"], "sponsor")
        sponsor_id = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]].sponsor_inquiries.find_one(
            {"checkout_token": held["checkout_token"]}
        )["_id"]
        self.order(held["checkout_token"])
        r = self.capture(held["checkout_token"], captured(str(sponsor_id), "125.00", "paypal"))
        self.assertEqual(r.status_code, 200, r.text)
        listed = self.client.get("/api/admin/sponsor-inquiries", headers=ORIGIN).json()
        paid = {s["business_name"]: s for s in listed}["Custom Co"]
        self.assertEqual((paid["payment_status"], paid["payment_method"], paid["total"]), ("paid", "paypal", 125))
        self.sponsor_sent.assert_called_once()

    def test_excel_roster_and_sponsors(self):
        from io import BytesIO

        from openpyxl import load_workbook

        # Sent by a page opened before shirt sizes were dropped: accepted, not kept.
        held = self.start(body=rider(rider_name="=HYPERLINK(\"http://x\")", tshirt_size="YL"))
        self.order(held["checkout_token"])
        self.capture(held["checkout_token"], captured(held["id"], "200.00", "venmo"))
        sp = self.start("/api/sponsor-inquiry", sponsor(business_name="Excel Feed", tier="Gold Sponsor"))
        sponsor_id = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]].sponsor_inquiries.find_one(
            {"checkout_token": sp["checkout_token"]}
        )["_id"]
        self.order(sp["checkout_token"])
        self.capture(sp["checkout_token"], captured(str(sponsor_id), "500.00", "card"))
        self.start(body=rider(rider_name="Never Paid"))

        from fastapi.testclient import TestClient

        self.assertEqual(TestClient(self.server.app).get("/api/admin/roster.xlsx").status_code, 401)
        r = self.client.get("/api/admin/roster.xlsx")
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn("attachment", r.headers["content-disposition"])
        wb = load_workbook(BytesIO(r.content))
        self.assertEqual(wb.sheetnames, ["Roster by class", "Riders", "Sponsors"])

        roster = list(wb["Roster by class"].iter_rows(values_only=True))
        self.assertNotIn("Shirt", " ".join(str(h) for h in roster[0]))
        riders = [row[2] for row in roster[1:]]
        self.assertNotIn("Never Paid", riders)
        # Typed text stays text: it is stored as a string, not a formula.
        cell = next(c for c in wb["Roster by class"]["C"] if c.value and str(c.value).startswith("=HYPERLINK"))
        self.assertEqual(cell.data_type, "s")
        # Classes follow the site's order.
        classes = [row[0] for row in roster[1:] if row[2] == cell.value]
        self.assertEqual(classes, ["65cc Class B (10–12 yrs)", "110cc Open (12 & Under)"])

        doc = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]].registrations.find_one({"_id": __import__("bson").ObjectId(held["id"])})
        self.assertNotIn("tshirt_size", doc)

        sponsors = {row[0]: row for row in wb["Sponsors"].iter_rows(min_row=2, values_only=True)}
        self.assertEqual(sponsors["Excel Feed"][5:8], (500, "Paid", "Card (via PayPal)"))


class SummarizeTest(unittest.TestCase):
    def test_reads_method_and_capture(self):
        s = paypal.summarize(captured("abc", "200.00", "card"))
        self.assertEqual(
            (s["method"], s["capture_status"], s["value"], s["reference"]),
            ("card", "COMPLETED", "200.00", "abc"),
        )

    def test_money_has_two_decimals(self):
        self.assertEqual(paypal.money(200), "200.00")
        self.assertEqual(paypal.money(125.5), "125.50")


if __name__ == "__main__":
    unittest.main()
