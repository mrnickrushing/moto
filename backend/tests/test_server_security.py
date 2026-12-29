import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from bson import ObjectId
from fastapi import HTTPException
from pydantic import ValidationError
from starlette.responses import Response

os.environ.setdefault("MONGO_URL", "mongodb://127.0.0.1:27017")
os.environ.setdefault("DB_NAME", "moto_security_test")
os.environ.setdefault(
    "JWT_SECRET", "unit-test-secret-that-is-longer-than-thirty-two-bytes"
)
os.environ.setdefault("ADMIN_EMAIL", "admin@example.com")
os.environ.setdefault("ADMIN_PASSWORD", "unit-test-admin-password")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

import agreements  # noqa: E402
import server  # noqa: E402
from server import (  # noqa: E402
    REGISTRATION_FEES,
    WRANGLER_CLASS,
    RegistrationCreate,
    SponsorInquiryCreate,
    entries_total,
    create_access_token,
    set_auth_cookie,
    validate_configuration,
)

# Every registration pays these once at checkout, on top of its entries.
FEES = sum(price for _, price in REGISTRATION_FEES)

DRAWN = {"method": "drawn", "path": "M10 90L40 60L80 120L120 50L160 110L200 70"}


def signed(**over):
    body = {
        "version": agreements.VERSION,
        "initials": "tp",
        "rules_initialed": list(range(len(agreements.RULES))),
        "waiver_signature": dict(DRAWN),
        "rules_signature": {"method": "typed"},
    }
    body.update(over)
    return body


def adult_team(**over):
    body = valid_registration()
    body.update(
        date_of_birth="1990-03-03",
        age=36,
        parent_guardian="",
        classes=[WRANGLER_CLASS],
        teammate_name="Team Mate",
        teammate_date_of_birth="1988-07-04",
    )
    body.update(over)
    return body


def valid_registration():
    return {
        "rider_name": "Test Rider",
        "date_of_birth": "2010-05-01",
        "age": 16,
        "tshirt_size": "Adult M",
        "classes": ["TEEN Next Gen (13–17 yrs)"],
        "parent_guardian": "Test Parent",
        "email": "rider@example.com",
        "phone": "555-111-2222",
        "emergency_name": "Emergency Contact",
        "emergency_relationship": "Parent",
        "emergency_phone": "555-333-4444",
        "payment_method": "venmo_cash",
        "agreements": signed(),
    }


class ServerSecurityTest(unittest.TestCase):
    def test_valid_registration_is_accepted(self):
        # The rejections below mean something only if this passes.
        reg = RegistrationCreate(**valid_registration())
        self.assertEqual(reg.agreements.initials, "TP")
        self.assertEqual(reg.teammate_name, "")

    def test_registration_needs_the_signed_waiver_and_every_rule_initialed(self):
        unsigned = valid_registration()
        del unsigned["agreements"]
        every = list(range(len(agreements.RULES)))
        for bad in (
            unsigned,
            {**valid_registration(), "agreements": signed(rules_initialed=every[1:])},
            {**valid_registration(), "agreements": signed(rules_initialed=every + [len(every)])},
            {**valid_registration(), "agreements": signed(version="older-wording")},
            {**valid_registration(), "agreements": signed(initials="<b>")},
            {**valid_registration(), "agreements": signed(rules_signature={"method": "drawn"})},
        ):
            with self.assertRaises(ValidationError):
                RegistrationCreate(**bad)

    def test_a_drawn_signature_is_only_a_pen_path(self):
        ok = DRAWN["path"]
        self.assertTrue(agreements.valid_signature_path(ok))
        for bad in (
            "",
            "M1 1L2 2",  # a dot, not a signature
            ok + "<script>alert(1)</script>",
            ok + " Z",
            ok.replace("L200 70", "L999 70"),  # off the pad
            ok.replace("L200 70", "L200 241"),
            "M10 90" + "L10 90" * 5000,  # too long
            "m10 90l40 60l80 120l120 50l160 110l200 70",
        ):
            self.assertFalse(agreements.valid_signature_path(bad), bad[:40])

    def test_ranch_wrangler_is_two_adults_and_priced_on_its_own(self):
        team = RegistrationCreate(**adult_team())
        self.assertEqual(entries_total(team.classes), 50 + FEES)
        both = ["ADULT Hellraiser (18 & Over)", WRANGLER_CLASS, '12" eBike (3–5 yrs)']
        self.assertEqual(entries_total(both), 250 + FEES)
        for bad in (
            adult_team(teammate_name=""),
            adult_team(teammate_date_of_birth=None),
            adult_team(teammate_date_of_birth="2012-01-01"),
            # 17 on the cutoff date, even though 18 by race day.
            adult_team(teammate_date_of_birth="2009-01-15"),
            {**valid_registration(), "classes": [WRANGLER_CLASS], "teammate_name": "Team Mate", "teammate_date_of_birth": "1988-07-04"},
        ):
            with self.assertRaises(ValidationError):
                RegistrationCreate(**bad)
        # Teammate details and signature mean nothing without the team event.
        solo = RegistrationCreate(
            **{**valid_registration(), "teammate_name": "Team Mate", "teammate_date_of_birth": "1988-07-04",
               "agreements": signed(teammate_signature=dict(DRAWN))}
        )
        self.assertEqual((solo.teammate_name, solo.teammate_date_of_birth, solo.agreements.teammate_signature), ("", None, None))

    def test_sponsor_level_prices_come_from_the_server(self):
        base = dict(business_name="Feed Co", contact_name="Owner", email="o@example.com", phone="555-444-5555")
        prices = {"Mayhem Unleashed": 500, "Full Throttle": 250, "Revved Up": 150, "Gold Sponsor": 500, "Silver Sponsor": 250}
        for tier, price in prices.items():
            self.assertEqual(SponsorInquiryCreate(tier=tier, amount=1, **base).price(), price)
        self.assertEqual(SponsorInquiryCreate(tier="Silver Sponsor", **base).tier, "Full Throttle")
        with self.assertRaises(ValidationError):
            SponsorInquiryCreate(tier="Platinum", **base)

    def test_registration_rejects_tampered_class(self):
        payload = valid_registration()
        payload["classes"] = ["Unlimited Free Entries"]
        with self.assertRaises(ValidationError):
            RegistrationCreate(**payload)

    def test_registration_rejects_age_mismatch(self):
        payload = valid_registration()
        payload["age"] = 18
        with self.assertRaises(ValidationError):
            RegistrationCreate(**payload)

    def test_configuration_rejects_weak_jwt_secret(self):
        with patch.dict(os.environ, {"JWT_SECRET": "secret"}):
            with self.assertRaises(RuntimeError):
                validate_configuration()

    def test_auth_cookie_is_http_only_and_same_site(self):
        token = create_access_token("507f1f77bcf86cd799439011", "admin@example.com")
        response = Response()
        set_auth_cookie(response, token)
        cookie = response.headers["set-cookie"].lower()
        self.assertIn("httponly", cookie)
        self.assertIn("samesite=lax", cookie)
        self.assertNotIn("domain=", cookie)


