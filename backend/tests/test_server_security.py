import os
import unittest
from unittest.mock import patch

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


if __name__ == "__main__":
    unittest.main()
