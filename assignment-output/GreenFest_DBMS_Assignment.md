# Database Management Systems (DBMS) Assignment
## Relational Database Design, Architecture Documentation, and Firebase-to-PostgreSQL Reconstruction of **GreenFest BAUST 2027** (BAUST Campus Cleaning & Waste Management Platform)

---

### Assignment Metadata

| Field | Value |
|---|---|
| **Project Title** | GreenFest BAUST 2027 — BAUST Campus Cleaning, Waste Segregation & Maintenance Management System |
| **Institution Context** | Bangladesh Army University of Science and Technology (BAUST), Saidpur |
| **Connected Firebase Project ID** | `utilitarian-dominion-3bpf3` |
| **Connected Firestore Database ID** | `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4` |
| **Deployed Application URLs** | Preview/Dev: `https://ais-dev-fgnwe7xfkpmd3tsmhbmruz-32488601866.asia-southeast1.run.app` <br> Shared/Published: `https://ais-pre-fgnwe7xfkpmd3tsmhbmruz-32488601866.asia-southeast1.run.app` |
| **Source Artifacts Verified** | `firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`, `firebase-applet-config.json`, `src/` |
| **Companion Deliverables** | `GreenFest_PostgreSQL_Complete.sql` (64 tables, 6 views), `GreenFest_ER_Diagram.mmd`, `GreenFest_Firebase_PostgreSQL_Mapping.md` |

---

## 1. Assignment Title

**Design and Reconstruction of a Role-Isolated Campus Cleaning, Waste Segregation, Issue Tracking, and Maintenance Relational Database System (PostgreSQL 15+) from a Production Cloud Firestore Architecture: A Case Study of GreenFest BAUST 2027.**

---

## 2. Project Description

### A. Problem Statement and Real-World Context

Large university campuses generate heterogeneous daily sanitation demands across multi-story academic buildings, administrative offices, cafeterias, libraries, ceremonial plazas, and outdoor athletic grounds. At Bangladesh Army University of Science and Technology (BAUST), Saidpur, manual coordination using paper rosters, verbal bin overflow reports, and unverified waste logs creates four recurring operational breakdowns:

1. **Fragmented Spatial Accountability:** Cleaning duties in multi-floor structures (specifically the 6-floor Academic Building, `GF` through `F5`) differ fundamentally from outdoor lawn/playground maintenance, yet paper checklists fail to link individual dustbins, compartments, floors, and zones to assigned staff.
2. **Lack of Roll-Call and Task Verification Traceability:** Without time-bounded attendance windows and immutable audit trails, late check-ins, excused absences, missed afternoon rounds, and rejected cleanings cannot be audited fairly.
3. **Unrouted Cleanliness and Bin Damage Reports:** Students and visitors spotting an overflowing or damaged dustbin need a frictionless way to report exact zone/floor/bin coordinates and see resolution status, while preventing unauthorized users from inspecting private assignment rosters.
4. **Weak Waste Custody & Safety Controls:** Separating waste into BAUST's three operational streams (`organic_compostable`, `recyclable`, and `non_recyclable`) requires two-stage custody tracking (Stage 1 zone collection with peer verification, followed by Stage 2 central collection point transfer), alongside safety gates for hazardous maintenance tasks such as `tree_trimming`.

**GreenFest BAUST 2027** addresses these operational challenges as a real-time, role-isolated web platform backed by Firebase Authentication and Cloud Firestore, engineered to operate within Firebase Spark (free-tier) constraints without external backend microservices.

### B. System Objectives

- Model BAUST's physical campus hierarchy (`Zone -> Building -> Floor -> Area -> Dustbin -> Compartment`) in a deterministic, bilingual (English and Bengali) operational schema.
- Enforce strict separation of privileges across four distinct roles (`Participant`, `Cleaner`/`Volunteer`, `Admin`, and `Super Admin`) so roles are never implicitly bundled together.
- Provide idempotent daily cleaning round generation (Morning `07:00`, Midday `12:00`, Afternoon `16:00`), interactive bin checklists, and supervisor verification.
- Manage Admin-controlled cleaner attendance windows (`scheduled -> open -> closed`) with deterministic single-submission enforcement and mandatory-reason correction histories.
- Route student and optional anonymous campus issue reports automatically to zone/floor-assigned cleaners while preserving privacy.
- Track Stage 1 waste collection (with non-self peer verification by Cleaners holding `collection_verification_duty`) and Stage 2 disposal transfers, alongside safety-gated grounds/bin maintenance tasks.
- Reconstruct the complete NoSQL Firestore data model into a normalized 3NF PostgreSQL database (`greenfest_baust`) capable of enforcing referential integrity, ACID multi-table transactions, and complex analytical reporting natively at the database layer.

### C. Target Users and Role Architecture

The application implements strict non-overlapping role resolution (`src/utils/workflow.ts`, `src/context/AuthContext.tsx`, `firestore.rules`):

