# GreenFest BAUST 2027 — Exhaustive Firebase Firestore to PostgreSQL Mapping Specification

**Firebase Project ID:** `utilitarian-dominion-3bpf3`  
**Firestore Database ID:** `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4`  
**Relational Target:** PostgreSQL 15+ (`greenfest_baust` database, `greenfest` schema — 64 normalized tables + 6 SQL views)

> **Source-of-Truth Disclosure:** Every collection, field name, data type, composite index, security invariant, and operational classification in this document is verified directly from `firebase-blueprint.json` (40 root entities/collections), `firestore.rules` (41 match paths including `/test/connection`), `firestore.indexes.json` (37 composite indexes), `src/types/models.ts`, and `src/services/firestore/*.ts`. Live Firestore document counts are not claimed because direct network querying of the live Firestore instance from the documentation environment was not available.

---

## 1. High-Level Architectural Mapping & Operational Classification

Every collection in Firestore is a **top-level root collection** (zero Firestore subcollections or `collectionGroup` queries exist anywhere in `src/` or `firestore.rules`). In PostgreSQL, these 40 root collections + 1 health-check document map cleanly into **64 3NF relational tables** and **6 derived SQL views**:

1. **Active BAUST Campus Operations (16 collections):** `zones`, `buildings`, `floors`, `areas`, `dustbins`, `wasteCategories`, `cleanerAssignments`, `cleaningSchedules`, `cleaningTasks`, `attendanceWindows`, `attendanceRecords`, `issueReports`, `wasteCollectionRecords`, `collectionPointTransfers`, `maintenanceTasks`, `systemSettings`.
2. **Core Platform, Identity, RBAC & Cross-Cutting (8 collections + `/test/connection`):** `universities`, `users`, `userRoles`, `volunteers`, `announcements`, `notifications`, `auditLogs`, `staffDirectory` (replaced by SQL view `vw_staff_directory_admins`), plus `/test/connection` (SDK reachability check; not a domain table).
3. **Legacy Preserved Recycling, Teams, Shifts & Rewards (16 collections):** `stations`, `contributions`, `teams`, `shifts`, `attendance`, `rewardCatalog`, `rewardClaims`, `rewardLedger`, `tickets`, `incidents`, `inventory`, `handovers`, `qrTokens`, `system`, plus `publicLeaderboard` and `publicStats` (replaced in PostgreSQL by SQL views `vw_public_leaderboard` and `vw_public_stats`).

---

## 2. Document ID & Identity Strategy Mapping

| Pattern in Firestore | Firestore Example | PostgreSQL Equivalent |
|---|---|---|
| Firebase Auth UID as Doc ID | `/users/{uid}`, `/userRoles/{uid}`, `/volunteers/{uid}` | `VARCHAR(128) PRIMARY KEY` (`uid` / `volunteer_id`) storing the exact Auth UID |
| Prefixed Safe Random Doc ID (`generateSafeDocId`) | `contrib_...`, `claim_...`, `iss_...`, `audit_...` | `VARCHAR(128) PRIMARY KEY` preserving legacy prefixes & length |
| Deterministic Composite Doc ID for Uniqueness | `att_{windowId}_{uid}` (`attendanceRecords`) | `record_id VARCHAR(128) PK` + natural `UNIQUE (window_id, cleaner_uid)` constraint |
| Deterministic Daily Idempotent Task ID | `buildDeterministicDailyTaskId(date, schedId, scopeKey, cleanerUid)` (`cleaningTasks`) | `task_id VARCHAR(128) PK` preserving deterministic key idempotency |
| Deterministic Notification Dedup ID | `notif_{eventKey}_{recipientUid}` (`notifications`) | `notification_id VARCHAR(160) PK` |
| Deterministic 1:1 Ledger Key | `contrib_{contributionId}`, `{claimId}`, `refund_{claimId}` (`rewardLedger`) | `ledger_id VARCHAR(128) PK` + `UNIQUE (reference_type, reference_id, transaction_type)` |
| Deterministic Inventory Composite Key | `{stationId}_{wasteCategory}` (`inventory`) | `inventory_id VARCHAR(128) PK` + `UNIQUE (station_id, waste_category)` |
| Embedded Array Objects Without IDs | `action_history[]`, `review_history[]`, `correction_history[]` | `BIGSERIAL PRIMARY KEY` surrogate key on child history tables |

