# Kalki BOS — CRM Post-Dining Feedback Module Specification

- **Document ID:** `KALKI-SPEC-CRM-FEEDBACK-001`
- **Version:** `1.0`
- **Module:** CRM (`/crm/feedback`)
- **Target File Location:** `docs/specifications/CRM_FEEDBACK_MODULE_SPEC.md`
- **Stack Alignment:** Next.js 16 (App Router), React 19, PostgreSQL 17, Drizzle ORM, Capacitor Android, Vanilla CSS, `lucide-react`
- **Core Integrations:** TMBill POS (`salesInvoices` / `salesInvoiceLines`), KUAB (Kalki Universal Automation Bus), Meta WhatsApp Cloud API, CRM 360 & Compliance

---

## 1. Executive Summary & Core Objectives

### 1.1 Why It Exists
In hospitality and multi-cuisine restaurant operations, online reviews only capture extreme experiences, leaving the silent majority of diners unheard. The Post-Dining Feedback Desk empowers a dedicated customer care executive to proactively call yesterday's diners directly from the Kalki BOS Capacitor Android app, capture structured ratings, and close the loop on service failures before customers churn.

### 1.2 Core Business Objectives
- **Mobile-First Outbound Calling:** 1-tap native Android dialing with zero manual number typing, paired with a fast, thumb-friendly rating sheet.
- **Time-Gated Retry & Shift Handoff:** Structured multi-routine calling (Round 1 Fresh vs. Round 2 Retries) that prevents premature redialing and supports seamless handoffs between different staff shifts.
- **Zero-Hardcode Configuration:** All cooldown windows, retry modes, routine timings, escalation thresholds, and quick-tags are configurable via UI settings (with per-location overrides).
- **Closed-Loop Recovery & Advocacy:** Automatically escalates unhappy diners ($\le 2$ stars) via KUAB and converts happy diners ($\ge 4$ stars) into Google Reviews via Meta WhatsApp templates.
- **Strict Role Isolation:** Dedicated callers only see the calling queue (`/crm/feedback`) and cannot access financial ledgers, customer CSV exports, or other CRM sub-modules.

---

## 2. Route Architecture & RBAC Security

### 2.1 Sub-Module Routes
| Route | Purpose | Primary Users |
| :--- | :--- | :--- |
| `/crm/feedback` | Mobile-First Calling Desk (Queues, Dialer Trigger, Rating Sheet) | Customer Care Executive |
| `/crm/feedback/reports` | Executive CSAT Analytics, Complaint Drivers & Caller Productivity | Owner, Branch Manager |
| `/crm/feedback/settings` | Zero-Hardcode Rules (Cooldowns, Retry Slots, Tags, Escalations) | Owner, System Admin |

### 2.2 Strict RBAC Privileges (Deny-by-Default)
All routes and Server Actions enforce multi-tenant isolation (`organizationId`, `locationId`) and check the following permissions registered in `src/lib/permissions-registry.ts`:
- `crm.feedback.execute` — Grants access strictly to `/crm/feedback` for viewing branch call queues, dialing, logging dispositions, and submitting ratings. Users with *only* this permission must not see other CRM tabs in `CrmNav.tsx`.
- `crm.feedback.manage` — Grants access to `/crm/feedback/reports` and `/crm/feedback/settings` for analytics, exports, and rule configuration.

---

## 3. Smart Call Queue & Pre-Call Guardrails

To prevent staff overload and customer harassment, the daily queue is generated automatically via a morning cron job (or on-demand sync button) using the following pipeline:

1. **Bill Ingestion & Phone Normalization:** Pulls yesterday's finalized `salesInvoices` for the target `locationId` where `customerPhone` is a valid 10-digit mobile number (normalized to canonical format).
2. **Same-Day Phone Deduplication:** Deduplicates by `(locationId, customerPhone, billDate)` so a guest with multiple bills yesterday is queued only once (prioritizing the highest `grandTotal` bill).
3. **DND & Compliance Filter:** Excludes any customer marked as Opted-Out or DND in `/crm/compliance`.
4. **Anti-Fatigue Cooldown:** Excludes any customer who has already been called for feedback within the configured `cooldownDays` window (default: 14 or 30 days), ensuring daily regulars are not repeatedly disturbed.
5. **Smart Prioritization:** Sorts the Round 1 (Fresh) queue by:
   - VIP / High-Value Bills first (`grandTotal` descending), OR
   - New Customers (first-time diners) first.