1. **Public Visitor (Unauthenticated):** Reads public campus zones, bin locations, 3-stream segregation guides, daily round timings, and published announcements. May submit anonymous issue reports (`is_anonymous = true`, `reporter_uid = null`) **only when** `systemSettings/campus.allow_anonymous_issue_reports` is enabled.
2. **Participant (`participant`):** Students, faculty, or staff who complete explicit Participant registration (`AuthPage` or `CompleteRegistrationView`). Can submit authenticated cleanliness/bin issue reports, track action timelines on their own reports, view interactive Leaflet campus maps, and optionally submit a separate Cleaner application.
3. **Cleaner / Operational Staff (`cleaner`, mapping legacy `volunteer`/`waste_manager` aliases):** Receives role **exclusively** after submitting a `volunteers/{uid}` onboarding application and receiving explicit `Admin` approval (`approveAndAssignVolunteer`). Executes daily round tasks and checklists, submits attendance within open windows, resolves assigned zone/floor issues, executes non-hazardous maintenance tasks, logs Stage 1 waste collection, and—if granted `collection_verification_duty`—verifies peer cleaners' Stage 1 logs (with self-verification blocked).
4. **Admin (`admin`):** Operational supervisors promoted solely by a `Super Admin`. Manages campus locations, 40 dustbins, cleaner onboarding approvals, 7-slot assignments, schedules, task generation/verification, attendance windows/corrections, issue triage, maintenance authorization, Stage 2 collection transfers, and CSV analytics.
5. **Super Admin (`super_admin`):** Platform owner (bootstrapped via verified email `www.gamingstsr1000@gmail.com` in `src/constants/points.ts`, enforced in `firestore.rules`). Holds exclusive authority to grant/revoke `admin` and `super_admin` privileges, toggle `system/config.platform_status` (`operational` / `maintenance`), and purge demo-seeded records.

### D. Functional Scope: Active Modules vs. Legacy Preserved Modules

A rigorous source-code audit reveals an essential architectural distinction in the current deployed version:

- **Actively Wired BAUST Campus Operations UI (`src/App.tsx`, `UnifiedAdminPortal.tsx`, `CleanerPortal.tsx`, `ParticipantPortal.tsx`, `PublicIssueReportPage.tsx`, `StationsPage.tsx`):** Drives 24 root Firestore collections covering BAUST campus geography (`zones`, `buildings`, `floors`, `areas`, `dustbins`, `wasteCategories`, `systemSettings`), staffing & workflows (`volunteers`, `cleanerAssignments`, `cleaningSchedules`, `cleaningTasks`, `attendanceWindows`, `attendanceRecords`, `issueReports`, `wasteCollectionRecords`, `collectionPointTransfers`, `maintenanceTasks`), and platform governance (`users`, `userRoles`, `staffDirectory`, `universities`, `announcements`, `notifications`, `auditLogs`).
- **Legacy Preserved Recycling & Rewards Modules:** `firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`, and `src/services/firestore/` (`contributionsService.ts`, `rewardsService.ts`, `teamsService.ts`, `operationsService.ts`) still fully implement and protect 16 earlier GreenFest recycling-gamification collections (`stations`, `contributions`, `teams`, `shifts`, `attendance`, `rewardCatalog`, `rewardClaims`, `rewardLedger`, `tickets`, `incidents`, `inventory`, `handovers`, `qrTokens`, `publicLeaderboard`, `publicStats`, `system`). In `src/App.tsx`, public routes `/stations` and `/leaderboard` now route to `StationsPage` (BAUST Zones & Dustbins), and `src/features/volunteer/VolunteerPortal.tsx` aliases `CleanerPortal`. Both active and legacy schemas are faithfully modeled in the PostgreSQL reconstruction so no historical data or transactional logic is lost.

### E. Technical Stack

- **Frontend:** React `19.0.1`, TypeScript `~7.0.2`, Vite `8.3.0`, Tailwind CSS `@tailwindcss/vite` `4.3.3`, `lucide-react` `0.546.0`, `motion` `12.23.24`
- **Visualization & Utilities:** `leaflet` `1.9.4` (campus zone/building map), `recharts` `3.11.1` (admin operational analytics), `qrcode` `1.5.4`
- **Backend-as-a-Service:** Firebase SDK `13.4.0` — Firebase Authentication (Google OAuth Sign-In + Email/Password with mandatory email verification for privileged writes) and Cloud Firestore (`utilitarian-dominion-3bpf3` / `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4`), validated by `@firebase/eslint-plugin-security-rules`.

### F. Why Rigorous Database Design Is Critical for GreenFest

Because GreenFest runs on Cloud Firestore without a custom application server, data integrity depends entirely on deterministic document IDs, cross-document `firestore.rules` assertions, and client-side transactions. Translating this design into PostgreSQL exposes how relational constraints—foreign keys, composite unique indexes, check constraints, triggers, and `SELECT ... FOR UPDATE` transactions—provide stronger, centralized guarantees against duplicate attendance, self-verification fraud, double-spent reward balances, and orphaned location hierarchies.

### G. Academic Integrity & Verification Scope Disclosure

In accordance with strict truth-in-engineering standards:
- Direct live querying of the remote Firestore database (`utilitarian-dominion-3bpf3`) was **not possible** from the isolated documentation environment; therefore, no fabricated live document counts or production user records are claimed.
- All schemas, field constraints, index definitions, workflows, and security rules documented here are **100% verified** from the repository's `firebase-blueprint.json`, `firestore.rules`, `firestore.indexes.json`, `firebase-applet-config.json`, and `src/` TypeScript implementation.

---

## 3. Core Features and Unique Features