---

## 3. Master Collection-to-Table Mapping Matrix (All 40 Blueprint Collections + `/test`)

| # | Firestore Path | Operational Status | PostgreSQL Target Table(s) / View(s) | Decomposition & Normalization Notes |
|---|---|---|---|---|
| 1 | `/universities/{universityId}` | Core (Active) | `greenfest.universities` | Direct 1:1 table mapping (`baust` campus record). |
| 2 | `/users/{uid}` | Core (Active) | `greenfest.users` | Scalar user profile + legacy point totals. `team_id` FK added via `ALTER TABLE` to resolve cycle with `teams.leader_uid`. |
| 3 | `/userRoles/{uid}` | Core (Active) | `greenfest.user_role_profiles`, `greenfest.user_roles`, `greenfest.user_role_stations`, `greenfest.user_role_zones` | `roles[]`, `assigned_station_ids[]`, and `assigned_zones[]` arrays normalized into 1NF/M:N child tables. |
| 4 | `/staffDirectory/{docId}` | Core Routing (Active) | View: `greenfest.vw_staff_directory_admins` | Eliminates redundant Firestore denormalized `admins` doc; queried live from `users JOIN user_roles`. |
| 5 | `/volunteers/{volunteerId}` | Core Onboarding (Active) | `greenfest.volunteer_applications`, `greenfest.volunteer_review_history`, `greenfest.volunteer_assigned_stations`, `greenfest.volunteer_assigned_zones` | `review_history[]` becomes `volunteer_review_history`; station/zone UID arrays become junction tables. |
| 6 | `/announcements/{announcementId}` | Active | `greenfest.announcements` | Direct 1:1 relational table with audience/status `CHECK` constraints. |
| 7 | `/notifications/{notificationId}` | Active | `greenfest.notifications` | Direct 1:1 table; optional FKs to `campus_zones`, `issue_reports`, `cleaning_tasks`. |
| 8 | `/auditLogs/{auditId}` | Active | `greenfest.audit_logs` | Append-only table protected by `trg_audit_logs_immutable`; `metadata` stored as `JSONB` with GIN index. |
| 9 | `/zones/{zoneId}` | Active BAUST | `greenfest.campus_zones` (+ View `vw_location_assigned_cleaners`) | Denormalized `assigned_cleaner_uids[]` array removed; derived via SQL view from `cleaner_assignments`. |
| 10 | `/buildings/{buildingId}` | Active BAUST | `greenfest.campus_buildings` | Direct 1:1 table with FK `zone_id -> campus_zones`. |
| 11 | `/floors/{floorId}` | Active BAUST | `greenfest.campus_floors` (+ View `vw_location_assigned_cleaners`) | Adds `UNIQUE (building_id, floor_code)` and `UNIQUE (building_id, floor_number)`. |
| 12 | `/areas/{areaId}` | Active BAUST | `greenfest.campus_areas` (+ View `vw_location_assigned_cleaners`) | Nullable FKs to `campus_buildings` and `campus_floors`. |
| 13 | `/wasteCategories/{catId}` | Active BAUST | `greenfest.campus_waste_categories` | `code` (`organic_compostable`, `recyclable`, `non_recyclable`) enforced `UNIQUE`. |
| 14 | `/dustbins/{binId}` | Active BAUST | `greenfest.dustbins`, `greenfest.dustbin_compartments` | Nested `compartments[]` objects normalized into 1:N child table referencing `campus_waste_categories(code)`. |
| 15 | `/systemSettings/{settingId}` | Active BAUST | `greenfest.campus_system_settings` | Singleton row `'campus'` governing `allow_anonymous_issue_reports` & verification flags. |
| 16 | `/cleanerAssignments/{assignmentId}` | Active BAUST | `greenfest.cleaner_assignments`, `greenfest.cleaner_assignment_floors`, `greenfest.cleaner_assignment_areas` | `floor_ids[]` and `area_ids[]` normalized to M:N junction tables; nullable `cleaner_uid` supports proposed vacant BAUST slots. |
| 17 | `/cleaningSchedules/{scheduleId}` | Active BAUST | `greenfest.cleaning_schedules`, `greenfest.cleaning_schedule_zones`, `greenfest.cleaning_schedule_days`, `greenfest.cleaning_schedule_checklist_templates` | Arrays `applicable_zone_ids[]`, `days_of_week[]`, and `checklist_templates[]`/`_bn[]` normalized into 3 child tables. |
| 18 | `/cleaningTasks/{taskId}` | Active BAUST | `greenfest.cleaning_tasks`, `greenfest.cleaning_task_floors`, `greenfest.cleaning_task_areas`, `greenfest.cleaning_task_bins`, `greenfest.cleaning_task_checklist_items` | Scope arrays and embedded `checklist[]` item objects decomposed into 4 child tables. |
| 19 | `/attendanceWindows/{windowId}` | Active BAUST | `greenfest.attendance_windows`, `greenfest.attendance_window_zones`, `greenfest.attendance_window_cleaners` | Zone and cleaner eligibility arrays normalized to M:N junction tables. |
| 20 | `/attendanceRecords/{recordId}` | Active BAUST | `greenfest.attendance_records`, `greenfest.attendance_correction_history` | Enforces `UNIQUE (window_id, cleaner_uid)` and mandatory correction reason; `correction_history[]` normalized to child table. |
| 21 | `/issueReports/{reportId}` | Active BAUST | `greenfest.issue_reports`, `greenfest.issue_report_assigned_cleaners`, `greenfest.issue_report_action_history` | Enforces anonymous/authenticated consistency `CHECK`; assigned cleaner array and `action_history[]` normalized. |
| 22 | `/wasteCollectionRecords/{recordId}` | Active BAUST | `greenfest.waste_collection_records` | Fixed 5-boolean `checklist` map flattened to `chk_*` columns; trigger + `CHECK` enforce peer-only verification. |
| 23 | `/collectionPointTransfers/{transferId}` | Active BAUST | `greenfest.collection_point_transfers` | Direct 1:1 Stage 2 transfer table with `quantity > 0` check. |
| 24 | `/maintenanceTasks/{taskId}` | Active BAUST | `greenfest.maintenance_tasks` | Enforces `tree_trimming` safety gate via both `CHECK` constraint and `trg_maintenance_safety_gate`. |
| 25 | `/teams/{teamId}` | Legacy Preserved | `greenfest.teams`, `greenfest.team_members` | `member_uids[]` normalized to `team_members`. |
| 26 | `/stations/{stationId}` | Legacy Preserved | `greenfest.stations`, `greenfest.station_accepted_categories`, `greenfest.station_assigned_volunteers` | `accepted_categories[]` and `assigned_volunteer_uids[]` normalized. |
| 27 | `/contributions/{contributionId}` | Legacy Preserved | `greenfest.contributions`, `greenfest.contribution_action_history` | `action_history[]` normalized; `CHECK` constraints forbid self-verification/self-approval. |
| 28 | `/shifts/{shiftId}` | Legacy Preserved | `greenfest.legacy_shifts`, `greenfest.legacy_shift_volunteers` | Prefixed `legacy_*` to distinguish from active `attendance_windows`. |
| 29 | `/attendance/{attendanceId}` | Legacy Preserved | `greenfest.legacy_attendance` | Prefixed `legacy_attendance` to distinguish from active `attendance_records`. |
| 30 | `/rewardCatalog/{rewardId}` | Legacy Preserved | `greenfest.reward_catalog` | Direct 1:1 mapping with stock/point non-negativity checks. |
| 31 | `/rewardClaims/{claimId}` | Legacy Preserved | `greenfest.reward_claims` | Direct 1:1 mapping linked to `users` and `reward_catalog`. |
| 32 | `/rewardLedger/{ledgerId}` | Legacy Preserved | `greenfest.reward_ledger` | Immutable via trigger; `UNIQUE (reference_type, reference_id, transaction_type)` enforces 1:1 idempotency. |
| 33 | `/tickets/{ticketId}` | Legacy Preserved | `greenfest.support_tickets` | Direct 1:1 mapping. |
| 34 | `/incidents/{incidentId}` | Legacy Preserved | `greenfest.incidents` | Direct 1:1 mapping. |
| 35 | `/inventory/{inventoryId}` | Legacy Preserved | `greenfest.station_inventory` | `UNIQUE (station_id, waste_category)` mirrors `{stationId}_{category}` doc ID. |
| 36 | `/handovers/{handoverId}` | Legacy Preserved | `greenfest.handovers` | Direct 1:1 mapping. |
| 37 | `/qrTokens/{tokenId}` | Legacy Preserved | `greenfest.qr_tokens` | Direct 1:1 mapping referencing `stations`. |
| 38 | `/system/{configId}` | Legacy Preserved | `greenfest.system_config`, `greenfest.system_points_rates` | Nested `points_per_kg` category map normalized into `system_points_rates`. |
| 39 | `/publicLeaderboard/{entryId}` | Legacy Preserved | View: `greenfest.vw_public_leaderboard` | Eliminates denormalized leaderboard sync; computed directly from `users`, `user_roles`, `teams`. |
| 40 | `/publicStats/{statId}` | Core/Legacy Aggregate | View: `greenfest.vw_public_stats` | Eliminates counter contention; aggregated dynamically from authoritative tables. |
| — | `/test/connection` (Rules probe only) | Connectivity Probe | *Not persisted as domain table* | Used solely by `testConnection()` in `src/services/firebase/client.ts`; replaced in PostgreSQL by standard connection ping (`SELECT 1`). |

