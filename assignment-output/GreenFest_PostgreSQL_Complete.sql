-- ============================================================================
-- GreenFest BAUST 2027 (BAUST Campus Cleaning & Waste Management Platform)
-- Complete PostgreSQL 15+ Relational Database Reconstruction Script
-- ============================================================================
-- Source Project Metadata:
--   Firebase Project ID   : utilitarian-dominion-3bpf3
--   Firestore Database ID : ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4
--   Campus Domain         : Bangladesh Army University of Science & Technology
--                           (BAUST), Saidpur
--
-- Scope & Fidelity Note:
--   This DDL + DML reconstruction models all 40 Firestore root collections
--   declared in firebase-blueprint.json & firestore.rules:
--     * Active BAUST Campus Operations tables (Zones, Buildings, Floors, Areas,
--       Dustbins, Waste Categories, Cleaner Assignments, Schedules, Tasks,
--       Attendance Windows & Records, Issue Reports, Stage 1 Waste Collection,
--       Stage 2 Collection Point Transfers, Maintenance Tasks, Settings).
--     * Core RBAC, Onboarding, Announcements, Notifications, and Audit Logs.
--     * Legacy Preserved Recycling & Rewards schema (Stations, Contributions,
--       Teams, Shifts, Legacy Attendance, Reward Catalog/Claims/Ledger, Tickets,
--       Incidents, Inventory, Handovers, QR Tokens, System Config).
--   Firestore-only denormalized routing arrays (staffDirectory/admins,
--   zones/floors/areas.assigned_cleaner_uids) and redundant aggregate caches
--   (publicLeaderboard, publicStats) are replaced with 3NF relational tables
--   and SQL views so PostgreSQL enforces a single source of truth.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECTION 1: DATABASE CREATION & CONNECTION INSTRUCTIONS
-- ----------------------------------------------------------------------------
-- Run Step 1 connected to the default `postgres` maintenance database as a
-- superuser or role with CREATEDB privilege:
--
--   CREATE DATABASE greenfest_baust
--     WITH ENCODING = 'UTF8'
--          TEMPLATE = template0;
--
-- Then connect to the new database before executing Sections 2 onward:
--   \c greenfest_baust
-- ----------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS greenfest;
SET search_path TO greenfest, public;

-- ============================================================================
-- SECTION 2: REUSABLE TRIGGER UTILITY FOR updated_at
-- ============================================================================

CREATE OR REPLACE FUNCTION greenfest.fn_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;

-- ============================================================================
-- SECTION 3: CORE PLATFORM, IDENTITY, RBAC & GOVERNANCE TABLES
-- ============================================================================