### Core Operational Features (Active BAUST Platform)
1. **Idempotent 1-Click BAUST Campus Initialization (`initializeBaustCampusConfig`):** Seeds 5 zones (`Z1`–`Z5`), 4 buildings (`AB`, `ADM`, `LIB`, `AUD`), 6 Academic Building floors (`GF`–`F5`), 11 campus areas, 40 single- and multi-compartment dustbins, 3 waste categories, 3 daily schedules, 7 proposed cleaner slots, and `systemSettings/campus`.
2. **Cleaner Onboarding & 7-Slot Assignment Routing:** Isolated `volunteers/{uid}` application lifecycle (`pending -> approved/rejected/suspended`) paired with granular zone/floor/area slot assignments (`cleanerAssignments`).
3. **Configurable Daily Cleaning Schedules & Deterministic Task Generation:** Generates non-duplicated daily `cleaningTasks` per active cleaner/zone/floor with interactive bin-linked checklists and optional supervisor verification.
4. **Controlled Attendance Windows & Audited Corrections:** Admins open/close roll-call windows (`morning`, `midday`, `afternoon`, `custom`) with `late_threshold`; cleaners submit once (`present`/`late`), and Admin overrides append immutable `correction_history` entries.
5. **Campus Issue Reporting (Authenticated & Conditional Anonymous):** Public/Participant reporting with `Zone -> Floor/Area -> Dustbin` drill-down, automatic cleaner routing, status timeline tracking, and Admin dustbin status synchronization (`damaged`/`missing`).
6. **Two-Stage Waste Custody & Grounds Maintenance:** Stage 1 (`wasteCollectionRecords`) + Stage 2 (`collectionPointTransfers`), plus `maintenanceTasks` for lawns, gardens, walkways, bin repairs, and tree trimming.
7. **Bilingual (English / Bengali) & Real-Time Notification System:** Recipient-scoped `notifications` across portals with deterministic deduplication IDs (`notif_{eventKey}_{recipientUid}`).

### Unique Architectural Features
1. **Non-Self Peer Verification Duty Gate:** In `wasteCollectionRecords`, a Cleaner holding an active `cleanerAssignments` record with `collection_verification_duty = true` can verify peer cleaners' logs, while `firestore.rules` explicitly blocks self-verification (`existing().cleaner_uid != request.auth.uid`) via cross-document `get()` checks.
2. **Non-PII Routing Mirroring (`syncLocationRoutingMemberships` & `staffDirectory/admins`):** To prevent exposing `cleanerAssignments` or `userRoles` to public/participant reporters, GreenFest synchronizes non-PII UID arrays onto `zones`, `floors`, `areas`, and `staffDirectory/admins` so issue/application notifications route cleanly without relaxing security rules.
3. **Tree-Trimming Authorized Personnel Safety Lock:** Any `maintenanceTasks` record with `task_type === 'tree_trimming'` automatically enforces `requires_authorized_personnel = true` and stays locked in `'requires_authorized_personnel'` status until an authorized assignee is confirmed.
4. **Placeholder Volunteer Name Audit & Cleanup (`queryVolunteerPlaceholderAudit`):** Built-in Admin roster utility scanning for legacy test/demo placeholder names (`Demo Vol`, `Sample Vol`) and safely reconciling them against verified `users/{uid}.full_name` records.
5. **Preserved Two-Stage Recycling & Atomic Reward Ledger (`contributions` + `rewardClaims` + `rewardLedger`):** Historical architecture separating station verification from Admin point minting, enforcing 1:1 ledger idempotency (`contrib_{id}`, `{claimId}`, `refund_{claimId}`).

---

## 4. System Workflow

### Workflow 1: User Onboarding & Role-Isolated Access Control
1. User authenticates via Google OAuth or Email/Password (`authService.ts`). `users/{uid}` is created inside a transaction (`account_status: active` or `pending_verification`).
2. **Path A (Participant):** Explicit Participant registration creates `userRoles/{uid}` with `roles: ['participant']`.
3. **Path B (Cleaner Applicant):** `VolunteerApplyPage` creates `users/{uid}` (without granting `participant`) and writes `volunteers/{uid}` with `volunteer_status: 'pending'` and an initial `'applied'` `review_history` entry. Admins are notified via `staffDirectory/admins`.
4. **Admin Review:** Admin updates `volunteers/{uid}` to `'approved'` and sets `userRoles/{uid}.roles = ['cleaner']` (blocking accidental overwrite of `admin`/`super_admin` accounts).

### Workflow 2: BAUST Daily Cleaning & Attendance Lifecycle
1. Admin opens an `attendanceWindows` document (`status: 'open'`) specifying `opening_time`, `closing_time`, and `late_threshold`.
2. Cleaner checks in before `closing_time`; `submitCleanerAttendance()` writes deterministic document `attendanceRecords/att_{windowId}_{uid}` with `status` (`present` or `late`). Rules verify the window is `'open'` and no duplicate record exists.
3. Admin runs `generateDailyTasks()` for a target date, reading active `cleaningSchedules`, matching `cleanerAssignments`, and writing idempotent `cleaningTasks`.
4. Cleaner checks off `checklist[]` bin items (`in_progress` -> `completed`). If `requires_verification` is enabled, Admin reviews and marks `'verified'` or `'rejected_for_correction'`.

### Workflow 3: Campus Issue Routing & Resolution
1. Reporter selects `Zone -> Floor/Area -> Dustbin` and submits an `issueReports` document.
2. If authenticated, `resolveAssignedCleanersForIssue()` inspects floor-level `assigned_cleaner_uids` first (falling back to zone-level UIDs), setting `status: 'assigned'` or `'open'` (`unassigned_for_admin: true`).
3. Assigned Cleaner moves status `assigned -> in_progress -> resolved`, appending `IssueActionEvent` entries.
4. Admin verifies resolution (`verified -> closed`), optionally syncing `dustbins/{binId}.status` (e.g., to `'active'` or `'under_maintenance'`) and creating follow-up `maintenanceTasks`.

### Workflow 4: Stage 1 Waste Collection, Peer Verification & Stage 2 Transfer
1. Zone Cleaner submits a `wasteCollectionRecords` entry (`organic_compostable`, `recyclable`, or `non_recyclable`, quantity, unit, 5-point `checklist`, `verification_status: 'pending'`).
2. A different Cleaner whose `cleanerAssignments` record has `collection_verification_duty == true` (or an Admin) verifies/flags the log, attaching `verifier_assignment_id`.
3. Admin or responsible staff logs consolidated off-campus disposal in `collectionPointTransfers`.