---

## 4. Field-by-Field Mapping for Core & Active BAUST Collections

### 4.1 Identity & RBAC (`users`, `userRoles`, `staffDirectory`, `volunteers`)

- **`users/{uid}` -> `greenfest.users`**
  - `uid` (`string`) -> `uid VARCHAR(128) PK CHECK (uid ~ '^[a-zA-Z0-9_-]+$')`
  - `full_name` -> `full_name VARCHAR(100) NOT NULL`
  - `email` -> `email VARCHAR(160) NOT NULL UNIQUE`
  - `phone` -> `phone VARCHAR(32)`
  - `university_id` -> `university_id VARCHAR(128) NOT NULL FK -> universities(university_id)`
  - `department` -> `department VARCHAR(80) NOT NULL`
  - `student_id` -> `student_id VARCHAR(40)`
  - `profile_photo_url` -> `profile_photo_url VARCHAR(500)`
  - `account_status` -> `account_status VARCHAR(24) CHECK ('active','suspended','pending_verification')`
  - `email_verified` -> `email_verified BOOLEAN NOT NULL`
  - `total_points` -> `total_points INTEGER NOT NULL CHECK (total_points >= 0)`
  - `total_verified_weight` -> `total_verified_weight NUMERIC(10,2) NOT NULL CHECK (>= 0)`
  - `approved_contributions_count` -> `approved_contributions_count INTEGER NOT NULL DEFAULT 0`
  - `points_updated_at`, `created_at`, `updated_at` (`Timestamp`) -> `TIMESTAMPTZ`
  - `last_claim_id`, `team_id` -> `VARCHAR(128)` (`team_id FK -> teams(team_id)`)
  - `is_deleted`, `is_demo_seed`, `dataset_id`, `seed_version` -> preserved as relational metadata columns.