class FakeUsers:
    """Just enough of a Mongo collection for the sign-in code: equality and $ne."""

    def __init__(self, *docs):
        self.docs = [dict(d) for d in docs]

    def _match(self, doc, query):
        for key, want in query.items():
            if isinstance(want, dict):
                if "$ne" in want and doc.get(key) == want["$ne"]:
                    return False
                if "$exists" in want and (key in doc) != want["$exists"]:
                    return False
            elif doc.get(key) != want:
                return False
        return True

    async def find_one(self, query):
        return next((dict(d) for d in self.docs if self._match(d, query)), None)

    async def insert_one(self, doc):
        self.docs.append(dict(doc))

    async def update_one(self, query, change):
        for doc in self.docs:
            if self._match(doc, query):
                doc.update(change.get("$set", {}))
                return

    async def find(self, query):
        for doc in [dict(d) for d in self.docs if self._match(d, query)]:
            yield doc


def using(users):
    return patch.object(server, "db", SimpleNamespace(users=users, admin_actions=AsyncMock()))


class AdminSessionTests(unittest.IsolatedAsyncioTestCase):
    async def who(self, users, token):
        request = SimpleNamespace(cookies={server.COOKIE_NAME: token})
        with using(users):
            return await server.get_current_admin(request, Response())

    async def test_changing_the_password_ends_older_sessions(self):
        uid = ObjectId()
        token = create_access_token(str(uid), "a@example.com")
        admin = {"_id": uid, "email": "a@example.com", "role": "admin"}
        now = datetime.now(timezone.utc)
        self.assertEqual((await self.who(FakeUsers(admin), token))["email"], "a@example.com")
        for changed, ok in ((now - timedelta(minutes=1), True), (now, True), (now + timedelta(seconds=2), False)):
            users = FakeUsers({**admin, "password_updated_at": changed.isoformat()})
            if ok:
                await self.who(users, token)
            else:
                with self.assertRaises(HTTPException) as refused:
                    await self.who(users, token)
                self.assertEqual(refused.exception.status_code, 401)

    async def test_a_removed_first_admin_stays_removed(self):
        other = {"_id": ObjectId(), "email": "b@example.com", "role": "admin", "status": "active"}
        users = FakeUsers(other)
        with using(users):
            await server.seed_admin()
        self.assertEqual([d["email"] for d in users.docs], ["b@example.com"])

    async def test_an_empty_or_only_invited_dashboard_gets_its_first_admin(self):
        for docs in ((), ({"_id": ObjectId(), "email": "b@example.com", "role": "admin", "status": "pending"},)):
            users = FakeUsers(*docs)
            with using(users):
                await server.seed_admin()
            self.assertIn(os.environ["ADMIN_EMAIL"], [d["email"] for d in users.docs])

    async def test_a_new_environment_password_ends_older_sessions(self):
        users = FakeUsers({"_id": ObjectId(), "email": os.environ["ADMIN_EMAIL"], "role": "admin",
                           "password_hash": server.hash_password("the-old-password")})
        with using(users):
            await server.seed_admin()
        self.assertIn("password_updated_at", users.docs[0])


class AuthenticatorSecretTests(unittest.IsolatedAsyncioTestCase):
    async def test_secrets_are_encrypted_and_old_ones_converted_once(self):
        users = FakeUsers({"_id": 1, "totp_secret": "JBSWY3DPEHPK3PXP"}, {"_id": 2, "totp_secret_pending": "KRSXG5A"}, {"_id": 3})
        with using(users):
            await server.seal_old_totp()
            sealed = [dict(d) for d in users.docs]
            await server.seal_old_totp()
        self.assertEqual(users.docs, sealed)
        self.assertNotIn("JBSWY3DPEHPK3PXP", str(users.docs))
        self.assertEqual(server.open_totp(users.docs[0]["totp_secret"]), "JBSWY3DPEHPK3PXP")
        self.assertEqual(server.open_totp(users.docs[1]["totp_secret_pending"]), "KRSXG5A")
        self.assertEqual(server.open_totp("JBSWY3DPEHPK3PXP"), "JBSWY3DPEHPK3PXP")
        with patch.dict(os.environ, {"JWT_SECRET": "another-secret-that-is-longer-than-thirty-two"}):
            self.assertEqual(server.open_totp(users.docs[0]["totp_secret"]), "")


if __name__ == "__main__":
    unittest.main()