### Workflow 5 (Legacy Preserved): Two-Stage Contribution Approval & Reward Redemption
1. Participant submits `contributions/{id}` (`pending_volunteer_verification`, `0` pts) -> Station Volunteer verifies physical weight (`pending_admin_review`, `0` pts) -> Admin/Super Admin executes `reviewContributionBySuperAdmin()` transaction updating `contributions`, minting `rewardLedger/contrib_{id}`, and incrementing `users`, `teams`, `inventory`, `publicLeaderboard`, and `publicStats`.
2. Participant redeems a catalog item via `claimRewardTransaction()`, atomically decrementing `users.total_points`, decrementing `rewardCatalog.available_quantity`, creating `rewardClaims/{claimId}`, and appending a `'spend'` row in `rewardLedger/{claimId}`.

---

## 5. Existing Firebase Database Overview

The connected Cloud Firestore database (`ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4` in project `utilitarian-dominion-3bpf3`) uses a **flat 40-collection root architecture** (verified by `firebase-blueprint.json` lines 964–1005 and `grep` confirming zero `collectionGroup` or subcollection paths in `src/`), plus `/test/connection` for SDK reachability checks:

| Group | Root Firestore Collections | Key Characteristics |
|---|---|---|
| **BAUST Campus Locations & Config (7)** | `zones`, `buildings`, `floors`, `areas`, `dustbins`, `wasteCategories`, `systemSettings` | Publicly readable non-PII campus hierarchy; `zones`, `floors`, and `areas` carry denormalized `assigned_cleaner_uids[]` arrays for privacy-safe routing. `dustbins` embed `compartments[]`. |
| **BAUST Operations & Workflows (9)** | `cleanerAssignments`, `cleaningSchedules`, `cleaningTasks`, `attendanceWindows`, `attendanceRecords`, `issueReports`, `wasteCollectionRecords`, `collectionPointTransfers`, `maintenanceTasks` | Strictly scoped by role/UID in `firestore.rules`. `attendanceRecords` enforces uniqueness via doc ID `att_{windowId}_{uid}`; `cleaningTasks`, `attendanceRecords`, and `issueReports` embed bounded history/checklist arrays. |
| **Core Auth, RBAC & Governance (8 + 1)** | `universities`, `users`, `userRoles`, `staffDirectory`, `volunteers`, `announcements`, `notifications`, `auditLogs`, (`/test/connection`) | `userRoles` is authoritative RBAC; `staffDirectory/admins` mirrors admin UIDs; `auditLogs` is strictly immutable (`allow update, delete: if false`); `notifications` are recipient-scoped. |
| **Legacy Preserved Recycling & Rewards (16)** | `stations`, `contributions`, `teams`, `shifts`, `attendance`, `rewardCatalog`, `rewardClaims`, `rewardLedger`, `tickets`, `incidents`, `inventory`, `handovers`, `qrTokens`, `publicLeaderboard`, `publicStats`, `system` | Preserved for historical submissions and rule compliance; `rewardLedger` enforces 1:1 idempotency via doc IDs (`contrib_{id}`, `{claimId}`, `refund_{claimId}`). |

**Security & Indexing Highlights:**
- `firestore.rules` (1,972 lines) contains custom schema validators (`isValidUserProfile`, `isValidCleaningTask`, `isValidIssueReport`, etc.), server-timestamp equality (`request.time`), `affectedKeys().hasOnly(...)` field-level write locks, and cross-document `get()` checks.
- `firestore.indexes.json` declares **37 composite indexes** across 15 collections (9 on `contributions`, 4 on `issueReports`, 3 on `cleaningTasks`, and indexes on `notifications`, `announcements`, `attendanceRecords`, `wasteCollectionRecords`, `maintenanceTasks`, `cleanerAssignments`, `stations`, `publicLeaderboard`, `rewardLedger`, `rewardClaims`, `rewardCatalog`, `teams`, `tickets`, `attendance`, `universities`).

---

## 6. Firebase-to-PostgreSQL Mapping Explanation

Translating a document-oriented NoSQL database into Third Normal Form (3NF) PostgreSQL follows five concrete engineering rules (detailed field-by-field in `GreenFest_Firebase_PostgreSQL_Mapping.md`):

1. **Root Collections to Core Entity Tables:** All 40 collections map to typed relational tables inside schema `greenfest`, preserving original Firebase string IDs (`VARCHAR(128) PRIMARY KEY`) so historical data migration requires zero ID remapping.
2. **Elimination of Multi-Valued Arrays (1NF/M:N Normalization):** Every Firestore array of foreign IDs (`userRoles.roles[]`, `cleanerAssignments.floor_ids[]`, `cleanerAssignments.area_ids[]`, `cleaningSchedules.applicable_zone_ids[]`, `cleaningSchedules.days_of_week[]`, `cleaningTasks.bin_ids[]`, `attendanceWindows.applicable_cleaner_uids[]`, `issueReports.assigned_cleaner_uids[]`, `teams.member_uids[]`, `stations.accepted_categories[]`, etc.) is decomposed into composite-PK junction tables with `FOREIGN KEY` constraints.
3. **Decomposition of Typed Embedded Object Arrays:** Repeated structured objects (`dustbins.compartments[]`, `cleaningTasks.checklist[]`, `volunteers.review_history[]`, `attendanceRecords.correction_history[]`, `issueReports.action_history[]`, `contributions.action_history[]`) become `1:N` child tables (`ON DELETE CASCADE`) with typed columns and FKs.
4. **Elimination of Denormalized Firestore Routing Caches via SQL Views:** Because PostgreSQL handles `JOIN`s and column/view-level access cleanly, Firestore's denormalized `staffDirectory/admins`, `zones/floors/areas.assigned_cleaner_uids[]`, `publicLeaderboard`, and `publicStats` are replaced by **6 SQL views** (`vw_staff_directory_admins`, `vw_location_assigned_cleaners`, `vw_public_leaderboard`, `vw_public_stats`, `vw_daily_task_completion_summary`, `vw_waste_collection_reconciliation`). This eliminates write-amplification and stale-cache drift.
5. **Selective `JSONB` & Column Flattening:** Dynamic key-value payloads (`audit_logs.metadata`, historical `assigned_station_ids_snap`) use PostgreSQL `JSONB` indexed with `GIN`, while fixed 5-boolean `wasteCollectionRecords.checklist` maps are flattened to `chk_*` boolean columns.