6. **Bill Context Preview:** Each queue card displays:
   - Bill Date & Bill Number
   - Customer Name & Mobile Number
   - Order Category (`Dine-In`, `Parcel`, `Takeaway`) & Bill Amount (₹)
   - Expandable Items Ordered (pulled from `salesInvoiceLines`) so the executive can personalize the conversation (e.g., *"How was the Chicken Biryani you ordered yesterday?"*).

---

## 4. Mobile Calling Workflow & Time-Gated Retry Engine

Designed specifically for the Capacitor Android App using Vanilla CSS, single-column vertical cards, and `44px+` touch targets.

### 4.1 Queue Tabs (Zero-Confusion Layout)
- **Tab 1: Round 1 (Fresh)** — Untouched bills (`attemptCount = 0`). Executives complete their first sweep cleanly without failed calls bouncing back into view.
- **Tab 2: Round 2 (Retries & Callbacks)** — Split into two sections:
  - **Ready Now (Top):** Bills whose cool-off timer has expired and customer-requested callbacks that are due. Displays context pill: `Attempt 2 of 2 • Prev: Switched Off (10:30 AM)`.
  - **Waiting / Cool-off (Collapsed at Bottom):** Bills locked until their scheduled retry time (e.g., `"Unlocks at 3:30 PM"`), with the Call button disabled.
- **Tab 3: Closed** — Completed ratings and auto-closed `UNREACHABLE` / `DND` bills for the day.

### 4.2 1-Tap Native Dialer Handshake
1. Tapping **Call** places a 5-minute soft claim lock (`lockedByUserId`, `lockedUntil`) on the bill so another executive on the same branch cannot dial the same customer simultaneously.
2. Records `callInitiatedAt` and launches the native Android phone dialer prefilled with the customer's number (`tel:+91...` or `@capawesome/capacitor-phone-dialer`).
3. Simultaneously opens the **Call Disposition & Feedback Sheet** underneath, so when the call ends and the executive returns to Kalki BOS, the screen is ready for immediate logging.
4. Includes a **Cancel / Release Lock** action for accidental taps, clearing `lockedByUserId` / `lockedUntil` without incrementing `attemptCount`.

### 4.3 Call Dispositions & Time-Gated Retry Lifecycle
Executives never have to force a rating on an unanswered call. They select one of four dispositions:

| Disposition | System Action & State Transition |
| :--- | :--- |
| **Connected – Feedback Received** | Expands the 3-pillar rating form. Submitting sets `status` to `COMPLETED`, locks the record, and writes to the Customer 360 Timeline. |
| **Not Answered / Busy / Switched Off / Not Reachable** | Increments `attemptCount` and logs an entry in `feedback_call_attempts`.<br>• If `attemptCount < maxAttempts`: Computes `nextAttemptAt` (via Fixed Slot or Rolling Delay in the branch's local timezone) and moves card to `RETRY` (Locked).<br>• If `attemptCount >= maxAttempts`: Auto-closes as `UNREACHABLE` and presents a 1-click **Send WhatsApp Feedback** fallback button. |
| **Call Back Later** | Prompts for a quick callback time (e.g., Today 5:00 PM), sets `nextAttemptAt`, and moves card to `CALLBACK`. |
| **Wrong Number / Do Not Disturb (DND)** | Closes bill as `DND` and automatically updates the customer's preference in `/crm/compliance`. |

### 4.4 Shift Handoff Support ("She or He")
- **Branch-Level Pool:** Queued bills belong to the `locationId`, not a hardcoded user. If Executive A handles Round 1 in the morning and Executive B handles Round 2 in the afternoon, Executive B seamlessly picks up all *Ready Now* retries.
- **Individual Attribution:** Every attempt is logged in `feedback_call_attempts` with `calledByUserId`, ensuring both executives receive accurate productivity credit.

---

## 5. Structured Rating Form & Closed-Loop Automation

### 5.1 Fast, Actionable Rating Sheet
- **3 Core Rating Pillars (1–5 Stars):**
  - **Food** (Mandatory)
  - **Service** (Mandatory)
  - **Ambience** (Mandatory for `DINE_IN`; automatically set to `N/A` / `null` and disabled if `orderCategory` is `PARCEL` or `TAKEAWAY`)
- **Conditional Quick-Tags (Zero-Typing Root Cause):**
  - If any pillar is rated 1–3 stars, display configurable negative tags (e.g., `Too Spicy`, `Served Cold`, `Long Wait`, `Portion Size`, `Cleanliness`, `Billing Delay`).
  - If all pillars are rated 4–5 stars, display positive tags (e.g., `Great Taste`, `Polite Staff`, `Fast Service`, `Value for Money`).
- **Special Feedback Remarks:** Optional free-text field for specific dish complaints or guest appreciation.

### 5.2 Automated Cross-Module Handshakes
All automated escalations and ticket creations are idempotent (keyed by `feedbackCallId`).

| Trigger Condition | Automated Kalki BOS Action |
| :--- | :--- |
| **Detractor Alert** (Any pillar $\le$ `escalationThreshold`, default 2 stars) | 1. Auto-creates a High-Priority ticket in `/crm/service` linked to the bill and customer.<br>2. Publishes a `FEEDBACK_NEGATIVE_ALERT` event to KUAB, escalating immediately to the Branch Manager for a recovery call. |
| **Promoter Advocacy** (All applicable pillars $\ge 4$ stars) | Displays a 1-click **Send Google Review Link** button right after submit, dispatching a pre-approved Meta WhatsApp template to the guest. |
| **Unreachable Fallback** (`status = UNREACHABLE`) | Displays a 1-click **Send WhatsApp Feedback** button to capture feedback asynchronously without further staff calling time. |
| **Round 2 Ready Nudge** | Optional KUAB push notification when a Fixed Routine Slot begins (e.g., *"12 retry calls are ready for Round 2"*). |

---

## 6. Master Configuration (`/crm/feedback/settings`)

Zero-hardcode settings managed per organization, with optional per-location overrides (`locationId` nullable):
- **Cooldown Period (`cooldownDays`):** Days before a called customer can re-enter the feedback queue (default: `14`).
- **Max Call Attempts (`maxAttempts`):** Maximum tries before auto-closing as `UNREACHABLE` (default: `2`).
- **Retry Mode (`retryMode`):**
  - `FIXED_SLOTS`: Configure exact routine start times in branch local timezone (e.g., Round 2 unlocks at `15:30`). All failed Round 1 calls unlock together for the afternoon routine.
  - `ROLLING_DELAY`: Configure delay in minutes (e.g., `180` mins). Each failed call unlocks individually $X$ minutes after the previous attempt.
- **End-of-Day Expiry (`autoExpireAtMidnight`):** Boolean toggle to auto-close uncalled/pending bills from yesterday at midnight (branch local timezone) so queues stay fresh.
- **Escalation Threshold (`escalationThreshold`):** Star rating at or below which KUAB triggers a manager alert (default: `2`).
- **Quick-Tag Master Lists:** Add/edit/remove `positiveTags` and `negativeTags` (JSONB arrays).
- **WhatsApp Template Mapping:** Map approved Meta template names for Google Review Link and Unreachable Feedback Fallback.

---

## 7. Executive Reporting & Analytics (`/crm/feedback/reports`)

Protected by `crm.feedback.manage`, featuring the standard Date Range and Location filter bar:
- **Top KPI Cards (4-Column Responsive CSS Grid):**
  1. **Overall CSAT Score:** Weighted average out of `5.0` with period-over-period trend indicator.
  2. **Pillar Averages:** Side-by-side breakdown of Food, Service, and Ambience.
  3. **Contact Rate:** Percentage of queued bills successfully connected and rated.
  4. **Recovery Alerts:** Count of $\le 2$-star bills (showing Open vs. Resolved recovery tickets).
- **Top Complaint Drivers (Tag Frequency):** Ranked breakdown of the most-tapped negative quick-tags (e.g., *"Long Wait — 18 mentions"*).
- **Branch & Order Category Comparison:** Side-by-side ratings for `Dine-In` vs. `Parcel`/`Takeaway` across locations.
- **Caller Productivity Ledger:** Aggregated from `feedback_call_attempts`, showing calls attempted, connected, ratings completed, and unreachable counts per executive.
- **Export:** One-click CSV export for management review meetings.

---

## 8. Database Schema Blueprint (Drizzle ORM)

All tables enforce strict multi-tenant isolation (`organizationId`, `locationId`) and append-only auditability.

### 8.1 `feedback_config`
Stores zero-hardcode organization-level settings with optional per-location overrides.
- `id` (`uuid`, PK)
- `organizationId` (`uuid`, FK -> `organizations.id`, not null)
- `locationId` (`uuid`, FK -> `locations.id`, nullable — `null` = org default)
- `cooldownDays` (`integer`, default `14`)
- `maxAttempts` (`integer`, default `2`)
- `retryMode` (`varchar`: `'FIXED_SLOTS' | 'ROLLING_DELAY'`, default `'FIXED_SLOTS'`)
- `retryDelayMinutes` (`integer`, default `180`)
- `fixedRoutineSlots` (`jsonb`, e.g., `["10:30", "15:30"]`)
- `autoExpireAtMidnight` (`boolean`, default `true`)
- `escalationThreshold` (`integer`, default `2`)
- `positiveTags` (`jsonb`, string array)
- `negativeTags` (`jsonb`, string array)
- `googleReviewTemplateName` (`varchar`, nullable)
- `fallbackFeedbackTemplateName` (`varchar`, nullable)
- `updatedAt` (`timestamp`)

### 8.2 `feedback_calls`
Master queue and rating record—one row per eligible bill.
- `id` (`uuid`, PK)
- `organizationId` (`uuid`, FK -> `organizations.id`, not null)
- `locationId` (`uuid`, FK -> `locations.id`, not null)
- `salesInvoiceId` (`uuid`, FK -> `salesInvoices.id`, unique, not null)
- `customerId` (`uuid`, FK -> `customers.id`, nullable)
- `customerName` (`varchar`, not null)
- `customerPhone` (`varchar`, not null)
- `billDate` (`date`, not null)
- `billNumber` (`varchar`, not null)
- `orderCategory` (`varchar`, not null) — e.g., `'DINE_IN' | 'PARCEL' | 'TAKEAWAY'`
- `billAmount` (`numeric`, not null)
- `status` (`varchar`, default `'PENDING'`) — `'PENDING' | 'RETRY' | 'CALLBACK' | 'COMPLETED' | 'UNREACHABLE' | 'DND' | 'EXPIRED'`
- `attemptCount` (`integer`, default `0`)
- `lastDisposition` (`varchar`, nullable)
- `nextAttemptAt` (`timestamp`, nullable)
- `lockedByUserId` (`uuid`, FK -> `authUsers.id`, nullable)
- `lockedUntil` (`timestamp`, nullable)
- `foodRating` (`integer`, nullable, 1–5)
- `serviceRating` (`integer`, nullable, 1–5)
- `ambienceRating` (`integer`, nullable, 1–5, `null` if N/A)
- `tags` (`jsonb`, default `[]`)
- `remarks` (`text`, nullable)
- `completedByUserId` (`uuid`, FK -> `authUsers.id`, nullable)
- `completedAt` (`timestamp`, nullable)
- `createdAt` (`timestamp`, default `now`)

### 8.3 `feedback_call_attempts`
Append-only audit log of every dial attempt (supports shift handoffs and caller productivity reports).
- `id` (`uuid`, PK)
- `organizationId` (`uuid`, FK -> `organizations.id`, not null)
- `feedbackCallId` (`uuid`, FK -> `feedback_calls.id`, `onDelete: cascade`, not null)
- `attemptNumber` (`integer`, not null)
- `calledByUserId` (`uuid`, FK -> `authUsers.id`, not null)
- `disposition` (`varchar`, not null) — `'CONNECTED' | 'NO_ANSWER' | 'BUSY' | 'SWITCHED_OFF' | 'NOT_REACHABLE' | 'CALLBACK_REQUESTED' | 'WRONG_NUMBER' | 'DND'`
- `notes` (`text`, nullable)
- `attemptedAt` (`timestamp`, default `now`)

---

## 9. Phased Implementation Roadmap

1. **Phase 1 — Database Foundation & RBAC:** Add `feedback_config`, `feedback_calls`, and `feedback_call_attempts` to `src/db/schema.ts`, register RBAC permissions (`crm.feedback.execute`, `crm.feedback.manage`), and run Drizzle migrations.
2. **Phase 2 — Queue Engine & Server Actions:** Build the daily bill-sync generator (with phone normalization, deduplication, cooldown & DND filtering), claim-lock/release logic, disposition/retry calculator (`FIXED_SLOTS` & `ROLLING_DELAY`), rating submission action, and idempotent KUAB/WhatsApp handshakes.
3. **Phase 3 — Mobile Calling Desk UI (`/crm/feedback`):** Build the Vanilla CSS, mobile-first 3-tab card queue, native dialer trigger, and collapsible rating sheet.
4. **Phase 4 — Settings & Executive Reports (`/crm/feedback/settings` & `/crm/feedback/reports`):** Build the configuration panel, 4-KPI analytics dashboard, complaint driver breakdown, and caller productivity ledger.
