"""Pay-before-registering, end to end against a real MongoDB with PayPal
stubbed out. Needs MONGO_URL to reach a throwaway database; skipped otherwise.

    MONGO_URL=mongodb://127.0.0.1:27017 python -m unittest tests.test_paypal_checkout
"""

import os
import unittest
from datetime import datetime, timezone
from unittest.mock import AsyncMock, patch

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ["DB_NAME"] = "moto_paypal_checkout_test"
os.environ.setdefault("JWT_SECRET", "unit-test-secret-that-is-longer-than-thirty-two-bytes")
os.environ.setdefault("ADMIN_EMAIL", "admin@example.com")
os.environ.setdefault("ADMIN_PASSWORD", "unit-test-admin-password")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")
os.environ.setdefault("ALLOWED_HOSTS", "testserver,localhost")

import httpx  # noqa: E402
from pymongo import MongoClient  # noqa: E402
from pymongo.errors import PyMongoError  # noqa: E402

import agreements  # noqa: E402
import paypal  # noqa: E402

ORIGIN = {"Origin": os.environ["FRONTEND_URL"]}


def _mongo_up() -> bool:
    try:
        MongoClient(os.environ["MONGO_URL"], serverSelectionTimeoutMS=1500).admin.command("ping")
        return True
    except PyMongoError:
        return False


DRAWN = {"method": "drawn", "path": "M10 90L40 60L80 120L120 50L160 110L200 70"}
WRANGLER = "Ranch Wrangler Racing (18 & Over)"


def signed(**over):
    """The waiver signed and every rule initialed, as the site sends it."""
    body = {
        "version": agreements.VERSION,
        "initials": "tp",
        "rules_initialed": list(range(len(agreements.RULES))),
        "waiver_signature": dict(DRAWN),
        "rules_signature": {"method": "typed"},
    }
    body.update(over)
    return body