---

## 7. PostgreSQL Database Creation and Complete SQL Implementation

The full executable PostgreSQL 15+ script—containing all **64 tables**, **35+ composite indexes**, **triggers**, **6 views**, **ACID transactions**, **coherent BAUST sample dataset**, and **operational queries**—is provided in **`assignment-output/GreenFest_PostgreSQL_Complete.sql`**. Key DDL highlights from the complete script are summarized below:

```sql
CREATE DATABASE greenfest_baust WITH ENCODING = 'UTF8' TEMPLATE = template0;
\c greenfest_baust
CREATE SCHEMA IF NOT EXISTS greenfest;
SET search_path TO greenfest, public;

-- Example: Natural UNIQUE constraint replacing Firestore's att_{windowId}_{uid} composite ID
CREATE TABLE greenfest.attendance_records (
  record_id         VARCHAR(128) PRIMARY KEY,
  cleaner_uid       VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  cleaner_name      VARCHAR(100),
  window_id         VARCHAR(128) NOT NULL REFERENCES greenfest.attendance_windows(window_id) ON DELETE RESTRICT,
  attendance_date   DATE         NOT NULL,
  shift             VARCHAR(16)  NOT NULL CHECK (shift IN ('morning', 'midday', 'afternoon', 'custom')),
  zone_id           VARCHAR(128) REFERENCES greenfest.campus_zones(zone_id) ON DELETE SET NULL,
  status            VARCHAR(16)  NOT NULL CHECK (status IN ('pending', 'present', 'late', 'absent', 'excused')),
  submitted_at      TIMESTAMPTZ,
  notes             VARCHAR(300),
  corrected_by      VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  correction_reason VARCHAR(400),
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_attendance_window_cleaner UNIQUE (window_id, cleaner_uid),
  CONSTRAINT chk_attendance_correction_reason
    CHECK (corrected_by IS NULL OR char_length(trim(COALESCE(correction_reason, ''))) >= 3)
);

-- Example: Tree-trimming safety gate enforced at database level
CREATE TABLE greenfest.maintenance_tasks (
  task_id                       VARCHAR(128) PRIMARY KEY,
  title                         VARCHAR(160) NOT NULL,
  task_type                     VARCHAR(36)  NOT NULL,
  zone_id                       VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id),
  assigned_cleaner_uid          VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  due_date                      DATE         NOT NULL,
  priority                      VARCHAR(12)  NOT NULL DEFAULT 'medium',
  instructions                  VARCHAR(600) NOT NULL,
  requires_authorized_personnel BOOLEAN      NOT NULL DEFAULT FALSE,
  requires_verification         BOOLEAN      NOT NULL DEFAULT TRUE,
  status                        VARCHAR(32)  NOT NULL DEFAULT 'assigned',
  created_by                    VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid),
  created_at                    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_tree_trimming_requires_auth
    CHECK (task_type <> 'tree_trimming' OR requires_authorized_personnel = TRUE)
);
```

*(See `assignment-output/GreenFest_PostgreSQL_Complete.sql` for the complete 64-table DDL, triggers, views, transaction blocks, BAUST sample `INSERT` dataset, and verification queries.)*

---

## 8. Table-by-Table Database Explanation

### Domain A: Core Platform, Identity, RBAC & Governance (15 Tables + 1 View)
1. **`universities`**: Campus institution master record (`baust` — BAUST Saidpur).
2. **`users`**: Authenticated user profiles (`uid`, `full_name`, `email` unique, `department`, `account_status`, legacy `total_points` / `total_verified_weight`). `team_id` FK is attached post-creation to avoid circularity with `teams`.
3. **`user_role_profiles`**: 1:1 RBAC header per user (`assigned_by`, `updated_at`), normalizing `userRoles/{uid}`.
4. **`user_roles`**: 1NF role membership table (`(uid, role_name)` PK) validating `participant`, `cleaner`, `volunteer`, `waste_manager`, `admin`, and `super_admin`.
5. **`user_role_stations`**: M:N station scope linked to `user_role_profiles`.
6. **`user_role_zones`**: M:N campus zone scope linked to `user_role_profiles`.
7. **`volunteer_applications`**: Cleaner/volunteer onboarding record (`volunteers/{uid}`), linking 1:1 unique `uid` to `users` and tracking approval/rejection/suspension state.
8. **`volunteer_review_history`**: Append-chronological log (`BIGSERIAL`) of `applied`, `reapplied`, `approved`, `rejected`, and `suspended` decisions.
9. **`volunteer_assigned_stations`**: M:N legacy station assignments granted upon onboarding.
10. **`volunteer_assigned_zones`**: M:N BAUST zone assignments granted upon cleaner approval.
11. **`announcements`**: Campus-wide or role-targeted (`all`, `participants`, `cleaners`, `volunteers`, `staff`) announcements.
12. **`notifications`**: Persistent recipient-scoped operational alerts linking `recipient_uid`, `actor_uid`, `target_portal`, `zone_id`, `related_report_id`, and `related_task_id`.
13. **`audit_logs`**: Append-only governance trail (`trg_audit_logs_immutable` blocks `UPDATE`/`DELETE`) with `JSONB metadata` + GIN index.
14. **`vw_staff_directory_admins` (View)**: Replaces Firestore `staffDirectory/admins` by querying active verified `admin`/`super_admin` holders directly.
15. **`teams` & `team_members`**: Legacy sustainability teams (`leader_uid -> users`) and M:N team roster (`(team_id, member_uid)`), included in Domain D / Core cross-links (`users.team_id`).