-- 1. universities (Firestore: /universities/{universityId})
CREATE TABLE greenfest.universities (
  university_id  VARCHAR(128) PRIMARY KEY,
  name           VARCHAR(140) NOT NULL CHECK (char_length(trim(name)) >= 2),
  short_name     VARCHAR(24)  NOT NULL CHECK (char_length(trim(short_name)) >= 2),
  location       VARCHAR(120) NOT NULL CHECK (char_length(trim(location)) >= 2),
  campus         VARCHAR(120) NOT NULL CHECK (char_length(trim(campus)) >= 2),
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  is_demo_seed   BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id     VARCHAR(64),
  seed_version   INTEGER,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. users (Firestore: /users/{uid})
-- Note: team_id FK is added via ALTER TABLE after `teams` is created to avoid
-- circular dependency between users(team_id) and teams(leader_uid).
CREATE TABLE greenfest.users (
  uid                          VARCHAR(128) PRIMARY KEY CHECK (uid ~ '^[a-zA-Z0-9_-]+$'),
  full_name                    VARCHAR(100) NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email                        VARCHAR(160) NOT NULL UNIQUE,
  phone                        VARCHAR(32),
  university_id                VARCHAR(128) NOT NULL REFERENCES greenfest.universities(university_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  department                   VARCHAR(80)  NOT NULL CHECK (char_length(trim(department)) >= 1),
  student_id                   VARCHAR(40),
  profile_photo_url            VARCHAR(500),
  account_status               VARCHAR(24)  NOT NULL DEFAULT 'pending_verification'
                               CHECK (account_status IN ('active', 'suspended', 'pending_verification')),
  email_verified               BOOLEAN      NOT NULL DEFAULT FALSE,
  total_points                 INTEGER      NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  total_verified_weight        NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (total_verified_weight >= 0),
  approved_contributions_count INTEGER      NOT NULL DEFAULT 0 CHECK (approved_contributions_count >= 0),
  points_updated_at            TIMESTAMPTZ,
  last_claim_id                VARCHAR(128),
  team_id                      VARCHAR(128),
  is_deleted                   BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed                 BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id                   VARCHAR(64),
  seed_version                 INTEGER,
  created_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. user_role_profiles (Firestore: /userRoles/{uid} scalar header)
CREATE TABLE greenfest.user_role_profiles (
  uid          VARCHAR(128) PRIMARY KEY REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  assigned_by  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 4. user_roles (Normalized 1NF from /userRoles/{uid}.roles[])
CREATE TABLE greenfest.user_roles (
  uid         VARCHAR(128) NOT NULL REFERENCES greenfest.user_role_profiles(uid) ON DELETE CASCADE,
  role_name   VARCHAR(24)  NOT NULL CHECK (role_name IN ('participant', 'cleaner', 'volunteer', 'waste_manager', 'admin', 'super_admin')),
  granted_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (uid, role_name)
);

-- 5. teams (Legacy Preserved - Firestore: /teams/{teamId})
CREATE TABLE greenfest.teams (
  team_id                      VARCHAR(128) PRIMARY KEY,
  name                         VARCHAR(80)  NOT NULL CHECK (char_length(trim(name)) >= 2),
  description                  VARCHAR(400),
  university_id                VARCHAR(128) NOT NULL REFERENCES greenfest.universities(university_id) ON DELETE RESTRICT,
  leader_uid                   VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  total_verified_weight        NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (total_verified_weight >= 0),
  total_points                 INTEGER      NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  approved_contributions_count INTEGER      NOT NULL DEFAULT 0 CHECK (approved_contributions_count >= 0),
  is_deleted                   BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed                 BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id                   VARCHAR(64),
  seed_version                 INTEGER,
  created_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE greenfest.users
  ADD CONSTRAINT fk_users_team
  FOREIGN KEY (team_id) REFERENCES greenfest.teams(team_id) ON DELETE SET NULL;

-- 6. team_members (Normalized M:N from /teams/{teamId}.member_uids[])
CREATE TABLE greenfest.team_members (
  team_id    VARCHAR(128) NOT NULL REFERENCES greenfest.teams(team_id) ON DELETE CASCADE,
  member_uid VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  joined_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (team_id, member_uid)
);

-- ============================================================================
-- SECTION 4: BAUST CAMPUS GEOGRAPHY, DUSTBINS & OPERATIONAL SETTINGS (ACTIVE)
-- ============================================================================

-- 7. campus_zones (Firestore: /zones/{zoneId})
-- Note: assigned_cleaner_uids[] is normalized into cleaner_assignments & vw_location_assigned_cleaners.
CREATE TABLE greenfest.campus_zones (
  zone_id               VARCHAR(128) PRIMARY KEY,
  zone_code             VARCHAR(32)  NOT NULL UNIQUE CHECK (char_length(trim(zone_code)) >= 1),
  name                  VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) >= 2),
  name_bn               VARCHAR(140),
  description           VARCHAR(400),
  description_bn        VARCHAR(440),
  has_floors            BOOLEAN      NOT NULL DEFAULT FALSE,
  latitude              NUMERIC(9,6),
  longitude             NUMERIC(9,6),
  is_approximate_coords BOOLEAN      NOT NULL DEFAULT TRUE,
  proposed_cleaner_slots INTEGER     NOT NULL DEFAULT 1 CHECK (proposed_cleaner_slots >= 0),
  active                BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by            VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by            VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 8. campus_buildings (Firestore: /buildings/{buildingId})
CREATE TABLE greenfest.campus_buildings (
  building_id           VARCHAR(128) PRIMARY KEY,
  building_code         VARCHAR(32)  NOT NULL UNIQUE CHECK (char_length(trim(building_code)) >= 1),
  name                  VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) >= 2),
  name_bn               VARCHAR(140),
  zone_id               VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  floor_count           SMALLINT     NOT NULL DEFAULT 1 CHECK (floor_count >= 0),
  description           VARCHAR(400),
  latitude              NUMERIC(9,6),
  longitude             NUMERIC(9,6),
  is_approximate_coords BOOLEAN      NOT NULL DEFAULT TRUE,
  active                BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by            VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by            VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 9. campus_floors (Firestore: /floors/{floorId})
CREATE TABLE greenfest.campus_floors (
  floor_id     VARCHAR(128) PRIMARY KEY,
  floor_code   VARCHAR(24)  NOT NULL CHECK (char_length(trim(floor_code)) >= 1),
  floor_number SMALLINT     NOT NULL CHECK (floor_number >= 0),
  name         VARCHAR(100) NOT NULL CHECK (char_length(trim(name)) >= 2),
  name_bn      VARCHAR(120),
  zone_id      VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  building_id  VARCHAR(128) NOT NULL REFERENCES greenfest.campus_buildings(building_id) ON DELETE RESTRICT,
  active       BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by   VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by   VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (building_id, floor_code),
  UNIQUE (building_id, floor_number)
);

-- 10. campus_areas (Firestore: /areas/{areaId})
CREATE TABLE greenfest.campus_areas (
  area_id     VARCHAR(128) PRIMARY KEY,
  area_code   VARCHAR(32)  NOT NULL UNIQUE CHECK (char_length(trim(area_code)) >= 1),
  name        VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) >= 2),
  name_bn     VARCHAR(140),
  zone_id     VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  building_id VARCHAR(128) REFERENCES greenfest.campus_buildings(building_id) ON DELETE SET NULL,
  floor_id    VARCHAR(128) REFERENCES greenfest.campus_floors(floor_id) ON DELETE SET NULL,
  description VARCHAR(400),
  active      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 11. campus_waste_categories (Firestore: /wasteCategories/{catId})
CREATE TABLE greenfest.campus_waste_categories (
  waste_category_id VARCHAR(128) PRIMARY KEY,
  code              VARCHAR(32)  NOT NULL UNIQUE
                    CHECK (code IN ('organic_compostable', 'recyclable', 'non_recyclable')),
  name              VARCHAR(100) NOT NULL CHECK (char_length(trim(name)) >= 2),
  name_bn           VARCHAR(120),
  description       VARCHAR(400),
  description_bn    VARCHAR(440),
  examples          VARCHAR(400),
  examples_bn       VARCHAR(440),
  handling_note     VARCHAR(400),
  handling_note_bn  VARCHAR(440),
  sort_order        SMALLINT     NOT NULL DEFAULT 1,
  active            BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by        VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by        VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 12. dustbins (Firestore: /dustbins/{binId})
CREATE TABLE greenfest.dustbins (
  bin_id                  VARCHAR(128) PRIMARY KEY,
  bin_code                VARCHAR(40)  NOT NULL UNIQUE CHECK (char_length(trim(bin_code)) >= 2),
  zone_id                 VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  building_id             VARCHAR(128) REFERENCES greenfest.campus_buildings(building_id) ON DELETE SET NULL,
  floor_id                VARCHAR(128) REFERENCES greenfest.campus_floors(floor_id) ON DELETE SET NULL,
  area_id                 VARCHAR(128) REFERENCES greenfest.campus_areas(area_id) ON DELETE SET NULL,
  location_description    VARCHAR(200) NOT NULL CHECK (char_length(trim(location_description)) >= 2),
  location_description_bn VARCHAR(220),
  compartment_mode        VARCHAR(16)  NOT NULL CHECK (compartment_mode IN ('single', 'multi')),
  status                  VARCHAR(24)  NOT NULL DEFAULT 'active'
                          CHECK (status IN ('active', 'damaged', 'missing', 'under_maintenance', 'inactive')),
  active                  BOOLEAN      NOT NULL DEFAULT TRUE,
  notes                   VARCHAR(300),
  created_by              VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by              VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 13. dustbin_compartments (Normalized 1:N from dustbins.compartments[])
CREATE TABLE greenfest.dustbin_compartments (
  bin_id              VARCHAR(128) NOT NULL REFERENCES greenfest.dustbins(bin_id) ON DELETE CASCADE,
  compartment_code    VARCHAR(32)  NOT NULL,
  label               VARCHAR(100) NOT NULL,
  label_bn            VARCHAR(120),
  waste_category_code VARCHAR(32)  NOT NULL REFERENCES greenfest.campus_waste_categories(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  PRIMARY KEY (bin_id, compartment_code)
);

-- 14. campus_system_settings (Firestore: /systemSettings/{settingId})
CREATE TABLE greenfest.campus_system_settings (
  setting_id                            VARCHAR(128) PRIMARY KEY DEFAULT 'campus',
  campus_name                           VARCHAR(140) NOT NULL CHECK (char_length(trim(campus_name)) >= 2),
  default_collection_point              VARCHAR(140) NOT NULL CHECK (char_length(trim(default_collection_point)) >= 2),
  normal_tasks_require_verification     BOOLEAN      NOT NULL DEFAULT FALSE,
  maintenance_tasks_require_verification BOOLEAN     NOT NULL DEFAULT TRUE,
  allow_anonymous_issue_reports         BOOLEAN      NOT NULL DEFAULT TRUE,
  campus_initialized                    BOOLEAN      NOT NULL DEFAULT FALSE,
  initialized_at                        TIMESTAMPTZ,
  updated_by                            VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_at                            TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 15. stations (Legacy Preserved - Firestore: /stations/{stationId})
CREATE TABLE greenfest.stations (
  station_id          VARCHAR(128) PRIMARY KEY,
  name                VARCHAR(100) NOT NULL CHECK (char_length(trim(name)) >= 2),
  code                VARCHAR(24)  NOT NULL UNIQUE CHECK (char_length(trim(code)) >= 2),
  university_id       VARCHAR(128) NOT NULL REFERENCES greenfest.universities(university_id) ON DELETE RESTRICT,
  location_name       VARCHAR(140) NOT NULL CHECK (char_length(trim(location_name)) >= 2),
  latitude            NUMERIC(9,6) NOT NULL,
  longitude           NUMERIC(9,6) NOT NULL,
  operating_status    VARCHAR(20)  NOT NULL DEFAULT 'open'
                      CHECK (operating_status IN ('open', 'busy', 'maintenance', 'closed')),
  is_demo_coordinates BOOLEAN      NOT NULL DEFAULT FALSE,
  is_deleted          BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed        BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id          VARCHAR(64),
  seed_version        INTEGER,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 16. station_accepted_categories (Normalized from stations.accepted_categories[])
CREATE TABLE greenfest.station_accepted_categories (
  station_id     VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE CASCADE,
  waste_category VARCHAR(24)  NOT NULL
                 CHECK (waste_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Other')),
  PRIMARY KEY (station_id, waste_category)
);

-- 17. station_assigned_volunteers (Normalized M:N from stations.assigned_volunteer_uids[])
CREATE TABLE greenfest.station_assigned_volunteers (
  station_id    VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE CASCADE,
  volunteer_uid VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  PRIMARY KEY (station_id, volunteer_uid)
);

-- 18. user_role_stations & 19. user_role_zones (Normalized from /userRoles/{uid})
CREATE TABLE greenfest.user_role_stations (
  uid        VARCHAR(128) NOT NULL REFERENCES greenfest.user_role_profiles(uid) ON DELETE CASCADE,
  station_id VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE CASCADE,
  PRIMARY KEY (uid, station_id)
);

CREATE TABLE greenfest.user_role_zones (
  uid     VARCHAR(128) NOT NULL REFERENCES greenfest.user_role_profiles(uid) ON DELETE CASCADE,
  zone_id VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE CASCADE,
  PRIMARY KEY (uid, zone_id)
);

-- ============================================================================
-- SECTION 5: CLEANER / VOLUNTEER ONBOARDING & ASSIGNMENT ROUTING
-- ============================================================================

-- 20. volunteer_applications (Firestore: /volunteers/{volunteerId})
CREATE TABLE greenfest.volunteer_applications (
  volunteer_id         VARCHAR(128) PRIMARY KEY,
  uid                  VARCHAR(128) NOT NULL UNIQUE REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  display_name         VARCHAR(100) NOT NULL CHECK (char_length(trim(display_name)) >= 2),
  email                VARCHAR(160),
  university_id        VARCHAR(128) NOT NULL REFERENCES greenfest.universities(university_id) ON DELETE RESTRICT,
  department           VARCHAR(80),
  student_id           VARCHAR(40),
  phone                VARCHAR(32),
  motivation           VARCHAR(500),
  preferred_station_id VARCHAR(128), -- may reference campus_zones or legacy stations
  volunteer_status     VARCHAR(16)  NOT NULL DEFAULT 'pending'
                       CHECK (volunteer_status IN ('pending', 'approved', 'rejected', 'suspended')),
  availability         VARCHAR(160) NOT NULL DEFAULT 'Flexible fest schedule',
  reviewed_by          VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  reviewed_by_name     VARCHAR(100),
  reviewed_at          TIMESTAMPTZ,
  rejection_reason     VARCHAR(400),
  is_deleted           BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed         BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id           VARCHAR(64),
  seed_version         INTEGER,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 21. volunteer_review_history (Normalized 1:N from volunteers.review_history[])
CREATE TABLE greenfest.volunteer_review_history (
  review_event_id           BIGSERIAL    PRIMARY KEY,
  volunteer_id              VARCHAR(128) NOT NULL REFERENCES greenfest.volunteer_applications(volunteer_id) ON DELETE CASCADE,
  decision                  VARCHAR(16)  NOT NULL CHECK (decision IN ('applied', 'reapplied', 'approved', 'rejected', 'suspended')),
  reviewed_by               VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  reviewed_by_name          VARCHAR(100) NOT NULL,
  reason                    VARCHAR(500),
  previous_rejection_reason VARCHAR(400),
  assigned_station_ids_snap JSONB,
  event_timestamp           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 22. volunteer_assigned_stations & 23. volunteer_assigned_zones
CREATE TABLE greenfest.volunteer_assigned_stations (
  volunteer_id VARCHAR(128) NOT NULL REFERENCES greenfest.volunteer_applications(volunteer_id) ON DELETE CASCADE,
  station_id   VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE CASCADE,
  PRIMARY KEY (volunteer_id, station_id)
);

CREATE TABLE greenfest.volunteer_assigned_zones (
  volunteer_id VARCHAR(128) NOT NULL REFERENCES greenfest.volunteer_applications(volunteer_id) ON DELETE CASCADE,
  zone_id      VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE CASCADE,
  PRIMARY KEY (volunteer_id, zone_id)
);

-- 24. cleaner_assignments (Firestore: /cleanerAssignments/{assignmentId})
-- Supports both unfilled proposed BAUST staffing slots (cleaner_uid IS NULL) and assigned staff.
CREATE TABLE greenfest.cleaner_assignments (
  assignment_id                VARCHAR(128) PRIMARY KEY,
  slot_label                   VARCHAR(140),
  cleaner_uid                  VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  cleaner_name_snapshot        VARCHAR(100),
  zone_id                      VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  building_id                  VARCHAR(128) REFERENCES greenfest.campus_buildings(building_id) ON DELETE SET NULL,
  assignment_type              VARCHAR(36)  NOT NULL
                               CHECK (assignment_type IN ('primary_zone', 'floor_assignment', 'temporary_duty', 'collection_verification_duty')),
  collection_verification_duty BOOLEAN      NOT NULL DEFAULT FALSE,
  active                       BOOLEAN      NOT NULL DEFAULT TRUE,
  start_date                   DATE         NOT NULL,
  end_date                     DATE,
  notes                        VARCHAR(300),
  created_by                   VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by                   VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_date IS NULL OR end_date >= start_date)
);

-- 25. cleaner_assignment_floors & 26. cleaner_assignment_areas
CREATE TABLE greenfest.cleaner_assignment_floors (
  assignment_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaner_assignments(assignment_id) ON DELETE CASCADE,
  floor_id      VARCHAR(128) NOT NULL REFERENCES greenfest.campus_floors(floor_id) ON DELETE CASCADE,
  PRIMARY KEY (assignment_id, floor_id)
);

CREATE TABLE greenfest.cleaner_assignment_areas (
  assignment_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaner_assignments(assignment_id) ON DELETE CASCADE,
  area_id       VARCHAR(128) NOT NULL REFERENCES greenfest.campus_areas(area_id) ON DELETE CASCADE,
  PRIMARY KEY (assignment_id, area_id)
);

-- ============================================================================
-- SECTION 6: CLEANING SCHEDULES, TASKS, ATTENDANCE, ISSUES, COLLECTION & MAINT
-- ============================================================================

-- 27. cleaning_schedules (Firestore: /cleaningSchedules/{scheduleId})
CREATE TABLE greenfest.cleaning_schedules (
  schedule_id             VARCHAR(128) PRIMARY KEY,
  code                    VARCHAR(40)  NOT NULL UNIQUE CHECK (char_length(trim(code)) >= 2),
  name                    VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) >= 2),
  name_bn                 VARCHAR(140),
  round_type              VARCHAR(16)  NOT NULL CHECK (round_type IN ('morning', 'midday', 'afternoon', 'custom')),
  description             VARCHAR(400),
  description_bn          VARCHAR(440),
  start_time              TIME         NOT NULL,
  due_time                TIME         NOT NULL,
  includes_floor_sweeping BOOLEAN      NOT NULL DEFAULT FALSE,
  start_date              DATE,
  end_date                DATE,
  requires_verification   BOOLEAN      NOT NULL DEFAULT FALSE,
  active                  BOOLEAN      NOT NULL DEFAULT TRUE,
  created_by              VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by              VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 28. cleaning_schedule_zones, 29. cleaning_schedule_days, 30. cleaning_schedule_checklist_templates
CREATE TABLE greenfest.cleaning_schedule_zones (
  schedule_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_schedules(schedule_id) ON DELETE CASCADE,
  zone_id     VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE CASCADE,
  PRIMARY KEY (schedule_id, zone_id)
);

CREATE TABLE greenfest.cleaning_schedule_days (
  schedule_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_schedules(schedule_id) ON DELETE CASCADE,
  day_of_week SMALLINT     NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  PRIMARY KEY (schedule_id, day_of_week)
);

CREATE TABLE greenfest.cleaning_schedule_checklist_templates (
  schedule_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_schedules(schedule_id) ON DELETE CASCADE,
  step_order  SMALLINT     NOT NULL CHECK (step_order >= 1),
  label       VARCHAR(240) NOT NULL,
  label_bn    VARCHAR(260),
  PRIMARY KEY (schedule_id, step_order)
);

-- 31. cleaning_tasks (Firestore: /cleaningTasks/{taskId})
CREATE TABLE greenfest.cleaning_tasks (
  task_id                 VARCHAR(128) PRIMARY KEY,
  title                   VARCHAR(160) NOT NULL CHECK (char_length(trim(title)) >= 2),
  title_bn                VARCHAR(180),
  description             VARCHAR(500),
  task_category           VARCHAR(32)  NOT NULL
                          CHECK (task_category IN (
                            'morning_cleaning', 'midday_cleaning', 'afternoon_cleaning',
                            'bin_cleaning', 'floor_sweeping', 'litter_collection',
                            'waste_transfer', 'maintenance', 'garden_maintenance',
                            'lawn_maintenance', 'tree_trimming', 'inspection', 'other'
                          )),
  round_type              VARCHAR(16)  CHECK (round_type IN ('morning', 'midday', 'afternoon', 'custom')),
  includes_floor_sweeping BOOLEAN      NOT NULL DEFAULT FALSE,
  zone_id                 VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  building_id             VARCHAR(128) REFERENCES greenfest.campus_buildings(building_id) ON DELETE SET NULL,
  assigned_cleaner_uid    VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  assigned_cleaner_name   VARCHAR(100),
  schedule_id             VARCHAR(128) REFERENCES greenfest.cleaning_schedules(schedule_id) ON DELETE SET NULL,
  task_date               DATE         NOT NULL,
  start_time              TIME         NOT NULL,
  due_time                TIME         NOT NULL,
  priority                VARCHAR(12)  NOT NULL DEFAULT 'medium'
                          CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status                  VARCHAR(32)  NOT NULL DEFAULT 'assigned'
                          CHECK (status IN (
                            'scheduled', 'assigned', 'in_progress', 'completed',
                            'verified', 'rejected_for_correction', 'cancelled'
                          )),
  requires_verification   BOOLEAN      NOT NULL DEFAULT FALSE,
  completion_notes        VARCHAR(500),
  cancellation_reason     VARCHAR(300),
  verification_notes      VARCHAR(400),
  verification_status     VARCHAR(16)  CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  created_by              VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  completed_by            VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  verified_by             VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  started_at              TIMESTAMPTZ,
  completed_at            TIMESTAMPTZ,
  verified_at             TIMESTAMPTZ,
  created_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 32..35 Child/Junction Tables for cleaning_tasks
CREATE TABLE greenfest.cleaning_task_floors (
  task_id  VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_tasks(task_id) ON DELETE CASCADE,
  floor_id VARCHAR(128) NOT NULL REFERENCES greenfest.campus_floors(floor_id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, floor_id)
);

CREATE TABLE greenfest.cleaning_task_areas (
  task_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_tasks(task_id) ON DELETE CASCADE,
  area_id VARCHAR(128) NOT NULL REFERENCES greenfest.campus_areas(area_id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, area_id)
);

CREATE TABLE greenfest.cleaning_task_bins (
  task_id VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_tasks(task_id) ON DELETE CASCADE,
  bin_id  VARCHAR(128) NOT NULL REFERENCES greenfest.dustbins(bin_id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, bin_id)
);

CREATE TABLE greenfest.cleaning_task_checklist_items (
  task_id           VARCHAR(128) NOT NULL REFERENCES greenfest.cleaning_tasks(task_id) ON DELETE CASCADE,
  checklist_item_id VARCHAR(64)  NOT NULL,
  label             VARCHAR(240) NOT NULL,
  label_bn          VARCHAR(260),
  bin_id            VARCHAR(128) REFERENCES greenfest.dustbins(bin_id) ON DELETE SET NULL,
  bin_code          VARCHAR(40),
  completed         BOOLEAN      NOT NULL DEFAULT FALSE,
  completed_at      TIMESTAMPTZ,
  PRIMARY KEY (task_id, checklist_item_id)
);

-- 36. attendance_windows (Firestore: /attendanceWindows/{windowId})
CREATE TABLE greenfest.attendance_windows (
  window_id      VARCHAR(128) PRIMARY KEY,
  window_date    DATE         NOT NULL,
  shift          VARCHAR(16)  NOT NULL CHECK (shift IN ('morning', 'midday', 'afternoon', 'custom')),
  title          VARCHAR(120) NOT NULL CHECK (char_length(trim(title)) >= 2),
  title_bn       VARCHAR(140),
  opening_time   TIME         NOT NULL,
  closing_time   TIME         NOT NULL,
  late_threshold TIME         NOT NULL,
  status         VARCHAR(16)  NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'open', 'closed')),
  created_by     VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  updated_by     VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  opened_at      TIMESTAMPTZ,
  closed_at      TIMESTAMPTZ,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 37. attendance_window_zones & 38. attendance_window_cleaners
CREATE TABLE greenfest.attendance_window_zones (
  window_id VARCHAR(128) NOT NULL REFERENCES greenfest.attendance_windows(window_id) ON DELETE CASCADE,
  zone_id   VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE CASCADE,
  PRIMARY KEY (window_id, zone_id)
);

CREATE TABLE greenfest.attendance_window_cleaners (
  window_id   VARCHAR(128) NOT NULL REFERENCES greenfest.attendance_windows(window_id) ON DELETE CASCADE,
  cleaner_uid VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  PRIMARY KEY (window_id, cleaner_uid)
);

-- 39. attendance_records (Firestore: /attendanceRecords/{att_{windowId}_{uid}})
-- Natural UNIQUE(window_id, cleaner_uid) replaces Firestore's deterministic composite ID check.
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

-- 40. attendance_correction_history (Normalized 1:N from attendanceRecords.correction_history[])
CREATE TABLE greenfest.attendance_correction_history (
  correction_id     BIGSERIAL    PRIMARY KEY,
  record_id         VARCHAR(128) NOT NULL REFERENCES greenfest.attendance_records(record_id) ON DELETE CASCADE,
  previous_status   VARCHAR(16)  NOT NULL CHECK (previous_status IN ('pending', 'present', 'late', 'absent', 'excused')),
  next_status       VARCHAR(16)  NOT NULL CHECK (next_status IN ('pending', 'present', 'late', 'absent', 'excused')),
  corrected_by      VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  corrected_by_name VARCHAR(100),
  reason            VARCHAR(400) NOT NULL CHECK (char_length(trim(reason)) >= 3),
  event_timestamp   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 41. issue_reports (Firestore: /issueReports/{reportId})
CREATE TABLE greenfest.issue_reports (
  report_id            VARCHAR(128) PRIMARY KEY,
  zone_id              VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  building_id          VARCHAR(128) REFERENCES greenfest.campus_buildings(building_id) ON DELETE SET NULL,
  floor_id             VARCHAR(128) REFERENCES greenfest.campus_floors(floor_id) ON DELETE SET NULL,
  area_id              VARCHAR(128) REFERENCES greenfest.campus_areas(area_id) ON DELETE SET NULL,
  bin_id               VARCHAR(128) REFERENCES greenfest.dustbins(bin_id) ON DELETE SET NULL,
  bin_code             VARCHAR(40),
  issue_type           VARCHAR(32)  NOT NULL
                       CHECK (issue_type IN (
                         'overflowing_bin', 'litter', 'damaged_bin', 'missing_bin',
                         'cleanliness_issue', 'spill', 'garden_lawn_issue', 'other'
                       )),
  description          VARCHAR(600) NOT NULL CHECK (char_length(trim(description)) >= 5),
  reporter_uid         VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  reporter_name        VARCHAR(100),
  is_anonymous         BOOLEAN      NOT NULL DEFAULT FALSE,
  priority             VARCHAR(12)  NOT NULL DEFAULT 'medium'
                       CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status               VARCHAR(16)  NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open', 'assigned', 'in_progress', 'resolved', 'verified', 'closed', 'reopened')),
  unassigned_for_admin BOOLEAN      NOT NULL DEFAULT FALSE,
  due_date             DATE,
  resolution_notes     VARCHAR(500),
  admin_notes          VARCHAR(500),
  resolved_by          VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  resolved_at          TIMESTAMPTZ,
  verified_by          VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  verified_at          TIMESTAMPTZ,
  is_deleted           BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_issue_anonymous_consistency
    CHECK ((is_anonymous = TRUE AND reporter_uid IS NULL) OR (is_anonymous = FALSE))
);

-- 42. issue_report_assigned_cleaners & 43. issue_report_action_history
CREATE TABLE greenfest.issue_report_assigned_cleaners (
  report_id   VARCHAR(128) NOT NULL REFERENCES greenfest.issue_reports(report_id) ON DELETE CASCADE,
  cleaner_uid VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (report_id, cleaner_uid)
);

CREATE TABLE greenfest.issue_report_action_history (
  action_event_id BIGSERIAL    PRIMARY KEY,
  report_id       VARCHAR(128) NOT NULL REFERENCES greenfest.issue_reports(report_id) ON DELETE CASCADE,
  action          VARCHAR(64)  NOT NULL,
  actor_uid       VARCHAR(128) NOT NULL, -- 'anonymous' allowed for anonymous submission events
  actor_name      VARCHAR(100) NOT NULL,
  status_after    VARCHAR(16)  NOT NULL CHECK (status_after IN ('open', 'assigned', 'in_progress', 'resolved', 'verified', 'closed', 'reopened')),
  note            VARCHAR(500),
  event_timestamp TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 44. waste_collection_records (Stage 1 - Firestore: /wasteCollectionRecords/{recordId})
CREATE TABLE greenfest.waste_collection_records (
  record_id                    VARCHAR(128) PRIMARY KEY,
  cleaner_uid                  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  cleaner_name                 VARCHAR(100),
  zone_id                      VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  collection_date              DATE         NOT NULL,
  round_type                   VARCHAR(16)  NOT NULL CHECK (round_type IN ('morning', 'midday', 'afternoon', 'custom')),
  collection_time              TIME         NOT NULL,
  waste_category_code          VARCHAR(32)  NOT NULL REFERENCES greenfest.campus_waste_categories(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity                     NUMERIC(10,2) CHECK (quantity IS NULL OR quantity >= 0),
  unit                         VARCHAR(24)  NOT NULL CHECK (unit IN ('kg', 'bags', 'containers', 'estimated_volume')),
  destination_collection_point VARCHAR(140) NOT NULL,
  notes                        VARCHAR(400),
  -- Flattened 5-point operational checklist from CollectionChecklistState
  chk_assigned_bins_checked    BOOLEAN      NOT NULL DEFAULT TRUE,
  chk_waste_collected          BOOLEAN      NOT NULL DEFAULT TRUE,
  chk_category_recorded        BOOLEAN      NOT NULL DEFAULT TRUE,
  chk_transferred_to_point     BOOLEAN      NOT NULL DEFAULT TRUE,
  chk_entry_submitted          BOOLEAN      NOT NULL DEFAULT TRUE,
  submission_status            VARCHAR(16)  NOT NULL DEFAULT 'submitted' CHECK (submission_status IN ('submitted')),
  verification_status          VARCHAR(16)  NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'flagged')),
  submitted_by                 VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  verified_by                  VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  verified_by_name             VARCHAR(100),
  verification_notes           VARCHAR(300),
  verifier_assignment_id       VARCHAR(128) REFERENCES greenfest.cleaner_assignments(assignment_id) ON DELETE SET NULL,
  submitted_at                 TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  verified_at                  TIMESTAMPTZ,
  created_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Strict non-self-verification invariant mirrored from firestore.rules
  CONSTRAINT chk_waste_collection_no_self_verify CHECK (verified_by IS NULL OR verified_by <> cleaner_uid)
);

-- 45. collection_point_transfers (Stage 2 - Firestore: /collectionPointTransfers/{transferId})
CREATE TABLE greenfest.collection_point_transfers (
  transfer_id         VARCHAR(128) PRIMARY KEY,
  transfer_date       DATE         NOT NULL,
  waste_category_code VARCHAR(32)  NOT NULL REFERENCES greenfest.campus_waste_categories(code) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity            NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit                VARCHAR(24)  NOT NULL CHECK (unit IN ('kg', 'bags', 'containers', 'estimated_volume')),
  destination         VARCHAR(160) NOT NULL CHECK (char_length(trim(destination)) >= 2),
  transfer_notes      VARCHAR(400),
  responsible_uid     VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  responsible_name    VARCHAR(100) NOT NULL,
  verified_by         VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 46. maintenance_tasks (Firestore: /maintenanceTasks/{taskId})
CREATE TABLE greenfest.maintenance_tasks (
  task_id                       VARCHAR(128) PRIMARY KEY,
  title                         VARCHAR(160) NOT NULL CHECK (char_length(trim(title)) >= 2),
  task_type                     VARCHAR(36)  NOT NULL
                                CHECK (task_type IN (
                                  'tree_trimming', 'lawn_maintenance', 'garden_maintenance',
                                  'leaf_collection', 'outdoor_litter_collection', 'walkway_cleaning',
                                  'bin_repair', 'bin_replacement', 'missing_bin_investigation',
                                  'drain_water_issue', 'general_campus_maintenance', 'other'
                                )),
  zone_id                       VARCHAR(128) NOT NULL REFERENCES greenfest.campus_zones(zone_id) ON DELETE RESTRICT,
  area_id                       VARCHAR(128) REFERENCES greenfest.campus_areas(area_id) ON DELETE SET NULL,
  bin_id                        VARCHAR(128) REFERENCES greenfest.dustbins(bin_id) ON DELETE SET NULL,
  assigned_cleaner_uid          VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  assigned_cleaner_name         VARCHAR(100),
  due_date                      DATE         NOT NULL,
  priority                      VARCHAR(12)  NOT NULL DEFAULT 'medium'
                                CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  instructions                  VARCHAR(600) NOT NULL CHECK (char_length(trim(instructions)) >= 2),
  requires_authorized_personnel BOOLEAN      NOT NULL DEFAULT FALSE,
  requires_verification         BOOLEAN      NOT NULL DEFAULT TRUE,
  status                        VARCHAR(32)  NOT NULL DEFAULT 'assigned'
                                CHECK (status IN (
                                  'scheduled', 'assigned', 'in_progress', 'completed',
                                  'verified', 'rejected_for_correction', 'cancelled',
                                  'requires_authorized_personnel'
                                )),
  completion_notes              VARCHAR(500),
  verification_notes            VARCHAR(400),
  created_by                    VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  completed_by                  VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  verified_by                   VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  started_at                    TIMESTAMPTZ,
  completed_at                  TIMESTAMPTZ,
  verified_at                   TIMESTAMPTZ,
  created_at                    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Safety constraint: tree_trimming ALWAYS requires authorized personnel
  CONSTRAINT chk_tree_trimming_requires_auth
    CHECK (task_type <> 'tree_trimming' OR requires_authorized_personnel = TRUE)
);

-- ============================================================================
-- SECTION 7: ANNOUNCEMENTS, NOTIFICATIONS & IMMUTABLE AUDIT LOGS
-- ============================================================================

-- 47. announcements (Firestore: /announcements/{announcementId})
CREATE TABLE greenfest.announcements (
  announcement_id VARCHAR(128) PRIMARY KEY,
  title           VARCHAR(140) NOT NULL CHECK (char_length(trim(title)) >= 2),
  content         VARCHAR(2000) NOT NULL CHECK (char_length(trim(content)) >= 2),
  audience        VARCHAR(16)  NOT NULL CHECK (audience IN ('all', 'participants', 'cleaners', 'volunteers', 'staff')),
  published_by    VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  published_at    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status          VARCHAR(16)  NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'draft', 'archived')),
  is_deleted      BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed    BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id      VARCHAR(64),
  seed_version    INTEGER,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 48. notifications (Firestore: /notifications/{notif_{eventKey}_{recipientUid}})
CREATE TABLE greenfest.notifications (
  notification_id     VARCHAR(160) PRIMARY KEY,
  recipient_uid       VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  recipient_role      VARCHAR(40),
  actor_uid           VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  actor_name          VARCHAR(100),
  category            VARCHAR(24)  NOT NULL
                      CHECK (category IN (
                        'volunteer_apps', 'contributions', 'rewards', 'governance',
                        'announcements', 'tasks', 'attendance', 'issues',
                        'maintenance', 'collection', 'system'
                      )),
  notification_type   VARCHAR(64)  NOT NULL,
  title               VARCHAR(160) NOT NULL,
  title_bn            VARCHAR(160),
  message             VARCHAR(500) NOT NULL,
  message_bn          VARCHAR(500),
  target_portal       VARCHAR(16)  NOT NULL CHECK (target_portal IN ('participant', 'cleaner', 'volunteer', 'admin', 'public')),
  target_tab          VARCHAR(64),
  zone_id             VARCHAR(128) REFERENCES greenfest.campus_zones(zone_id) ON DELETE SET NULL,
  related_id          VARCHAR(128),
  related_report_id   VARCHAR(128) REFERENCES greenfest.issue_reports(report_id) ON DELETE SET NULL,
  related_task_id     VARCHAR(128) REFERENCES greenfest.cleaning_tasks(task_id) ON DELETE SET NULL,
  related_record_type VARCHAR(64),
  related_collection  VARCHAR(64),
  related_document_id VARCHAR(128),
  is_read             BOOLEAN      NOT NULL DEFAULT FALSE,
  read_at             TIMESTAMPTZ,
  is_demo_seed        BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 49. audit_logs (Firestore: /auditLogs/{auditId} — Append-Only Immutable)
CREATE TABLE greenfest.audit_logs (
  audit_id            VARCHAR(128) PRIMARY KEY,
  actor_uid           VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  actor_email         VARCHAR(160),
  target_uid          VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  action              VARCHAR(80)  NOT NULL,
  entity_type         VARCHAR(60)  NOT NULL,
  entity_id           VARCHAR(128) NOT NULL,
  related_document_id VARCHAR(128),
  old_value           VARCHAR(300),
  new_value           VARCHAR(300),
  reason              VARCHAR(400),
  description         VARCHAR(500) NOT NULL,
  metadata            JSONB,
  event_timestamp     TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- SECTION 8: LEGACY PRESERVED RECYCLING, SHIFTS & REWARDS MODULES
-- ============================================================================
-- Preserved in firestore.rules, firebase-blueprint.json, firestore.indexes.json,
-- and src/services/firestore/*Service.ts for historical data integrity.

-- 50. contributions (Firestore: /contributions/{contributionId})
CREATE TABLE greenfest.contributions (
  contribution_id           VARCHAR(128) PRIMARY KEY,
  participant_uid           VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  participant_name_snapshot VARCHAR(100) NOT NULL,
  university_id             VARCHAR(128) NOT NULL REFERENCES greenfest.universities(university_id) ON DELETE RESTRICT,
  department                VARCHAR(80),
  team_id                   VARCHAR(128) REFERENCES greenfest.teams(team_id) ON DELETE SET NULL,
  station_id                VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE RESTRICT,
  waste_category            VARCHAR(24)  NOT NULL CHECK (waste_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Other')),
  verified_category         VARCHAR(24)  CHECK (verified_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Other')),
  estimated_weight          NUMERIC(10,2) NOT NULL CHECK (estimated_weight > 0),
  claimed_weight            NUMERIC(10,2) CHECK (claimed_weight IS NULL OR claimed_weight > 0),
  verified_weight           NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (verified_weight >= 0),
  unit                      VARCHAR(8)   NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg')),
  description               VARCHAR(400),
  evidence_url              VARCHAR(500),
  submission_status         VARCHAR(16)  NOT NULL DEFAULT 'submitted' CHECK (submission_status IN ('submitted', 'cancelled')),
  verification_status       VARCHAR(16)  NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected', 'flagged')),
  status                    VARCHAR(32)  NOT NULL DEFAULT 'pending_volunteer_verification'
                            CHECK (status IN (
                              'pending_volunteer_verification', 'pending_admin_review',
                              'rejected_by_volunteer', 'approved',
                              'rejected_by_admin', 'returned_for_reverification'
                            )),
  verified_by               VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  verified_by_name          VARCHAR(100),
  verification_notes        VARCHAR(400),
  submitted_at              TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  verified_at               TIMESTAMPTZ,
  approved_by               VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  approved_by_name          VARCHAR(100),
  approved_at               TIMESTAMPTZ,
  rejected_by               VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  rejected_by_name          VARCHAR(100),
  rejected_at               TIMESTAMPTZ,
  rejection_reason          VARCHAR(400),
  returned_by               VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  returned_by_name          VARCHAR(100),
  returned_at               TIMESTAMPTZ,
  return_reason             VARCHAR(400),
  points_awarded            INTEGER      NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  is_deleted                BOOLEAN      NOT NULL DEFAULT FALSE,
  deleted_at                TIMESTAMPTZ,
  deleted_by                VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  deletion_reason           VARCHAR(240),
  is_demo_seed              BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id                VARCHAR(64),
  seed_version              INTEGER,
  created_at                TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at                TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Prevent self-verification / self-approval
  CONSTRAINT chk_contrib_no_self_verify  CHECK (verified_by IS NULL OR verified_by <> participant_uid),
  CONSTRAINT chk_contrib_no_self_approve CHECK (approved_by IS NULL OR approved_by <> participant_uid)
);

-- 51. contribution_action_history (Normalized 1:N from contributions.action_history[])
CREATE TABLE greenfest.contribution_action_history (
  action_id       BIGSERIAL    PRIMARY KEY,
  contribution_id VARCHAR(128) NOT NULL REFERENCES greenfest.contributions(contribution_id) ON DELETE CASCADE,
  action          VARCHAR(32)  NOT NULL
                  CHECK (action IN (
                    'submitted', 'volunteer_verified', 'volunteer_rejected',
                    'admin_approved', 'admin_rejected', 'admin_returned',
                    'soft_deleted', 'restored'
                  )),
  actor_uid       VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  actor_name      VARCHAR(100) NOT NULL,
  actor_role      VARCHAR(32)  NOT NULL,
  status_after    VARCHAR(32)  NOT NULL,
  note            VARCHAR(400),
  verified_weight NUMERIC(10,2),
  waste_category  VARCHAR(24),
  points_awarded  INTEGER,
  event_timestamp TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 52. legacy_shifts (Firestore: /shifts/{shiftId})
CREATE TABLE greenfest.legacy_shifts (
  shift_id      VARCHAR(128) PRIMARY KEY,
  station_id    VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE RESTRICT,
  station_name  VARCHAR(100),
  university_id VARCHAR(128) NOT NULL REFERENCES greenfest.universities(university_id) ON DELETE RESTRICT,
  start_time    TIMESTAMPTZ  NOT NULL,
  end_time      TIMESTAMPTZ  NOT NULL,
  shift_status  VARCHAR(16)  NOT NULL DEFAULT 'scheduled' CHECK (shift_status IN ('scheduled', 'active', 'completed', 'cancelled')),
  created_by    VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  is_deleted    BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed  BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id    VARCHAR(64),
  seed_version  INTEGER,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_time > start_time)
);

-- 53. legacy_shift_volunteers (Normalized M:N from shifts.volunteer_uids[])
CREATE TABLE greenfest.legacy_shift_volunteers (
  shift_id      VARCHAR(128) NOT NULL REFERENCES greenfest.legacy_shifts(shift_id) ON DELETE CASCADE,
  volunteer_uid VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE CASCADE,
  PRIMARY KEY (shift_id, volunteer_uid)
);

-- 54. legacy_attendance (Firestore: /attendance/{attendanceId})
CREATE TABLE greenfest.legacy_attendance (
  attendance_id     VARCHAR(128) PRIMARY KEY,
  volunteer_uid     VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  volunteer_name    VARCHAR(100),
  shift_id          VARCHAR(128) NOT NULL REFERENCES greenfest.legacy_shifts(shift_id) ON DELETE RESTRICT,
  station_id        VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE RESTRICT,
  check_in          TIMESTAMPTZ,
  check_out         TIMESTAMPTZ,
  attendance_status VARCHAR(16)  NOT NULL CHECK (attendance_status IN ('checked_in', 'checked_out', 'absent')),
  recorded_by       VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  is_demo_seed      BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id        VARCHAR(64),
  seed_version      INTEGER,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 55. reward_catalog (Firestore: /rewardCatalog/{rewardId})
CREATE TABLE greenfest.reward_catalog (
  reward_id          VARCHAR(128) PRIMARY KEY,
  name               VARCHAR(100) NOT NULL CHECK (char_length(trim(name)) >= 2),
  description        VARCHAR(400),
  points_required    INTEGER      NOT NULL CHECK (points_required > 0),
  available_quantity INTEGER      NOT NULL CHECK (available_quantity >= 0),
  image_url          VARCHAR(500),
  is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
  is_deleted         BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed       BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id         VARCHAR(64),
  seed_version       INTEGER,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 56. reward_claims (Firestore: /rewardClaims/{claimId})
CREATE TABLE greenfest.reward_claims (
  claim_id         VARCHAR(128) PRIMARY KEY,
  participant_uid  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  participant_name VARCHAR(100),
  reward_id        VARCHAR(128) NOT NULL REFERENCES greenfest.reward_catalog(reward_id) ON DELETE RESTRICT,
  reward_name      VARCHAR(100),
  points_spent     INTEGER      NOT NULL CHECK (points_spent > 0),
  claim_status     VARCHAR(16)  NOT NULL DEFAULT 'pending' CHECK (claim_status IN ('pending', 'approved', 'rejected', 'fulfilled')),
  claimed_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_by     VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  processed_at     TIMESTAMPTZ,
  notes            VARCHAR(300),
  is_demo_seed     BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id       VARCHAR(64),
  seed_version     INTEGER,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 57. reward_ledger (Firestore: /rewardLedger/{ledgerId} — Append-Only Immutable)
-- UNIQUE(reference_type, reference_id, transaction_type) replaces Firestore's
-- deterministic doc IDs (contrib_{id}, {claimId}, refund_{claimId}) to guarantee
-- idempotent single-minting and single-refunding.
CREATE TABLE greenfest.reward_ledger (
  ledger_id        VARCHAR(128) PRIMARY KEY,
  participant_uid  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  transaction_type VARCHAR(16)  NOT NULL CHECK (transaction_type IN ('earn', 'spend', 'refund', 'adjustment')),
  points           INTEGER      NOT NULL CHECK (points >= 0),
  reference_type   VARCHAR(24)  NOT NULL CHECK (reference_type IN ('contribution', 'reward_claim', 'admin_adjustment')),
  reference_id     VARCHAR(128) NOT NULL,
  description      VARCHAR(300) NOT NULL,
  approved_by      VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  approved_by_name VARCHAR(100),
  is_demo_seed     BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id       VARCHAR(64),
  seed_version     INTEGER,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_ledger_idempotent_ref UNIQUE (reference_type, reference_id, transaction_type)
);

-- 58. support_tickets (Firestore: /tickets/{ticketId})
CREATE TABLE greenfest.support_tickets (
  ticket_id        VARCHAR(128) PRIMARY KEY,
  created_by       VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  creator_name     VARCHAR(100),
  subject          VARCHAR(140) NOT NULL CHECK (char_length(trim(subject)) >= 3),
  description      VARCHAR(1500) NOT NULL CHECK (char_length(trim(description)) >= 5),
  category         VARCHAR(20)  NOT NULL CHECK (category IN ('contribution', 'rewards', 'station', 'account', 'other')),
  status           VARCHAR(16)  NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  assigned_to      VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  resolution_notes VARCHAR(500),
  is_deleted       BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed     BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id       VARCHAR(64),
  seed_version     INTEGER,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 59. incidents (Legacy Station Incidents - Firestore: /incidents/{incidentId})
CREATE TABLE greenfest.incidents (
  incident_id      VARCHAR(128) PRIMARY KEY,
  reported_by      VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  reporter_name    VARCHAR(100),
  station_id       VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE RESTRICT,
  station_name     VARCHAR(100),
  incident_type    VARCHAR(20)  NOT NULL CHECK (incident_type IN ('overflow', 'contamination', 'equipment', 'safety', 'other')),
  description      VARCHAR(1000) NOT NULL CHECK (char_length(trim(description)) >= 5),
  severity         VARCHAR(16)  NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status           VARCHAR(16)  NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved')),
  resolved_by      VARCHAR(128) REFERENCES greenfest.users(uid) ON DELETE SET NULL,
  resolution_notes VARCHAR(500),
  is_deleted       BOOLEAN      NOT NULL DEFAULT FALSE,
  is_demo_seed     BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id       VARCHAR(64),
  seed_version     INTEGER,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 60. station_inventory (Firestore: /inventory/{inventoryId})
CREATE TABLE greenfest.station_inventory (
  inventory_id    VARCHAR(128) PRIMARY KEY,
  station_id      VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE RESTRICT,
  station_name    VARCHAR(100),
  waste_category  VARCHAR(24)  NOT NULL CHECK (waste_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Other')),
  current_weight  NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (current_weight >= 0),
  unit            VARCHAR(8)   NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg')),
  last_updated_by VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  is_demo_seed    BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id      VARCHAR(64),
  seed_version    INTEGER,
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (station_id, waste_category)
);

-- 61. handovers (Firestore: /handovers/{handoverId})
CREATE TABLE greenfest.handovers (
  handover_id     VARCHAR(128) PRIMARY KEY,
  station_id      VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE RESTRICT,
  station_name    VARCHAR(100),
  waste_category  VARCHAR(24)  NOT NULL CHECK (waste_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Other')),
  weight          NUMERIC(10,2) NOT NULL CHECK (weight > 0),
  unit            VARCHAR(8)   NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg')),
  received_by     VARCHAR(120) NOT NULL,
  handed_over_by  VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  handover_status VARCHAR(16)  NOT NULL DEFAULT 'pending' CHECK (handover_status IN ('pending', 'completed', 'cancelled')),
  handover_date   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  notes           VARCHAR(400),
  is_demo_seed    BOOLEAN      NOT NULL DEFAULT FALSE,
  dataset_id      VARCHAR(64),
  seed_version    INTEGER,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 62. qr_tokens (Firestore: /qrTokens/{tokenId})
CREATE TABLE greenfest.qr_tokens (
  token_id     VARCHAR(128) PRIMARY KEY,
  station_id   VARCHAR(128) NOT NULL REFERENCES greenfest.stations(station_id) ON DELETE CASCADE,
  station_code VARCHAR(24),
  created_by   VARCHAR(128) NOT NULL REFERENCES greenfest.users(uid) ON DELETE RESTRICT,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  expires_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 63. system_config (Firestore: /system/{configId}) & 64. system_points_rates
CREATE TABLE greenfest.system_config (
  config_id       VARCHAR(64) PRIMARY KEY DEFAULT 'config',
  active_dataset  VARCHAR(64) NOT NULL DEFAULT 'baust_live',
  seed_version    INTEGER     NOT NULL DEFAULT 1,
  demo_seeded     BOOLEAN     NOT NULL DEFAULT FALSE,
  platform_status VARCHAR(16) NOT NULL DEFAULT 'operational' CHECK (platform_status IN ('operational', 'maintenance')),
  rounding_mode   VARCHAR(12) NOT NULL DEFAULT 'round' CHECK (rounding_mode IN ('round', 'floor', 'ceil')),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE greenfest.system_points_rates (
  config_id      VARCHAR(64) NOT NULL REFERENCES greenfest.system_config(config_id) ON DELETE CASCADE,
  waste_category VARCHAR(24) NOT NULL CHECK (waste_category IN ('Plastic', 'Paper', 'Metal', 'Glass', 'Organic', 'E-waste', 'Other')),
  points_per_kg  INTEGER     NOT NULL CHECK (points_per_kg >= 0),
  PRIMARY KEY (config_id, waste_category)
);

-- ============================================================================
-- SECTION 9: INDEXES (INCLUDING COMPOSITE INDEXES FROM firestore.indexes.json)
-- ============================================================================

-- Active BAUST Campus Operations indexes
CREATE INDEX idx_cleaning_tasks_cleaner_date        ON greenfest.cleaning_tasks (assigned_cleaner_uid, task_date DESC);
CREATE INDEX idx_cleaning_tasks_cleaner_status_date ON greenfest.cleaning_tasks (assigned_cleaner_uid, status, task_date DESC);
CREATE INDEX idx_cleaning_tasks_zone_status_date    ON greenfest.cleaning_tasks (zone_id, status, task_date DESC);

CREATE INDEX idx_issue_reports_deleted_created      ON greenfest.issue_reports (is_deleted, created_at DESC);
CREATE INDEX idx_issue_reports_reporter_created     ON greenfest.issue_reports (reporter_uid, created_at DESC);
CREATE INDEX idx_issue_reports_zone_status_created  ON greenfest.issue_reports (zone_id, status, created_at DESC);
CREATE INDEX idx_issue_assigned_cleaner_lookup      ON greenfest.issue_report_assigned_cleaners (cleaner_uid, report_id);

CREATE INDEX idx_attendance_records_cleaner_date    ON greenfest.attendance_records (cleaner_uid, attendance_date DESC);
CREATE INDEX idx_attendance_records_window_cleaner  ON greenfest.attendance_records (window_id, cleaner_uid);

CREATE INDEX idx_waste_collection_cleaner_date      ON greenfest.waste_collection_records (cleaner_uid, collection_date DESC);
CREATE INDEX idx_waste_collection_zone_date         ON greenfest.waste_collection_records (zone_id, collection_date DESC);
CREATE INDEX idx_collection_transfers_date          ON greenfest.collection_point_transfers (transfer_date DESC);

CREATE INDEX idx_maintenance_cleaner_status_due     ON greenfest.maintenance_tasks (assigned_cleaner_uid, status, due_date ASC);
CREATE INDEX idx_cleaner_assignments_cleaner_active ON greenfest.cleaner_assignments (cleaner_uid, active);
CREATE INDEX idx_dustbins_zone_floor_area           ON greenfest.dustbins (zone_id, floor_id, area_id, status);

-- Core RBAC, Notifications, Announcements & Audit Logs indexes
CREATE INDEX idx_notifications_recipient_created    ON greenfest.notifications (recipient_uid, created_at DESC);
CREATE INDEX idx_notifications_recipient_read       ON greenfest.notifications (recipient_uid, is_read, created_at DESC);
CREATE INDEX idx_announcements_status_del_pub       ON greenfest.announcements (status, is_deleted, published_at DESC);
CREATE INDEX idx_audit_logs_timestamp               ON greenfest.audit_logs (event_timestamp DESC);
CREATE INDEX idx_audit_logs_entity                  ON greenfest.audit_logs (entity_type, entity_id);
CREATE INDEX idx_audit_logs_metadata_gin            ON greenfest.audit_logs USING GIN (metadata);

-- Legacy Preserved Modules indexes (mirroring firestore.indexes.json)
CREATE INDEX idx_contrib_participant_del_sub        ON greenfest.contributions (participant_uid, is_deleted, submitted_at DESC);
CREATE INDEX idx_contrib_del_sub                    ON greenfest.contributions (is_deleted, submitted_at DESC);
CREATE INDEX idx_contrib_station_vstatus_sub        ON greenfest.contributions (station_id, verification_status, submitted_at DESC);
CREATE INDEX idx_contrib_station_status_sub         ON greenfest.contributions (station_id, status, submitted_at DESC);
CREATE INDEX idx_contrib_status_del_sub             ON greenfest.contributions (status, is_deleted, submitted_at DESC);
CREATE INDEX idx_contrib_verified_by_at             ON greenfest.contributions (verified_by, verified_at DESC);

CREATE INDEX idx_reward_catalog_del_pts             ON greenfest.reward_catalog (is_deleted, points_required ASC);
CREATE INDEX idx_reward_ledger_participant_created  ON greenfest.reward_ledger (participant_uid, created_at DESC);
CREATE INDEX idx_reward_claims_participant_claimed  ON greenfest.reward_claims (participant_uid, claimed_at DESC);
CREATE INDEX idx_teams_del_pts                      ON greenfest.teams (is_deleted, total_points DESC);
CREATE INDEX idx_stations_uni_del_name              ON greenfest.stations (university_id, is_deleted, name ASC);
CREATE INDEX idx_tickets_creator_created            ON greenfest.support_tickets (created_by, created_at DESC);
CREATE INDEX idx_legacy_attendance_vol_created      ON greenfest.legacy_attendance (volunteer_uid, created_at DESC);

-- ============================================================================
-- SECTION 10: TRIGGERS FOR IMMUTABILITY & DOMAIN INVARIANTS
-- ============================================================================

-- Attach updated_at triggers to mutable operational tables
CREATE TRIGGER trg_users_updated_at                   BEFORE UPDATE ON greenfest.users                   FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_campus_zones_updated_at            BEFORE UPDATE ON greenfest.campus_zones            FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_campus_buildings_updated_at        BEFORE UPDATE ON greenfest.campus_buildings        FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_campus_floors_updated_at           BEFORE UPDATE ON greenfest.campus_floors           FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_campus_areas_updated_at            BEFORE UPDATE ON greenfest.campus_areas            FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_dustbins_updated_at                BEFORE UPDATE ON greenfest.dustbins                FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_cleaner_assignments_updated_at     BEFORE UPDATE ON greenfest.cleaner_assignments     FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_cleaning_schedules_updated_at      BEFORE UPDATE ON greenfest.cleaning_schedules      FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_cleaning_tasks_updated_at          BEFORE UPDATE ON greenfest.cleaning_tasks          FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_attendance_windows_updated_at      BEFORE UPDATE ON greenfest.attendance_windows      FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_attendance_records_updated_at      BEFORE UPDATE ON greenfest.attendance_records      FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_issue_reports_updated_at           BEFORE UPDATE ON greenfest.issue_reports           FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_waste_collection_updated_at        BEFORE UPDATE ON greenfest.waste_collection_records FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_collection_transfers_updated_at    BEFORE UPDATE ON greenfest.collection_point_transfers FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();
CREATE TRIGGER trg_maintenance_tasks_updated_at       BEFORE UPDATE ON greenfest.maintenance_tasks       FOR EACH ROW EXECUTE FUNCTION greenfest.fn_touch_updated_at();

-- Trigger 1: Append-only immutability on audit_logs & reward_ledger
CREATE OR REPLACE FUNCTION greenfest.fn_prevent_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is append-only; % operations are prohibited.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON greenfest.audit_logs
  FOR EACH ROW EXECUTE FUNCTION greenfest.fn_prevent_immutable_mutation();

CREATE TRIGGER trg_reward_ledger_immutable
  BEFORE UPDATE OR DELETE ON greenfest.reward_ledger
  FOR EACH ROW EXECUTE FUNCTION greenfest.fn_prevent_immutable_mutation();

-- Trigger 2: Tree-trimming / Authorized Personnel Maintenance Safety Gate
-- Reproduces src/services/firestore/maintenanceService.ts createMaintenanceTask() logic
CREATE OR REPLACE FUNCTION greenfest.fn_enforce_maintenance_safety_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.task_type = 'tree_trimming' THEN
    NEW.requires_authorized_personnel := TRUE;
  END IF;

  IF NEW.requires_authorized_personnel = TRUE AND NEW.assigned_cleaner_uid IS NULL THEN
    NEW.status := 'requires_authorized_personnel';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_maintenance_safety_gate
  BEFORE INSERT OR UPDATE ON greenfest.maintenance_tasks
  FOR EACH ROW EXECUTE FUNCTION greenfest.fn_enforce_maintenance_safety_gate();

-- Trigger 3: Waste Collection Peer Verifier Duty Validation
-- Reproduces firestore.rules check on wasteCollectionRecords update
CREATE OR REPLACE FUNCTION greenfest.fn_validate_waste_collection_verifier()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_valid_verifier BOOLEAN;
BEGIN
  IF NEW.verified_by IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.verified_by IS DISTINCT FROM NEW.verified_by) THEN
    IF NEW.verified_by = NEW.cleaner_uid THEN
      RAISE EXCEPTION 'Self-verification of waste collection records is strictly prohibited.';
    END IF;

    -- Either an Admin verifies, or a Cleaner holds active collection_verification_duty
    SELECT EXISTS (
      SELECT 1 FROM greenfest.user_roles ur
      WHERE ur.uid = NEW.verified_by AND ur.role_name IN ('admin', 'super_admin')
    )
    OR EXISTS (
      SELECT 1 FROM greenfest.cleaner_assignments ca
      WHERE ca.assignment_id = NEW.verifier_assignment_id
        AND ca.cleaner_uid = NEW.verified_by
        AND ca.active = TRUE
        AND ca.collection_verification_duty = TRUE
    )
    INTO v_valid_verifier;

    IF NOT v_valid_verifier THEN
      RAISE EXCEPTION 'Verifier % lacks Admin role or active collection_verification_duty assignment.', NEW.verified_by;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_waste_collection_verifier_check
  BEFORE INSERT OR UPDATE ON greenfest.waste_collection_records
  FOR EACH ROW EXECUTE FUNCTION greenfest.fn_validate_waste_collection_verifier();

-- ============================================================================
-- SECTION 11: RELATIONAL VIEWS (REPLACING DENORMALIZED FIRESTORE CACHES)
-- ============================================================================

-- View 1: Replaces Firestore /staffDirectory/admins document
CREATE OR REPLACE VIEW greenfest.vw_staff_directory_admins AS
SELECT
  u.uid,
  u.full_name,
  u.email,
  ARRAY_AGG(ur.role_name ORDER BY ur.role_name) AS admin_roles
FROM greenfest.users u
JOIN greenfest.user_roles ur ON ur.uid = u.uid
WHERE u.is_deleted = FALSE
  AND u.account_status = 'active'
  AND ur.role_name IN ('admin', 'super_admin')
GROUP BY u.uid, u.full_name, u.email;

-- View 2: Replaces denormalized assigned_cleaner_uids[] on zones, floors, areas
CREATE OR REPLACE VIEW greenfest.vw_location_assigned_cleaners AS
SELECT
  ca.zone_id,
  cz.zone_code,
  caf.floor_id,
  caa.area_id,
  ca.assignment_id,
  ca.cleaner_uid,
  u.full_name AS cleaner_name,
  ca.assignment_type,
  ca.collection_verification_duty
FROM greenfest.cleaner_assignments ca
JOIN greenfest.campus_zones cz ON cz.zone_id = ca.zone_id
LEFT JOIN greenfest.users u ON u.uid = ca.cleaner_uid
LEFT JOIN greenfest.cleaner_assignment_floors caf ON caf.assignment_id = ca.assignment_id
LEFT JOIN greenfest.cleaner_assignment_areas caa ON caa.assignment_id = ca.assignment_id
WHERE ca.active = TRUE
  AND ca.cleaner_uid IS NOT NULL;

-- View 3: Replaces legacy /publicLeaderboard/{entryId} materialized cache
CREATE OR REPLACE VIEW greenfest.vw_public_leaderboard AS
SELECT
  u.uid AS participant_uid,
  u.full_name AS display_name,
  u.university_id,
  u.department,
  u.team_id,
  t.name AS team_name,
  u.total_points AS points,
  u.total_verified_weight AS verified_weight,
  u.approved_contributions_count AS verified_count,
  u.points_updated_at,
  u.is_demo_seed
FROM greenfest.users u
JOIN greenfest.user_roles ur ON ur.uid = u.uid AND ur.role_name = 'participant'
LEFT JOIN greenfest.teams t ON t.team_id = u.team_id
WHERE u.is_deleted = FALSE
  AND u.account_status = 'active'
  AND u.total_points > 0
ORDER BY u.total_points DESC, u.total_verified_weight DESC, u.points_updated_at ASC NULLS LAST;

-- View 4: Replaces legacy /publicStats/global aggregate document
CREATE OR REPLACE VIEW greenfest.vw_public_stats AS
SELECT
  (SELECT COUNT(*) FROM greenfest.user_roles ur JOIN greenfest.users u ON u.uid = ur.uid
   WHERE ur.role_name = 'participant' AND u.is_deleted = FALSE AND u.is_demo_seed = FALSE) AS total_participants,
  (SELECT COUNT(*) FROM greenfest.volunteer_applications va
   WHERE va.volunteer_status = 'approved' AND va.is_deleted = FALSE AND va.is_demo_seed = FALSE) AS total_volunteers,
  (SELECT COALESCE(SUM(verified_weight), 0) FROM greenfest.contributions
   WHERE status = 'approved' AND is_deleted = FALSE AND is_demo_seed = FALSE) AS total_verified_weight,
  (SELECT COUNT(*) FROM greenfest.contributions
   WHERE is_deleted = FALSE AND is_demo_seed = FALSE) AS total_contributions,
  (SELECT COALESCE(SUM(points_awarded), 0) FROM greenfest.contributions
   WHERE status = 'approved' AND is_deleted = FALSE AND is_demo_seed = FALSE) AS total_points_awarded,
  (SELECT COUNT(*) FROM greenfest.stations WHERE is_deleted = FALSE) AS total_stations,
  (SELECT COUNT(*) FROM greenfest.campus_zones WHERE active = TRUE) AS total_active_campus_zones,
  (SELECT COUNT(*) FROM greenfest.dustbins WHERE active = TRUE) AS total_active_dustbins;

-- View 5: BAUST Daily Zone Task Completion Summary
CREATE OR REPLACE VIEW greenfest.vw_daily_task_completion_summary AS
SELECT
  ct.task_date,
  cz.zone_code,
  cz.name AS zone_name,
  COUNT(*) FILTER (WHERE ct.status <> 'cancelled') AS total_tasks,
  COUNT(*) FILTER (WHERE ct.status IN ('completed', 'verified')) AS completed_or_verified_tasks,
  COUNT(*) FILTER (WHERE ct.status = 'verified') AS verified_tasks,
  ROUND(
    100.0 * COUNT(*) FILTER (WHERE ct.status IN ('completed', 'verified'))
    / NULLIF(COUNT(*) FILTER (WHERE ct.status <> 'cancelled'), 0),
    2
  ) AS completion_rate_pct
FROM greenfest.cleaning_tasks ct
JOIN greenfest.campus_zones cz ON cz.zone_id = ct.zone_id
GROUP BY ct.task_date, cz.zone_code, cz.name;

-- View 6: BAUST Stage 1 vs Stage 2 Waste Reconciliation
CREATE OR REPLACE VIEW greenfest.vw_waste_collection_reconciliation AS
WITH stage1 AS (
  SELECT
    collection_date AS op_date,
    waste_category_code,
    unit,
    SUM(COALESCE(quantity, 0)) AS stage1_collected_qty,
    COUNT(*) AS stage1_log_count,
    COUNT(*) FILTER (WHERE verification_status = 'verified') AS stage1_verified_count
  FROM greenfest.waste_collection_records
  GROUP BY collection_date, waste_category_code, unit
),
stage2 AS (
  SELECT
    transfer_date AS op_date,
    waste_category_code,
    unit,
    SUM(quantity) AS stage2_transferred_qty,
    COUNT(*) AS stage2_transfer_count
  FROM greenfest.collection_point_transfers
  GROUP BY transfer_date, waste_category_code, unit
)
SELECT
  COALESCE(s1.op_date, s2.op_date) AS operation_date,
  COALESCE(s1.waste_category_code, s2.waste_category_code) AS waste_category_code,
  COALESCE(s1.unit, s2.unit) AS unit,
  COALESCE(s1.stage1_collected_qty, 0) AS stage1_collected_qty,
  COALESCE(s1.stage1_log_count, 0) AS stage1_log_count,
  COALESCE(s1.stage1_verified_count, 0) AS stage1_verified_count,
  COALESCE(s2.stage2_transferred_qty, 0) AS stage2_transferred_qty,
  COALESCE(s2.stage2_transfer_count, 0) AS stage2_transfer_count
FROM stage1 s1
FULL OUTER JOIN stage2 s2
  ON s1.op_date = s2.op_date
 AND s1.waste_category_code = s2.waste_category_code
 AND s1.unit = s2.unit;

-- ============================================================================
-- SECTION 12: COHERENT BAUST CAMPUS & LEGACY SAMPLE DATASET (DML INSERTS)
-- ============================================================================
-- Representative relational sample data strictly grounded in utils/campusOps.ts
-- (BAUST Saidpur 5 zones, 4 buildings, 6 AB floors, 11 areas, sample dustbins,
-- 3 waste categories, 3 daily rounds, 7 proposed cleaner slots) + realistic
-- user/workflow scenarios. Clearly synthetic test fixtures for academic SQL use.

INSERT INTO greenfest.universities (university_id, name, short_name, location, campus, is_active, is_demo_seed)
VALUES
  ('baust', 'Bangladesh Army University of Science and Technology (BAUST)', 'BAUST', 'Saidpur, Nilphamari', 'Saidpur Main Campus', TRUE, FALSE);

-- Users: Super Admin (matches BOOTSTRAPPED_SUPER_ADMIN_EMAIL in src/constants/points.ts),
-- Campus Admin, 3 Approved Cleaners, 1 Pending Cleaner Applicant, 2 Participants
INSERT INTO greenfest.users (uid, full_name, email, phone, university_id, department, student_id, account_status, email_verified, total_points, total_verified_weight, approved_contributions_count)
VALUES
  ('uid_superadmin_01', 'Platform Super Admin',  'www.gamingstsr1000@gmail.com', '+8801700000001', 'baust', 'Administration', 'ADMIN-001',   'active', TRUE,   0,   0.00, 0),
  ('uid_admin_02',      'Tariqul Islam',         'tariqul.admin@baust.edu.bd',   '+8801700000002', 'baust', 'Estate Office',  'STAFF-014',   'active', TRUE,   0,   0.00, 0),
  ('uid_cleaner_01',    'Kamrul Hasan',          'kamrul.cleaner@baust.edu.bd',  '+8801711111101', 'baust', 'Sanitation',     'CLN-101',     'active', TRUE,   0,   0.00, 0),
  ('uid_cleaner_02',    'Rina Akter',            'rina.cleaner@baust.edu.bd',    '+8801711111102', 'baust', 'Sanitation',     'CLN-102',     'active', TRUE,   0,   0.00, 0),
  ('uid_cleaner_03',    'Sajjad Hossain',        'sajjad.cleaner@baust.edu.bd',  '+8801711111103', 'baust', 'Sanitation',     'CLN-103',     'active', TRUE,   0,   0.00, 0),
  ('uid_applicant_04',  'Nadia Karim',           'nadia.applicant@baust.edu.bd', '+8801711111104', 'baust', 'CSE',            '20240101042', 'active', TRUE,   0,   0.00, 0),
  ('uid_part_01',       'Rafiqul Chowdhury',     'rafiq.cse@baust.edu.bd',       '+8801722222201', 'baust', 'CSE',            '20230101015', 'active', TRUE, 120,   8.00, 1),
  ('uid_part_02',       'Sumaiya Rahman',        'sumaiya.eee@baust.edu.bd',     '+8801722222202', 'baust', 'EEE',            '20230201028', 'active', TRUE,  45,   3.00, 1);

INSERT INTO greenfest.user_role_profiles (uid, assigned_by)
VALUES
  ('uid_superadmin_01', 'uid_superadmin_01'),
  ('uid_admin_02',      'uid_superadmin_01'),
  ('uid_cleaner_01',    'uid_admin_02'),
  ('uid_cleaner_02',    'uid_admin_02'),
  ('uid_cleaner_03',    'uid_admin_02'),
  ('uid_part_01',       'uid_part_01'),
  ('uid_part_02',       'uid_part_02');

INSERT INTO greenfest.user_roles (uid, role_name)
VALUES
  ('uid_superadmin_01', 'super_admin'),
  ('uid_admin_02',      'admin'),
  ('uid_cleaner_01',    'cleaner'),
  ('uid_cleaner_02',    'cleaner'),
  ('uid_cleaner_03',    'cleaner'),
  ('uid_part_01',       'participant'),
  ('uid_part_02',       'participant');

-- BAUST 5 Campus Zones (from utils/campusOps.ts BAUST_INITIAL_ZONES)
INSERT INTO greenfest.campus_zones (zone_id, zone_code, name, name_bn, description, has_floors, latitude, longitude, is_approximate_coords, proposed_cleaner_slots, active, created_by, updated_by)
VALUES
  ('zone_academic',      'Z1', 'Academic Building',                         'একাডেমিক ভবন',                       '6-floor main academic building (GF–F5), classrooms, corridors, labs, stairs & faculty wings.', TRUE,  25.783400, 88.902200, TRUE, 3, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('zone_admin',         'Z2', 'Administration Building',                   'প্রশাসন ভবন',                         'Administrative offices, reception, corridors, conference areas & front entrance.',              FALSE, 25.783950, 88.901600, TRUE, 1, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('zone_library_plaza', 'Z3', 'Library, Shaheed Minar & Annex Surroundings','লাইব্রেরি, শহীদ মিনার ও সংলগ্ন চত্বর', 'Central library, annex building, Shaheed Minar plaza, adjacent walkways & green areas.',     FALSE, 25.783000, 88.902950, TRUE, 1, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('zone_cafeteria_gate','Z4', 'Cafeteria, Gate & Auditorium Area',         'ক্যাফেটেরিয়া, গেট ও অডিটোরিয়াম এলাকা','University main gate, cafeteria, auditorium surroundings, central walkways & seating.',         FALSE, 25.782450, 88.901450, TRUE, 1, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('zone_sports_lawn',   'Z5', 'Playground, Lawn & Garden Areas',           'খেলার মাঠ, লন ও বাগান এলাকা',       'Central playground, campus lawns, gardens, trees & perimeter outdoor maintenance.',              FALSE, 25.784350, 88.903200, TRUE, 1, TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

-- BAUST 4 Buildings (from BAUST_INITIAL_BUILDINGS)
INSERT INTO greenfest.campus_buildings (building_id, building_code, name, zone_id, floor_count, latitude, longitude, is_approximate_coords, active, created_by, updated_by)
VALUES
  ('bldg_academic',   'AB',  'Academic Building',     'zone_academic',       6, 25.783400, 88.902200, TRUE, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('bldg_admin',      'ADM', 'Administration Building','zone_admin',         2, 25.783950, 88.901600, TRUE, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('bldg_library',    'LIB', 'Central Library & Annex','zone_library_plaza', 2, 25.783000, 88.902950, TRUE, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('bldg_auditorium', 'AUD', 'Cafeteria & Auditorium','zone_cafeteria_gate', 2, 25.782450, 88.901450, TRUE, TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

-- BAUST 6 Academic Building Floors (GF..F5)
INSERT INTO greenfest.campus_floors (floor_id, floor_code, floor_number, name, name_bn, zone_id, building_id, active, created_by, updated_by)
VALUES
  ('floor_ab_gf', 'GF', 0, 'Ground Floor', 'নিচতলা (GF)', 'zone_academic', 'bldg_academic', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('floor_ab_f1', 'F1', 1, '1st Floor',    '১ম তলা (F1)', 'zone_academic', 'bldg_academic', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('floor_ab_f2', 'F2', 2, '2nd Floor',    '২য় তলা (F2)', 'zone_academic', 'bldg_academic', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('floor_ab_f3', 'F3', 3, '3rd Floor',    '৩য় তলা (F3)', 'zone_academic', 'bldg_academic', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('floor_ab_f4', 'F4', 4, '4th Floor',    '৪র্থ তলা (F4)', 'zone_academic', 'bldg_academic', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('floor_ab_f5', 'F5', 5, '5th Floor',    '৫ম তলা (F5)', 'zone_academic', 'bldg_academic', TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

-- BAUST Campus Areas (representative subset from 11 areas)
INSERT INTO greenfest.campus_areas (area_id, area_code, name, zone_id, building_id, floor_id, description, active, created_by, updated_by)
VALUES
  ('area_ab_gf_wing',     'AB-GF-W',  'Academic Building Ground Lobby & Stairs',  'zone_academic',       'bldg_academic',   'floor_ab_gf', 'Main academic foyer and lower stairwells', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('area_adm_front',      'ADM-FR',   'Admin Front Entrance & Offices',           'zone_admin',          'bldg_admin',      NULL,          'Administrative reception and outer steps', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('area_shaheed_minar',  'LIB-SM',   'Shaheed Minar Plaza & Library Walk',       'zone_library_plaza',  'bldg_library',    NULL,          'Ceremonial plaza and library entrance',    TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('area_cafeteria_plaza','CAF-PLZ',  'Student Cafeteria Seating & Main Gate',    'zone_cafeteria_gate', 'bldg_auditorium', NULL,          'High-footfall dining and gate corridor',   TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('area_playground_lawn','PLY-LAWN', 'Central Playground, Garden & Lawn',        'zone_sports_lawn',    NULL,              NULL,          'Athletic field, gardens, and campus trees',TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

-- 3 Standard Waste Categories (from BAUST_INITIAL_WASTE_CATEGORIES)
INSERT INTO greenfest.campus_waste_categories (waste_category_id, code, name, name_bn, description, examples, handling_note, sort_order, active, created_by, updated_by)
VALUES
  ('cat_organic_compostable', 'organic_compostable', 'Organic / Compostable Waste', 'জৈব / পচনশীল বর্জ্য',       'Food scraps, garden trimmings, leaves and biodegradable waste.', 'Food leftovers, fruit peels, dry leaves, grass clippings', 'Empty frequently to prevent odor and pests.', 1, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('cat_recyclable',          'recyclable',          'Recyclable Waste',            'পুনর্ব্যবহারযোগ্য বর্জ্য', 'Clean dry paper, plastic bottles, aluminum cans and cardboard.', 'PET bottles, clean office paper, cardboard, metal cans',  'Keep dry and uncontaminated before central collection.', 2, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('cat_non_recyclable',      'non_recyclable',      'Non-Recyclable / General',    'অপুনর্ব্যবহারযোগ্য / সাধারণ','Soiled wrappers, tissues, sweepings and general residual waste.', 'Snack wrappers, tissues, floor dust, composite packaging', 'Bag securely and route to general disposal stream.', 3, TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

-- Sample Dustbins & Multi-Compartments
INSERT INTO greenfest.dustbins (bin_id, bin_code, zone_id, building_id, floor_id, area_id, location_description, compartment_mode, status, active, created_by, updated_by)
VALUES
  ('bin_ab_gf_01', 'AB-GF-01', 'zone_academic',       'bldg_academic',   'floor_ab_gf', 'area_ab_gf_wing',      'AB Ground Floor North Corridor Trio',  'multi',  'active',  TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('bin_ab_f1_01', 'AB-F1-01', 'zone_academic',       'bldg_academic',   'floor_ab_f1', NULL,                   'AB 1st Floor CSE Lobby Bin',           'multi',  'active',  TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('bin_caf_01',   'CAF-01',   'zone_cafeteria_gate', 'bldg_auditorium', NULL,          'area_cafeteria_plaza', 'Cafeteria East Entrance Organic Bin',  'single', 'damaged', TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('bin_lib_01',   'LIB-01',   'zone_library_plaza',  'bldg_library',    NULL,          'area_shaheed_minar',   'Shaheed Minar West Step Bin',          'single', 'active',  TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

INSERT INTO greenfest.dustbin_compartments (bin_id, compartment_code, label, waste_category_code)
VALUES
  ('bin_ab_gf_01', 'ORG', 'Organic',        'organic_compostable'),
  ('bin_ab_gf_01', 'REC', 'Recyclable',     'recyclable'),
  ('bin_ab_gf_01', 'GEN', 'Non-Recyclable', 'non_recyclable'),
  ('bin_ab_f1_01', 'REC', 'Recyclable',     'recyclable'),
  ('bin_ab_f1_01', 'GEN', 'Non-Recyclable', 'non_recyclable'),
  ('bin_caf_01',   'ORG', 'Organic',        'organic_compostable'),
  ('bin_lib_01',   'GEN', 'Non-Recyclable', 'non_recyclable');

INSERT INTO greenfest.campus_system_settings (setting_id, campus_name, default_collection_point, normal_tasks_require_verification, maintenance_tasks_require_verification, allow_anonymous_issue_reports, campus_initialized, initialized_at, updated_by)
VALUES
  ('campus', 'Bangladesh Army University of Science and Technology (BAUST), Saidpur', 'Central Campus Waste Collection Point', FALSE, TRUE, TRUE, TRUE, CURRENT_TIMESTAMP, 'uid_superadmin_01');

-- Cleaner Applications & Review History
INSERT INTO greenfest.volunteer_applications (volunteer_id, uid, display_name, email, university_id, department, student_id, phone, motivation, preferred_station_id, volunteer_status, availability, reviewed_by, reviewed_by_name, reviewed_at)
VALUES
  ('uid_cleaner_01',   'uid_cleaner_01',   'Kamrul Hasan',   'kamrul.cleaner@baust.edu.bd',  'baust', 'Sanitation', 'CLN-101',     '+8801711111101', 'Experienced in Academic Building sanitation.',    'zone_academic',       'approved', 'Morning & Afternoon', 'uid_admin_02', 'Tariqul Islam', CURRENT_TIMESTAMP - INTERVAL '10 days'),
  ('uid_cleaner_02',   'uid_cleaner_02',   'Rina Akter',     'rina.cleaner@baust.edu.bd',    'baust', 'Sanitation', 'CLN-102',     '+8801711111102', 'Dedicated to keeping upper academic floors clean.','zone_academic',       'approved', 'Morning & Midday',    'uid_admin_02', 'Tariqul Islam', CURRENT_TIMESTAMP - INTERVAL '10 days'),
  ('uid_cleaner_03',   'uid_cleaner_03',   'Sajjad Hossain', 'sajjad.cleaner@baust.edu.bd',  'baust', 'Sanitation', 'CLN-103',     '+8801711111103', 'Ready for cafeteria waste & collection point duty.','zone_cafeteria_gate','approved', 'Full Campus Shifts',  'uid_admin_02', 'Tariqul Islam', CURRENT_TIMESTAMP - INTERVAL '9 days'),
  ('uid_applicant_04', 'uid_applicant_04', 'Nadia Karim',    'nadia.applicant@baust.edu.bd', 'baust', 'CSE',        '20240101042', '+8801711111104', 'Want to assist campus sustainability monitoring.',  'zone_library_plaza',  'pending',  'Afternoon Shifts',    NULL,           NULL,            NULL);

INSERT INTO greenfest.volunteer_assigned_zones (volunteer_id, zone_id)
VALUES
  ('uid_cleaner_01', 'zone_academic'),
  ('uid_cleaner_02', 'zone_academic'),
  ('uid_cleaner_03', 'zone_cafeteria_gate'),
  ('uid_cleaner_03', 'zone_sports_lawn');

INSERT INTO greenfest.volunteer_review_history (volunteer_id, decision, reviewed_by, reviewed_by_name, reason)
VALUES
  ('uid_cleaner_01',   'applied',  'uid_cleaner_01',   'Kamrul Hasan',  'Initial cleaner onboarding application'),
  ('uid_cleaner_01',   'approved', 'uid_admin_02',     'Tariqul Islam', 'Assigned to Academic Building GF-F1'),
  ('uid_applicant_04', 'applied',  'uid_applicant_04', 'Nadia Karim',   'Applied for Library & Plaza team');

-- Cleaner Assignments (BAUST 7-slot plan sample)
INSERT INTO greenfest.cleaner_assignments (assignment_id, slot_label, cleaner_uid, cleaner_name_snapshot, zone_id, building_id, assignment_type, collection_verification_duty, active, start_date, created_by, updated_by)
VALUES
  ('assign_ab_gf_f1',        'Slot 1: Academic GF + F1',             'uid_cleaner_01', 'Kamrul Hasan',   'zone_academic',       'bldg_academic',   'floor_assignment',             FALSE, TRUE, CURRENT_DATE - 7, 'uid_admin_02', 'uid_admin_02'),
  ('assign_ab_f2_f3',        'Slot 2: Academic F2 + F3',             'uid_cleaner_02', 'Rina Akter',     'zone_academic',       'bldg_academic',   'floor_assignment',             FALSE, TRUE, CURRENT_DATE - 7, 'uid_admin_02', 'uid_admin_02'),
  ('assign_cafeteria_gate',  'Slot 6: Cafeteria, Gate & Auditorium', 'uid_cleaner_03', 'Sajjad Hossain', 'zone_cafeteria_gate', 'bldg_auditorium', 'collection_verification_duty', TRUE,  TRUE, CURRENT_DATE - 7, 'uid_admin_02', 'uid_admin_02'),
  ('assign_library_plaza',   'Slot 5: Library & Shaheed Minar',      NULL,             NULL,             'zone_library_plaza',  'bldg_library',    'primary_zone',                 FALSE, TRUE, CURRENT_DATE - 7, 'uid_admin_02', 'uid_admin_02');

INSERT INTO greenfest.cleaner_assignment_floors (assignment_id, floor_id)
VALUES
  ('assign_ab_gf_f1', 'floor_ab_gf'),
  ('assign_ab_gf_f1', 'floor_ab_f1'),
  ('assign_ab_f2_f3', 'floor_ab_f2'),
  ('assign_ab_f2_f3', 'floor_ab_f3');

INSERT INTO greenfest.cleaner_assignment_areas (assignment_id, area_id)
VALUES
  ('assign_ab_gf_f1',       'area_ab_gf_wing'),
  ('assign_cafeteria_gate', 'area_cafeteria_plaza');

-- 3 Daily Cleaning Round Schedules (from BAUST_INITIAL_SCHEDULES)
INSERT INTO greenfest.cleaning_schedules (schedule_id, code, name, name_bn, round_type, description, start_time, due_time, includes_floor_sweeping, requires_verification, active, created_by, updated_by)
VALUES
  ('sched_morning_07',   'ROUND-MORN-07', 'Morning Cleaning & Sweeping Round', 'সকালের পরিচ্ছন্নতা ও ঝাড়ু রাউন্ড', 'morning',   'Full bin emptying, liner check & floor sweeping.', '07:00', '08:45', TRUE,  FALSE, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('sched_midday_12',    'ROUND-MID-12',  'Midday Dustbin Check & Emptying',   'দুপুরের ডাস্টবিন পরীক্ষা ও খালি',  'midday',    'Midday overflow check and spot cleanup.',          '12:00', '13:30', FALSE, FALSE, TRUE, 'uid_superadmin_01', 'uid_superadmin_01'),
  ('sched_afternoon_16', 'ROUND-AFT-16',  'Afternoon Closing Cleaning Round',  'বিকেলের সমাপনী পরিচ্ছন্নতা',       'afternoon', 'Final bin clearing & waste point transfer.',       '16:00', '17:30', FALSE, TRUE,  TRUE, 'uid_superadmin_01', 'uid_superadmin_01');

INSERT INTO greenfest.cleaning_schedule_zones (schedule_id, zone_id)
VALUES
  ('sched_morning_07', 'zone_academic'),
  ('sched_morning_07', 'zone_cafeteria_gate'),
  ('sched_midday_12',  'zone_academic'),
  ('sched_midday_12',  'zone_cafeteria_gate'),
  ('sched_afternoon_16','zone_academic');

INSERT INTO greenfest.cleaning_schedule_days (schedule_id, day_of_week)
VALUES
  ('sched_morning_07', 0), ('sched_morning_07', 1), ('sched_morning_07', 2), ('sched_morning_07', 3), ('sched_morning_07', 4),
  ('sched_midday_12',  0), ('sched_midday_12',  1), ('sched_midday_12',  2), ('sched_midday_12',  3), ('sched_midday_12',  4);

INSERT INTO greenfest.cleaning_schedule_checklist_templates (schedule_id, step_order, label)
VALUES
  ('sched_morning_07', 1, 'Sweep assigned corridors, stairs & entryways'),
  ('sched_morning_07', 2, 'Empty full dustbin compartments into segregated bags'),
  ('sched_midday_12',  1, 'Inspect high-traffic bins and replace full liners');

-- Cleaning Tasks & Checklists
INSERT INTO greenfest.cleaning_tasks (task_id, title, task_category, round_type, includes_floor_sweeping, zone_id, building_id, assigned_cleaner_uid, assigned_cleaner_name, schedule_id, task_date, start_time, due_time, priority, status, requires_verification, verification_status, created_by, completed_by, completed_at, verified_by, verified_at)
VALUES
  ('task_today_ab_gf_morn', 'Morning Round: Academic GF–F1', 'morning_cleaning', 'morning', TRUE,  'zone_academic',       'bldg_academic',   'uid_cleaner_01', 'Kamrul Hasan',   'sched_morning_07', CURRENT_DATE, '07:00', '08:45', 'high',   'verified',    FALSE, 'verified', 'uid_admin_02', 'uid_cleaner_01', CURRENT_TIMESTAMP - INTERVAL '4 hours', 'uid_admin_02', CURRENT_TIMESTAMP - INTERVAL '3 hours'),
  ('task_today_ab_f2_mid',  'Midday Bin Check: AB F2–F3',    'midday_cleaning',  'midday',  FALSE, 'zone_academic',       'bldg_academic',   'uid_cleaner_02', 'Rina Akter',     'sched_midday_12',  CURRENT_DATE, '12:00', '13:30', 'medium', 'in_progress', FALSE, 'pending',  'uid_admin_02', NULL,             NULL,                                      NULL,           NULL),
  ('task_today_caf_morn',   'Morning Round: Cafeteria Gate', 'morning_cleaning', 'morning', TRUE,  'zone_cafeteria_gate', 'bldg_auditorium', 'uid_cleaner_03', 'Sajjad Hossain', 'sched_morning_07', CURRENT_DATE, '07:00', '08:45', 'high',   'completed',   TRUE,  'pending',  'uid_admin_02', 'uid_cleaner_03', CURRENT_TIMESTAMP - INTERVAL '2 hours', NULL,           NULL);

INSERT INTO greenfest.cleaning_task_floors (task_id, floor_id)
VALUES
  ('task_today_ab_gf_morn', 'floor_ab_gf'),
  ('task_today_ab_gf_morn', 'floor_ab_f1'),
  ('task_today_ab_f2_mid',  'floor_ab_f2'),
  ('task_today_ab_f2_mid',  'floor_ab_f3');

INSERT INTO greenfest.cleaning_task_bins (task_id, bin_id)
VALUES
  ('task_today_ab_gf_morn', 'bin_ab_gf_01'),
  ('task_today_ab_gf_morn', 'bin_ab_f1_01'),
  ('task_today_caf_morn',   'bin_caf_01');

INSERT INTO greenfest.cleaning_task_checklist_items (task_id, checklist_item_id, label, bin_id, bin_code, completed, completed_at)
VALUES
  ('task_today_ab_gf_morn', 'chk_1', 'Sweep AB Ground & 1st Floor corridors', NULL,           NULL,       TRUE,  CURRENT_TIMESTAMP - INTERVAL '4 hours'),
  ('task_today_ab_gf_morn', 'chk_2', 'Empty AB-GF-01 multi-compartment bin',   'bin_ab_gf_01', 'AB-GF-01', TRUE,  CURRENT_TIMESTAMP - INTERVAL '4 hours'),
  ('task_today_ab_f2_mid',  'chk_1', 'Check F2–F3 corridor bin fill levels',   NULL,           NULL,       FALSE, NULL);

-- Attendance Window, Attendance Records & Correction History
INSERT INTO greenfest.attendance_windows (window_id, window_date, shift, title, opening_time, closing_time, late_threshold, status, created_by, updated_by, opened_at)
VALUES
  ('win_today_morning', CURRENT_DATE, 'morning', 'Morning Roll Call (06:45–07:30)', '06:45', '07:30', '07:10', 'open', 'uid_admin_02', 'uid_admin_02', CURRENT_TIMESTAMP - INTERVAL '5 hours');

INSERT INTO greenfest.attendance_window_zones (window_id, zone_id)
VALUES ('win_today_morning', 'zone_academic'), ('win_today_morning', 'zone_cafeteria_gate');

INSERT INTO greenfest.attendance_window_cleaners (window_id, cleaner_uid)
VALUES ('win_today_morning', 'uid_cleaner_01'), ('win_today_morning', 'uid_cleaner_02'), ('win_today_morning', 'uid_cleaner_03');

INSERT INTO greenfest.attendance_records (record_id, cleaner_uid, cleaner_name, window_id, attendance_date, shift, zone_id, status, submitted_at, corrected_by, correction_reason)
VALUES
  ('att_win_today_morning_uid_cleaner_01', 'uid_cleaner_01', 'Kamrul Hasan',   'win_today_morning', CURRENT_DATE, 'morning', 'zone_academic',       'present', CURRENT_TIMESTAMP - INTERVAL '5 hours', NULL,           NULL),
  ('att_win_today_morning_uid_cleaner_02', 'uid_cleaner_02', 'Rina Akter',     'win_today_morning', CURRENT_DATE, 'morning', 'zone_academic',       'excused', CURRENT_TIMESTAMP - INTERVAL '4 hours', 'uid_admin_02', 'Approved medical delay note'),
  ('att_win_today_morning_uid_cleaner_03', 'uid_cleaner_03', 'Sajjad Hossain', 'win_today_morning', CURRENT_DATE, 'morning', 'zone_cafeteria_gate', 'present', CURRENT_TIMESTAMP - INTERVAL '5 hours', NULL,           NULL);

INSERT INTO greenfest.attendance_correction_history (record_id, previous_status, next_status, corrected_by, corrected_by_name, reason)
VALUES
  ('att_win_today_morning_uid_cleaner_02', 'late', 'excused', 'uid_admin_02', 'Tariqul Islam', 'Approved medical delay note');

-- Issue Reports + Assigned Cleaners + Action History (authenticated + anonymous example)
INSERT INTO greenfest.issue_reports (report_id, zone_id, building_id, floor_id, area_id, bin_id, bin_code, issue_type, description, reporter_uid, reporter_name, is_anonymous, priority, status, unassigned_for_admin, resolved_by, resolved_at)
VALUES
  ('iss_001', 'zone_cafeteria_gate', 'bldg_auditorium', NULL,          'area_cafeteria_plaza', 'bin_caf_01',   'CAF-01',   'damaged_bin',     'Cafeteria east entrance organic bin hinge broken.', 'uid_part_01', 'Rafiqul Chowdhury', FALSE, 'high',   'resolved', FALSE, 'uid_cleaner_03', CURRENT_TIMESTAMP - INTERVAL '1 hour'),
  ('iss_002', 'zone_academic',       'bldg_academic',   'floor_ab_gf', 'area_ab_gf_wing',      'bin_ab_gf_01', 'AB-GF-01', 'overflowing_bin', 'North corridor paper bin nearing capacity.',        NULL,          'Campus Visitor',    TRUE,  'medium', 'open',     TRUE,  NULL,             NULL);

INSERT INTO greenfest.issue_report_assigned_cleaners (report_id, cleaner_uid)
VALUES ('iss_001', 'uid_cleaner_03');

INSERT INTO greenfest.issue_report_action_history (report_id, action, actor_uid, actor_name, status_after, note)
VALUES
  ('iss_001', 'submitted', 'uid_part_01',    'Rafiqul Chowdhury', 'assigned', 'Auto-routed to Cafeteria slot cleaner'),
  ('iss_001', 'resolved',  'uid_cleaner_03', 'Sajjad Hossain',    'resolved', 'Replaced liner and flagged hinge for repair'),
  ('iss_002', 'submitted', 'anonymous',      'Campus Visitor',    'open',     'Anonymous public portal report');

-- Stage 1 Waste Collection Records (with Peer Verification by Sajjad) & Stage 2 Transfer
INSERT INTO greenfest.waste_collection_records (record_id, cleaner_uid, cleaner_name, zone_id, collection_date, round_type, collection_time, waste_category_code, quantity, unit, destination_collection_point, verification_status, submitted_by, verified_by, verified_by_name, verifier_assignment_id, verified_at)
VALUES
  ('wcol_001', 'uid_cleaner_01', 'Kamrul Hasan', 'zone_academic', CURRENT_DATE, 'morning', '08:35', 'recyclable',          4.50, 'kg', 'Central Campus Waste Collection Point', 'verified', 'uid_cleaner_01', 'uid_cleaner_03', 'Sajjad Hossain', 'assign_cafeteria_gate', CURRENT_TIMESTAMP - INTERVAL '2 hours'),
  ('wcol_002', 'uid_cleaner_02', 'Rina Akter',   'zone_academic', CURRENT_DATE, 'morning', '08:40', 'organic_compostable', 3.00, 'bags', 'Central Campus Waste Collection Point', 'pending',  'uid_cleaner_02', NULL,             NULL,             NULL,                   NULL);

INSERT INTO greenfest.collection_point_transfers (transfer_id, transfer_date, waste_category_code, quantity, unit, destination, transfer_notes, responsible_uid, responsible_name, verified_by, verified_at)
VALUES
  ('xfer_001', CURRENT_DATE, 'recyclable', 18.50, 'kg', 'Saidpur Municipal Recycling Partner', 'Morning consolidated recyclable load', 'uid_cleaner_03', 'Sajjad Hossain', 'uid_admin_02', CURRENT_TIMESTAMP - INTERVAL '1 hour');

-- Maintenance Tasks (including tree_trimming safety gate sample)
INSERT INTO greenfest.maintenance_tasks (task_id, title, task_type, zone_id, area_id, bin_id, assigned_cleaner_uid, assigned_cleaner_name, due_date, priority, instructions, requires_authorized_personnel, requires_verification, status, created_by)
VALUES
  ('maint_001', 'Trim overhanging branches near Playground Path', 'tree_trimming', 'zone_sports_lawn',    'area_playground_lawn', NULL,         NULL,             NULL,             CURRENT_DATE + 2, 'high',   'Authorized tree-trimming unit required with safety harness.', TRUE,  TRUE, 'requires_authorized_personnel', 'uid_admin_02'),
  ('maint_002', 'Repair CAF-01 bin lid hinge',                    'bin_repair',    'zone_cafeteria_gate', 'area_cafeteria_plaza', 'bin_caf_01', 'uid_cleaner_03', 'Sajjad Hossain', CURRENT_DATE + 1, 'medium', 'Replace broken hinge pin on organic bin CAF-01.',             FALSE, TRUE, 'assigned',                      'uid_admin_02');

-- Announcements, Notifications & Audit Logs
INSERT INTO greenfest.announcements (announcement_id, title, content, audience, published_by, status)
VALUES
  ('ann_001', '3-Stream Waste Segregation Active Across BAUST', 'Please sort waste into Organic/Compostable, Recyclable, and Non-Recyclable bins across all Academic floors and campus zones.', 'all', 'uid_admin_02', 'published');

INSERT INTO greenfest.notifications (notification_id, recipient_uid, recipient_role, actor_uid, actor_name, category, notification_type, title, message, target_portal, target_tab, zone_id, related_id)
VALUES
  ('notif_iss_001_uid_cleaner_03', 'uid_cleaner_03', 'cleaner', 'uid_part_01', 'Rafiqul Chowdhury', 'issues', 'issue_assigned', 'Assigned Issue in Cafeteria Zone', 'Damaged bin CAF-01 reported by Rafiqul Chowdhury.', 'cleaner', 'issues', 'zone_cafeteria_gate', 'iss_001');

INSERT INTO greenfest.audit_logs (audit_id, actor_uid, actor_email, target_uid, action, entity_type, entity_id, old_value, new_value, reason, description, metadata)
VALUES
  ('audit_001', 'uid_admin_02', 'tariqul.admin@baust.edu.bd', 'uid_cleaner_02', 'ATTENDANCE_CORRECTED', 'attendanceRecord', 'att_win_today_morning_uid_cleaner_02', 'late', 'excused', 'Approved medical delay note', 'Admin corrected attendance record status', '{"window_id":"win_today_morning","shift":"morning"}'::jsonb);

-- Legacy Preserved Modules Sample Data (so views & legacy analytical queries execute cleanly)
INSERT INTO greenfest.teams (team_id, name, description, university_id, leader_uid, total_verified_weight, total_points, approved_contributions_count)
VALUES
  ('team_cse_green', 'CSE Eco Pioneers', 'BAUST CSE sustainability team', 'baust', 'uid_part_01', 11.00, 165, 2);

INSERT INTO greenfest.team_members (team_id, member_uid)
VALUES ('team_cse_green', 'uid_part_01'), ('team_cse_green', 'uid_part_02');

UPDATE greenfest.users SET team_id = 'team_cse_green' WHERE uid IN ('uid_part_01', 'uid_part_02');

INSERT INTO greenfest.stations (station_id, name, code, university_id, location_name, latitude, longitude, operating_status)
VALUES
  ('station_ab_main', 'Academic Zone Collection Hub', 'STN-AB', 'baust', 'Academic Building North Plaza', 25.783400, 88.902200, 'open');

INSERT INTO greenfest.station_accepted_categories (station_id, waste_category)
VALUES ('station_ab_main', 'Plastic'), ('station_ab_main', 'Paper'), ('station_ab_main', 'Organic');

INSERT INTO greenfest.system_config (config_id, active_dataset, seed_version, demo_seeded, platform_status, rounding_mode)
VALUES ('config', 'baust_live', 1, FALSE, 'operational', 'round');

INSERT INTO greenfest.system_points_rates (config_id, waste_category, points_per_kg)
VALUES ('config', 'Plastic', 15), ('config', 'Paper', 10), ('config', 'Metal', 20), ('config', 'Glass', 12), ('config', 'Organic', 8), ('config', 'E-waste', 30), ('config', 'Other', 5);

INSERT INTO greenfest.contributions (contribution_id, participant_uid, participant_name_snapshot, university_id, department, team_id, station_id, waste_category, verified_category, estimated_weight, claimed_weight, verified_weight, submission_status, verification_status, status, verified_by, verified_by_name, approved_by, approved_by_name, points_awarded, verified_at, approved_at)
VALUES
  ('contrib_001', 'uid_part_01', 'Rafiqul Chowdhury', 'baust', 'CSE', 'team_cse_green', 'station_ab_main', 'Plastic', 'Plastic', 7.50, 7.50, 8.00, 'submitted', 'verified', 'approved', 'uid_cleaner_01', 'Kamrul Hasan', 'uid_admin_02', 'Tariqul Islam', 120, CURRENT_TIMESTAMP - INTERVAL '2 days', CURRENT_TIMESTAMP - INTERVAL '1 day'),
  ('contrib_002', 'uid_part_02', 'Sumaiya Rahman',    'baust', 'EEE', 'team_cse_green', 'station_ab_main', 'Plastic', 'Plastic', 3.00, 3.00, 3.00, 'submitted', 'verified', 'approved', 'uid_cleaner_01', 'Kamrul Hasan', 'uid_admin_02', 'Tariqul Islam',  45, CURRENT_TIMESTAMP - INTERVAL '2 days', CURRENT_TIMESTAMP - INTERVAL '1 day');

INSERT INTO greenfest.reward_catalog (reward_id, name, description, points_required, available_quantity, is_active)
VALUES
  ('reward_bottle_01', 'BAUST Eco Steel Flask', 'Reusable 750ml insulated stainless bottle.', 100, 15, TRUE),
  ('reward_totebag_02', 'GreenFest Canvas Tote', 'Heavy-duty cotton campus carry bag.',       40, 30, TRUE);

INSERT INTO greenfest.reward_ledger (ledger_id, participant_uid, transaction_type, points, reference_type, reference_id, description, approved_by, approved_by_name)
VALUES
  ('contrib_contrib_001', 'uid_part_01', 'earn', 120, 'contribution', 'contrib_001', 'Approved 8.00 kg Plastic contribution', 'uid_admin_02', 'Tariqul Islam'),
  ('contrib_contrib_002', 'uid_part_02', 'earn',  45, 'contribution', 'contrib_002', 'Approved 3.00 kg Plastic contribution', 'uid_admin_02', 'Tariqul Islam');

INSERT INTO greenfest.station_inventory (inventory_id, station_id, station_name, waste_category, current_weight, last_updated_by)
VALUES
  ('station_ab_main_Plastic', 'station_ab_main', 'Academic Zone Collection Hub', 'Plastic', 11.00, 'uid_admin_02');

-- ============================================================================
-- SECTION 13: TRANSACTION EXAMPLES (ATOMIC MULTI-TABLE WORKFLOWS)
-- ============================================================================

-- Transaction A: Atomic Reward Claim Redemption
-- Mirrors rewardsService.ts claimRewardTransaction(): decrements user balance,
-- decrements catalog stock, creates claim, inserts immutable spend ledger & audit.
BEGIN;
  WITH target_user AS (
    SELECT uid, full_name, total_points
    FROM greenfest.users
    WHERE uid = 'uid_part_01' AND account_status = 'active'
    FOR UPDATE
  ),
  target_reward AS (
    SELECT reward_id, name, points_required, available_quantity
    FROM greenfest.reward_catalog
    WHERE reward_id = 'reward_bottle_01' AND is_active = TRUE AND is_deleted = FALSE AND available_quantity >= 1
    FOR UPDATE
  ),
  upd_user AS (
    UPDATE greenfest.users u
    SET total_points = u.total_points - tr.points_required,
        last_claim_id = 'claim_demo_tx_01'
    FROM target_reward tr
    WHERE u.uid = 'uid_part_01' AND u.total_points >= tr.points_required
    RETURNING u.uid, u.full_name, tr.reward_id, tr.name, tr.points_required
  ),
  upd_stock AS (
    UPDATE greenfest.reward_catalog rc
    SET available_quantity = rc.available_quantity - 1
    FROM upd_user uu
    WHERE rc.reward_id = uu.reward_id
    RETURNING rc.reward_id
  ),
  ins_claim AS (
    INSERT INTO greenfest.reward_claims (claim_id, participant_uid, participant_name, reward_id, reward_name, points_spent, claim_status)
    SELECT 'claim_demo_tx_01', uu.uid, uu.full_name, uu.reward_id, uu.name, uu.points_required, 'pending'
    FROM upd_user uu
    RETURNING claim_id, participant_uid, reward_name, points_spent
  )
  INSERT INTO greenfest.reward_ledger (ledger_id, participant_uid, transaction_type, points, reference_type, reference_id, description)
  SELECT ic.claim_id, ic.participant_uid, 'spend', ic.points_spent, 'reward_claim', ic.claim_id, 'Redeemed reward: ' || ic.reward_name
  FROM ins_claim ic;
COMMIT;

-- ============================================================================
-- SECTION 14: OPERATIONAL, ANALYTICAL & CRUD VERIFICATION QUERIES
-- ============================================================================

-- Q1 [JOIN + Filtering]: Active Cleaner Assignments with Floor & Area Scope
SELECT
  ca.assignment_id,
  COALESCE(u.full_name, 'UNFILLED SLOT') AS cleaner_name,
  cz.zone_code,
  cz.name AS zone_name,
  ca.assignment_type,
  ca.collection_verification_duty,
  STRING_AGG(DISTINCT cf.floor_code, ', ' ORDER BY cf.floor_code) AS assigned_floors
FROM greenfest.cleaner_assignments ca
JOIN greenfest.campus_zones cz ON cz.zone_id = ca.zone_id
LEFT JOIN greenfest.users u ON u.uid = ca.cleaner_uid
LEFT JOIN greenfest.cleaner_assignment_floors caf ON caf.assignment_id = ca.assignment_id
LEFT JOIN greenfest.campus_floors cf ON cf.floor_id = caf.floor_id
WHERE ca.active = TRUE
GROUP BY ca.assignment_id, u.full_name, cz.zone_code, cz.name, ca.assignment_type, ca.collection_verification_duty
ORDER BY cz.zone_code, ca.assignment_id;

-- Q2 [GROUP BY + HAVING]: Zones with Multiple Dustbins Flagging Damaged/Missing Status
SELECT
  cz.zone_code,
  cz.name AS zone_name,
  COUNT(d.bin_id) AS total_bins,
  COUNT(d.bin_id) FILTER (WHERE d.status IN ('damaged', 'missing', 'under_maintenance')) AS problem_bins
FROM greenfest.campus_zones cz
JOIN greenfest.dustbins d ON d.zone_id = cz.zone_id
GROUP BY cz.zone_code, cz.name
HAVING COUNT(d.bin_id) FILTER (WHERE d.status IN ('damaged', 'missing', 'under_maintenance')) > 0;

-- Q3 [Subquery]: Cleaners Assigned to Open Attendance Window Who Have Not Yet Checked In
SELECT u.uid, u.full_name, aw.window_id, aw.title
FROM greenfest.attendance_window_cleaners awc
JOIN greenfest.attendance_windows aw ON aw.window_id = awc.window_id
JOIN greenfest.users u ON u.uid = awc.cleaner_uid
WHERE aw.status = 'open'
  AND NOT EXISTS (
    SELECT 1 FROM greenfest.attendance_records ar
    WHERE ar.window_id = aw.window_id AND ar.cleaner_uid = awc.cleaner_uid
  );

-- Q4 [View + Leaderboard]: Query Public Leaderboard & Ledger Balance Reconciliation
SELECT
  lb.participant_uid,
  lb.display_name,
  lb.department,
  lb.points AS profile_points,
  COALESCE((
    SELECT SUM(CASE WHEN rl.transaction_type = 'spend' THEN -rl.points ELSE rl.points END)
    FROM greenfest.reward_ledger rl
    WHERE rl.participant_uid = lb.participant_uid
  ), 0) AS ledger_reconciled_balance
FROM greenfest.vw_public_leaderboard lb;

-- Q5 [Operational Update]: Admin Approves & Routes Open Anonymous Issue Report
UPDATE greenfest.issue_reports
SET status = 'assigned',
    unassigned_for_admin = FALSE,
    admin_notes = 'Assigned to Academic GF cleaner Kamrul Hasan'
WHERE report_id = 'iss_002' AND status = 'open';

-- Q6 [Safe Soft-Delete]: Archive an Issue Report Without Destroying Audit Trail
UPDATE greenfest.issue_reports
SET is_deleted = TRUE,
    status = 'closed',
    admin_notes = 'Duplicate report archived after verification'
WHERE report_id = 'iss_002';