- **`userRoles/{uid}` -> `user_role_profiles` + `user_roles` + `user_role_stations` + `user_role_zones`**
  - `uid`, `assigned_by`, `updated_at` -> `user_role_profiles`
  - `roles[]` -> `user_roles (uid, role_name)` with `CHECK (role_name IN ('participant','cleaner','volunteer','waste_manager','admin','super_admin'))`
  - `assigned_station_ids[]` -> `user_role_stations (uid, station_id)`
  - `assigned_zones[]` -> `user_role_zones (uid, zone_id)`

- **`volunteers/{volunteerId}` -> `volunteer_applications` + 3 child tables**
  - Scalar application fields (`uid`, `display_name`, `email`, `university_id`, `department`, `student_id`, `phone`, `motivation`, `preferred_station_id`, `volunteer_status`, `availability`, `reviewed_by`, `reviewed_by_name`, `reviewed_at`, `rejection_reason`, `is_deleted`, demo metadata, `created_at`, `updated_at`) -> `volunteer_applications` (`uid UNIQUE`).
  - `review_history[]` -> `volunteer_review_history` (`review_event_id BIGSERIAL PK`, `volunteer_id FK`, `decision`, `reviewed_by FK`, `reviewed_by_name`, `reason`, `previous_rejection_reason`, `assigned_station_ids_snap JSONB`, `event_timestamp`).
  - `assigned_station_ids[]` -> `volunteer_assigned_stations`
  - `assigned_zones[]` -> `volunteer_assigned_zones`