def rider(**over):
    body = {
        "rider_name": "Test Rider",
        "date_of_birth": "2014-05-01",
        "age": 12,
        "tshirt_size": "YL",
        "classes": ["65cc Outlaw (10–12 yrs)", "110cc Renegade (13 & Under)"],
        "agreements": signed(),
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
        "tier": "Mayhem Unleashed",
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

    def fresh_limits(self):
        for name in dir(self.server):
            limiter = getattr(self.server, name)
            if isinstance(limiter, self.server.RateLimiter):
                for attr in ("_hits", "hits", "_buckets", "buckets"):
                    store = getattr(limiter, attr, None)
                    if hasattr(store, "clear"):
                        store.clear()

    def setUp(self):
        # Every test starts with fresh rate-limit budgets.
        self.fresh_limits()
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
        self.assertEqual(held["total"], 215)
        self.assertNotIn("Pay First", self.admin_names())
        self.sent.assert_not_called()

        summary = self.client.get(f"/api/registrations/checkout/{held['checkout_token']}").json()
        self.assertEqual(summary["status"], "awaiting_payment")
        self.assertEqual(summary["kind"], "registration")

        create = self.order(held["checkout_token"])
        # The server, not the browser, sets the amount.
        self.assertEqual(create.await_args.kwargs["amount"], 215)

        r = self.capture(held["checkout_token"], captured(held["id"], "215.00", "venmo"))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["payment_method"], "venmo")
        self.assertIn("Pay First", self.admin_names())
        self.sent.assert_called_once()

        regs = {d["rider_name"]: d for d in self.client.get("/api/admin/registrations", headers=ORIGIN).json()}
        self.assertEqual(regs["Pay First"]["payment_status"], "paid")
        self.assertNotIn("expires_at", regs["Pay First"])

        # Paying twice (a second tab) does nothing more.
        again = self.capture(held["checkout_token"], captured(held["id"], "215.00", "venmo"))
        self.assertEqual(again.status_code, 200)
        self.sent.assert_called_once()

    def test_amount_mismatch_is_not_confirmed(self):
        held = self.start(body=rider(rider_name="Wrong Amount"))
        self.order(held["checkout_token"])
        r = self.capture(held["checkout_token"], captured(held["id"], "1.00"))
        self.assertEqual(r.status_code, 409)
        # Money may have moved: the hold is kept (unpaid) for the organizer to sort out.
        self.assertIn("Wrong Amount", self.admin_names())
        doc = self.db().registrations.find_one({"rider_name": "Wrong Amount"})
        self.assertEqual((doc["status"], doc["payment_status"]), ("awaiting_payment", "pending"))
        self.assertNotIn("capturing", doc)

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

    def db(self):
        return MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

    def test_second_capture_while_one_is_running_is_refused(self):
        held = self.start(body=rider(rider_name="Two Tabs"))
        self.order(held["checkout_token"], "ORDERAAA")
        self.order(held["checkout_token"], "ORDERBBB")
        # The first tab's capture is under way (claimed) when the second one arrives.
        self.db().registrations.update_one(
            {"rider_name": "Two Tabs"},
            {"$set": {"capturing": "ORDERAAA", "capturing_at": datetime.now(timezone.utc).isoformat()}},
        )
        with patch.object(paypal, "capture_order", new=AsyncMock(return_value=captured(held["id"], "215.00"))) as cap:
            r = self.client.post("/api/payments/paypal/orders/ORDERBBB/capture", json={"token": held["checkout_token"]})
        self.assertEqual(r.status_code, 409)
        cap.assert_not_called()

    def test_lost_capture_answer_is_recovered_from_the_order(self):
        held = self.start(body=rider(rider_name="Lost Answer"))
        self.order(held["checkout_token"])
        with patch.object(paypal, "capture_order", new=AsyncMock(side_effect=httpx.ReadTimeout("slow"))), \
             patch.object(paypal, "get_order", new=AsyncMock(return_value=captured(held["id"], "215.00", "card"))):
            r = self.client.post("/api/payments/paypal/orders/ORDER123/capture", json={"token": held["checkout_token"]})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["payment_status"], "paid")
        self.assertIn("Lost Answer", self.admin_names())

    def test_unknown_capture_outcome_keeps_the_hold(self):
        held = self.start(body=rider(rider_name="Unknown Outcome"))
        self.order(held["checkout_token"])
        with patch.object(paypal, "capture_order", new=AsyncMock(side_effect=httpx.ConnectError("down"))), \
             patch.object(paypal, "get_order", new=AsyncMock(side_effect=httpx.ConnectError("down"))):
            r = self.client.post("/api/payments/paypal/orders/ORDER123/capture", json={"token": held["checkout_token"]})
        self.assertEqual(r.status_code, 502)
        self.assertIn("don't pay again", r.json()["detail"])
        doc = self.db().registrations.find_one({"rider_name": "Unknown Outcome"})
        self.assertNotIn("expires_at", doc)  # never deleted: the organizer can check PayPal
        self.assertIn("Unknown Outcome", self.admin_names())

    def test_failed_capture_that_charged_nothing_can_be_retried(self):
        held = self.start(body=rider(rider_name="Retry Me"))
        self.order(held["checkout_token"])
        approved = {"status": "APPROVED", "purchase_units": [{"reference_id": held["id"], "amount": {"currency_code": "USD", "value": "215.00"}}]}
        with patch.object(paypal, "capture_order", new=AsyncMock(side_effect=paypal.PayPalError("x", status=500))), \
             patch.object(paypal, "get_order", new=AsyncMock(return_value=approved)):
            r = self.client.post("/api/payments/paypal/orders/ORDER123/capture", json={"token": held["checkout_token"]})
        self.assertEqual(r.status_code, 502)
        doc = self.db().registrations.find_one({"rider_name": "Retry Me"})
        self.assertIn("expires_at", doc)
        self.assertNotIn("capturing", doc)
        r = self.capture(held["checkout_token"], captured(held["id"], "215.00"))
        self.assertEqual(r.json()["payment_status"], "paid")

    def test_with_payment_off_the_registration_is_kept(self):
        with patch.object(paypal, "configured", return_value=False):
            self.start(body=rider(rider_name="No PayPal Yet"))
        doc = self.db().registrations.find_one({"rider_name": "No PayPal Yet"})
        self.assertNotIn("expires_at", doc)
        self.assertEqual(doc["event"], self.server.EVENT_KEY)
        self.assertIn("No PayPal Yet", self.admin_names())

    def test_registration_closes_on_race_day(self):
        with patch.object(self.server, "REGISTRATION_CLOSES", datetime(2000, 1, 1, tzinfo=timezone.utc)):
            r = self.client.post("/api/registrations", json=rider(rider_name="Too Late"))
        self.assertEqual(r.status_code, 403)

    def test_earlier_events_are_left_out_of_this_roster(self):
        self.db().registrations.insert_one({"rider_name": "Summer Rider", "classes": ["50cc Pee-Wee (3–5 yrs)"], "created_at": "2026-07-10T10:00:00+00:00", "payment_status": "paid"})
        self.client.portal.call(self.server.tag_events)  # on the app's own event loop
        doc = self.db().registrations.find_one({"rider_name": "Summer Rider"})
        self.assertEqual(doc["event"], self.server.PAST_EVENT_KEY)
        self.assertNotIn("Summer Rider", self.admin_names())

    def test_password_reset_does_not_skip_two_step_sign_in(self):
        raw, token_hash, expires = self.server.generate_reset_token()
        self.db().users.insert_one({
            "email": "twostep@example.com", "name": "Two Step", "role": "admin", "status": "active",
            "password_hash": self.server.hash_password("an-old-long-password-1"), "totp_enabled": True,
            "reset_token_hash": token_hash, "reset_expires_at": expires.isoformat(),
        })
        saved = dict(self.client.cookies)
        self.client.cookies.clear()  # a signed-out browser
        try:
            r = self.client.post(f"/api/auth/reset-password/{raw}", json={"password": "a-brand-new-long-password"}, headers=ORIGIN)
            self.assertEqual(r.status_code, 200, r.text)
            self.assertTrue(r.json().get("mfa_required"))
            self.assertNotIn(self.server.COOKIE_NAME, r.cookies)
            self.assertEqual(self.client.get("/api/auth/me", headers=ORIGIN).status_code, 401)
        finally:
            self.client.cookies.clear()
            self.client.cookies.update(saved)

    def test_cannot_capture_an_order_from_elsewhere(self):
        held = self.start(body=rider(rider_name="Other Order"))
        self.order(held["checkout_token"], "ORDERAAA")
        r = self.capture(held["checkout_token"], captured(held["id"], "215.00"), order_id="ORDERBBB")
        self.assertEqual(r.status_code, 404)

    def test_unknown_token(self):
        r = self.client.get("/api/registrations/checkout/" + "x" * 32)
        self.assertEqual(r.status_code, 404)

    def test_sponsor_fixed_tier_price_comes_from_the_server(self):
        held = self.start("/api/sponsor-inquiry", sponsor(tier="Full Throttle", amount=5))
        self.assertEqual(held["total"], 250)
        create = self.order(held["checkout_token"])
        self.assertEqual(create.await_args.kwargs["amount"], 250)
        for tier, price in (("Mayhem Unleashed", 500), ("Revved Up", 150)):
            self.assertEqual(self.start("/api/sponsor-inquiry", sponsor(tier=tier))["total"], price)

    def test_sponsor_levels_under_their_old_names_still_work(self):
        # A page opened before the levels were renamed.
        held = self.start("/api/sponsor-inquiry", sponsor(business_name="Old Page Co", tier="Silver Sponsor"))
        self.assertEqual(held["total"], 250)
        summary = self.client.get(f"/api/registrations/checkout/{held['checkout_token']}").json()
        self.assertEqual(summary["tier"], "Full Throttle")
        r = self.client.post("/api/sponsor-inquiry", json=sponsor(tier="Bronze Sponsor"))
        self.assertEqual(r.status_code, 422)

    def test_ranch_wrangler_is_a_team_of_two_adults_at_its_own_price(self):
        adult = dict(date_of_birth="1990-03-03", age=36, parent_guardian="")
        team = dict(teammate_name="Team Mate", teammate_date_of_birth="1988-07-04")
        both = ["ADULT Hellraiser (18 & Over)", WRANGLER]

        held = self.start(body=rider(rider_name="Wrangler One", classes=both, **adult, **team))
        self.assertEqual(held["total"], 165)
        summary = self.client.get(f"/api/registrations/checkout/{held['checkout_token']}").json()
        self.assertEqual([(line["name"], line["price"]) for line in summary["lines"]], [(both[0], 100), (WRANGLER, 50), ("Office fee", 5), ("Medical standby fee", 10)])
        self.assertEqual(summary["teammate_name"], "Team Mate")
        create = self.order(held["checkout_token"])
        self.assertEqual(create.await_args.kwargs["amount"], 165)
        r = self.capture(held["checkout_token"], captured(held["id"], "165.00", "card"))
        self.assertEqual(r.status_code, 200, r.text)
        listed = {d["rider_name"]: d for d in self.client.get("/api/admin/registrations").json()}["Wrangler One"]
        # The teammate did not sign online, so they sign at check-in.
        self.assertEqual((listed["teammate_name"], listed["teammate_signed"]), ("Team Mate", False))

        alone = self.start(body=rider(classes=[WRANGLER], agreements=signed(teammate_signature=dict(DRAWN)), **adult, **team))
        self.assertEqual(alone["total"], 65)
        doc = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]].registrations.find_one(
            {"checkout_token": alone["checkout_token"]}
        )
        self.assertTrue(doc["teammate_signed"])
        self.assertEqual(doc["agreements"]["teammate_signature"]["method"], "drawn")

        self.fresh_limits()
        for bad in (
            rider(classes=[WRANGLER], **adult),  # no teammate
            rider(classes=[WRANGLER], **adult, teammate_name="Kid", teammate_date_of_birth="2012-01-01"),
            rider(classes=[WRANGLER], **team),  # the rider is 12
        ):
            self.assertEqual(self.client.post("/api/registrations", json=bad).status_code, 422)

        # Without the team event, teammate details are not kept.
        self.fresh_limits()
        solo = self.start(body=rider(rider_name="No Team", **team))
        doc = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]].registrations.find_one(
            {"checkout_token": solo["checkout_token"]}
        )
        self.assertNotIn("teammate_name", doc)

    def test_the_youngest_classes_take_a_three_year_old(self):
        held = self.start(body=rider(date_of_birth="2023-06-01", age=3, classes=["50cc Pee-Wee (3–5 yrs)", '12" eBike (3–5 yrs)']))
        self.assertEqual(held["total"], 215)
        gone = self.client.post("/api/registrations", json=rider(classes=["85cc Class A (8–10 yrs)"]))
        self.assertEqual(gone.status_code, 422)

    def test_waiver_and_rules_must_be_signed_and_are_kept(self):
        unsigned = rider()
        del unsigned["agreements"]
        every = list(range(len(agreements.RULES)))
        for bad in (
            unsigned,
            rider(agreements=signed(rules_initialed=every[:-1])),
            rider(agreements=signed(version="2020-old")),
            rider(agreements=signed(initials="")),
            rider(agreements=signed(waiver_signature={"method": "drawn"})),
            rider(agreements=signed(waiver_signature={"method": "drawn", "path": "M1 1L2 2"})),
            rider(agreements=signed(waiver_signature={"method": "drawn", "path": DRAWN["path"] + "<script>"})),
            rider(agreements=signed(waiver_signature={"method": "drawn", "path": "M10 90L40 60L80 120L120 50L160 110L999 70"})),
        ):
            self.fresh_limits()
            r = self.client.post("/api/registrations", json=bad)
            self.assertEqual(r.status_code, 422, r.text)

        held = self.start(body=rider(rider_name="Signed Kid"))
        self.order(held["checkout_token"])
        self.capture(held["checkout_token"], captured(held["id"], "215.00", "venmo"))
        listed = {d["rider_name"]: d for d in self.client.get("/api/admin/registrations").json()}["Signed Kid"]
        self.assertTrue(listed["waiver_signed"])
        # Lists stay light: the signatures are read one registration at a time.
        self.assertNotIn("agreements", listed)

        from fastapi.testclient import TestClient

        url = f"/api/admin/registrations/{held['id']}/agreements"
        self.assertEqual(TestClient(self.server.app).get(url).status_code, 401)
        got = self.client.get(url).json()
        kept = got["agreements"]
        # The rider is 12, so the parent is the one who signed.
        self.assertEqual((kept["signer_name"], kept["signer_role"], kept["initials"]), ("Test Parent", "parent_guardian", "TP"))
        self.assertEqual(kept["waiver_signature"], DRAWN)
        self.assertEqual(kept["rules_signature"], {"method": "typed", "path": None})
        self.assertEqual(kept["rules_initialed"], len(agreements.RULES))
        self.assertEqual(kept["document"]["rules"]["items"], agreements.RULES)
        self.assertEqual(kept["text_sha256"], agreements.TEXT_SHA256)
        self.assertTrue(kept["ip"] and kept["signed_at"])

        patched = self.client.patch(f"/api/admin/registrations/{held['id']}", json={"notes": "checked"})
        self.assertEqual(patched.status_code, 200, patched.text)
        self.assertNotIn("agreements", patched.json())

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
        self.capture(held["checkout_token"], captured(held["id"], "215.00", "venmo"))
        sp = self.start("/api/sponsor-inquiry", sponsor(business_name="Excel Feed", tier="Gold Sponsor"))
        wr = self.start(body=rider(
            rider_name="Excel Wrangler", date_of_birth="1990-03-03", age=36, parent_guardian="",
            classes=[WRANGLER], teammate_name="Excel Mate", teammate_date_of_birth="1988-07-04",
        ))
        self.order(wr["checkout_token"])
        self.capture(wr["checkout_token"], captured(wr["id"], "65.00", "paypal"))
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
        self.assertEqual(classes, ["65cc Outlaw (10–12 yrs)", "110cc Renegade (13 & Under)"])
        head = list(roster[0])
        team_row = next(row for row in roster[1:] if row[2] == "Excel Wrangler")
        self.assertEqual(team_row[0], WRANGLER)
        self.assertEqual(team_row[head.index("Waiver")], "Signed")
        self.assertEqual(team_row[head.index("Teammate")], "Excel Mate (signs at check-in)")
        self.assertEqual(head[-1], "Checked in")
        riders_sheet = {row[0]: row for row in wb["Riders"].iter_rows(min_row=2, values_only=True)}
        self.assertEqual(riders_sheet["Excel Wrangler"][5], 65)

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
