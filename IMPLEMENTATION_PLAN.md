# TrueLabel — Implementation Plan & MVC Architecture Blueprint

## 1. Executive Summary & Proposal Analysis

### 1.1. Project Context & Objectives
**TrueLabel** is an explainable food quality, safety, and dietary platform built to solve critical consumer pain points:
- Packaged food labels are obscure, deceptive, or difficult to interpret.
- Harmful allergens and unsafe additives are frequently overlooked.
- Expiries, counterfeit goods, and recalled batches pose immediate health risks with zero proactive alerts for past consumers.
- Consumer reviews are unstructured and prone to fake ratings.

TrueLabel solves this through:
1. **Explainable 0–100 Food Quality Score** with transparent component weights.
2. **Personalized Allergen & Nutrition Profiling** with immediate warnings and compatibility checks.
3. **Traceable Food Safety Records**: Batch checking, verified manufacturer documents, inspector-issued recalls.
4. **Retroactive Harmful Intake Alerts**: Automatically alerting consumers who logged consuming recalled or flagged batches.
5. **Rule-Based Dietary Planning**: Weekly plans and recovery diet plans grounded in catalog foods and Mifflin-St Jeor calculations.

### 1.2. Stakeholder Roles & Access Boundaries
| Role | Access Scope | Strict Boundaries |
| :--- | :--- | :--- |
| **Guest** | Search & browse catalog, inspect scores/breakdowns, read community posts & blog | Cannot review, report, save foods, log intake, or personalize warnings |
| **Consumer** | All guest permissions + preference/allergy profile, comparison, reviews, reports, intake log, diet plans, watchlist | Cannot edit product records, scoring rules, or official documents |
| **Manufacturer** | Create/manage own food products, batches, upload licences & lab documents, reply to reviews | Cannot modify other manufacturers' foods or approve own documents |
| **Inspector / Expert** | Review documents, investigate complaint reports, issue recalls, answer Q&A with expert badge | Cannot adjust scoring weights or modify user accounts |
| **Admin** | User/role management, food rules, scoring weights, diet templates, moderation queue, blog publishing | All actions logged; cannot approve inspector documents without audit trail |

---

## 2. Strict MVC Protocol & Area Folder Structure

### 2.1. Alignment with Lecture Slide Architecture
The lecture slide demonstrates standard **ASP.NET MVC Areas**:
```
StandardFolderStructure
├── Areas/
│   ├── Electronics/
│   │   ├── Controllers/
│   │   │   ├── CamerasController.cs
│   │   │   └── MobilesController.cs
│   │   ├── Models/
│   │   │   ├── CameraAccessoryDto.cs
│   │   │   └── CameraDto.cs
│   │   ├── Views/
│   │   │   ├── Cameras/ (Accessories.cshtml, Index.cshtml)
│   │   │   └── Shared/ (_Layout.cshtml, _ViewStart.cshtml)
│   │   └── ElectronicsAreaRegistration.cs
│   └── Fashion/
```

We map this **1:1** into the **NestJS + Handlebars** server-rendered architecture defined in `TrueLabel_Project_Proposal.md`:

```
truelabel-food/
├── src/
│   ├── main.ts                        # Bootstrap & Handlebars setup
│   ├── app.module.ts                  # Root NestJS module importing Area modules
│   ├── config/                        # Database, session, environment configs
│   ├── common/                        # Common guards, filters, pipes, decorators
│   ├── areas/                         # Modular MVC Areas
│   │   ├── identity/                  # Accounts, login, sessions, roles
│   │   ├── food-catalog/              # Catalog, discovery, scoring, comparison
│   │   ├── personal-food/             # Preferences, allergies, watchlist
│   │   ├── food-safety/               # Batches, documents, recalls, alerts
│   │   ├── diet/                      # Intake log, recovery, diet plans
│   │   ├── community/                 # Reviews, reports, moderation, expert feed
│   │   ├── content/                   # Blog/vlog posts, educational content
│   │   └── admin/                     # Food rules, diet templates, analytics
│   └── shared/
│       └── views/                     # Master layout & global partials
├── public/                            # Static Tailwind CSS, images, client scripts
├── test/                              # End-to-end integration tests
└── ocr-service/                       # Isolated Python OCR microservice
```