### 4.2 BAUST Campus Geography & Dustbins (`zones`, `buildings`, `floors`, `areas`, `wasteCategories`, `dustbins`, `systemSettings`)

- **`zones/{zoneId}` -> `campus_zones`**: `zone_code` (`UNIQUE`), `name`, `name_bn`, `description`, `description_bn`, `has_floors`, `latitude`/`longitude` (`NUMERIC(9,6)`), `is_approximate_coords`, `proposed_cleaner_slots`, `active`, `created_by`, `updated_by`, timestamps. *Denormalized `assigned_cleaner_uids[]` is intentionally omitted and served via `vw_location_assigned_cleaners`.*
- **`buildings/{buildingId}` -> `campus_buildings`**: `building_code` (`UNIQUE`), `name`, `name_bn`, `zone_id FK`, `floor_count`, `description`, coordinates, `active`, audit user FKs.
- **`floors/{floorId}` -> `campus_floors`**: `floor_code`, `floor_number`, `name`, `name_bn`, `zone_id FK`, `building_id FK`, `UNIQUE(building_id, floor_code)`, `UNIQUE(building_id, floor_number)`. *`assigned_cleaner_uids[]` omitted in favor of `vw_location_assigned_cleaners`.*
- **`areas/{areaId}` -> `campus_areas`**: `area_code` (`UNIQUE`), `name`, `name_bn`, `zone_id FK`, `building_id FK`, `floor_id FK`, `description`, `active`, audit user FKs.
- **`wasteCategories/{catId}` -> `campus_waste_categories`**: `code` (`UNIQUE CHECK ('organic_compostable','recyclable','non_recyclable')`), bilingual `name`/`description`/`examples`/`handling_note`, `sort_order`, `active`.
- **`dustbins/{binId}` -> `dustbins` + `dustbin_compartments`**:
  - Parent `dustbins`: `bin_code` (`UNIQUE`), `zone_id FK`, `building_id FK`, `floor_id FK`, `area_id FK`, `location_description`, `location_description_bn`, `compartment_mode` (`single`/`multi`), `status` (`active`/`damaged`/`missing`/`under_maintenance`/`inactive`), `active`, `notes`.
  - Child `dustbin_compartments`: `(bin_id FK, compartment_code)` composite PK, `label`, `label_bn`, `waste_category_code FK -> campus_waste_categories(code)`.
- **`systemSettings/{settingId}` -> `campus_system_settings`**: `setting_id` (`'campus'`), `campus_name`, `default_collection_point`, `normal_tasks_require_verification`, `maintenance_tasks_require_verification`, `allow_anonymous_issue_reports`, `campus_initialized`, `initialized_at`, `updated_by FK`, `updated_at`.

### 4.3 BAUST Cleaning Staffing, Tasks, Attendance, Issues & Waste Collection

