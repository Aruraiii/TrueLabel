<div align="center">

<a href="https://truelabel.up.railway.app/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/images/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./public/images/logo.png" />
    <img alt="TrueLabel — Food Quality, Safety & Diet" src="./public/images/logo.png" width="320" />
  </picture>
</a>

<h3>Explainable Food Quality, Safety Verification &amp; Personalized Allergen Intelligence</h3>

<p>
  <a href="https://truelabel.up.railway.app/"><img src="https://img.shields.io/badge/Live_Demo-truelabel.up.railway.app-059669?style=for-the-badge&logo=railway&logoColor=white" alt="Live Demo on Railway" /></a>
  <a href="https://youtu.be/E8ALHdqVbfQ"><img src="https://img.shields.io/badge/Sprint_1_Demo-YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="Sprint 1 Video Walkthrough" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/NestJS-10-E0234E?style=flat-square&logo=nestjs&logoColor=white" alt="NestJS 10" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/PostgreSQL-Supabase-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="PostgreSQL / Supabase" />
  <img src="https://img.shields.io/badge/TypeORM-0.3-FE0803?style=flat-square" alt="TypeORM" />
  <img src="https://img.shields.io/badge/Handlebars-SSR-F0772B?style=flat-square&logo=handlebarsdotjs&logoColor=white" alt="Handlebars SSR" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-Light%20%2F%20Dark-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Jest-51_unit_%2B_6_E2E_suites-C21325?style=flat-square&logo=jest&logoColor=white" alt="Jest Tests" />
</p>

<p>
  <a href="https://truelabel.up.railway.app/">Live App</a> &middot;
  <a href="#sprint-1-video-demonstration">Sprint 1 Video</a> &middot;
  <a href="#core-features">Features</a> &middot;
  <a href="#stakeholder-roles">Roles</a> &middot;
  <a href="#demo-accounts">Demo Accounts</a> &middot;
  <a href="#architecture">Architecture</a> &middot;
  <a href="#getting-started">Getting Started</a> &middot;
  <a href="#testing">Testing</a>
</p>

</div>

---

## Live Deployment & Demonstration

