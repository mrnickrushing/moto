import hashlib
import io
import logging
import os
import re
import secrets
from datetime import date, datetime, timezone, timedelta
from pathlib import Path
from typing import List, Optional, Annotated, Any, Literal
from urllib.parse import urlsplit
from uuid import uuid4

import bcrypt
import jwt
import pyotp
import qrcode
import qrcode.image.svg
import sentry_sdk
import stripe
from bson import ObjectId
from bson.errors import InvalidId
from dotenv import load_dotenv
from fastapi import (
    FastAPI,
    APIRouter,
    BackgroundTasks,
    Request,
    Response,
    HTTPException,
    Depends,
)
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument
import httpx
from pymongo.errors import DuplicateKeyError
from pydantic import (
    BaseModel,
    Field,
    ConfigDict,
    BeforeValidator,
    EmailStr,
    StringConstraints,
    field_validator,
    model_validator,
)
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from security import (
    CsrfOriginMiddleware,
    RateLimit,
    RateLimiter,
    RequestSizeLimitMiddleware,
    SecurityHeadersMiddleware,
    _client_ip,
    csv_values,
    scrub_sentry_event,
)

import agreements as waiver_docs
import emailer
import paypal
import roster_xlsx

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

# ----------------------------------------------------------------------------
# Config / DB
# ----------------------------------------------------------------------------
ENVIRONMENT = os.environ.get("ENVIRONMENT", "development").strip().lower()
IS_PRODUCTION = ENVIRONMENT in {"production", "prod"}

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

stripe.api_key = os.environ.get("STRIPE_SECRET_KEY", "").strip()
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
JWT_ALGORITHM = "HS256"
JWT_ISSUER = "moto-api"
JWT_AUDIENCE = "moto-admin"
ACCESS_TOKEN_MINUTES = 30
ENTRY_PRICE = 100.0
TAX_MODE = "calc_only"  # Stripe Tax calculates at checkout
COOKIE_NAME = "__Host-moto_admin" if IS_PRODUCTION else "moto_admin"

frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:3000").rstrip("/")
allowed_origins = [frontend_url, *csv_values(os.environ.get("CORS_ORIGINS"))]
if not IS_PRODUCTION:
    allowed_origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])
allowed_origins = list(dict.fromkeys(allowed_origins))

allowed_hosts = csv_values(os.environ.get("ALLOWED_HOSTS"))
railway_domain = os.environ.get("RAILWAY_PUBLIC_DOMAIN", "").strip()
frontend_host = urlsplit(frontend_url).hostname
if railway_domain:
    allowed_hosts.append(railway_domain)
if frontend_host:
    allowed_hosts.append(frontend_host)
if not IS_PRODUCTION:
    allowed_hosts.extend(["localhost", "127.0.0.1", "testserver"])
allowed_hosts = list(dict.fromkeys(allowed_hosts)) or ["*"]

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)

SENTRY_DSN = os.environ.get("SENTRY_DSN", "").strip()
if SENTRY_DSN:
    try:
        traces_sample_rate = min(
            1.0, max(0.0, float(os.environ.get("SENTRY_TRACES_SAMPLE_RATE", "0.1")))
        )
    except ValueError:
        traces_sample_rate = 0.1
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        environment=ENVIRONMENT,
        release=os.environ.get("SENTRY_RELEASE")
        or os.environ.get("RAILWAY_GIT_COMMIT_SHA"),
        send_default_pii=False,
        traces_sample_rate=traces_sample_rate,
        before_send=scrub_sentry_event,
        integrations=[
            StarletteIntegration(
                transaction_style="url",
                failed_request_status_codes={*range(500, 600)},
            ),
            FastApiIntegration(
                transaction_style="url",
                failed_request_status_codes={*range(500, 600)},
            ),
        ],
    )

app = FastAPI(
    title="Moto Mayhem API",
    docs_url=None if IS_PRODUCTION else "/api/docs",
    redoc_url=None,
    openapi_url=None if IS_PRODUCTION else "/api/openapi.json",
)
api_router = APIRouter(prefix="/api")


# ----------------------------------------------------------------------------
# Mongo helpers
# ----------------------------------------------------------------------------
def _validate_object_id(v: Any) -> str:
    if isinstance(v, ObjectId):
        return str(v)
    return str(v)


PyObjectId = Annotated[str, BeforeValidator(_validate_object_id)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True, arbitrary_types_allowed=True)
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        if not doc:
            return None
        return cls(**doc)

    def to_mongo(self) -> dict:
        data = self.model_dump(by_alias=True, exclude_none=True)
        data.pop("_id", None)
        return data


# ----------------------------------------------------------------------------
# Auth utilities
# ----------------------------------------------------------------------------
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
    except (TypeError, ValueError):
        return False


def get_jwt_secret() -> str:
    return os.environ["JWT_SECRET"]


INVITE_TOKEN_EXPIRY_HOURS = 168  # 7 days


def hash_invite_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_invite_token() -> tuple[str, str, datetime]:
    """Returns (raw_token_for_the_email_link, hash_stored_in_mongo, expires_at)."""
    raw_token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=INVITE_TOKEN_EXPIRY_HOURS)
    return raw_token, hash_invite_token(raw_token), expires_at


RESET_TOKEN_EXPIRY_HOURS = 1  # short-lived: this is an active-account credential reset


def generate_reset_token() -> tuple[str, str, datetime]:
    """Returns (raw_token_for_the_email_link, hash_stored_in_mongo, expires_at)."""
    raw_token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=RESET_TOKEN_EXPIRY_HOURS)
    return raw_token, hash_invite_token(raw_token), expires_at


# ----------------------------------------------------------------------------
# Two-factor auth (TOTP)
# ----------------------------------------------------------------------------
TOTP_ISSUER = "MOTO Mayhem Rodeo"
MFA_PENDING_TOKEN_MINUTES = 5
BACKUP_CODE_COUNT = 8


def totp_qr_svg(secret: str, email: str) -> str:
    uri = pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=TOTP_ISSUER)
    img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage)
    buf = io.BytesIO()
    img.save(buf)
    return buf.getvalue().decode("utf-8")


def generate_backup_codes(count: int = BACKUP_CODE_COUNT) -> list[str]:
    return [f"{secrets.token_hex(4).upper()[:4]}-{secrets.token_hex(4).upper()[:4]}" for _ in range(count)]


def hash_backup_code(code: str) -> str:
    # Normalize so "abcd-1234" and "ABCD-1234" hash the same.
    return hashlib.sha256(code.strip().upper().encode("utf-8")).hexdigest()


def create_mfa_pending_token(user_id: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "iat": now,
        "nbf": now,
        "exp": now + timedelta(minutes=MFA_PENDING_TOKEN_MINUTES),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "jti": str(uuid4()),
        "type": "mfa_pending",
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def decode_mfa_pending_token(token: str) -> ObjectId:
    try:
        payload = jwt.decode(
            token,
            get_jwt_secret(),
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            options={"require": ["sub", "iat", "nbf", "exp", "iss", "aud", "jti", "type"]},
        )
        if payload.get("type") != "mfa_pending":
            raise HTTPException(status_code=401, detail="Invalid or expired code challenge")
        return parse_object_id(payload["sub"], detail="Invalid code challenge")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Code challenge expired, please sign in again")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid or expired code challenge")