- **`cleanerAssignments/{assignmentId}` -> `cleaner_assignments` + `cleaner_assignment_floors` + `cleaner_assignment_areas`**:
  - `cleaner_uid` is nullable (`REFERENCES users(uid) ON DELETE SET NULL`) so unassigned BAUST proposed slots (`assign_ab_gf_f1`, etc.) persist natively before staff onboarding.
  - `floor_ids[]` -> `cleaner_assignment_floors (assignment_id, floor_id)`
  - `area_ids[]` -> `cleaner_assignment_areas (assignment_id, area_id)`
- **`cleaningSchedules/{scheduleId}` -> `cleaning_schedules` + 3 child tables**:
  - `start_time` / `due_time` (`HH:mm` string in Firestore) -> `TIME NOT NULL`
  - `start_date` / `end_date` (`YYYY-MM-DD` string) -> `DATE`
  - `applicable_zone_ids[]` -> `cleaning_schedule_zones`
  - `days_of_week[]` -> `cleaning_schedule_days (day_of_week SMALLINT CHECK (0..6))`
  - `checklist_templates[]` + `checklist_templates_bn[]` -> `cleaning_schedule_checklist_templates (schedule_id, step_order, label, label_bn)`
- **`cleaningTasks/{taskId}` -> `cleaning_tasks` + 4 child tables**:
  - `task_date` -> `DATE`, `start_time`/`due_time` -> `TIME`, `assigned_cleaner_uid FK`, `schedule_id FK`, `status`/`priority`/`task_category` `CHECK` enums.
  - `floor_ids[]` -> `cleaning_task_floors`
  - `area_ids[]` -> `cleaning_task_areas`
  - `bin_ids[]` -> `cleaning_task_bins`
  - `checklist[]` (`TaskChecklistItem`) -> `cleaning_task_checklist_items (task_id, checklist_item_id, label, label_bn, bin_id FK, bin_code, completed, completed_at)`
- **`attendanceWindows/{windowId}` -> `attendance_windows` + 2 junction tables**:
  - `date` -> `window_date DATE`, `opening_time`/`closing_time`/`late_threshold` -> `TIME`, `status CHECK ('scheduled','open','closed')`
  - `applicable_zone_ids[]` -> `attendance_window_zones`
  - `applicable_cleaner_uids[]` -> `attendance_window_cleaners`
- **`attendanceRecords/{recordId}` -> `attendance_records` + `attendance_correction_history`**:
  - Enforces `UNIQUE (window_id, cleaner_uid)` replacing Firestore's string-concatenated doc ID `att_{windowId}_{uid}`.
  - `correction_history[]` -> `attendance_correction_history`.
- **`issueReports/{reportId}` -> `issue_reports` + `issue_report_assigned_cleaners` + `issue_report_action_history`**:
  - Enforces `chk_issue_anonymous_consistency` so anonymous public reports strictly carry `reporter_uid IS NULL`.
  - `assigned_cleaner_uids[]` -> `issue_report_assigned_cleaners`
  - `action_history[]` -> `issue_report_action_history`
- **`wasteCollectionRecords/{recordId}` -> `waste_collection_records`**:
  - Nested fixed-shape 5-boolean `checklist` object (`assigned_bins_checked`, `waste_collected`, `category_recorded`, `transferred_to_collection_point`, `entry_submitted`) flattened into 5 `BOOLEAN NOT NULL` columns (`chk_*`) for zero-join query efficiency and schema strictness.
  - Peer verification security enforced via `chk_waste_collection_no_self_verify` + `trg_waste_collection_verifier_check`.
- **`collectionPointTransfers/{transferId}` -> `collection_point_transfers`**: Direct 1:1 table (`transfer_date DATE`, `quantity > 0`).
- **`maintenanceTasks/{taskId}` -> `maintenance_tasks`**: Direct 1:1 table with `chk_tree_trimming_requires_auth` and `trg_maintenance_safety_gate`.

---

## 5. Nested Data Decomposition Strategy: Relational Child Tables vs. `JSONB` vs. Flattening