### Domain B: BAUST Campus Geography, Dustbins & Operational Settings (8 Tables + 1 View)
16. **`campus_zones`**: Top-level 5 BAUST campus zones (`Z1`–`Z5`) with bilingual names, map coordinates, `has_floors` flag, and `proposed_cleaner_slots`.
17. **`campus_buildings`**: 4 BAUST buildings (`AB`, `ADM`, `LIB`, `AUD`) linked via `zone_id`.
18. **`campus_floors`**: Building floors (`GF`–`F5` in Academic Building) enforcing unique `(building_id, floor_code)` and `(building_id, floor_number)`.
19. **`campus_areas`**: Sub-areas and corridors (`11` BAUST default areas) optionally referencing `building_id` and `floor_id`.
20. **`campus_waste_categories`**: Master 3-stream taxonomy (`organic_compostable`, `recyclable`, `non_recyclable`) with bilingual handling guidance.
21. **`dustbins`**: Physical campus dustbins (`40` BAUST defaults) tracking `bin_code`, location, `compartment_mode` (`single`/`multi`), and `status` (`active`, `damaged`, `missing`, `under_maintenance`, `inactive`).
22. **`dustbin_compartments`**: 1:N child table mapping each compartment (`ORG`, `REC`, `GEN`) of a dustbin to `campus_waste_categories(code)`.
23. **`campus_system_settings`**: Singleton operational settings (`'campus'`) controlling `default_collection_point`, verification toggles, and `allow_anonymous_issue_reports`.
24. **`vw_location_assigned_cleaners` (View)**: Replaces denormalized `assigned_cleaner_uids[]` on zones, floors, and areas dynamically from active `cleaner_assignments`.

### Domain C: BAUST Cleaning Staffing, Tasks, Attendance, Issues, Collection & Maintenance (26 Tables + 2 Operational Views)
25. **`cleaner_assignments`**: Staff duty slots (both filled and unassigned proposed slots where `cleaner_uid IS NULL`), `assignment_type`, `collection_verification_duty`, and `start_date`/`end_date` checks.
26. **`cleaner_assignment_floors`**: M:N junction linking an assignment to specific `campus_floors`.
27. **`cleaner_assignment_areas`**: M:N junction linking an assignment to specific `campus_areas`.
28. **`cleaning_schedules`**: Recurring daily cleaning rounds (`ROUND-MORN-07`, `ROUND-MID-12`, `ROUND-AFT-16`) with `TIME` bounds and `includes_floor_sweeping`.
29. **`cleaning_schedule_zones`**: M:N applicable zones per schedule.
30. **`cleaning_schedule_days`**: Normalized active days of week (`0..6`) per schedule.
31. **`cleaning_schedule_checklist_templates`**: Ordered bilingual template steps (`step_order`) used when generating daily tasks.
32. **`cleaning_tasks`**: Concrete daily or custom cleaning tasks assigned to `assigned_cleaner_uid` with workflow `status` and verification tracking.
33. **`cleaning_task_floors`**, **`cleaning_task_areas`**, **`cleaning_task_bins`**: M:N scope junctions linking each task to target floors, areas, and dustbins.
34. **`cleaning_task_checklist_items`**: Interactive per-task checklist rows optionally referencing a specific `dustbins(bin_id)`.
35. **`attendance_windows`**: Admin-controlled attendance roll-call windows (`scheduled`, `open`, `closed`) with `opening_time`, `closing_time`, and `late_threshold`.
36. **`attendance_window_zones`** & **`attendance_window_cleaners`**: M:N target zones and eligible cleaners per window.
37. **`attendance_records`**: Cleaner check-in rows enforcing `UNIQUE (window_id, cleaner_uid)` and mandatory `correction_reason` when `corrected_by` is set.
38. **`attendance_correction_history`**: Immutable-style audit trail of Admin status adjustments (`previous_status -> next_status`, `reason`).
39. **`issue_reports`**: Campus cleanliness and bin reports with `chk_issue_anonymous_consistency` ensuring anonymous reports have `reporter_uid IS NULL`.
40. **`issue_report_assigned_cleaners`**: M:N cleaners routed to resolve an issue.
41. **`issue_report_action_history`**: Chronological timeline (`submitted -> assigned -> in_progress -> resolved -> verified -> closed/reopened`).
42. **`waste_collection_records`**: Stage 1 zone-to-collection-point waste logs with flattened 5-boolean checklist (`chk_*`), `chk_waste_collection_no_self_verify`, and `trg_waste_collection_verifier_check`.
43. **`collection_point_transfers`**: Stage 2 consolidated off-campus disposal transfers (`quantity > 0`).
44. **`maintenance_tasks`**: Grounds, lawn, garden, bin repair, and tree-trimming tasks protected by `chk_tree_trimming_requires_auth` and `trg_maintenance_safety_gate`.
45. **`vw_daily_task_completion_summary` & `vw_waste_collection_reconciliation` (Views)**: Live zone completion percentages and Stage 1 vs Stage 2 waste balance views.