async def log_admin_action(
    actor_email: str | None, action: str, target: str = "", detail: str = ""
) -> None:
    """Best-effort audit trail for admin-authenticated mutations. Never raises
    into the request path — a logging failure shouldn't fail the action it's
    describing."""
    try:
        await db.admin_actions.insert_one(
            {
                "actor_email": actor_email,
                "action": action,
                "target": target,
                "detail": detail,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
        )
    except Exception:  # noqa: BLE001
        logger.exception("Failed to record admin action %s", action)


def create_access_token(user_id: str, email: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "email": email,
        "iat": now,
        "nbf": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_MINUTES),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "jti": str(uuid4()),
        "type": "access",
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def set_auth_cookie(response: Response, access: str):
    response.set_cookie(
        COOKIE_NAME,
        access,
        httponly=True,
        secure=IS_PRODUCTION,
        samesite="lax",
        max_age=ACCESS_TOKEN_MINUTES * 60,
        path="/",
    )


async def get_current_admin(request: Request, response: Response) -> dict:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(
            token,
            get_jwt_secret(),
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            options={
                "require": ["sub", "iat", "nbf", "exp", "iss", "aud", "jti", "type"]
            },
        )
        if payload.get("type") != "access":
            raise HTTPException(status_code=401, detail="Invalid token type")
        user_id = parse_object_id(payload["sub"], detail="Invalid token subject")
        user = await db.users.find_one({"_id": user_id})
        if not user or user.get("role") != "admin":
            raise HTTPException(status_code=401, detail="Not authorized")
        user["_id"] = str(user["_id"])
        # Sliding session: an admin who is using the dashboard (check-in on race day)
        # is not signed out mid-task; an idle one still is after ACCESS_TOKEN_MINUTES.
        left = payload["exp"] - datetime.now(timezone.utc).timestamp()
        if left < ACCESS_TOKEN_MINUTES * 60 / 2:
            set_auth_cookie(response, create_access_token(user["_id"], user["email"]))
        for secret_field in (
            "password_hash",
            "totp_secret",
            "totp_secret_pending",
            "backup_codes_hashed",
        ):
            user.pop(secret_field, None)
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")


def parse_object_id(value: str, *, detail: str = "Invalid identifier") -> ObjectId:
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise HTTPException(status_code=400, detail=detail)


# ----------------------------------------------------------------------------
# Models
# ----------------------------------------------------------------------------
class ApiModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


NameText = Annotated[str, StringConstraints(min_length=1, max_length=120)]
PhoneText = Annotated[str, StringConstraints(min_length=7, max_length=30)]
MessageText = Annotated[str, StringConstraints(min_length=1, max_length=4000)]
PasswordText = Annotated[str, StringConstraints(min_length=1, max_length=256)]
# New/changed admin passwords must meet the same strength floor as ADMIN_PASSWORD.
StrongPasswordText = Annotated[str, StringConstraints(min_length=14, max_length=256)]

# AMA rule: age on January 1 of the event year (January 30, 2027) sets the
# classes. Keep in step with EVENT.ageCutoff in frontend/src/data/rodeo.js.
AGE_CUTOFF = date(2027, 1, 1)
# The event every new registration belongs to; the admin lists, stats and roster show
# only its riders (earlier events' registrations are kept, tagged with their own).
EVENT_KEY = "2027-01-30"
PAST_EVENT_KEY = "2026-07-25"  # the Summer 2026 rodeo, for registrations made before this one
# Online registration closes when riding starts on race day (noon, Pacific).
REGISTRATION_CLOSES = datetime(2027, 1, 30, 20, 0, tzinfo=timezone.utc)
# The sponsors' season shown on the site (SPONSOR_SEASON in frontend/src/data/rodeo.js).
SPONSOR_SEASON = "January 2027"

# In the order the site lists them; the roster follows it.
# The team event: two people per entry, both adults, at its own price.
WRANGLER_CLASS = "Ranch Wrangler Racing (18 & Over)"
WRANGLER_PRICE = 50.0

# In the order the site lists them; the roster follows it. These are the names
# the site sends (ENTRIES in frontend/src/data/rodeo.js): change both together.
CLASS_ORDER = [
    "50cc Pee-Wee (3–5 yrs)",
    "50cc Young Buck (6–8 yrs)",
    "65cc Dirt Rebel (7–9 yrs)",
    "65cc Outlaw (10–12 yrs)",
    "85cc Havoc (9–13 yrs)",
    "110cc Renegade (13 & Under)",
    "TEEN Next Gen (13–17 yrs)",
    "ADULT Hellraiser (18 & Over)",
    '12" eBike (3–5 yrs)',
    '16" eBike (6–9 yrs)',
    '18"–20" eBike (9–12 yrs)',
    WRANGLER_CLASS,
]
ALLOWED_CLASSES = set(CLASS_ORDER)

# The classes were renamed for January 2027; registrations stored under the old
# names are moved to the new ones at startup (rename_classes), so the roster,
# the lists and the exports keep them in their class.
RENAMED_CLASSES = {
    "50cc Junior (6–8 yrs)": "50cc Young Buck (6–8 yrs)",
    "65cc Class A (7–9 yrs)": "65cc Dirt Rebel (7–9 yrs)",
    "65cc Class B (10–12 yrs)": "65cc Outlaw (10–12 yrs)",
    "85cc Open (9–13 yrs)": "85cc Havoc (9–13 yrs)",
    "110cc Open (13 & Under)": "110cc Renegade (13 & Under)",
    "TEEN Teen Class (13–17 yrs)": "TEEN Next Gen (13–17 yrs)",
    "ADULT Adult Class (18 & Over)": "ADULT Hellraiser (18 & Over)",
}

# Charged once on every rider registration at checkout, whatever the classes.
# Keep in step with REGISTRATION_FEES in frontend/src/data/rodeo.js.
REGISTRATION_FEES = [("Office fee", 5.0), ("Medical standby fee", 10.0)]


def entry_price(class_name: str) -> float:
    return WRANGLER_PRICE if class_name == WRANGLER_CLASS else ENTRY_PRICE


def entries_total(classes: List[str]) -> float:
    """What a registration pays: its entries plus the checkout fees."""
    return sum(entry_price(c) for c in classes) + sum(price for _, price in REGISTRATION_FEES)


def age_on_cutoff(birth_date: date) -> int:
    return (
        AGE_CUTOFF.year
        - birth_date.year
        - ((AGE_CUTOFF.month, AGE_CUTOFF.day) < (birth_date.month, birth_date.day))
    )


class LoginRequest(ApiModel):
    email: EmailStr
    password: PasswordText


class ChangePasswordRequest(ApiModel):
    current_password: PasswordText
    new_password: StrongPasswordText


class AdminInviteCreate(ApiModel):
    email: EmailStr
    name: NameText


class AdminInviteAccept(ApiModel):
    password: StrongPasswordText


class ForgotPasswordRequest(ApiModel):
    email: EmailStr


class PasswordResetAccept(ApiModel):
    password: StrongPasswordText


TotpCodeText = Annotated[str, StringConstraints(min_length=6, max_length=6, pattern=r"^\d{6}$")]


class TwoFactorVerify(ApiModel):
    code: TotpCodeText


class TwoFactorDisable(ApiModel):
    password: PasswordText


class LoginVerify2FA(ApiModel):
    mfa_token: str
    # A backup code ("XXXX-XXXX") is longer than a TOTP code, so accept either shape here.
    code: Annotated[str, StringConstraints(min_length=6, max_length=20)]


class SignatureIn(ApiModel):
    """A signature as it was made: drawn with a finger or mouse, or typed."""

    method: Literal["drawn", "typed"]
    path: Optional[
        Annotated[str, StringConstraints(max_length=waiver_docs.SIGNATURE_PATH_MAX)]
    ] = None

    @model_validator(mode="after")
    def drawn_needs_a_path(self):
        if self.method == "typed":
            self.path = None
        elif not waiver_docs.valid_signature_path(self.path or ""):
            raise ValueError("That signature could not be read. Please sign again.")
        return self


class AgreementsIn(ApiModel):
    """The signed waiver and the initialed, signed rules."""

    version: Annotated[str, StringConstraints(max_length=40)]
    initials: Annotated[str, StringConstraints(min_length=1, max_length=4, pattern=r"^[A-Za-z]+$")]
    # Which rules were initialed, by position; every one must be.
    rules_initialed: List[int] = Field(max_length=100)
    waiver_signature: SignatureIn
    rules_signature: SignatureIn
    # Ranch Wrangler only. Left out when the teammate will sign at check-in.
    teammate_signature: Optional[SignatureIn] = None

    @field_validator("version")
    @classmethod
    def current_wording(cls, value: str) -> str:
        if value != waiver_docs.VERSION:
            raise ValueError("The waiver was updated. Reload the page and sign again.")
        return value

    @field_validator("initials")
    @classmethod
    def upper_initials(cls, value: str) -> str:
        return value.upper()

    @field_validator("rules_initialed")
    @classmethod
    def every_rule(cls, values: List[int]) -> List[int]:
        if set(values) != set(range(len(waiver_docs.RULES))):
            raise ValueError("Initial every rule before you sign")
        return sorted(set(values))


class RegistrationCreate(ApiModel):
    rider_name: NameText
    date_of_birth: str
    age: int = Field(ge=3, le=99)
    # No longer asked; accepted from pages opened before the change, then dropped.
    tshirt_size: Optional[Annotated[str, StringConstraints(max_length=20)]] = None
    classes: List[str] = Field(min_length=1, max_length=len(ALLOWED_CLASSES))
    parent_guardian: Annotated[str, StringConstraints(max_length=120)] = ""
    email: EmailStr
    phone: PhoneText
    emergency_name: NameText
    emergency_relationship: Annotated[
        str, StringConstraints(min_length=1, max_length=80)
    ]
    emergency_phone: PhoneText
    # Kept for older clients; every new registration is paid online first.
    payment_method: Literal["paypal", "stripe", "venmo_cash"] = "paypal"
    # The second participant of a Ranch Wrangler entry.
    teammate_name: Annotated[str, StringConstraints(max_length=120)] = ""
    teammate_date_of_birth: Optional[str] = None
    agreements: AgreementsIn

    @field_validator("date_of_birth", "teammate_date_of_birth")
    @classmethod
    def validate_birth_date(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return None
        for pattern in (None, "%m/%d/%Y"):
            try:
                parsed = (
                    date.fromisoformat(value)
                    if pattern is None
                    else datetime.strptime(value, pattern).date()
                )
                break
            except ValueError:
                parsed = None
        if parsed is None or parsed > date.today() or parsed < date(1927, 1, 1):
            raise ValueError("Enter a valid date of birth")
        return parsed.isoformat()

    @field_validator("classes")
    @classmethod
    def validate_classes(cls, values: List[str]) -> List[str]:
        if len(values) != len(set(values)):
            raise ValueError("Duplicate classes are not allowed")
        invalid = set(values) - ALLOWED_CLASSES
        if invalid:
            raise ValueError("One or more selected classes are invalid")
        return values

    @field_validator("phone", "emergency_phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        digits = "".join(character for character in value if character.isdigit())
        if not 7 <= len(digits) <= 15:
            raise ValueError("Enter a valid phone number")
        return value

    @model_validator(mode="after")
    def validate_age_and_guardian(self):
        if not self.date_of_birth:
            raise ValueError("Enter a valid date of birth")
        if self.age != age_on_cutoff(date.fromisoformat(self.date_of_birth)):
            raise ValueError(
                f"Age must match the rider's age on {AGE_CUTOFF:%B} 1, {AGE_CUTOFF.year}"
            )
        if self.age < 18 and not self.parent_guardian:
            raise ValueError("Parent or guardian is required for riders under 18")
        if WRANGLER_CLASS in self.classes:
            if self.age < 18:
                raise ValueError("Ranch Wrangler Racing is for riders 18 and older")
            if not self.teammate_name or not self.teammate_date_of_birth:
                raise ValueError(
                    "Ranch Wrangler Racing is a team of two: add your teammate's name and date of birth"
                )
            if age_on_cutoff(date.fromisoformat(self.teammate_date_of_birth)) < 18:
                raise ValueError("Both Ranch Wrangler teammates must be 18 or older")
        else:
            self.teammate_name = ""
            self.teammate_date_of_birth = None
            self.agreements.teammate_signature = None
        return self


class CheckoutRequest(ApiModel):
    registration_id: str


class ContactCreate(ApiModel):
    name: NameText
    email: EmailStr
    message: MessageText


class PageviewCreate(ApiModel):
    path: Annotated[str, StringConstraints(min_length=1, max_length=300)]
    referrer: Annotated[str, StringConstraints(max_length=500)] = ""


class NotifyNextYearCreate(ApiModel):
    email: EmailStr


SponsorTier = Literal["Mayhem Unleashed", "Full Throttle", "Revved Up", "Custom amount"]
# The server, not the browser, decides what a fixed tier costs.
SPONSOR_PRICES = {"Mayhem Unleashed": 500, "Full Throttle": 250, "Revved Up": 150}
# What the same levels were called before; a page opened back then still works.
RENAMED_SPONSOR_TIERS = {"Gold Sponsor": "Mayhem Unleashed", "Silver Sponsor": "Full Throttle"}
SPONSOR_CUSTOM_MIN = 25
SPONSOR_CUSTOM_MAX = 10_000


class SponsorInquiryCreate(ApiModel):
    business_name: NameText
    contact_name: NameText
    email: EmailStr
    phone: PhoneText
    tier: SponsorTier
    # Whole dollars; only read for "Custom amount", ignored for fixed tiers.
    amount: Optional[int] = None
    message: Annotated[str, StringConstraints(max_length=4000)] = ""

    @field_validator("tier", mode="before")
    @classmethod
    def current_tier_name(cls, value):
        return RENAMED_SPONSOR_TIERS.get(value, value)

    @model_validator(mode="after")
    def custom_needs_amount(self):
        if self.tier != "Custom amount":
            self.amount = None
        elif self.amount is None or not (
            SPONSOR_CUSTOM_MIN <= self.amount <= SPONSOR_CUSTOM_MAX
        ):
            raise ValueError(
                f"Enter an amount between ${SPONSOR_CUSTOM_MIN} and ${SPONSOR_CUSTOM_MAX:,}"
            )
        return self

    def price(self) -> int:
        return SPONSOR_PRICES.get(self.tier) or int(self.amount)


class RegistrationUpdate(ApiModel):
    payment_status: Optional[Literal["pending", "paid", "failed", "refunded"]] = None
    notes: Optional[Annotated[str, StringConstraints(max_length=2000)]] = None


login_limiter = RateLimiter(RateLimit(5, 300), RateLimit(20, 3600))
admin_account_limiter = RateLimiter(RateLimit(10, 300), RateLimit(30, 3600))
invite_limiter = RateLimiter(RateLimit(20, 300), RateLimit(60, 3600))
forgot_password_limiter = RateLimiter(RateLimit(5, 300), RateLimit(15, 3600))
reset_password_limiter = RateLimiter(RateLimit(20, 300), RateLimit(60, 3600))
mfa_verify_limiter = RateLimiter(RateLimit(8, 300), RateLimit(25, 3600))
# Families register several riders, and a venue or phone network can put many behind
# one address: roomy limits that still stop a flood. Failed attempts count too.
registration_limiter = RateLimiter(RateLimit(20, 600), RateLimit(60, 3600))
contact_limiter = RateLimiter(RateLimit(5, 600), RateLimit(20, 3600))
sponsor_limiter = RateLimiter(RateLimit(10, 600), RateLimit(30, 3600))
pageview_limiter = RateLimiter(RateLimit(60, 60), RateLimit(600, 3600))
notify_limiter = RateLimiter(RateLimit(5, 600), RateLimit(20, 3600))
checkout_limiter = RateLimiter(RateLimit(40, 600))
payment_status_limiter = RateLimiter(RateLimit(60, 60))
DUMMY_PASSWORD_HASH = hash_password(str(uuid4()))


# ----------------------------------------------------------------------------
# Public routes
# ----------------------------------------------------------------------------
@api_router.get("/")
async def root():
    return {"message": "MOTO Mayhem Rodeo API"}


@api_router.post("/auth/login")
async def login(
    body: LoginRequest,
    response: Response,
    _rate_limit: None = Depends(login_limiter),
):
    email = body.email.lower()
    user = await db.users.find_one({"email": email})
    if user and user.get("role") == "admin" and user.get("status") == "pending":
        raise HTTPException(
            status_code=403,
            detail="Accept your invite email before signing in.",
        )
    password_hash = (
        user.get("password_hash", DUMMY_PASSWORD_HASH) if user else DUMMY_PASSWORD_HASH
    )
    password_valid = verify_password(body.password, password_hash)
    if not user or not password_valid or user.get("role") != "admin":
        raise HTTPException(status_code=401, detail="Invalid email or password")
    uid = str(user["_id"])
    if user.get("totp_enabled"):
        return {
            "mfa_required": True,
            "mfa_token": create_mfa_pending_token(uid),
        }
    access = create_access_token(uid, email)
    set_auth_cookie(response, access)
    return {
        "id": uid,
        "email": email,
        "name": user.get("name", "Admin"),
        "role": user.get("role"),
    }


@api_router.post("/auth/login/verify-2fa")
async def login_verify_2fa(
    body: LoginVerify2FA,
    response: Response,
    _rate_limit: None = Depends(mfa_verify_limiter),
):
    object_id = decode_mfa_pending_token(body.mfa_token)
    user = await db.users.find_one({"_id": object_id})
    if not user or user.get("role") != "admin" or not user.get("totp_enabled"):
        raise HTTPException(status_code=401, detail="Invalid or expired code challenge")

    code = body.code.strip()
    totp_secret = user.get("totp_secret", "")
    valid = bool(totp_secret) and pyotp.TOTP(totp_secret).verify(code, valid_window=1)

    used_backup_code = None
    if not valid:
        code_hash = hash_backup_code(code)
        for candidate in user.get("backup_codes_hashed", []):
            if secrets.compare_digest(candidate, code_hash):
                valid = True
                used_backup_code = candidate
                break

    if not valid:
        raise HTTPException(status_code=401, detail="Invalid authentication code")

    if used_backup_code:
        await db.users.update_one(
            {"_id": object_id}, {"$pull": {"backup_codes_hashed": used_backup_code}}
        )

    access = create_access_token(str(object_id), user["email"])
    set_auth_cookie(response, access)
    return {
        "id": str(object_id),
        "email": user["email"],
        "name": user.get("name", "Admin"),
        "role": user.get("role"),
    }


@api_router.get("/auth/me")
async def me(admin: dict = Depends(get_current_admin)):
    return admin


@api_router.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie(
        COOKIE_NAME,
        path="/",
        secure=IS_PRODUCTION,
        httponly=True,
        samesite="lax",
    )
    return {"message": "logged out"}


@api_router.post("/auth/change-password")
async def change_password(
    body: ChangePasswordRequest,
    response: Response,
    admin: dict = Depends(get_current_admin),
    _rate_limit: None = Depends(admin_account_limiter),
):
    object_id = parse_object_id(admin["_id"], detail="Invalid account")
    user = await db.users.find_one({"_id": object_id})
    if not user or not verify_password(
        body.current_password, user.get("password_hash", "")
    ):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if verify_password(body.new_password, user.get("password_hash", "")):
        raise HTTPException(
            status_code=400,
            detail="New password must be different from the current password",
        )
    await db.users.update_one(
        {"_id": object_id},
        {
            "$set": {
                "password_hash": hash_password(body.new_password),
                # Once changed in-app, an ADMIN_PASSWORD redeploy won't clobber it.
                "password_self_managed": True,
                "password_updated_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )
    # Re-issue the session cookie so the current admin stays logged in.
    access = create_access_token(str(object_id), user["email"])
    set_auth_cookie(response, access)
    await log_admin_action(user["email"], "admin.password_change", target=user["email"])
    return {"message": "Password updated"}


@api_router.post("/auth/2fa/setup")
async def setup_2fa(
    admin: dict = Depends(get_current_admin),
    _rate_limit: None = Depends(admin_account_limiter),
):
    object_id = parse_object_id(admin["_id"], detail="Invalid account")
    user = await db.users.find_one({"_id": object_id})
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    if user.get("totp_enabled"):
        raise HTTPException(status_code=400, detail="Two-factor authentication is already enabled")
    secret = pyotp.random_base32()
    await db.users.update_one({"_id": object_id}, {"$set": {"totp_secret_pending": secret}})
    return {
        "secret": secret,
        "qr_svg": totp_qr_svg(secret, user["email"]),
    }


@api_router.post("/auth/2fa/verify")
async def verify_2fa(
    body: TwoFactorVerify,
    admin: dict = Depends(get_current_admin),
    _rate_limit: None = Depends(admin_account_limiter),
):
    object_id = parse_object_id(admin["_id"], detail="Invalid account")
    user = await db.users.find_one({"_id": object_id})
    pending_secret = user.get("totp_secret_pending") if user else None
    if not pending_secret:
        raise HTTPException(status_code=400, detail="Start setup before verifying a code")
    if not pyotp.TOTP(pending_secret).verify(body.code, valid_window=1):
        raise HTTPException(status_code=400, detail="Incorrect code — check your authenticator app and try again")
    backup_codes = generate_backup_codes()
    await db.users.update_one(
        {"_id": object_id},
        {
            "$set": {
                "totp_secret": pending_secret,
                "totp_enabled": True,
                "backup_codes_hashed": [hash_backup_code(c) for c in backup_codes],
            },
            "$unset": {"totp_secret_pending": ""},
        },
    )
    await log_admin_action(admin.get("email"), "admin.2fa_enabled", target=admin.get("email"))
    return {"backup_codes": backup_codes}


@api_router.post("/auth/2fa/disable")
async def disable_2fa(
    body: TwoFactorDisable,
    admin: dict = Depends(get_current_admin),
    _rate_limit: None = Depends(admin_account_limiter),
):
    object_id = parse_object_id(admin["_id"], detail="Invalid account")
    user = await db.users.find_one({"_id": object_id})
    if not user or not verify_password(body.password, user.get("password_hash", "")):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    await db.users.update_one(
        {"_id": object_id},
        {
            "$set": {"totp_enabled": False},
            "$unset": {"totp_secret": "", "totp_secret_pending": "", "backup_codes_hashed": ""},
        },
    )
    await log_admin_action(admin.get("email"), "admin.2fa_disabled", target=admin.get("email"))
    return {"message": "Two-factor authentication disabled"}


async def _find_pending_invite(raw_token: str) -> dict:
    """Looks up a pending admin invite by raw token, or raises 404.

    A single generic error is used for "no such token" and "expired" so an
    attacker probing tokens can't distinguish the two.
    """
    token_hash = hash_invite_token(raw_token)
    user = await db.users.find_one(
        {"invite_token_hash": token_hash, "status": "pending"}
    )
    invite_error = HTTPException(status_code=404, detail="Invalid or expired invite link")
    if not user:
        raise invite_error
    expires_at = user.get("invite_expires_at")
    if not expires_at or datetime.fromisoformat(expires_at) < datetime.now(timezone.utc):
        raise invite_error
    return user


@api_router.get("/auth/invite/{token}")
async def get_invite(token: str, _rate_limit: None = Depends(invite_limiter)):
    user = await _find_pending_invite(token)
    return {"name": user.get("name"), "email": user.get("email")}


@api_router.post("/auth/invite/{token}/accept")
async def accept_invite(
    token: str,
    body: AdminInviteAccept,
    response: Response,
    _rate_limit: None = Depends(invite_limiter),
):
    user = await _find_pending_invite(token)
    object_id = user["_id"]
    await db.users.update_one(
        {"_id": object_id},
        {
            "$set": {
                "password_hash": hash_password(body.password),
                "status": "active",
                "password_self_managed": True,
                "password_updated_at": datetime.now(timezone.utc).isoformat(),
            },
            "$unset": {"invite_token_hash": "", "invite_expires_at": ""},
        },
    )
    access = create_access_token(str(object_id), user["email"])
    set_auth_cookie(response, access)
    return {
        "id": str(object_id),
        "email": user["email"],
        "name": user.get("name", "Admin"),
        "role": "admin",
    }


async def _send_invite_email(email: str, name: str, invited_by: str, raw_token: str) -> None:
    accept_url = f"{emailer.site_url()}/admin/accept-invite?token={raw_token}"
    try:
        subject, html = emailer.admin_invite_email(
            name, accept_url, invited_by, INVITE_TOKEN_EXPIRY_HOURS
        )
        await emailer.send_email(email, subject, html, reply_to=emailer.organizer_email())
    except Exception:
        logger.exception("Failed to build/send admin invite email")


async def _send_password_reset_email(email: str, name: str, raw_token: str) -> None:
    reset_url = f"{emailer.site_url()}/admin/reset-password?token={raw_token}"
    try:
        subject, html = emailer.admin_password_reset_email(
            name, reset_url, RESET_TOKEN_EXPIRY_HOURS
        )
        await emailer.send_email(email, subject, html, reply_to=emailer.organizer_email())
    except Exception:
        logger.exception("Failed to build/send password reset email")


@api_router.post("/auth/forgot-password")
async def forgot_password(
    body: ForgotPasswordRequest,
    background: BackgroundTasks,
    _rate_limit: None = Depends(forgot_password_limiter),
):
    # Always return the same response whether or not the account exists, so
    # this endpoint can't be used to enumerate registered admin emails.
    email = body.email.lower()
    generic_response = {
        "message": "If that email has an admin account, a reset link is on its way."
    }
    user = await db.users.find_one({"email": email, "role": "admin"})
    if not user or user.get("status") == "pending":
        return generic_response
    raw_token, token_hash, expires_at = generate_reset_token()
    await db.users.update_one(
        {"_id": user["_id"]},
        {"$set": {"reset_token_hash": token_hash, "reset_expires_at": expires_at.isoformat()}},
    )
    background.add_task(
        _send_password_reset_email, email, user.get("name", "Admin"), raw_token
    )
    return generic_response


async def _find_valid_reset(raw_token: str) -> dict:
    token_hash = hash_invite_token(raw_token)
    user = await db.users.find_one({"reset_token_hash": token_hash})
    reset_error = HTTPException(status_code=404, detail="Invalid or expired reset link")
    if not user:
        raise reset_error
    expires_at = user.get("reset_expires_at")
    if not expires_at or datetime.fromisoformat(expires_at) < datetime.now(timezone.utc):
        raise reset_error
    return user


@api_router.get("/auth/reset-password/{token}")
async def get_reset_password(token: str, _rate_limit: None = Depends(reset_password_limiter)):
    user = await _find_valid_reset(token)
    return {"name": user.get("name"), "email": user.get("email")}


@api_router.post("/auth/reset-password/{token}")
async def reset_password(
    token: str,
    body: PasswordResetAccept,
    response: Response,
    _rate_limit: None = Depends(reset_password_limiter),
):
    user = await _find_valid_reset(token)
    object_id = user["_id"]
    await db.users.update_one(
        {"_id": object_id},
        {
            "$set": {
                "password_hash": hash_password(body.password),
                "password_self_managed": True,
                "password_updated_at": datetime.now(timezone.utc).isoformat(),
            },
            "$unset": {"reset_token_hash": "", "reset_expires_at": ""},
        },
    )
    await log_admin_action(user["email"], "admin.password_reset", target=user["email"])
    if user.get("totp_enabled"):
        # A reset proves the mailbox, not the authenticator: sign in again with the code.
        return {"password_reset": True, "mfa_required": True}
    access = create_access_token(str(object_id), user["email"])
    set_auth_cookie(response, access)
    return {
        "id": str(object_id),
        "email": user["email"],
        "name": user.get("name", "Admin"),
        "role": "admin",
    }


async def _send_registration_emails(reg: dict) -> None:
    rider_email = reg.get("email")
    if rider_email:
        try:
            subject, html = emailer.registration_rider_email(reg)
            await emailer.send_email(
                rider_email, subject, html, reply_to=emailer.organizer_email()
            )
        except Exception:
            logger.exception("Failed to build/send rider confirmation email")
    try:
        subject, html = emailer.registration_organizer_email(reg)
        await emailer.send_email(
            emailer.organizer_email(), subject, html, reply_to=rider_email
        )
    except Exception:
        logger.exception("Failed to build/send organizer registration email")


# A registration is held while the rider pays and only becomes real once
# PayPal confirms the payment: no admin list, roster, count or email sees it
# before then. Held ones that are never paid are deleted by MongoDB after a day
# (TTL index on expires_at, created at startup).
AWAITING_PAYMENT = "awaiting_payment"
# What the organizer sees: everything paid or registered, plus holds that will not
# expire (made while online payment was off, or with a payment in flight).
CONFIRMED = {"$or": [{"status": {"$ne": AWAITING_PAYMENT}}, {"expires_at": {"$exists": False}}]}
CURRENT_REGISTRATIONS = {"$and": [CONFIRMED, {"event": EVENT_KEY}]}
# A capture that has not finished after this long is treated as abandoned.
CAPTURE_CLAIM_SECONDS = 120
HOLD_HOURS = 24
CHECKOUT_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{20,64}$")
PAYPAL_ORDER_RE = re.compile(r"^[A-Z0-9]{8,36}$")


class CheckoutTokenBody(ApiModel):
    token: Annotated[str, StringConstraints(min_length=20, max_length=64)]


def _hold_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(hours=HOLD_HOURS)


def _new_hold_fields() -> dict:
    """Unpaid holds expire after HOLD_HOURS, but only while riders can actually pay
    online: with PayPal not set up the hold is kept for the organizer to collect."""
    return {"expires_at": _hold_expiry()} if paypal.configured() else {}


def _registration_open() -> None:
    if datetime.now(timezone.utc) >= REGISTRATION_CLOSES:
        raise HTTPException(status_code=403, detail="Online registration for this event is closed.")


def _held_collections():
    # Everything paid through the checkout: rider entries and sponsorships.
    return (("registration", db.registrations), ("sponsor", db.sponsor_inquiries))


async def _held(token: str):
    """(kind, collection, document) for a checkout token."""
    if CHECKOUT_TOKEN_RE.match(token or ""):
        for kind, coll in _held_collections():
            doc = await coll.find_one({"checkout_token": token})
            if doc:
                return kind, coll, doc
    raise HTTPException(
        status_code=404,
        detail="This checkout expired or was not found. Please fill in the form again.",
    )


@api_router.post("/registrations")
async def create_registration(
    body: RegistrationCreate,
    request: Request,
    _rate_limit: None = Depends(registration_limiter),
):
    _registration_open()
    entries = len(body.classes)
    if entries < 1:
        raise HTTPException(status_code=400, detail="Select at least one class")
    now = datetime.now(timezone.utc).isoformat()
    total = entries_total(body.classes)
    doc = body.model_dump(exclude={"tshirt_size", "agreements"})
    team = WRANGLER_CLASS in body.classes
    if not team:
        doc.pop("teammate_name", None)
        doc.pop("teammate_date_of_birth", None)
    signed = body.agreements
    minor = body.age < 18
    doc["agreements"] = {
        "version": waiver_docs.VERSION,
        "text_sha256": waiver_docs.TEXT_SHA256,
        # The wording as it stood when it was signed, kept with the signature.
        "document": waiver_docs.DOCUMENT,
        "signed_at": now,
        "ip": _client_ip(request),
        "user_agent": request.headers.get("user-agent", "")[:300],
        "signer_name": body.parent_guardian if minor else body.rider_name,
        "signer_role": "parent_guardian" if minor else "rider",
        "initials": signed.initials,
        "rules_initialed": len(signed.rules_initialed),
        "waiver_signature": signed.waiver_signature.model_dump(),
        "rules_signature": signed.rules_signature.model_dump(),
        "teammate_signature": (
            signed.teammate_signature.model_dump() if signed.teammate_signature else None
        ),
    }
    # Light flags for the lists, which leave the signatures themselves out.
    doc["waiver_signed"] = True
    if team:
        doc["teammate_signed"] = signed.teammate_signature is not None
    token = secrets.token_urlsafe(24)
    doc.update(
        {
            "payment_method": "paypal",
            "entries": entries,
            "fees": [{"name": n, "price": p} for n, p in REGISTRATION_FEES],
            "total": total,
            "status": AWAITING_PAYMENT,
            "payment_status": "pending",
            "checkout_token": token,
            "paypal_order_ids": [],
            **_new_hold_fields(),
            "event": EVENT_KEY,
            "created_at": now,
            "updated_at": now,
        }
    )
    result = await db.registrations.insert_one(doc)
    return {
        "id": str(result.inserted_id),
        "checkout_token": token,
        "entries": entries,
        "total": total,
    }


@api_router.get("/payments/config")
async def payments_config():
    return {
        "paypal_client_id": paypal.client_id() if paypal.configured() else None,
        "currency": "USD",
    }


@api_router.get("/registrations/checkout/{token}")
async def checkout_summary(
    token: str, _rate_limit: None = Depends(payment_status_limiter)
):
    kind, _coll, doc = await _held(token)
    common = {
        "kind": kind,
        "total": doc.get("total"),
        "status": doc.get("status", "confirmed"),
        "payment_status": doc.get("payment_status"),
        "payment_method": doc.get("payment_method"),
    }
    if kind == "sponsor":
        return {
            **common,
            "business_name": doc.get("business_name"),
            "contact_name": doc.get("contact_name"),
            "tier": doc.get("tier"),
        }
    return {
        **common,
        "rider_name": doc.get("rider_name"),
        "classes": doc.get("classes", []),
        "lines": [
            {"name": c, "price": entry_price(c)} for c in doc.get("classes", [])
        ]
        # Registrations from before the fees were added paid without them.
        + ([{"name": n, "price": p} for n, p in REGISTRATION_FEES] if doc.get("fees") else []),
        "teammate_name": doc.get("teammate_name") or None,
        "entries": doc.get("entries"),
    }


@api_router.post("/payments/paypal/orders")
async def paypal_create_order(
    body: CheckoutTokenBody, _rate_limit: None = Depends(checkout_limiter)
):
    if not paypal.configured():
        raise HTTPException(status_code=503, detail="Online payment is not set up yet")
    kind, coll, reg = await _held(body.token)
    if reg.get("status") != AWAITING_PAYMENT:
        raise HTTPException(status_code=409, detail="This is already paid")
    if kind == "sponsor":
        description = f"{emailer.EVENT_NAME} {reg.get('tier', 'sponsorship')} - {reg.get('business_name', '')}"
    else:
        entries = int(reg.get("entries", 1))
        description = f"{emailer.EVENT_NAME} entry - {reg.get('rider_name', '')} ({entries} class{'es' if entries != 1 else ''})"
    try:
        order = await paypal.create_order(
            reference=str(reg["_id"]),
            amount=reg["total"],
            description=description,
            brand=emailer.EVENT_NAME,
        )
    except paypal.PayPalError:
        logger.exception("PayPal order creation failed")
        raise HTTPException(status_code=502, detail="PayPal is not answering. Please try again.")
    fields = {"updated_at": datetime.now(timezone.utc).isoformat()}
    if "expires_at" in reg:
        # Paying can take a while; keep the hold alive while it does. (A hold kept
        # while online payment was off has no expiry and keeps none.)
        fields["expires_at"] = _hold_expiry()
    await coll.update_one(
        {"_id": reg["_id"], "status": AWAITING_PAYMENT},
        {"$push": {"paypal_order_ids": order["id"]}, "$set": fields},
    )
    return {"id": order["id"]}


@api_router.post("/payments/paypal/orders/{order_id}/capture")
async def paypal_capture_order(
    order_id: str,
    body: CheckoutTokenBody,
    background: BackgroundTasks,
    _rate_limit: None = Depends(checkout_limiter),
):
    if not paypal.configured():
        raise HTTPException(status_code=503, detail="Online payment is not set up yet")
    if not PAYPAL_ORDER_RE.match(order_id or ""):
        raise HTTPException(status_code=400, detail="Invalid order")
    kind, coll, reg = await _held(body.token)
    if order_id not in (reg.get("paypal_order_ids") or []):
        raise HTTPException(status_code=404, detail="Order not found for this checkout")
    if reg.get("status") != AWAITING_PAYMENT:
        return {"status": reg.get("status"), "payment_status": reg.get("payment_status"), "payment_method": reg.get("payment_method")}

    # Claim the hold before any money moves: one capture at a time per checkout, so a
    # second order (another tab, a retried click) can never be charged as well. The
    # claim also stops the hold expiring while the payment is under way.
    now_dt = datetime.now(timezone.utc)
    stale = (now_dt - timedelta(seconds=CAPTURE_CLAIM_SECONDS)).isoformat()
    claimed = await coll.find_one_and_update(
        {
            "_id": reg["_id"],
            "status": AWAITING_PAYMENT,
            "$or": [{"capturing": {"$exists": False}}, {"capturing_at": {"$lt": stale}}],
        },
        {"$set": {"capturing": order_id, "capturing_at": now_dt.isoformat()}, "$unset": {"expires_at": ""}},
        return_document=ReturnDocument.AFTER,
    )
    if claimed is None:
        current = await coll.find_one({"_id": reg["_id"]}) or {}
        if current.get("status") and current.get("status") != AWAITING_PAYMENT:
            return {"status": current.get("status"), "payment_status": current.get("payment_status"), "payment_method": current.get("payment_method")}
        raise HTTPException(
            status_code=409,
            detail="A payment for this registration is already going through. Please wait a minute, then refresh this page. Don't pay again.",
        )

    async def release(*, keep_hold: bool) -> None:
        # Nothing was charged: let the rider try again (and the hold expire as usual),
        # unless the payment's outcome is unknown, when the hold is kept for the organizer.
        update = {"$unset": {"capturing": "", "capturing_at": ""}}
        if not keep_hold and paypal.configured():
            update["$set"] = {"expires_at": _hold_expiry()}
        await coll.update_one({"_id": reg["_id"], "status": AWAITING_PAYMENT, "capturing": order_id}, update)

    try:
        result = paypal.summarize(await paypal.capture_order(order_id))
    except (paypal.PayPalError, httpx.HTTPError) as e:
        if isinstance(e, paypal.PayPalError) and e.issue == "INSTRUMENT_DECLINED":
            # The buttons send the rider back to pick another way to pay.
            await release(keep_hold=False)
            raise HTTPException(status_code=402, detail="INSTRUMENT_DECLINED")
        logger.exception("PayPal capture failed for order %s; checking the order", order_id)
        # The capture may have gone through even though its answer was lost: ask PayPal.
        try:
            result = paypal.summarize(await paypal.get_order(order_id))
        except (paypal.PayPalError, httpx.HTTPError):
            logger.exception("Could not read PayPal order %s after a failed capture", order_id)
            await release(keep_hold=True)
            raise HTTPException(
                status_code=502,
                detail="We couldn't confirm your payment with PayPal. Please don't pay again: refresh this page in a minute, or contact the organizer.",
            )
        if result["capture_status"] not in ("COMPLETED", "PENDING"):
            await release(keep_hold=False)
            raise HTTPException(status_code=502, detail="The payment could not be completed. You have not been charged.")

    expected = paypal.money(reg["total"])
    if (
        result["reference"] != str(reg["_id"])
        or result["currency"] != "USD"
        or result["value"] != expected
    ):
        # Cannot happen with orders this server created; if it ever does, money
        # may have moved, so it is logged loudly for the organizer to sort out.
        logger.error(
            "PayPal capture mismatch for %s %s: %s (expected %s USD)", kind,
            reg["_id"], result, expected,
        )
        await release(keep_hold=True)
        raise HTTPException(status_code=409, detail="Payment did not match this registration. Please contact the organizer.")

    if result["capture_status"] == "COMPLETED":
        payment_status = "paid"
    elif result["capture_status"] == "PENDING":
        # PayPal is still clearing it (rare). The spot is held as registered
        # and the organizer sees it as pending.
        payment_status = "pending"
    else:
        await release(keep_hold=False)
        raise HTTPException(status_code=402, detail="INSTRUMENT_DECLINED")

    now = datetime.now(timezone.utc).isoformat()
    updates = {
        "status": "confirmed",
        "payment_status": payment_status,
        "payment_method": result["method"],
        "paypal_order_id": order_id,
        "paypal_capture_id": result["capture_id"],
        "paypal_env": paypal.environment(),
        "paid_at": now if payment_status == "paid" else None,
        "updated_at": now,
    }
    confirmed = await coll.find_one_and_update(
        {"_id": reg["_id"], "status": AWAITING_PAYMENT},
        {"$set": updates, "$unset": {"expires_at": "", "capturing": "", "capturing_at": ""}},
        return_document=ReturnDocument.AFTER,
    )
    if confirmed is None:
        current = await coll.find_one({"_id": reg["_id"]})
        if current is None:
            # The hold expired in the moment between paying and saving: the
            # money is taken, so the registration is written back.
            reg.update(updates)
            for k in ("expires_at", "capturing", "capturing_at"):
                reg.pop(k, None)
            await coll.insert_one(reg)
            confirmed = reg
        else:
            # Another tab finished first; nothing more to do.
            return {"status": current.get("status"), "payment_status": current.get("payment_status"), "payment_method": current.get("payment_method")}
    send = _send_sponsor_emails if kind == "sponsor" else _send_registration_emails
    background.add_task(send, dict(confirmed))
    return {"status": "confirmed", "payment_status": payment_status, "payment_method": result["method"]}


async def _send_contact_email(doc: dict) -> None:
    try:
        subject, html = emailer.contact_organizer_email(doc)
        await emailer.send_email(emailer.organizer_email(), subject, html, reply_to=doc.get("email"))
    except Exception:
        logger.exception("Failed to build/send organizer contact email")


@api_router.post("/contact")
async def create_contact(
    body: ContactCreate,
    background: BackgroundTasks,
    _rate_limit: None = Depends(contact_limiter),
):
    doc = body.model_dump()
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    await db.contacts.insert_one(doc)
    # Also listed under Messages in the admin dashboard.
    background.add_task(_send_contact_email, dict(doc))
    return {"message": "Message received. Ride hard!"}


async def _send_sponsor_emails(inq: dict) -> None:
    applicant_email = inq.get("email")
    if applicant_email:
        try:
            subject, html = emailer.sponsor_applicant_email(inq)
            await emailer.send_email(
                applicant_email, subject, html, reply_to=emailer.organizer_email()
            )
        except Exception:
            logger.exception("Failed to build/send sponsor applicant email")
    try:
        subject, html = emailer.sponsor_organizer_email(inq)
        await emailer.send_email(
            emailer.organizer_email(), subject, html, reply_to=applicant_email
        )
    except Exception:
        logger.exception("Failed to build/send organizer sponsor email")


@api_router.post("/sponsor-inquiry")
async def create_sponsor_inquiry(
    body: SponsorInquiryCreate,
    _rate_limit: None = Depends(sponsor_limiter),
):
    # Held like a registration: it only reaches the organizer once paid.
    now = datetime.now(timezone.utc).isoformat()
    doc = body.model_dump()
    total = body.price()
    token = secrets.token_urlsafe(24)
    doc.update(
        {
            "amount": total,
            "total": total,
            "status": AWAITING_PAYMENT,
            "payment_status": "pending",
            "payment_method": "paypal",
            "checkout_token": token,
            "paypal_order_ids": [],
            **_new_hold_fields(),
            "season": SPONSOR_SEASON,
            "created_at": now,
            "updated_at": now,
        }
    )
    await db.sponsor_inquiries.insert_one(doc)
    return {"checkout_token": token, "total": total}


@api_router.post("/notify-next-year")
async def notify_next_year(
    body: NotifyNextYearCreate,
    _rate_limit: None = Depends(notify_limiter),
):
    email = body.email.lower()
    await db.notify_signups.update_one(
        {"email": email},
        {"$setOnInsert": {"email": email, "created_at": datetime.now(timezone.utc).isoformat()}},
        upsert=True,
    )
    return {"message": "You're on the list — see you next year!"}


# ----------------------------------------------------------------------------
# Analytics (self-hosted, cookie-free — no persistent visitor identifiers)
# ----------------------------------------------------------------------------
def _referrer_domain(referrer: str) -> str:
    if not referrer:
        return ""
    try:
        host = urlsplit(referrer).hostname or ""
    except ValueError:
        return ""
    return host.lower()[:200]


@api_router.post("/analytics/pageview", status_code=204)
async def record_pageview(
    body: PageviewCreate,
    _rate_limit: None = Depends(pageview_limiter),
):
    now = datetime.now(timezone.utc)
    path = body.path.split("?", 1)[0].split("#", 1)[0][:300] or "/"
    await db.pageviews.insert_one(
        {
            "path": path,
            "referrer_domain": _referrer_domain(body.referrer),
            "day": now.date().isoformat(),
            "created_at": now.isoformat(),
        }
    )


@api_router.get("/admin/analytics/summary")
async def admin_analytics_summary(
    admin: dict = Depends(get_current_admin),
    days: int = 30,
):
    days = max(1, min(days, 180))
    since = (datetime.now(timezone.utc) - timedelta(days=days)).date().isoformat()
    match = {"day": {"$gte": since}}

    total = await db.pageviews.count_documents(match)

    daily_cursor = db.pageviews.aggregate([
        {"$match": match},
        {"$group": {"_id": "$day", "count": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
    ])
    daily = [{"day": d["_id"], "count": d["count"]} async for d in daily_cursor]

    top_pages_cursor = db.pageviews.aggregate([
        {"$match": match},
        {"$group": {"_id": "$path", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10},
    ])
    top_pages = [{"path": p["_id"], "count": p["count"]} async for p in top_pages_cursor]

    top_referrers_cursor = db.pageviews.aggregate([
        {"$match": {**match, "referrer_domain": {"$nin": ["", None]}}},
        {"$group": {"_id": "$referrer_domain", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10},
    ])
    top_referrers = [{"domain": r["_id"], "count": r["count"]} async for r in top_referrers_cursor]

    return {
        "days": days,
        "total_pageviews": total,
        "daily": daily,
        "top_pages": top_pages,
        "top_referrers": top_referrers,
    }


# ----------------------------------------------------------------------------
# Payments (Stripe)
# ----------------------------------------------------------------------------
@api_router.post("/payments/checkout")
async def create_checkout(
    req: CheckoutRequest,
    _rate_limit: None = Depends(checkout_limiter),
):
    if not stripe.api_key:
        raise HTTPException(status_code=503, detail="Card payments are not configured")
    registration_id = parse_object_id(
        req.registration_id, detail="Invalid registration identifier"
    )
    reg = await db.registrations.find_one({"_id": registration_id})
    if not reg:
        raise HTTPException(status_code=404, detail="Registration not found")

    prices = stripe.Price.list(lookup_keys=["rider_entry"], active=True, limit=1).data
    if not prices:
        raise HTTPException(
            status_code=500, detail="Price not configured. Run setup_stripe.py"
        )
    price = prices[0]
    quantity = int(reg.get("entries", 1))
    # This older card flow charges one price per entry. An entry priced
    # differently (Ranch Wrangler) has to go through the PayPal checkout.
    if float(reg.get("total") or 0) != quantity * (price.unit_amount or 0) / 100:
        raise HTTPException(status_code=409, detail="Please pay this entry on the payment page")

    kwargs = dict(
        line_items=[{"price": price.id, "quantity": quantity}],
        mode="payment",
        success_url=f"{frontend_url}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{frontend_url}/register",
        metadata={"registration_id": req.registration_id},
    )
    if TAX_MODE == "calc_only":
        session = stripe.checkout.Session.create(
            **kwargs,
            automatic_tax={"enabled": True},
            billing_address_collection="required",
        )
    else:
        session = stripe.checkout.Session.create(**kwargs)

    await db.payment_transactions.insert_one(
        {
            "session_id": session.id,
            "registration_id": req.registration_id,
            "amount": (price.unit_amount or 0) / 100 * quantity,
            "currency": price.currency,
            "status": "initiated",
            "payment_status": "pending",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    )
    return {"checkout_url": session.url, "session_id": session.id}


async def _mark_paid(session_id: str, payment_intent=None):
    now = datetime.now(timezone.utc).isoformat()
    txn = await db.payment_transactions.find_one_and_update(
        {"session_id": session_id, "payment_status": {"$ne": "paid"}},
        {
            "$set": {
                "status": "completed",
                "payment_status": "paid",
                "stripe_payment_intent_id": payment_intent,
                "updated_at": now,
            }
        },
    )
    if txn and txn.get("registration_id"):
        await db.registrations.update_one(
            {"_id": ObjectId(txn["registration_id"])},
            {"$set": {"payment_status": "paid", "updated_at": now}},
        )


@api_router.get("/payments/status/{session_id}")
async def get_payment_status(
    session_id: str,
    _rate_limit: None = Depends(payment_status_limiter),
):
    if len(session_id) > 255 or not session_id.startswith("cs_"):
        raise HTTPException(status_code=400, detail="Invalid checkout session")
    record = await db.payment_transactions.find_one({"session_id": session_id})
    if not record:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if record.get("payment_status") != "paid":
        try:
            s = stripe.checkout.Session.retrieve(session_id)
            if s.payment_status == "paid" or s.status == "complete":
                await _mark_paid(session_id, s.payment_intent)
                record = await db.payment_transactions.find_one(
                    {"session_id": session_id}
                )
        except stripe.error.StripeError:
            pass
    return {
        "session_id": record["session_id"],
        "status": record["status"],
        "payment_status": record["payment_status"],
    }


@api_router.post("/stripe/webhook")
async def stripe_webhook(request: Request):
    if not STRIPE_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="Stripe webhook is not configured")
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")
    try:
        event = stripe.Webhook.construct_event(payload, sig, STRIPE_WEBHOOK_SECRET)
    except (ValueError, stripe.error.SignatureVerificationError):
        raise HTTPException(status_code=400, detail="Invalid signature")
    obj, t = event["data"]["object"], event["type"]
    if t == "checkout.session.completed":
        await _mark_paid(obj["id"], obj.get("payment_intent"))
    elif t == "checkout.session.async_payment_succeeded":
        await _mark_paid(obj["id"], obj.get("payment_intent"))
    elif t in ("checkout.session.async_payment_failed", "checkout.session.expired"):
        await db.payment_transactions.update_one(
            {"session_id": obj["id"]},
            {
                "$set": {
                    "status": "failed",
                    "payment_status": "failed",
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                }
            },
        )
    return {"status": "ok"}


# ----------------------------------------------------------------------------
# Admin routes
# ----------------------------------------------------------------------------
def _clean(doc: dict) -> dict:
    doc["id"] = str(doc.pop("_id"))
    return doc


# Lists leave out the signed documents: they are large, and one registration's
# are read on their own (admin_registration_agreements).
WITHOUT_AGREEMENTS = {"agreements": 0}


@api_router.get("/admin/roster.xlsx")
async def admin_roster_xlsx(admin: dict = Depends(get_current_admin)):
    regs = await db.registrations.find(CURRENT_REGISTRATIONS, WITHOUT_AGREEMENTS).to_list(5000)
    sponsors = await db.sponsor_inquiries.find(CONFIRMED).to_list(2000)
    data = roster_xlsx.build_workbook(regs, sponsors, CLASS_ORDER)
    filename = f"MOTO-Mayhem-Roster-{datetime.now(timezone.utc):%Y-%m-%d}.xlsx"
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@api_router.get("/admin/registrations")
async def admin_list_registrations(admin: dict = Depends(get_current_admin)):
    docs = (
        await db.registrations.find(CURRENT_REGISTRATIONS, WITHOUT_AGREEMENTS)
        .sort("created_at", -1)
        .to_list(1000)
    )
    return [_clean(d) for d in docs]


@api_router.get("/admin/registrations/{reg_id}/agreements")
async def admin_registration_agreements(
    reg_id: str, admin: dict = Depends(get_current_admin)
):
    """One rider's signed waiver and rules, with the wording they signed."""
    object_id = parse_object_id(reg_id, detail="Invalid registration identifier")
    doc = await db.registrations.find_one({"_id": object_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Registration not found")
    return {
        "id": str(doc["_id"]),
        "rider_name": doc.get("rider_name"),
        "date_of_birth": doc.get("date_of_birth"),
        "age": doc.get("age"),
        "parent_guardian": doc.get("parent_guardian") or "",
        "classes": doc.get("classes", []),
        "teammate_name": doc.get("teammate_name") or "",
        "teammate_date_of_birth": doc.get("teammate_date_of_birth"),
        "agreements": doc.get("agreements"),
    }


@api_router.get("/admin/stats")
async def admin_stats(admin: dict = Depends(get_current_admin)):
    docs = await db.registrations.find(CURRENT_REGISTRATIONS, WITHOUT_AGREEMENTS).to_list(2000)
    total_riders = len(docs)
    paid = [d for d in docs if d.get("payment_status") == "paid"]
    total_entries = sum(int(d.get("entries", 0)) for d in docs)
    revenue = sum(float(d.get("total", 0)) for d in paid)
    class_counts: dict = {}
    for d in docs:
        for c in d.get("classes", []):
            class_counts[c] = class_counts.get(c, 0) + 1
    return {
        "total_riders": total_riders,
        "paid_count": len(paid),
        "pending_count": total_riders - len(paid),
        "total_entries": total_entries,
        "revenue": revenue,
        "class_counts": class_counts,
    }


@api_router.get("/admin/notify-signups")
async def admin_list_notify_signups(admin: dict = Depends(get_current_admin)):
    docs = await db.notify_signups.find().sort("created_at", -1).to_list(5000)
    return [{"email": d.get("email"), "created_at": d.get("created_at")} for d in docs]


@api_router.patch("/admin/registrations/{reg_id}")
async def admin_update_registration(
    reg_id: str, body: RegistrationUpdate, admin: dict = Depends(get_current_admin)
):
    object_id = parse_object_id(reg_id, detail="Invalid registration identifier")
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        raise HTTPException(status_code=400, detail="No updates provided")
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    result = await db.registrations.update_one({"_id": object_id}, {"$set": updates})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Registration not found")
    doc = await db.registrations.find_one({"_id": object_id}, WITHOUT_AGREEMENTS)
    detail = ", ".join(f"{k}={v}" for k, v in updates.items() if k != "updated_at")
    await log_admin_action(
        admin.get("email"), "registration.update", target=reg_id, detail=detail
    )
    return _clean(doc)


@api_router.delete("/admin/registrations/{reg_id}")
async def admin_delete_registration(
    reg_id: str, admin: dict = Depends(get_current_admin)
):
    object_id = parse_object_id(reg_id, detail="Invalid registration identifier")
    result = await db.registrations.delete_one({"_id": object_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Registration not found")
    await log_admin_action(admin.get("email"), "registration.delete", target=reg_id)
    return {"message": "deleted"}


@api_router.get("/admin/contacts")
async def admin_list_contacts(admin: dict = Depends(get_current_admin)):
    docs = await db.contacts.find().sort("created_at", -1).to_list(1000)
    return [_clean(d) for d in docs]


@api_router.get("/admin/sponsor-inquiries")
async def admin_list_sponsor_inquiries(admin: dict = Depends(get_current_admin)):
    docs = await db.sponsor_inquiries.find(CONFIRMED).sort("created_at", -1).to_list(1000)
    return [_clean(d) for d in docs]


def _clean_user(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "email": doc.get("email"),
        "name": doc.get("name", "Admin"),
        "role": doc.get("role"),
        # Admins created before invites existed have no status field; treat as active.
        "status": doc.get("status", "active"),
        "created_at": doc.get("created_at"),
    }


@api_router.get("/admin/users")
async def admin_list_users(admin: dict = Depends(get_current_admin)):
    docs = await db.users.find({"role": "admin"}).sort("created_at", 1).to_list(1000)
    return [_clean_user(d) for d in docs]


@api_router.post("/admin/users", status_code=201)
async def admin_invite_user(
    body: AdminInviteCreate,
    background: BackgroundTasks,
    admin: dict = Depends(get_current_admin),
    _rate_limit: None = Depends(admin_account_limiter),
):
    email = body.email.lower()
    raw_token, token_hash, expires_at = generate_invite_token()
    doc = {
        "email": email,
        "name": body.name,
        "role": "admin",
        "status": "pending",
        "invite_token_hash": token_hash,
        "invite_expires_at": expires_at.isoformat(),
        "invited_by": admin.get("email"),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        result = await db.users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(
            status_code=409, detail="An admin with that email already exists"
        )
    doc["_id"] = result.inserted_id
    background.add_task(_send_invite_email, email, body.name, admin.get("email"), raw_token)
    await log_admin_action(admin.get("email"), "admin.invite", target=email)
    return _clean_user(doc)


@api_router.post("/admin/users/{user_id}/resend-invite")
async def admin_resend_invite(
    user_id: str,
    background: BackgroundTasks,
    admin: dict = Depends(get_current_admin),
    _rate_limit: None = Depends(admin_account_limiter),
):
    object_id = parse_object_id(user_id, detail="Invalid user identifier")
    user = await db.users.find_one({"_id": object_id, "role": "admin"})
    if not user:
        raise HTTPException(status_code=404, detail="Admin user not found")
    if user.get("status") != "pending":
        raise HTTPException(status_code=400, detail="That admin has already accepted their invite")
    raw_token, token_hash, expires_at = generate_invite_token()
    await db.users.update_one(
        {"_id": object_id},
        {"$set": {"invite_token_hash": token_hash, "invite_expires_at": expires_at.isoformat()}},
    )
    background.add_task(
        _send_invite_email, user["email"], user.get("name", "Admin"), admin.get("email"), raw_token
    )
    await log_admin_action(admin.get("email"), "admin.resend_invite", target=user["email"])
    return {"message": "Invite resent"}


@api_router.delete("/admin/users/{user_id}")
async def admin_delete_user(user_id: str, admin: dict = Depends(get_current_admin)):
    object_id = parse_object_id(user_id, detail="Invalid user identifier")
    if str(object_id) == str(admin["_id"]):
        raise HTTPException(status_code=400, detail="You cannot remove your own account")
    active_admins = await db.users.count_documents(
        {"role": "admin", "status": {"$ne": "pending"}}
    )
    target = await db.users.find_one({"_id": object_id, "role": "admin"})
    if target and target.get("status", "active") != "pending" and active_admins <= 1:
        raise HTTPException(status_code=400, detail="Cannot remove the last admin")
    result = await db.users.delete_one({"_id": object_id, "role": "admin"})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Admin user not found")
    await log_admin_action(
        admin.get("email"), "admin.remove", target=target.get("email") if target else user_id
    )
    return {"message": "removed"}


def _clean_audit(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "actor_email": doc.get("actor_email"),
        "action": doc.get("action"),
        "target": doc.get("target"),
        "detail": doc.get("detail"),
        "created_at": doc.get("created_at"),
    }


@api_router.get("/admin/audit-log")
async def admin_audit_log(admin: dict = Depends(get_current_admin)):
    docs = await db.admin_actions.find().sort("created_at", -1).to_list(200)
    return [_clean_audit(d) for d in docs]


# ----------------------------------------------------------------------------
# Startup
# ----------------------------------------------------------------------------
def validate_configuration() -> None:
    jwt_secret = os.environ.get("JWT_SECRET", "")
    if len(jwt_secret.encode("utf-8")) < 32 or jwt_secret.lower() in {
        "secret",
        "changeme",
        "replace-with-a-long-random-secret",
    }:
        raise RuntimeError(
            "JWT_SECRET must be a unique random value of at least 32 bytes"
        )

    admin_email = os.environ.get("ADMIN_EMAIL", "").strip()
    admin_password = os.environ.get("ADMIN_PASSWORD", "")
    if not admin_email:
        raise RuntimeError("ADMIN_EMAIL is required")
    if len(admin_password) < 14 or admin_password.lower() in {"admin123", "password"}:
        raise RuntimeError(
            "ADMIN_PASSWORD must be a strong value of at least 14 characters"
        )
    if IS_PRODUCTION and paypal.configured() and paypal.environment() != "live":
        # Sandbox credentials would let anyone "pay" with a test card and be marked paid.
        raise RuntimeError('PayPal is configured in production but PAYPAL_ENV is not "live"')
    if IS_PRODUCTION and not paypal.configured():
        logger.warning("PayPal is not configured: riders can register but cannot pay online")
    if IS_PRODUCTION and not emailer.email_enabled():
        logger.warning("Email is not configured: no confirmations or organizer notifications will be sent")
    if stripe.api_key and not STRIPE_WEBHOOK_SECRET:
        raise RuntimeError("STRIPE_WEBHOOK_SECRET is required when Stripe is enabled")


async def seed_admin():
    admin_email = os.environ["ADMIN_EMAIL"].strip().lower()
    admin_password = os.environ["ADMIN_PASSWORD"]
    existing = await db.users.find_one({"email": admin_email})
    if existing is None:
        await db.users.insert_one(
            {
                "email": admin_email,
                "password_hash": hash_password(admin_password),
                "name": "Rodeo Admin",
                "role": "admin",
                "status": "active",
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        logger.info("Seeded admin user %s", admin_email)
    elif existing.get("password_self_managed"):
        # Admin changed their password in-app; don't overwrite it from env.
        logger.info("Admin %s manages its own password; skipping env sync", admin_email)
    elif not verify_password(admin_password, existing["password_hash"]):
        await db.users.update_one(
            {"email": admin_email},
            {"$set": {"password_hash": hash_password(admin_password)}},
        )
        logger.info("Updated admin password for %s", admin_email)


async def tag_events():
    """Registrations made before events were recorded: the ones from before the
    January 2027 sign-up opened belong to the Summer 2026 rodeo."""
    for key, when in ((PAST_EVENT_KEY, {"$lt": "2026-11-01"}), (EVENT_KEY, {"$gte": "2026-11-01"})):
        result = await db.registrations.update_many(
            {"event": {"$exists": False}, "created_at": when}, {"$set": {"event": key}}
        )
        if result.modified_count:
            logger.info("Tagged %d registrations with event %s", result.modified_count, key)


async def rename_classes():
    """Moves registrations stored under a class's old name to its new one."""
    for old, new in RENAMED_CLASSES.items():
        result = await db.registrations.update_many(
            {"classes": old},
            {"$set": {"classes.$[c]": new}},
            array_filters=[{"c": old}],
        )
        if result.modified_count:
            logger.info("Renamed class %r to %r on %d registrations", old, new, result.modified_count)


@app.on_event("startup")
async def on_startup():
    validate_configuration()
    await db.users.create_index("email", unique=True)
    await db.payment_transactions.create_index("session_id", unique=True, sparse=True)
    await db.registrations.create_index("created_at")
    await db.registrations.create_index("checkout_token", unique=True, sparse=True)
    # Deletes held registrations nobody paid for; confirmed ones have no expires_at.
    await db.registrations.create_index("expires_at", expireAfterSeconds=0)
    await db.sponsor_inquiries.create_index("checkout_token", unique=True, sparse=True)
    await db.sponsor_inquiries.create_index("expires_at", expireAfterSeconds=0)
    await db.contacts.create_index("created_at")
    await db.sponsor_inquiries.create_index("created_at")
    await db.registrations.create_index("event")
    await tag_events()
    await rename_classes()
    await seed_admin()


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=allowed_origins,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Accept", "Content-Type", "X-Requested-With"],
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)
app.add_middleware(
    CsrfOriginMiddleware,
    allowed_origins=allowed_origins,
    cookie_name=COOKIE_NAME,
)
app.add_middleware(RequestSizeLimitMiddleware, max_bytes=131_072)
app.add_middleware(SecurityHeadersMiddleware, production=IS_PRODUCTION)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()


# ----------------------------------------------------------------------------
# Static frontend (single-origin deploy: FastAPI serves the built React app)
# ----------------------------------------------------------------------------
_FRONTEND_BUILD = Path(
    os.environ.get("FRONTEND_BUILD_DIR", ROOT_DIR.parent / "frontend" / "build")
)

if _FRONTEND_BUILD.is_dir():
    _static_dir = _FRONTEND_BUILD / "static"
    if _static_dir.is_dir():
        app.mount("/static", StaticFiles(directory=str(_static_dir)), name="static")

    # Public images (e.g. /images/*.jpg from the CRA public/ folder). StaticFiles
    # resolves and confines paths within the directory, so this is traversal-safe.
    _images_dir = _FRONTEND_BUILD / "images"
    if _images_dir.is_dir():
        app.mount("/images", StaticFiles(directory=str(_images_dir)), name="images")

    # Public videos (/videos/*.mp4 and their posters). Same confinement as /images;
    # StaticFiles answers byte-range requests, which Safari needs to play video.
    _videos_dir = _FRONTEND_BUILD / "videos"
    if _videos_dir.is_dir():
        app.mount("/videos", StaticFiles(directory=str(_videos_dir)), name="videos")

    # Root build artifacts are explicitly mapped so a request path is never used
    # to construct a filesystem path. All bundled assets live under /static.
    _public_build_filenames = [
        "asset-manifest.json",
        "favicon.ico",
        "favicon-16.png",
        "favicon-32.png",
        "favicon-48.png",
        "apple-touch-icon.png",
        "icon-192.png",
        "icon-512.png",
        "manifest.json",
        "admin-manifest.json",
        "og-image.jpg",
        "robots.txt",
        "sitemap.xml",
    ]
    _public_build_files = {name: _FRONTEND_BUILD / name for name in _public_build_filenames}

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"])
    async def serve_spa(full_path: str):
        # /api/* is handled by the router above; anything else falls back to the SPA.
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        public_file = _public_build_files.get(full_path)
        if public_file and public_file.is_file():
            return FileResponse(str(public_file))
        return FileResponse(str(_FRONTEND_BUILD / "index.html"))

else:
    logger.warning("Frontend build not found at %s; serving API only.", _FRONTEND_BUILD)