### 2.2. Architectural Layer Responsibilities
```mermaid
flowchart TD
    subgraph Client ["Browser / Client"]
        Req["HTTP Request"]
        Res["Rendered HTML Response"]
    end

    subgraph Area_Module ["Area Module (e.g. food-catalog.module.ts)"]
        subgraph Controller_Layer ["Controller (Thin)"]
            C["Area Controller<br/>- Route mapping<br/>- DTO validation<br/>- Guard authorization<br/>- Calls Service<br/>- Passes ViewModel to View"]
        end

        subgraph Service_Layer ["Domain Service (Thick)"]
            S["Domain Service<br/>- Business rules & algorithms<br/>- Transactions<br/>- TypeORM Repository calls"]
        end

        subgraph Model_Layer ["Models & Entities"]
            M["Entities & DTOs<br/>- Database schema<br/>- Validation constraints"]
        end

        subgraph View_Layer ["View (Handlebars)"]
            V["Handlebars Templates (.hbs)<br/>- Semantic HTML<br/>- Tailwind CSS styling<br/>- Registered HBS helpers"]
        end
    end

    Req --> C
    C -->|Validated DTO| S
    S <--> M
    S -->|Domain Entities/Data| C
    C -->|ViewModel| V
    V --> Res
```

- **Controller**: Ultra-thin (~15–25 lines per endpoint). Validates inputs via class-validator DTOs, checks `@UseGuards()`, delegates work to domain services, passes data to `@Render('view')` or redirects.
- **Service & Model**: Owns business logic, calculations, and data persistence. Pure TypeScript, completely decoupled from HTTP objects (`Request`/`Response`) and template rendering.
- **View**: Server-rendered Handlebars templates (`.hbs`) receiving clean ViewModel data. Strictly zero database queries or business decisions in views.

---

## 3. Current Progress & Sprint Roadmap

### 3.1. Delivered Platform Baseline (As of 2026-11-25)

The following foundational and cross-group modules are **already implemented and verified** in the codebase (`26/26` test suites, `267/267` tests passing):

| Area | Feature ID | Delivered Capabilities | Status |
| :--- | :---: | :--- | :---: |
| `identity` | **Shared** | Multi-role auth (Guest, Consumer, Manufacturer, Inspector, Admin), bcrypt, session guards, role dashboards | **Done** |
| `food-catalog` | **F01** | Product CRUD, duplicate barcode rejection, search/filters, pagination, admin ban/reinstate/delete, 45 seeded products | **Done** |
| `food-safety` | **F06** | Licence registry verification (BSTI/BFSA/FDA), document uploads, inspector review workflow | **Done** |
| `community` | **F11, F13** | Credibility-weighted reviews (with partial F12 moderation), complaint reporting & private evidence (with interim F14 status transitions) | **Done** |
| `personal-food` | **F16** | `PreferenceProfile` (allergies, 7 dietary lifestyles, disliked ingredients, nutrition limits, body metrics), `ConflictEvaluatorService`, catalog conflict warnings, plus `MetabolicCalculatorService` (Mifflin-St Jeor BMR/TDEE foundation) | **Done** |

---

### 3.2. Group D (Personalisation & Diet) Dependency Audit

Per `TrueLabel_Project_Proposal.md`, Group D owns six features (`F16`, `F17`, `F18`, `F20`, `N3`, `N4`). Selecting features for **immediate execution without waiting on unbuilt Group A/B/C deliverables**:

| Feature ID | Feature Name | Dependencies | Decision |
| :---: | :--- | :--- | :--- |
| **F16** | Food preference & allergen profile | Shared Identity, F01 | **Completed** |
| **F18** | Nutrition & dietary compatibility checker | **F01 + F16 only** (both completed) | **Implement Now** |
| **F17** | Better-fit food recommendations | **F01 + F16/F18 only** (all completed/in-track) | **Implement Now** |
| **N4** | Overall diet plan generator | **F01 + F16 + `MetabolicCalculatorService`** *(adherence designed as standalone meal check-offs now, with an extensible hook for Group B's N1 `IntakeLog` later)* | **Implement Now** |
| **F20** | Watchlist, scan history & change alerts | Depends on **F04** (score changes), **F21** (label versions), **F08** (recalls), **F07** (batch scans) from Groups A & B | **Deferred** (until Group A/B triggers exist) |
| **N3** | Recovery diet plan | Strictly triggered by **N2** (harmful-intake alerts) and **N1** (intake log) from Group B | **Deferred** (Sprint 4 / post-N1/N2) |

---

### 3.3. Updated Phased Execution Roadmap

```mermaid
gantt
    title TrueLabel Phased Implementation Roadmap (Updated 2026-11-25)
    dateFormat  YYYY-MM-DD
    section Delivered Foundation
    Identity & RBAC (Shared)          :done, 2026-11-13, 3d
    Food Catalog & Discovery (F01)    :done, 2026-11-14, 4d
    Allergen & Profile + BMR Engine (F16) :done, 2026-11-15, 4d
    Safety Documents & Licences (F06) :done, 2026-11-16, 3d
    Reviews & Complaints (F11, F13)   :done, 2026-11-18, 3d
    Mobile & Pagination Hardening     :done, 2026-11-24, 1d
    section Group D Independent Track (Active)
    Compatibility Checker (F18)       :active, 2026-11-25, 2d
    Better-Fit Recommendations (F17)  :2026-11-26, 2d
    Overall Diet Plan Generator (N4)  :2026-11-27, 3d
    Group D Unit & E2E Verification   :2026-11-29, 1d
    section Cross-Group Dependent Track
    Scoring, Versions & Comparison (F03, F04, F05, F21) :2026-11-28, 4d
    Batch, Recalls & Intake (F07, F08, N1, N2)          :2026-11-28, 4d
    Moderation & Community Portal (F12, N5)             :2026-11-30, 3d
    Watchlist Alerts & Recovery Plan (F20, N3)          :2026-12-03, 3d
```

---

## 4. Technical Specifications for Group D Active Track (F18, F17, N4)

All implementations strictly obey `PROJECT_RULES.md`:
- **SRP Decomposition**: Pure domain engines (`CompatibilityCheckerService`, `RecommendationEngine`, `DietGeneratorEngine`) have **zero database dependencies**. Orchestrators (`PreferenceService`, `RecommendationService`, `DietPlanService`) manage TypeORM persistence and delegate computations.
- **Database Performance**: Explicit column projection (`select`), no unconstrained eager joins on list queries, `Promise.all` parallel telemetry, and DB-level pagination (`skip`/`take`).
- **UI & Mobile Ergonomics**: Server-rendered Handlebars views adhering to `.agents/skills/frontend-design/SKILL.md`, responsive down to 320px/360px, with standard informational/medical disclaimers.

---

### 4.1. Feature F18: Nutrition & Dietary Compatibility Checker (`personal-food` Area)

**Proposal Acceptance Criteria**:
- Compare nutrition **per 100g/ml** AND **per serving** against user targets (`energy`, `sugar`, `sodium`, `saturated fat`, `fibre`).
- Explicit units and serving basis shown on every comparison.
- Missing nutrient values marked explicitly as **`unknown`** (never treated as `0`).
- Unknown/unrecognized ingredients are **never treated as safe** (explicitly flagged).
- Cross-check declared `product.dietaryTags` against actual ingredients & nutrition (e.g., flagging an inconsistent `Vegetarian` or `Dairy-Free` tag when gelatin/meat or whey/casein is present).
- Every warning cites the recorded nutrient value or matched ingredient/rule; updates immediately when label or profile changes.

**Schema & DTO Additions**:
- Extend `PreferenceProfile` ([preference-profile.entity.ts](file:///Users/dhrubojyoti/Projects/CSE470/TrueLabel/src/areas/personal-food/models/preference-profile.entity.ts)) and `UpdatePreferenceProfileDto`:
  - `maxSaturatedFatPerServing: number | null`
  - `minFiberPerServing: number | null`
  - Expose inputs in [profile.hbs](file:///Users/dhrubojyoti/Projects/CSE470/TrueLabel/src/areas/personal-food/views/profile.hbs).

**Pure Domain Engine**:
- `CompatibilityCheckerService` (`src/areas/personal-food/services/compatibility-checker.service.ts` — zero DB dependencies):
  - `checkProductCompatibility(profile: PreferenceProfile | null, product: FoodProduct, basis: 'per_serving' | 'per_100g' = 'per_serving'): CompatibilityReport`
  - Evaluates nutrient targets (`Energy`, `Sugars`, `Salt`/`Sodium`, `Saturated Fat`, `Fiber`, `Protein`) across the chosen basis (`amountPerServing` vs `amountPer100g`), returning status `'pass' | 'exceeded' | 'below_min' | 'unknown'`, exact values, units, and target citation.
  - Audits `product.ingredients` for unverified/ambiguous ingredients (e.g., `'natural flavors'`, `'spices'`, `'unspecified'`, empty ingredient list, or `hazardLevel !== 'safe'` without explanation) and flags them as `unknown_not_safe`.
  - Runs `auditDietaryTagConsistency(product)` checking each declared `dietaryTag` (`vegan`, `vegetarian`, `halal`, `kosher`, `gluten-free`, `dairy-free`, `keto`) against ingredient & nutrition rules via `ConflictEvaluatorService` logic, surfacing `tagInconsistencies[]` with exact ingredient citations.

**Controllers & Views**:
- Integrate `compatibilityReport` (both `per_serving` and `per_100g` views) directly onto `/catalog/:id` (`FoodCatalogController.findOne`) and [detail.hbs](file:///Users/dhrubojyoti/Projects/CSE470/TrueLabel/src/areas/food-catalog/views/detail.hbs).
- Add dedicated checker endpoint in `PreferenceController`: `GET /personal/compatibility` (selecting any catalog product + toggling serving basis `per_serving` vs `per_100g`) rendering `src/areas/personal-food/views/compatibility.hbs`.

---

### 4.2. Feature F17: Better-Fit Food Recommendations (`personal-food` Area)

**Proposal Acceptance Criteria**:
- For a low-scoring food, conflicting food, or search, recommend **higher-scoring foods strictly in the same category** that match the consumer's profile.
- **Same category only** (cross-category recommendations strictly blocked).
- Conflicting foods (allergens, dietary mismatches, disliked ingredients) are **filtered out or explicitly flagged**; safe alternatives ranked first.
- Each recommendation **explains its ranking** transparently (score delta, conflict clearance, nutrient improvements).

**Architecture**:
- `RecommendationEngine` (`src/areas/personal-food/services/recommendation.engine.ts` — pure zero-DB engine):
  - `rankAlternatives(targetProduct: FoodProduct, candidates: FoodProduct[], profile: PreferenceProfile | null): RecommendedAlternative[]`
  - Filters strictly to `candidate.category === targetProduct.category` and `candidate.id !== targetProduct.id` and `candidate.status === 'active'`.
  - Evaluates every candidate with `ConflictEvaluatorService` & `CompatibilityCheckerService`.
  - Excludes critical allergen/dietary conflicts by default (only includes safe matches, or flags minor nutrition advisories if requested).
  - Ranks candidates with `qualityScore > targetProduct.qualityScore` (and highest compatible score overall) and generates concrete `rankingReasons: string[]` (e.g., `+16 pts quality score (91 vs 75)`, `Allergen-free for your profile`, `Lower sugar: 2.1g vs 14.0g per serving`).
- `RecommendationService` (`src/areas/personal-food/services/recommendation.service.ts` — DB orchestrator):
  - Queries `FoodProduct` candidates in the same `category` (`status = 'active'`) with selective fields + pagination (`page`, `limit`).
  - Integrates into `FoodCatalogController` on `/catalog/:id` (showing top 3–4 same-category better-fit alternatives) and `PreferenceController` (`GET /personal/recommendations` with category/product selector and DB-paginated results).
- **View**: `src/areas/personal-food/views/recommendations.hbs` + partial/section inside `src/areas/food-catalog/views/detail.hbs`.

---

### 4.3. Feature N4: Overall Diet Plan Generator (`diet` Area)

**Proposal Acceptance Criteria**:
- Builds a **7-day weekly plan** from goal (`weight_loss`, `maintenance`, `muscle_gain`), body data, allergies, and dietary rules using the **Mifflin-St Jeor equation** and activity multiplier (`1.2`–`1.9`).
- Formula (`BMR = 10×weight + 6.25×height - 5×age + s`, `s = +5 / -161 / -78`) and macro split documented and displayed to the user.
- **Safety Gate**: Underage users (`age < 18`) and extreme calorie goals (below safe floor `1500 kcal` male / `1200 kcal` female, or extreme adjustment) show a **"Consult a healthcare professional"** notice and **block plan generation**.
- Picks **real catalog foods** (`FoodProduct`) and **never includes foods that conflict** with the user's profile.
- Allows **meal swaps** keeping daily calorie targets within stated tolerance (`±15%` of daily slot/day budget) and zero profile conflicts.
- Tracks **adherence percentage**: implemented standalone via meal-completion logging on `DietPlanItem` (`isCompleted`, `completedAt`) with an extensible adherence interface ready to ingest Group B's `IntakeLog` (N1) once built.

**New MVC Area (`src/areas/diet/`)**:
1. **Entities (`src/areas/diet/models/`)**:
   - `DietTemplate` (`diet_templates`): `id`, `templateType` (`'overall_weekly' | 'recovery'`), `name`, `goalType` (`'weight_loss' | 'maintenance' | 'muscle_gain'`), `description`, `calorieAdjustment` (`-500`, `0`, `+300`), `proteinPct`, `carbsPct`, `fatPct`, `sourceCitation`, `isActive`, `createdAt`. (Seeded in `SeedService` with clinically sourced templates).
   - `DietPlan` (`diet_plans`): `id`, `userId`, `templateId`, `planType` (`'overall_weekly'`), `goal`, `bmr`, `tdee`, `targetCalories`, `targetProteinGrams`, `targetCarbsGrams`, `targetFatGrams`, `formulaDescription`, `startDate`, `endDate`, `status` (`'active' | 'archived'`), `adherencePercentage`, `createdAt`, `updatedAt`.
   - `DietPlanItem` (`diet_plan_items`): `id`, `dietPlanId`, `dayOfWeek` (`1..7`), `mealSlot` (`'breakfast' | 'lunch' | 'dinner' | 'snack'`), `productId` (`FoodProduct` FK), `portionGrams`, `calories`, `proteinGrams`, `carbsGrams`, `fatGrams`, `isSwapped`, `originalProductId`, `isCompleted`, `completedAt`.
2. **Services (`src/areas/diet/services/`)**:
   - `DietGeneratorEngine` (`diet-generator.engine.ts` — pure zero-DB engine):
     - Validates eligibility (age >= 18, complete body metrics, goal target >= clinical safe floor).
     - Filters catalog foods against `ConflictEvaluatorService` (zero allergens, zero dietary/dislike conflicts).
     - Assigns real catalog foods across 7 days × 4 slots (`breakfast` 25%, `lunch` 35%, `dinner` 30%, `snack` 10%) with scaled `portionGrams` and computed slot macros.
     - `validateSwap(currentItem, candidateProduct, dailyTargetCalories, profile)`: ensures zero profile conflict and daily calorie delta remains within `±15%` tolerance.
   - `DietPlanService` (`diet-plan.service.ts` — DB orchestrator):
     - `getUserPlans(userId, query)` (paginated list with `skip`/`take`, selective fields).
     - `generateWeeklyPlan(userId, dto)` (transactional creation of `DietPlan` + 28 `DietPlanItem` rows).
     - `getPlanDetail(planId, userId)` (strict owner-only `ForbiddenException` guard).
     - `getSwapCandidates(planId, itemId, userId, query)` (paginated conflict-free catalog alternatives within calorie tolerance).
     - `swapMealItem(planId, itemId, newProductId, userId)`.
     - `toggleItemCompletion(planId, itemId, userId)` (updates `isCompleted` and recalculates `adherencePercentage`).
3. **Controller & Views**:
   - `DietPlanController` (`/diet/plans`) with `AuthenticatedGuard` + `@Roles('consumer')`.
   - Views (`src/areas/diet/views/`): `index.hbs` (plan generator + paginated plan list) and `detail.hbs` (mobile-responsive 7-day day-switcher tabs, documented Mifflin-St Jeor formula & macro targets, meal cards with portion/swap modal/adherence checkboxes, and visible medical disclaimer).
   - Navigation links added in `navbar.hbs` and `consumer.hbs` for Consumer role.

---

## 5. Mandatory Unit & E2E Testing Strategy

In compliance with `PROJECT_RULES.md` §4, every service, pure engine, and controller includes collocated `*.spec.ts` unit tests using AAA pattern and mocked repositories:

| Component | Test File | Key Test Cases |
| :--- | :--- | :--- |
| `CompatibilityCheckerService` | `src/areas/personal-food/services/compatibility-checker.service.spec.ts` | Per-serving vs per-100g evaluation, missing nutrients marked `unknown` (not `0`), unknown ingredients flagged unsafe, inconsistent `dietaryTags` detected (e.g. Vegetarian with gelatin, Dairy-Free with whey), exact value/rule citations. |
| `RecommendationEngine` & `RecommendationService` | `src/areas/personal-food/services/recommendation.engine.spec.ts` & `recommendation.service.spec.ts` | Strict same-category filtering, exclusion of allergen/dietary conflicts, higher-score ranking, transparent ranking explanation generation, paginated DB queries. |
| `DietGeneratorEngine` | `src/areas/diet/services/diet-generator.engine.spec.ts` | Underage `<18` blocked with professional-consult message, extreme deficit below safe floor blocked, zero conflicting foods scheduled, 7×4 slot generation, swap tolerance (`±15%`) pass/reject, adherence percentage calculation. |
| `DietPlanService` & `DietPlanController` | `src/areas/diet/services/diet-plan.service.spec.ts` & `diet-plan.controller.spec.ts` | Plan generation persistence, owner-only privacy enforcement (`ForbiddenException`), swap persistence & `originalProductId` audit, meal completion toggle & adherence recalculation, RBAC consumer guard. |
| **E2E Integration** | `test/group-d.e2e-spec.ts` | End-to-end checks for `/personal/compatibility`, `/personal/recommendations`, `/diet/plans` (RBAC, privacy isolation, swap, adherence). |

---

## 6. Execution Plan & Implementation Sequence

1. **Step 1: Extend Profile & Deliver F18 (Compatibility Checker)**
   - Add `maxSaturatedFatPerServing` & `minFiberPerServing` to `PreferenceProfile`, DTO, and `profile.hbs`.
   - Build pure `CompatibilityCheckerService` + unit tests.
   - Integrate compatibility report into `/catalog/:id` and build `/personal/compatibility` + `compatibility.hbs`.
2. **Step 2: Deliver F17 (Better-Fit Food Recommendations)**
   - Build pure `RecommendationEngine` and `RecommendationService` + unit tests.
   - Embed same-category recommendations into `/catalog/:id` (`detail.hbs`) and build `/personal/recommendations` + `recommendations.hbs`.
3. **Step 3: Build `diet` Area & Deliver N4 (Overall Diet Plan Generator)**
   - Create `src/areas/diet/` module (`DietTemplate`, `DietPlan`, `DietPlanItem` entities), register in `AppModule`, and seed clinically sourced `DietTemplate` presets in `SeedService`.
   - Implement `DietGeneratorEngine`, `DietPlanService`, `DietPlanController`, and mobile-first views (`index.hbs`, `detail.hbs`) following `.agents/skills/frontend-design/SKILL.md`.
   - Wire Consumer navbar & dashboard links.
4. **Step 4: Full Verification & Documentation**
   - Run `npm test`, `npm run test:e2e`, and `npm run build` (`nest build`) verifying 100% pass with zero TypeScript errors.
   - Record all milestones with exact timestamps in `DEVELOPMENT_LOG.md`.