### Domain D: Legacy Preserved Recycling, Teams, Shifts & Rewards (17 Tables + 2 Views)
46. **`teams` & `team_members`**: Preserved participant competition teams and M:N membership.
47. **`stations`**, **`station_accepted_categories`**, **`station_assigned_volunteers`**: Legacy collection hubs, accepted waste types (`Plastic..Other`), and assigned volunteer roster.
48. **`contributions` & `contribution_action_history`**: Two-stage verified waste submissions (`chk_contrib_no_self_verify`, `chk_contrib_no_self_approve`) and embedded history events.
49. **`legacy_shifts` & `legacy_shift_volunteers`**: Historical station shift schedules (`end_time > start_time`) and volunteer assignments.
50. **`legacy_attendance`**: Historical shift check-in/out logs linked to `legacy_shifts` and `stations`.
51. **`reward_catalog` & `reward_claims`**: Redeemable catalog items (`points_required > 0`, `available_quantity >= 0`) and participant redemption claims.
52. **`reward_ledger`**: Immutable points transaction ledger (`trg_reward_ledger_immutable`) enforcing `UNIQUE (reference_type, reference_id, transaction_type)`.
53. **`support_tickets`**: Participant/cleaner helpdesk tickets (`open -> in_progress -> resolved -> closed`).
54. **`incidents`**: Legacy station operational incident reports (`overflow`, `contamination`, `equipment`, `safety`, `other`).
55. **`station_inventory`**: Station-category weight stock enforcing `UNIQUE (station_id, waste_category)`.
56. **`handovers`**: Off-site recycling partner handover records (`weight > 0`).
57. **`qr_tokens`**: Station verification QR tokens with active flag and optional expiration timestamp.
58. **`system_config` & `system_points_rates`**: Legacy platform mode (`operational`/`maintenance`), rounding rule (`round`/`floor`/`ceil`), and per-category point multipliers.
59. **`vw_public_leaderboard` & `vw_public_stats` (Views)**: Live non-PII ranking and platform counters replacing Firestore cache documents.

---

## 9. ER Diagram

*(Full standalone source maintained in `assignment-output/GreenFest_ER_Diagram.mmd`. Below is the complete Mermaid Entity-Relationship specification.)*

```mermaid
erDiagram
    universities ||--o{ users : "enrolls"
    universities ||--o{ volunteer_applications : "receives"
    users ||--o| user_role_profiles : "has_rbac"
    user_role_profiles ||--o{ user_roles : "grants"
    users ||--o| volunteer_applications : "applies"
    volunteer_applications ||--o{ volunteer_review_history : "logs_review"
    volunteer_applications ||--o{ volunteer_assigned_zones : "assigned_zone"

    campus_zones ||--o{ campus_buildings : "contains"
    campus_zones ||--o{ campus_floors : "contains"
    campus_buildings ||--o{ campus_floors : "has_floors"
    campus_zones ||--o{ campus_areas : "contains"
    campus_zones ||--o{ dustbins : "hosts"
    dustbins ||--o{ dustbin_compartments : "splits_into"
    campus_waste_categories ||--o{ dustbin_compartments : "classifies"

    campus_zones ||--o{ cleaner_assignments : "staffs"
    users ||--o{ cleaner_assignments : "assigned_to"
    cleaner_assignments ||--o{ cleaner_assignment_floors : "covers_floors"
    cleaner_assignments ||--o{ cleaner_assignment_areas : "covers_areas"

    cleaning_schedules ||--o{ cleaning_schedule_zones : "scopes_zone"
    cleaning_schedules ||--o{ cleaning_schedule_days : "runs_on_days"
    cleaning_schedules ||--o{ cleaning_schedule_checklist_templates : "defines_steps"
    cleaning_schedules ||--o{ cleaning_tasks : "generates"
    users ||--o{ cleaning_tasks : "executes"
    cleaning_tasks ||--o{ cleaning_task_bins : "empties_bins"
    cleaning_tasks ||--o{ cleaning_task_checklist_items : "tracks_checklist"

    attendance_windows ||--o{ attendance_window_cleaners : "targets"
    attendance_windows ||--o{ attendance_records : "collects"
    users ||--o{ attendance_records : "submits"
    attendance_records ||--o{ attendance_correction_history : "audits"

    campus_zones ||--o{ issue_reports : "receives_issue"
    dustbins ||--o{ issue_reports : "flagged_bin"
    users ||--o{ issue_reports : "reports"
    issue_reports ||--o{ issue_report_assigned_cleaners : "routed_to"
    issue_reports ||--o{ issue_report_action_history : "tracks_actions"

    users ||--o{ waste_collection_records : "logs_stage1"
    cleaner_assignments ||--o{ waste_collection_records : "peer_verifies"
    campus_waste_categories ||--o{ collection_point_transfers : "transfers_stage2"
    campus_zones ||--o{ maintenance_tasks : "maintains"

    users ||--o{ notifications : "receives"
    users ||--o{ audit_logs : "actors_audit"

    %% Legacy Preserved Recycling & Rewards Subgraph
    teams ||--o{ team_members : "contains"
    stations ||--o{ contributions : "receives_legacy"
    users ||--o{ contributions : "submits_legacy"
    contributions ||--o{ contribution_action_history : "logs_stages"
    reward_catalog ||--o{ reward_claims : "redeemed_in"
    users ||--o{ reward_claims : "claims"
    users ||--o{ reward_ledger : "tracks_points"
    stations ||--o{ station_inventory : "stocks"
```

*(Note: All 64 entity attribute blocks and full M:N junction cardinalities are specified in `assignment-output/GreenFest_ER_Diagram.mmd`.)*

---

## 10. Workflow-to-SQL Mapping

