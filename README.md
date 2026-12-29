<div align="center">

<pre>
███╗   ███╗ ██████╗ ████████╗ ██████╗
████╗ ████║██╔═══██╗╚══██╔══╝██╔═══██╗
██╔████╔██║██║   ██║   ██║   ██║   ██║
██║╚██╔╝██║██║   ██║   ██║   ██║   ██║
██║ ╚═╝ ██║╚██████╔╝   ██║   ╚██████╔╝
╚═╝     ╚═╝ ╚═════╝    ╚═╝    ╚═════╝
M A Y H E M   R O D E O
</pre>

# RIDE HARD · CAUSE MAYHEM · HAVE FUN

### The official event, registration, payment, and rider-management platform for MOTO Mayhem Rodeo.

[![React](https://img.shields.io/badge/React_19-09090b?style=for-the-badge&logo=react&logoColor=06b6d4)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-09090b?style=for-the-badge&logo=fastapi&logoColor=eab308)](https://fastapi.tiangolo.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-09090b?style=for-the-badge&logo=mongodb&logoColor=ec4899)](https://www.mongodb.com/)
[![PayPal](https://img.shields.io/badge/PayPal-09090b?style=for-the-badge&logo=paypal&logoColor=06b6d4)](https://developer.paypal.com/)
[![Docker](https://img.shields.io/badge/Docker-09090b?style=for-the-badge&logo=docker&logoColor=eab308)](https://www.docker.com/)

**JANUARY 30, 2027** · **ED HUGHES MEMORIAL ARENA** · **IONE, CALIFORNIA**

</div>

---

## THIS ISN'T A BROCHURE SITE

MOTO Mayhem is a full-stack event platform built to take a rider from the first hit of the homepage all the way to race-day check-in. It combines a high-energy public site with registration intake, payment infrastructure, event operations, and a protected organizer dashboard.

The visual language comes straight from a race flyer taped to a garage wall: hard edges, oversized type, blacktop-dark surfaces, checkered textures, and flashes of yellow, hot pink, and cyan.

### What is already in the gate

- Six-page public event site with responsive navigation and a live race-day countdown
- Class, schedule, safety, sponsor, contact, and event-detail experiences
- Multi-class rider registration with emergency-contact collection: moto classes, eBike classes and the Ranch Wrangler Racing team entry (two adults, its own price)
- Liability waiver and event rules signed online at registration: a drawn or typed signature, initials on every rule, kept with the wording that was signed
- Three sponsor levels (Mayhem Unleashed, Full Throttle, Revved Up) plus a custom amount, paid online
- Online payment with Venmo or PayPal, priced by the server; a registration is held until paid
- Confirmation emails to the rider and the organizer (Resend or SMTP), contact messages emailed and listed in the admin
- Cookie-based admin authentication with protected routes
- Organizer dashboard with registration totals, paid/pending counts, revenue, and rider management
- Single-container production build where FastAPI serves both the API and compiled React app

---

## GOING LIVE: PRODUCTION SETTINGS

Set these on the Railway service `moto-app` (production) before taking registrations:

| Variable | What |
| --- | --- |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | The organizers' PayPal **Business** account → developer.paypal.com → Apps & Credentials → **Live** → the app's client id and secret. Money goes to that account. |
| `PAYPAL_ENV` | `live`. Production refuses to start with PayPal set up and anything else (sandbox payments would count as paid). |
| `MAIL_FROM` and `RESEND_API_KEY` | Email through Resend from a verified domain, e.g. `MOTO Mayhem Rodeo <rodeo@rushingtechnologies.com>`. |
| or `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Email through SMTP instead (Yahoo: `smtp.mail.yahoo.com`, port 465, an app password). |

Without PayPal, riders can still register: the registration is kept (unpaid) and shows in the admin, and the pay page says online payment opens soon. Without email, nothing is sent (riders get no confirmation, contact messages only appear under Messages in the admin, and admin invites and password resets can't be delivered). The server logs a warning at startup for each.

Online registration closes at noon on race day (`REGISTRATION_CLOSES` in `backend/server.py`). Registrations carry the event they belong to (`EVENT_KEY`); the admin lists, stats, roster and Excel show this event's riders only.

---

## THE RACE LINE

```mermaid
flowchart LR
    Rider([Rider / Parent]) --> Site[React Event Site]
    Site --> Registration[Registration Form]
    Registration --> API[FastAPI API]
    API --> Mongo[(MongoDB)]
    API --> PayPal[PayPal Checkout]
    PayPal --> API
    Organizer([Organizer]) --> Admin[Protected Admin]
    Admin --> API

    style Rider fill:#eab308,color:#09090b,stroke:#eab308
    style Organizer fill:#ec4899,color:#09090b,stroke:#ec4899
    style Site fill:#18181b,color:#fafafa,stroke:#06b6d4
    style Registration fill:#18181b,color:#fafafa,stroke:#eab308
    style Admin fill:#18181b,color:#fafafa,stroke:#ec4899
    style API fill:#18181b,color:#fafafa,stroke:#06b6d4
    style Mongo fill:#18181b,color:#fafafa,stroke:#eab308
    style PayPal fill:#18181b,color:#fafafa,stroke:#ec4899
```

| Layer | Built with | Responsibility |
| --- | --- | --- |
| Frontend | React 19, React Router, Tailwind CSS, Framer Motion | Public site, registration, payment page, admin UI |
| API | FastAPI, Pydantic, Uvicorn | Auth, registrations, contact, payments, admin operations |
| Data | MongoDB, Motor | Riders, sponsors, users, contacts |
| Payments | PayPal Orders API (Venmo, PayPal) | Server-priced orders, captured and checked by the API |
| Delivery | Multi-stage Docker build | Compiled React app and API in one deployable image |

---

## START YOUR ENGINES

### Prerequisites

- Node.js 24+
- Python 3.11+
- A MongoDB database
- A PayPal sandbox app (developer.paypal.com) if you are exercising payments

### 1. Clone and enter the garage

```bash
git clone https://github.com/mrnickrushing/moto.git
cd moto
```

### 2. Configure the API

Create `backend/.env`:

```dotenv
MONGO_URL=mongodb://localhost:27017
DB_NAME=moto_mayhem
ENVIRONMENT=development

JWT_SECRET=replace-with-a-long-random-secret
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-with-a-strong-password

FRONTEND_URL=http://localhost:3000
PAYPAL_CLIENT_ID=sandbox-client-id
PAYPAL_CLIENT_SECRET=sandbox-client-secret
PAYPAL_ENV=sandbox

SENTRY_DSN=https://public-key@org.ingest.us.sentry.io/project-id
SENTRY_TRACES_SAMPLE_RATE=0.1
```

Install and start the backend:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements-deploy.txt
cd backend
uvicorn server:app --reload --host 0.0.0.0 --port 8000
```

The API will be available at `http://localhost:8000/api/`.

### 3. Launch the frontend

In another terminal, from the repository root:

```bash
cd frontend
yarn install --frozen-lockfile
printf 'REACT_APP_BACKEND_URL=http://localhost:8000\nREACT_APP_SENTRY_DSN=\n' > .env.local
yarn start
```

Open `http://localhost:3000` and let it rip.

> Environment files are ignored by Git. Never commit live database credentials, admin passwords, JWT secrets, or PayPal credentials.

### Production security and Sentry

The FastAPI service applies the same core response protections normally provided by Helmet in an Express app: a restrictive Content Security Policy, HSTS, clickjacking and MIME-sniffing protection, permissions and referrer policies, trusted-host checks, strict CORS, request-size limits, cookie-origin CSRF checks, and endpoint rate limits.

Production must set `ENVIRONMENT=production`, `FRONTEND_URL`, `ALLOWED_HOSTS`, and strong `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` values. Authenticator (two-factor) secrets are encrypted with a key made from `JWT_SECRET`: after changing it, admins with two-factor on sign in with a backup code and set it up again. The `ADMIN_EMAIL` account is created only while there is no other active admin. If the platform terminates TLS and overwrites forwarded headers, set `TRUST_PROXY_HEADERS=true`. Online payment is off unless `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` are set, and production requires `PAYPAL_ENV=live`.

Sentry uses two projects so frontend and API errors remain separate:

- `moto-web`: expose its public DSN at frontend build time as `REACT_APP_SENTRY_DSN`.
- `moto-api`: provide its public DSN to the running API as `SENTRY_DSN`.

Set `REACT_APP_SENTRY_ENVIRONMENT=production` and use the deployed commit SHA for both `REACT_APP_SENTRY_RELEASE` and `SENTRY_RELEASE`. Browser and API telemetry disable default PII collection and scrub request bodies, credentials, cookies, query strings, and checkout session identifiers. Session Replay is intentionally disabled. Production source maps are emitted only when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`, and `REACT_APP_SENTRY_RELEASE` are all present during a frontend build; uploaded maps are then deleted from the public build output. Treat `SENTRY_AUTH_TOKEN` as a secret even though DSNs are public ingestion identifiers.

---

## TRACK MAP

```text
moto/
├── backend/
│   ├── server.py                 # FastAPI app, models, routes, auth, payments
│   ├── requirements-deploy.txt   # Minimal production dependencies
│   └── tests/                    # Live API integration tests
├── frontend/
│   ├── public/
│   └── src/
│       ├── components/           # Layout, navigation, motion, countdown, UI kit
│       ├── context/              # Admin auth state
│       ├── data/                 # Event, schedule, classes, sponsors, imagery
│       ├── lib/                  # API client and shared helpers
│       └── pages/                # Public, registration, payment, and admin routes
├── memory/PRD.md                 # Product requirements and backlog
├── design_guidelines.json        # Visual system and interaction direction
└── Dockerfile                    # Production frontend + API image
```

### Public routes

| Route | Purpose |
| --- | --- |
| `/` | Event landing page and countdown |
| `/event` | Schedule, location, rules, and safety |
| `/classes` | Bike and age-class breakdown |
| `/sponsors` | Sponsor wall and sponsor call-to-action |
| `/register` | Rider registration and entry summary |
| `/contact` | General and sponsorship inquiries |
| `/register/pay/:token` | Pay for a held registration (Venmo or PayPal) |
| `/sponsor/pay/:token` | Pay for a sponsorship |

### Organizer routes

| Route | Purpose |
| --- | --- |
| `/admin/login` | Organizer authentication |
| `/admin` | Protected registrations and revenue dashboard |
| `/admin/waiver/:id` | One rider's signed waiver and rules, printable |

---

## API CHECKPOINTS

All API routes live under `/api`.

<details>
<summary><strong>Public and payment endpoints</strong></summary>

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/` | API health/root response |
| `POST` | `/api/registrations` | Create a rider registration |
| `POST` | `/api/contact` | Store a contact inquiry |
| `GET` | `/api/payments/config` | PayPal client id for the browser (null when payment is off) |
| `POST` | `/api/payments/paypal/orders` | Create a PayPal order for a held registration or sponsorship |
| `POST` | `/api/payments/paypal/orders/{order_id}/capture` | Capture it and confirm the entry |

</details>

<details>
<summary><strong>Authentication and admin endpoints</strong></summary>

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Start an admin session |
| `GET` | `/api/auth/me` | Resolve the current admin |
| `POST` | `/api/auth/logout` | End the current session |
| `GET` | `/api/admin/stats` | Registration and revenue totals |
| `GET` | `/api/admin/registrations` | List registrations |
| `GET` | `/api/admin/registrations/{id}/agreements` | One rider's signed waiver and rules |
| `PATCH` | `/api/admin/registrations/{id}` | Update payment status or notes |
| `DELETE` | `/api/admin/registrations/{id}` | Delete a registration |
| `GET` | `/api/admin/contacts` | List contact inquiries |

</details>

---

## CLASSES, PRICES AND THE WAIVER

Three things are kept in two places and must change together:

| What | Site | Server |
| --- | --- | --- |
| Classes and the team event | `CLASSES` and `WRANGLER` in `frontend/src/data/rodeo.js` | `CLASS_ORDER`, `WRANGLER_CLASS` and the prices in `backend/server.py` |
| Sponsor levels | `SPONSOR_TIERS` in `frontend/src/data/rodeo.js` | `SPONSOR_PRICES` in `backend/server.py` |
| Checkout fees (office, medical standby; once per registration) | `REGISTRATION_FEES` in `frontend/src/data/rodeo.js` | `REGISTRATION_FEES` in `backend/server.py` |
| Age cutoff | `EVENT.ageCutoff` in `frontend/src/data/rodeo.js` | `AGE_CUTOFF` in `backend/server.py` |

The server sets every price; the site only displays them. `frontend/src/lib/roster.test.js` fails if the class names drift apart. To rename a class, also add the old name to `RENAMED_CLASSES` in `backend/server.py`: registrations stored under it are moved to the new name when the server starts. Sponsors carry the `season` they backed; `SPONSOR_SEASON` is the current event, and the Sponsors page lists every other season as past sponsors.

The waiver and rules wording lives in one file, `frontend/src/data/agreements.json`, read by both the site and the server (the Docker image copies it next to the API). To change the wording, edit that file **and bump its `version`**: a page still showing the old wording is then asked to reload before signing. Each registration keeps a copy of the exact wording that was signed, so earlier signatures are unaffected.

A registration made before online signing has no waiver on file. The admin list, the roster and the Excel export all mark those riders so they can sign on paper at check-in. A Ranch Wrangler teammate who did not sign online is marked the same way.

---

## RUN THE CHECKS

Build the frontend:

```bash
cd frontend
yarn install --frozen-lockfile
yarn build
```

Run the backend integration suite:

```bash
MOTO_TEST_BASE_URL=https://test.example.com \
MOTO_TEST_ADMIN_EMAIL=test-admin@example.com \
MOTO_TEST_ADMIN_PASSWORD='test-only-password' \
pytest backend/tests/backend_test.py
```

The backend tests have no default host or credentials. They exercise a running API and create test registrations, so point them only at an intended test environment and never run payment tests against live PayPal credentials.

Every pull request and push to `main` runs the deterministic CI checks in `.github/workflows/ci.yml`: a frozen-lockfile frontend production build plus backend compilation and FastAPI import validation. The live API integration suite remains manual because it creates registrations, and exercises admin mutations. The PayPal checkout tests (`backend/tests/test_paypal_checkout.py`) mock PayPal and need a throwaway MongoDB.

---

## SHIP THE MAYHEM

The root `Dockerfile` builds the React frontend, installs the minimal Python runtime, and serves everything from FastAPI on one origin.

```bash
docker build -t moto-mayhem .
docker run --env-file backend/.env -p 8000:8000 moto-mayhem
```

Production must provide MongoDB, JWT, admin, PayPal and email configuration through environment variables. The container honors the platform-provided `PORT` value and otherwise listens on `8000`.

---

## NEXT HEAT

- Rider confirmation emails
- CSV registration export
- Per-class capacity limits
- Results and leaderboard page
- Post-event photo gallery
- Sponsor logo uploads

---

<div align="center">

### BUILT FOR DIRT, SPEED, AND A LITTLE BIT OF MAYHEM.

`BLACKTOP #09090B` · `FULL SEND #EAB308` · `HOT PINK #EC4899` · `ELECTRIC CYAN #06B6D4`

</div>