| Structure Shape | Decision in PostgreSQL | Justification |
|---|---|---|
| Relational UID reference arrays (`floor_ids`, `area_ids`, `bin_ids`, `member_uids`, `assigned_cleaner_uids`, `roles`) | **Normalized Junction Tables** (`1NF`/`3NF`) | Enables real `FOREIGN KEY` referential integrity, bidirectional indexed lookups, and clean `JOIN`s without array-scan bottlenecks. |
| Typed multi-item object arrays (`checklist`, `compartments`, `action_history`, `review_history`, `correction_history`) | **Normalized Child Tables** (`1:N` with `ON DELETE CASCADE`) | Preserves column-level `NOT NULL`/`CHECK` typing, FKs (e.g., `bin_id`, `waste_category_code`, `corrected_by`), and chronological querying. |
| Fixed 5-boolean checklist object (`wasteCollectionRecords.checklist`) | **Flattened Columns** (`chk_*`) | Shape never varies across records; flattening avoids unnecessary joins while keeping typed booleans. |
| Fixed domain dictionary (`system/config.points_per_kg`) | **Normalized Rate Table** (`system_points_rates`) | Enforces valid waste category names via `CHECK` and integer non-negative point multipliers. |
| Dynamic heterogeneous diagnostic payloads (`auditLogs.metadata`, historical `assigned_station_ids_snap`) | **`JSONB`** (with `GIN` index on `audit_logs.metadata`) | Keys vary freely per audit action type (`window_id`, `shift`, `points_awarded`, etc.); `JSONB` avoids sparse nullable columns while supporting fast key/value indexing. |

---

## 6. Composite Index Mapping (`firestore.indexes.json` -> PostgreSQL)

All 37 composite index definitions in `firestore.indexes.json` were reviewed and mapped:
- Single-field indexes (`uid`, `email`, `zone_code`, `bin_code`, `window_id`, etc.) are automatically satisfied by `PRIMARY KEY` and `UNIQUE` constraints.
- Multi-column composite indexes in `firestore.indexes.json` map 1:1 to multi-column B-Tree indexes in `GreenFest_PostgreSQL_Complete.sql` (e.g., `(assigned_cleaner_uid, status, task_date DESC)`, `(zone_id, status, created_at DESC)`, `(recipient_uid, is_read, created_at DESC)`, `(participant_uid, is_deleted, submitted_at DESC)`).
- Firestore's `array-contains` index on `issueReports.assigned_cleaner_uids` + `status` + `created_at` transforms into a standard B-Tree lookup on `issue_report_assigned_cleaners (cleaner_uid, report_id)` joined to `issue_reports (status, created_at)`.

---

## 7. Security Rules to PostgreSQL Integrity & Concurrency Mapping

| Firestore Rule / Client Transaction Mechanism | PostgreSQL Enforcement Mechanism |
|---|---|
| `isValid*()` schema helper functions in `firestore.rules` | Strict column SQL data types, `NOT NULL`, `CHECK` value/enum/length/regex constraints, and `FOREIGN KEY` constraints |
| `exists(...)` reference validation in `firestore.rules` | `FOREIGN KEY ... REFERENCES ... ON DELETE RESTRICT / CASCADE / SET NULL` |
| Deterministic IDs (`att_{windowId}_{uid}`, `contrib_{id}`) + `!exists(...)` | Natural `UNIQUE` constraints (`uq_attendance_window_cleaner`, `uq_ledger_idempotent_ref`) |
| `allow update, delete: if false;` on `auditLogs` & `rewardLedger` | `BEFORE UPDATE OR DELETE` trigger `fn_prevent_immutable_mutation()` raising a PostgreSQL exception |
| `verified_by != cleaner_uid` & `collection_verification_duty` check on `wasteCollectionRecords` | `CHECK (verified_by IS NULL OR verified_by <> cleaner_uid)` + `trg_waste_collection_verifier_check` |
| `tree_trimming` safety gate in `maintenanceService.ts` | `CHECK (task_type <> 'tree_trimming' OR requires_authorized_personnel = TRUE)` + `trg_maintenance_safety_gate` |
| Optimistic client `runTransaction` in `claimRewardTransaction` & `reviewContributionBySuperAdmin` | ACID SQL `BEGIN ... SELECT ... FOR UPDATE ... UPDATE/INSERT ... COMMIT` with row-level locks |