| Real GreenFest Workflow | Firestore Implementation | PostgreSQL SQL Transaction / Mechanism |
|---|---|---|
| **Cleaner Attendance Check-In** (`submitCleanerAttendance`) | Writes `attendanceRecords/att_{windowId}_{uid}`; rules check window `status == 'open'` and `!exists(...)` | `INSERT INTO greenfest.attendance_records ...` after checking `attendance_windows.status = 'open'`; `UNIQUE (window_id, cleaner_uid)` rejects duplicates atomically. |
| **Admin Attendance Correction** (`correctAttendanceRecord`) | `updateDoc` updating `status`, `corrected_by`, `correction_reason`, appending `correction_history[]` | `BEGIN; UPDATE attendance_records ...; INSERT INTO attendance_correction_history ...; INSERT INTO audit_logs ...; COMMIT;` enforced by `chk_attendance_correction_reason`. |
| **Daily Task Generation** (`generateDailyTasks`) | Reads schedules + assignments; creates idempotent `cleaningTasks` with embedded `checklist[]` | `INSERT INTO cleaning_tasks ... ON CONFLICT (task_id) DO NOTHING;` + batch inserts into `cleaning_task_floors`, `cleaning_task_bins`, and `cleaning_task_checklist_items`. |
| **Issue Routing & Bin Sync** (`submitIssueReport`, `verifyIssueByAdmin`) | Reads denormalized `assigned_cleaner_uids[]` on `floors`/`zones`; Admin updates `issueReports` & `dustbins` | Single ACID transaction querying `vw_location_assigned_cleaners` to populate `issue_report_assigned_cleaners`, appending `issue_report_action_history`, and updating `dustbins.status` on verification. |
| **Stage 1 Peer Waste Verification** (`verifyWasteCollectionRecord`) | Rules call `get(cleanerAssignments/{id})` verifying `collection_verification_duty == true` and `verified_by != cleaner_uid` | `UPDATE waste_collection_records SET verification_status = 'verified', verified_by = ..., verifier_assignment_id = ...` guarded by `chk_waste_collection_no_self_verify` and `trg_waste_collection_verifier_check`. |
| **Tree-Trimming Safety Gate** (`createMaintenanceTask`) | Service forces `requires_authorized_personnel = true` and `status = 'requires_authorized_personnel'` | `chk_tree_trimming_requires_auth` + `BEFORE INSERT OR UPDATE` trigger `trg_maintenance_safety_gate`. |
| **Legacy Reward Claim** (`claimRewardTransaction`) | Client `runTransaction` updating `users`, `rewardCatalog`, `rewardClaims`, `rewardLedger` | `BEGIN; SELECT ... FOR UPDATE` on `users` & `reward_catalog`; atomic `UPDATE`s + `INSERT`s into `reward_claims` & `reward_ledger`; `COMMIT;` (eliminates client retry loops). |

---

## 11. Firebase vs. PostgreSQL Comparison (Grounded in GreenFest)

| Dimension | Cloud Firestore (Current Deployed System) | PostgreSQL 15+ (Reconstructed Relational System) |
|---|---|---|
| **Schema & Data Integrity** | Schema-less documents; validation must be hand-coded across 1,972 lines of `firestore.rules` + TypeScript `src/schemas/validation.ts`. | Declarative DDL enforces types, `NOT NULL`, `CHECK` enums, regex checks, and `FOREIGN KEY` cascading directly inside the storage engine. |
| **Referential Integrity & Joins** | No native `JOIN`s or cascading deletes. GreenFest had to duplicate `assigned_cleaner_uids[]` onto `zones`/`floors`/`areas` and maintain `staffDirectory/admins` solely for lookup routing. | Native `JOIN`s and `FOREIGN KEY`s eliminate routing mirrors via `vw_location_assigned_cleaners` and `vw_staff_directory_admins` with zero stale-array risk. |
| **Query Expressiveness & Reporting** | Queries require pre-declared composite indexes (37 entries in `firestore.indexes.json`), forbid multi-field inequality filters, and require client-side JavaScript aggregation in `AdminAnalyticsAuditSettingsSection`. | Native SQL `GROUP BY`, `HAVING`, `FILTER`, CTEs, window functions, and `FULL OUTER JOIN` (`vw_waste_collection_reconciliation`) compute analytics server-side in a single round-trip. |
| **Concurrency & Transactions** | Optimistic concurrency (`runTransaction`) retried from the client; cross-document uniqueness relies on crafted deterministic doc IDs (`att_{windowId}_{uid}`, `contrib_{id}`). | Pessimistic row-level locking (`SELECT ... FOR UPDATE`), ACID isolation, and declarative `UNIQUE` constraints prevent race conditions cleanly. |
| **Real-Time Client Sync & Spark Cost** | Native WebSocket `onSnapshot` subscriptions power instant UI updates on Firebase Spark (free tier) with zero backend server maintenance. | Requires an API server (Express/PostgREST) + `LISTEN/NOTIFY` or WebSockets to push live UI updates, adding backend hosting overhead compared to serverless Firestore. |

---

## 12. Conclusion

**GreenFest BAUST 2027** demonstrates how a production university campus operations platform can deliver real-time, role-isolated cleaning management, attendance roll-call control, bin/issue tracking, two-stage waste custody, and safety-gated maintenance on top of Cloud Firestore. At the same time, reconstructing all **40 Firestore root collections** into a **64-table, 6-view PostgreSQL 15+ schema** exposes the structural trade-offs between NoSQL and relational DBMS design: patterns that required denormalized routing arrays (`zones.assigned_cleaner_uids`, `staffDirectory/admins`), deterministic composite document IDs (`att_{windowId}_{uid}`, `rewardLedger/contrib_{id}`), and 1,972 lines of procedural security rules in Firestore collapse naturally into 3NF foreign keys, unique constraints, triggers, views, and ACID transactions in PostgreSQL. Preserving both the active BAUST operational tables and the historical recycling/rewards schema guarantees zero data loss across future hybrid or relational migrations.