- **Live Application URL:** [https://truelabel.up.railway.app/](https://truelabel.up.railway.app/)
- **Sprint 1 Video Walkthrough:** [https://youtu.be/E8ALHdqVbfQ](https://youtu.be/E8ALHdqVbfQ)

| Resource | Link | Description |
| :--- | :--- | :--- |
| **Live Platform** | [`truelabel.up.railway.app`](https://truelabel.up.railway.app/) | Live production deployment hosted on Railway |
| **Sprint 1 Video** | [`youtu.be/E8ALHdqVbfQ`](https://youtu.be/E8ALHdqVbfQ) | End-to-end video walkthrough demonstrating all Sprint 1 features |
| **Food Catalog** | [`/catalog`](https://truelabel.up.railway.app/catalog) | Search packaged foods, inspect nutrition facts, and view 0–100 quality scores |
| **Camera Barcode Scanner (OCR)** | [`/catalog/scan`](https://truelabel.up.railway.app/catalog/scan) | Public live camera & photo OCR barcode scanner opening food catalog dossiers |
| **Food Comparison** | [`/catalog/compare`](https://truelabel.up.railway.app/catalog/compare) | Compare up to 3 same-category foods side by side per 100g/100ml |
| **Safety Documents Registry** | [`/safety/documents`](https://truelabel.up.railway.app/safety/documents) | Browse verified lab reports and compliance certificates |
| **Verify Manufacturer Licence** | [`/safety/licence/verify`](https://truelabel.up.railway.app/safety/licence/verify) | Cross-check BSTI, BFSA, FDA, and Halal licences |
| **Standards & Methodology** | [`/about`](https://truelabel.up.railway.app/about) | Platform scoring methodology and transparency standards |
| **Sign In** | [`/auth/login`](https://truelabel.up.railway.app/auth/login) | Access role-specific dashboards using the [demo accounts](#demo-accounts) |

---

## Sprint 1 Video Demonstration

Comprehensive video demonstration walking through TrueLabel's multi-stakeholder workflows, role-tailored dashboards, explainable 0–100 food quality scoring, Big-9 allergen profiling, compliance certificate verification, and community incident reporting:

<div align="center">
  <a href="https://youtu.be/E8ALHdqVbfQ" target="_blank" rel="noopener noreferrer">
    <img src="https://img.youtube.com/vi/E8ALHdqVbfQ/maxresdefault.jpg" alt="TrueLabel Sprint 1 Demonstration Video Walkthrough" width="760" style="max-width: 100%; border-radius: 10px; box-shadow: 0 4px 20px rgba(0,0,0,0.15);" />
  </a>
  <br /><br />
  <p>
    <a href="https://youtu.be/E8ALHdqVbfQ" target="_blank" rel="noopener noreferrer">
      <img src="https://img.shields.io/badge/▶_Watch_Walkthrough_on_YouTube-E8ALHdqVbfQ-red?style=for-the-badge&logo=youtube&logoColor=white" alt="Watch Sprint 1 Walkthrough on YouTube" />
    </a>
  </p>
  <p>
    <strong>Direct Link:</strong> <a href="https://youtu.be/E8ALHdqVbfQ">https://youtu.be/E8ALHdqVbfQ</a>
  </p>
</div>

---

## Overview

Packaged food labels are often hard to interpret, conceal harmful additives behind technical codes, and leave families guessing about allergens and manufacturer legitimacy. **TrueLabel** bridges the gap between everyday consumers, compliant food brands, and regulatory safety inspectors on a single verifiable platform.

Built with **NestJS**, **TypeORM**, **Handlebars (SSR)**, and **PostgreSQL (Supabase)** following a strict **Model-View-Controller (MVC) Areas** architecture, TrueLabel combines explainable food quality scoring, automated Big-9 allergen warnings, accredited document auditing, and credibility-weighted community feedback.

---

## Core Features

### 1. Food Catalog, Camera OCR Scanner, Scoring & Comparison (`food-catalog` & `admin`)
- **Multi-Facet Discovery (`F01`)**: Filter packaged products by keyword, category, brand, dietary tags, quality score tier (`minScore`), or direct barcode lookup (`/catalog/barcode/:barcode`).
- **Public Camera OCR Barcode Scanner (`/catalog/scan`)**: Accessible to anyone without login; scans package barcodes via live device camera or uploaded label photos using client-side **Tesseract.js OCR** (with optional native `BarcodeDetector` acceleration), animated optical reticle feedback, GS1 check-digit validation (`BarcodeOcrParser`), UPC-A/EAN-13 leading-zero fallback, and direct navigation to the matched food catalog dossier.
- **Rule-Based Ingredient, Additive & Allergen Analysis (`F03`)**: Matches declared ingredients and `E-code`/`INS`/`CI` additives against an admin-maintained `FoodRule` registry (`/admin/rules`), explicitly separating rule-verified ingredients from unclassified/unknown ingredients (never assumed safe).
- **Explainable 0–100 Quality Score (`F04`)**: Computes a reproducible 5-pillar weighted score (ingredient & allergen transparency, nutrition profile, verification, recall/safety incidents, community feedback) with admin-configurable weights (`/admin/scoring`), `FoodScoreSnapshot` audit history, transparent provisional labels, and a statutory quarantine cap on banned foods.
- **Same-Category Food Comparison (`F05`)**: Side-by-side comparison of up to three foods in the same category (`/catalog/compare` + floating comparison tray) across score pillars, standardized per-100g/100ml nutrition, ingredients, allergens, and certifications, with cross-category comparison blocking.
- **Authentic Nutrition Facts & Lifecycle Governance**: Interactive per-serving scaler, manufacturer CRUD with ownership checks, and admin ban/reinstate/archive/delete workflows.

### 2. Personalized Allergen Profiling, Compatibility, Recommendations & Watchlist (`personal-food`)
- **Saved Health, Allergen & Metabolic Profiles (`F16` & `N4` Foundation)**: Consumers configure Big-9 allergens, 6 active dietary lifestyles (`Vegan`, `Vegetarian`, `Gluten-Free`, `Dairy-Free`, `Halal`, `Keto`), custom avoided ingredients, per-serving nutrient thresholds (`maxSugarPerServing`, `maxSodiumPerServing`, `maxSaturatedFatPerServing`, `minProteinPerServing`, `minFiberPerServing`), and body metrics (Mifflin-St Jeor BMR/TDEE, macro splits, WHO daily sugar/sodium ceilings, and clinical safe-floor/pediatric advisories).
- **Dual-Basis Compatibility Checker (`F18`)**: Evaluates any catalog food against saved consumer rules on either `per_serving` or `per_100g` basis (`/personal/compatibility`), marking missing nutrients explicitly as `Unknown` and auditing declared `dietaryTags` for ingredient contradictions.
- **Better-Fit Food Recommendations (`F17`)**: Finds higher-scoring, conflict-free alternatives strictly within the same category (`/personal/recommendations`) with transparent ranking explanations and a scalable SQL-backed live search combobox (`/personal/recommendations/search`) supporting large catalogs.
- **Automated Conflict Alerts**: Catalog cards, product dossiers, barcode scan previews, and side-by-side comparisons dynamically highlight personal allergen hazards, dietary mismatches, and nutrition warnings for signed-in consumers.
- **Watchlist, Scan History, Change Alerts & Web Push (`F20`)**: Consumers save foods to a watchlist with per-item mute and event preferences (`/personal/watchlist`), revisit timestamped dossier/barcode checks (`/personal/history`), receive alerts (`/personal/notifications`) for quality score updates, label/ingredient edits, status bans, and consolidated F06 certificate expiries, opt into OneSignal web push notifications, and enable an optional weekly digest.

### 3. Weekly Diet Plan Generator (`diet`)
- **Personalized 7-Day Meal Schedules (`N4`)**: Generates 7-day × 4-meal weekly plans (`/diet/plans`) from active, conflict-free catalog foods calibrated to Mifflin-St Jeor calorie and macro targets, with pediatric/low-calorie safe-floor advisories, meal swaps within `±15%` daily tolerance, and per-meal adherence tracking.

### 4. Food Safety Documents & Licence Verification (`food-safety`)
- **Compliance Accreditation Uploads**: Food manufacturers submit laboratory analysis reports, ISO/Halal certificates, and statutory compliance filings (`/safety/documents/upload`).
- **Regulatory Audit Bench**: Safety inspectors review pending certificates and record formal **Approved** or **Rejected** decisions with mandatory audit reasons.
- **Public Licence Lookup**: Anyone can verify manufacturer trade and food-safety licences (BSTI, BFSA, FDA) against the official registry (`/safety/licence/verify`).

### 5. Community Reviews & Safety Incident Reporting (`community`)
- **Credibility-Weighted Reviews**: Consumers write, edit, and manage structured product reviews with server-computed credibility scoring; manufacturers can post official brand responses.
- **Consumer Safety Reports with Evidence**: Consumers file safety complaints (e.g., tampering, undeclared allergens, spoilage) with private photo evidence stored via Supabase Storage (with automatic local private storage fallback).
- **Inspector Complaint Queue**: Inspectors and administrators triage reported products, inspect evidence securely via authorized routes, and update investigation statuses.

### 6. Role-Tailored Navigation, Dashboards & Security (`identity` & `common`)
- **Four Dedicated Role Workspaces**: Tailored dashboards and navigation menus for **Consumers**, **Food Manufacturers**, **Safety Inspectors**, and **System Administrators**.
- **Defense-in-Depth Security**: Session-based authentication (`bcryptjs` password hashing), `@Roles(...)` RBAC guards, CSRF token protection, authentication rate limiting, and contextual user-friendly 403/404/400 error views.
- **Offline Grocery-Aisle PWA & Anti-FOUC Theme**: Service worker (`public/sw.js`) shell/catalog caching, offline product snapshots, and instant Light/Dark mode switching without flash of unstyled content.

---

## Stakeholder Roles

| Role | Primary Capabilities | Access Boundaries |
| :--- | :--- | :--- |
| **Guest** | Browse catalog, inspect quality scores & nutrition panels, view verified safety documents, verify licences | Read-only; cannot submit reviews, file reports, or save personal profiles |
| **Consumer** | All guest capabilities + personal dietary/allergen profile, watchlist, scan history, change alerts, side-by-side comparison, product reviews, safety incident reports | Cannot register/edit products, upload certificates, or moderate complaints |
| **Food Manufacturer** | Register & manage own products, upload compliance certificates, post official replies to product reviews | Cannot edit another brand's products or approve own safety documents |
| **Safety Inspector** | Audit & approve/reject submitted safety certificates with audit reasons, investigate consumer complaint queue | Cannot upload manufacturer certificates or manage user accounts |
| **Administrator** | Full system governance, user & role management console, food rule base (`/admin/rules`), scoring weights (`/admin/scoring`), product ban/reinstate/delete, oversight across documents and complaints | Full platform administration with enforced validation & CSRF controls |

---

## Demo Accounts

The database seed (`npm run seed`) provisions ready-to-use demo accounts for every stakeholder role. All demo accounts use the password **`password123`**:

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| **Consumer** | Sharah Consumer | `consumer@truelabel.demo` | `password123` |
| **Manufacturer** | PureHarvest & Aarong Dairy | `manufacturer@truelabel.demo` | `password123` |
| **Safety Inspector** | Dr. Marcus Vance (Inspector) | `inspector@truelabel.demo` | `password123` |
| **Administrator** | Lead System Admin | `admin@truelabel.demo` | `password123` |

> Additional seeded manufacturer accounts (`pran@truelabel.demo`, `nestle@truelabel.demo`, `oatly@truelabel.demo`, `heinz@truelabel.demo`) and a secondary consumer (`tariq.consumer@truelabel.demo`) are also included in [`src/config/seed.service.ts`](./src/config/seed.service.ts).

---

## Architecture

TrueLabel enforces strict **Model-View-Controller (MVC)** separation organized by **Domain Areas**. Every user interaction begins in a rendered **Mock Viewport** (browser UI, forms, and action controls) before dispatching an **HTTPS Request** to the NestJS Controller, and every server-rendered response updates that viewport to close the MVC loop:

```mermaid
flowchart TD
    subgraph Client ["Browser / Client"]
        User(["User / Stakeholder"])
        VP["Mock Viewport<br/>Rendered UI · Forms · Links · Interactive Controls"]
        Req["HTTPS Request<br/>(GET / POST / Form Submit)"]
        Res["Rendered HTML Response"]
    end

    subgraph Area_Module ["Area Module (e.g. food-catalog.module.ts)"]
        subgraph Controller_Layer ["Controller Layer — thin"]
            Ctrl["Area Controller<br/>Route mapping · DTO validation<br/>Guards / RBAC · Service call<br/>ViewModel or redirect"]
        end

        subgraph Service_Layer ["Model Layer — Domain Services (thick)"]
            Svc["Domain Service<br/>Business rules · Algorithms<br/>Transactions · Events<br/>TypeORM repository calls"]
        end

        subgraph Model_Layer ["Model Layer — Entities & DTOs"]
            Model["TypeORM Entities<br/>class-validator DTOs<br/>Schema constraints"]
        end

        subgraph View_Layer ["View Layer"]
            View["Handlebars (.hbs) templates<br/>Semantic HTML · Tailwind CSS<br/>Registered HBS helpers only"]
        end
    end

    DB[("PostgreSQL / Supabase<br/>(sql.js fallback in dev)")]

    User -->|"Interacts with UI"| VP
    VP -->|"Triggers action"| Req
    Req --> Ctrl
    Ctrl -->|"Validated DTO"| Svc
    Svc <--> Model
    Model <--> DB
    Svc -->|"Domain data"| Ctrl
    Ctrl -->|"ViewModel"| View
    View --> Res
    Res -->|"Renders updated view"| VP
```

### Project Structure

```text
TrueLabel/
├── src/
│   ├── main.ts                         # NestJS bootstrap, sessions, CSRF middleware & HBS helpers
│   ├── app.module.ts                   # Root module wiring all Area modules & global filters
│   ├── config/                         # TypeORM (PostgreSQL / sql.js fallback), Supabase & SeedService
│   ├── common/
│   │   ├── decorators/                 # @Roles(), @CurrentUser()
│   │   ├── filters/                    # AuthExceptionFilter (friendly 401/403/404/400 handling)
│   │   └── guards/                     # AuthenticatedGuard, RolesGuard, CsrfGuard, AuthThrottlerGuard
│   ├── areas/
│   │   ├── home/                       # Landing page, About, Contact, Terms, Privacy, Cache Policy
│   │   ├── identity/                   # Auth (login/register/logout) & role-specific Dashboards
│   │   ├── food-catalog/               # Catalog search, Camera OCR scanner, F03 analysis, F04 scoring, F05 comparison, CRUD
│   │   ├── personal-food/              # F16 profile, F17 recommendations, F18 compatibility, F20 watchlist, history & alerts
│   │   ├── diet/                       # N4 weekly diet plan generator, meal swaps & adherence tracking
│   │   ├── food-safety/                # Compliance documents, inspector review, licence verification
│   │   ├── community/                  # Credibility-scored reviews, incident reports & photo evidence
│   │   └── admin/                      # F03 food rule base (/admin/rules) & F04 scoring weights (/admin/scoring)
│   ├── shared/views/                   # Main layout, role-tailored navbar, footer, pagination, 403 & 404 pages
│   └── scripts/seed.ts                 # Standalone CLI database seeder
├── database/migrations/                # Versioned SQL migrations for PostgreSQL / Supabase
├── public/
│   ├── css/style.css                   # Custom editorial typography, FDA panel, scanner animations & dark mode
│   ├── js/                             # Barcode OCR scanner, food picker, serving scaler, compare tray, offline & push scripts
│   ├── images/                         # Light & dark brand logos, emblem marks, and wordmarks
│   ├── push/onesignal/                 # Isolated OneSignal push service worker
│   ├── sw.js                           # Grocery-aisle offline resilience service worker
│   └── favicon.png                     # Site favicon
└── test/                               # End-to-end integration test suites (6 E2E suites)
```

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend Framework** | NestJS 10, Express, TypeScript 5.7 |
| **Server-Side Views** | Handlebars (`hbs`) with custom domain helpers |
| **Styling & Design** | Pre-compiled Tailwind CSS + custom editorial, scanner & dark-mode CSS (`public/css/style.css`) |
| **Barcode OCR & PWA** | Client-side Tesseract.js OCR + native `BarcodeDetector` fallback, Service Worker (`public/sw.js`), OneSignal Web Push |
| **Database & ORM** | PostgreSQL (Supabase) via TypeORM 0.3, with zero-config `sql.js` (SQLite) offline fallback |
| **File Storage** | Supabase Private Storage Bucket (`report-evidence`) with local private fallback |
| **Authentication & Security** | `express-session`, `bcryptjs`, `class-validator`, CSRF Guard, RBAC RolesGuard |
| **Testing** | Jest, `@nestjs/testing`, Supertest |
| **Hosting** | Railway ([truelabel.up.railway.app](https://truelabel.up.railway.app/)) |

---

## Getting Started

### Prerequisites

- **Node.js** `>= 18.x` and **npm** `>= 9.x`
- *(Optional)* A **PostgreSQL** or **Supabase** database — if `DATABASE_URL` is omitted, TrueLabel automatically runs with a local `sql.js` SQLite database (`truelabel_dev.sqlite`) for instant offline development.

### 1. Clone & Install

```bash
git clone https://github.com/heisenberg-611/TrueLabel.git
cd TrueLabel
npm install
```

### 2. Configure Environment Variables

Copy the template and fill in your credentials:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `PORT` | No | Server port (default: `3000`) |
| `SESSION_SECRET` | Yes | Long random string used to sign session cookies |
| `DATABASE_URL` | Optional | PostgreSQL / Supabase connection URI (falls back to local `sql.js` if omitted) |
| `DB_SYNC` | No | Set `false` in production to rely on SQL migrations in `database/migrations/` |
| `SUPABASE_URL` | Optional | Supabase project URL |
| `SUPABASE_ANON_KEY` | Optional | Supabase anonymous public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Optional | Server-only key for private `report-evidence` photo uploads (never exposed to browser) |

### 3. Seed the Database

Populate authentic sample products, nutrition facts, manufacturer licences, safety documents, reviews, and demo accounts:

```bash
npm run seed
```

### 4. Run the Application

```bash
# Development mode (watch)
npm run start:dev

# Production build & start
npm run build
npm run start:prod
```

Visit **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run start:dev` | Start NestJS in watch mode for local development |
| `npm run build:css` | Compile and minify Tailwind CSS to `public/css/tailwind.min.css` |
| `npm run build` | Build minified Tailwind CSS, compile TypeScript, and copy view assets to `dist/` |
| `npm run start:prod` | Run the compiled production server (`node dist/main`) |
| `npm run seed` | Seed the database with demo users, products, licences, and safety records |
| `npm run seed:prod` | Run the compiled seeder against the production build |
| `npm test` | Run the full Jest unit test suite |
| `npm run test:cov` | Generate code coverage report |
| `npm run test:e2e` | Run end-to-end integration tests |
| `npm run format` | Format source and test files with Prettier |

---

## Testing

TrueLabel maintains collocated unit test suites and end-to-end integration specs covering controllers, pure domain engines, orchestrator services, DTO validation, credibility and scoring algorithms, security guards, exception filters, and dark-mode/brand asset integrity.

```bash
# Run all unit test suites
npm test

# Run all E2E integration suites
npm run test:e2e
```

- **51 unit test suites** (`432` unit tests in `src/**/*.spec.ts`)
- **6 E2E integration test suites** (`29` E2E tests across `test/catalog.e2e-spec.ts`, `test/safety.e2e-spec.ts`, `test/personal-food.e2e-spec.ts`, `test/f17-recommendations.e2e-spec.ts`, `test/f18-compatibility.e2e-spec.ts`, `test/n4-diet-plan.e2e-spec.ts`)

---

<details>
<summary><strong>Route Reference (Click to expand)</strong></summary>

| Area | Method & Route | Access | Purpose |
| :--- | :--- | :--- | :--- |
| **Home** | `GET /`, `/about`, `/contact`, `/terms`, `/privacy`, `/cache-policy` | Public | Landing page & standards documentation |
| **Auth** | `GET/POST /auth/login`, `GET/POST /auth/register`, `POST /auth/logout` | Public / Auth | Session authentication |
| **Dashboards** | `GET /dashboard` (`consumer`, `manufacturer`, `inspector`, `admin`) | Role-gated | Role-tailored workspaces & admin user CRUD |
| **Catalog** | `GET /catalog`, `GET /catalog/scan`, `GET /catalog/scan/lookup`, `GET /catalog/api/barcode/:barcode`, `GET /catalog/compare`, `GET /catalog/product/:id`, `GET /catalog/barcode/:barcode` | Public | Food discovery, Camera OCR barcode scanner, same-category comparison, scoring & nutrition panels |
| **Catalog Manage** | `GET/POST /catalog/manage/create`, `/:id/edit`, `/:id/archive`, `/:id/ban`, `/:id/unban`, `/:id/delete` | Manufacturer, Admin | Product lifecycle & regulatory ban governance |
| **Personal Food** | `GET/POST /personal/profile`, `GET /personal/compatibility`, `GET /personal/recommendations`, `GET /personal/recommendations/search`, `GET/POST /personal/watchlist*`, `GET/POST /personal/history*`, `GET/POST /personal/notifications*` | Consumer, Admin | Dietary preferences, dual-basis compatibility, better-fit recommendations, watchlist, scan history & change alerts |
| **Diet Plans** | `GET/POST /diet/plans`, `GET /diet/plans/:id`, `GET/POST /diet/plans/:id/swap`, `POST /diet/plans/:id/adherence` | Consumer, Admin | Personalized 7-day × 4-meal diet plans, swaps & adherence tracking |
| **Admin Governance** | `GET/POST /admin/rules*`, `GET/POST /admin/scoring*` | Admin | Manage F03 food rules, trigger recalculation & tune F04 scoring weights |
| **Food Safety** | `GET /safety/documents`, `GET /safety/licence/verify` | Public | Verified safety registry & licence lookup |
| **Safety Upload** | `GET/POST /safety/documents/upload` | Manufacturer, Admin | Submit compliance certificates |
| **Safety Review** | `POST /safety/documents/:id/review` | Inspector, Admin | Audit & approve/reject certificates |
| **Reviews** | `GET /community/products/:id/reviews`, `POST .../reviews`, `.../reply` | Public / Consumer / Brand | Credibility-weighted reviews & brand replies |
| **Reports** | `GET/POST /community/products/:id/report`, `GET /community/reports/mine` | Consumer | Submit & track safety incident reports |
| **Complaint Queue** | `GET /community/reports/queue`, `POST /community/reports/:id/status` | Inspector, Admin | Investigate & resolve safety complaints |

</details>

---

## Academic Context

Developed as part of **CSE470 — Software Engineering** at **BRAC University (Group 7)**, strictly adhering to MVC architectural discipline, role-based access boundaries, and automated verification.

- **Sprint 1 Video Walkthrough:** [https://youtu.be/E8ALHdqVbfQ](https://youtu.be/E8ALHdqVbfQ)
- **Live Deployment:** [https://truelabel.up.railway.app/](https://truelabel.up.railway.app/)

<div align="center">
  <br />
  <sub>Built with care by Team TrueLabel &middot; <a href="https://truelabel.up.railway.app/">truelabel.up.railway.app</a> &middot; <a href="https://youtu.be/E8ALHdqVbfQ">Sprint 1 Video</a></sub>
</div>
