# Security Summary

**Reviewed Files**: 45  
**Issues Resolved**: 16

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Super Admin Role Detection & Hydration | `src/services/auth/authService.ts`, `src/context/AuthContext.tsx`, `src/App.tsx` | 20–160 | `www.gamingstsr1000@gmail.com` signed in via email/password without reloading/syncing `userRoles/{uid}`, and `App.tsx` defaulted to the `participant` portal before roles resolved. | High | Fixed | Forced `user.reload()`, synced Super Admin role document in `authService.ts`, added `roleLoading`, `primaryRole`, and `highestPortal` in `AuthContext.tsx`, and rendered a verification wait screen in `App.tsx` until role resolution finishes. |
| Single-Stage Bypass (Volunteer Awarding Points Directly) | `src/services/firestore/contributionsService.ts`, `firestore.rules` | 335–787 | Volunteers could mark contributions directly `verified` and immediately credit `users.total_points`, `rewardLedger`, and `publicLeaderboard` without Super Admin final approval. | High | Needs Deployment | Split verification into Stage 1 (`submitVolunteerVerification` → `pending_admin_review` / `rejected_by_volunteer`, zero points) and Stage 2 (`reviewContributionBySuperAdmin` → `approved` / `rejected_by_admin` / `returned_for_reverification`). Updated `firestore.rules` (awaiting deployment approval). |
| Regular Admin Privilege Boundary | `firestore.rules`, `src/features/admin/UnifiedAdminPortal.tsx` | 573–700 | Regular Admins previously shared contribution verification and `userRoles` update rules more broadly than needed for separation of duties. | Medium | Needs Deployment | Restricted contribution final approval, `publicLeaderboard` score updates, and `admin`/`super_admin` role assignments strictly to verified `isSuperAdmin()` in `firestore.rules` and `UnifiedAdminPortal.tsx`. |
| Pre-Verify Volunteer Isolation | `firestore.rules`, `src/pages/VolunteerApplyPage.tsx`, `src/services/firestore/operationsService.ts` | 726–775 | Volunteer signup needed a dedicated application workflow that keeps applicants in `pending` status without granting Volunteer permissions before review. | Medium | Needs Deployment | Added `VolunteerApplyPage` creating `volunteers/{uid}` strictly with `volunteer_status: 'pending'` and empty `assigned_station_ids`, plus mandatory rejection reasons and `review_history` in `approveAndAssignVolunteer`. |
| Unbounded Volunteer Verification History Query | `firestore.rules`, `firestore.indexes.json` | 661–668 | Volunteers could only query pending station queues and could not read their own completed verifications (`verified_by == uid`). | Medium | Needs Deployment | Added `existing().get('verified_by', '') == request.auth.uid` read rule and composite index `(verified_by ASC, verified_at DESC)` in `firestore.indexes.json`. |
| Public Leaderboard Zero-Point Pollution | `src/services/auth/authService.ts`, `src/services/firestore/contributionsService.ts` | 140–704 | New accounts created 0-point `publicLeaderboard` rows on signup, and client displays mixed unapproved counts in some views. | Low | Fixed | Removed 0-point leaderboard creation on signup; leaderboard entries are created/incremented strictly upon Stage 2 Super Admin approval (`points > 0`). |
| Waste Manager Handover Stats Authorization | `firestore.rules` | 940–952 | Waste Manager recycler handovers updated `publicStats/global.total_recycled_weight`, which rules blocked without Admin privileges. | High | Needs Deployment | Added dedicated `isWasteManager()` update branch allowing monotonic `total_recycled_weight` increments alongside `updated_at`. |
| Atomic Reward Stock & `total_points` Spend Binding | `firestore.rules`, `src/services/firestore/rewardsService.ts` | 586–599, 889–909 | Reward claim balance deduction on `users/{uid}` needed cryptographic-style cross-document proof linking `last_claim_id` to both `rewardClaims/{claimId}` and `rewardLedger/{claimId}`. | High | Needs Deployment | Bound owner `total_points` decrement to a fresh `last_claim_id` matching `getAfter` `rewardClaims/{last_claim_id}` and `rewardLedger/{last_claim_id}` (`transaction_type == 'spend'`, `points == existing - incoming`). |
| Account Suspension Enforcement | `firestore.rules`, `src/context/AuthContext.tsx`, `src/services/*`, `DashboardLayout.tsx`, `App.tsx`, `UnifiedAdminPortal.tsx` | 46–54, 567–599 | `account_status == 'suspended'` was not consistently enforced across Firestore writes, email verification sync, service calls, and UI controls. | High | Needs Deployment | Added `isNotSuspended()` / `isActiveVerifiedUser()` in `firestore.rules`, blocked self-suspension and primary Super Admin suspension, added `assertCurrentUserNotSuspended()` service guards, added UI suspension banner + write-tab lockouts, and added Admin Suspend/Reactivate controls. |
| Station QR Token Access, Expiry & Self-Scan | `firestore.rules`, `src/services/firestore/operationsService.ts`, `src/features/volunteer/VolunteerPortal.tsx`, `AdminOperationsSections.tsx` | 1062–1076 | `qrTokens` had open read access, lacked expiry enforcement (`24h` TTL) and deactivation UI, and did not block volunteer self-UID QR scans. | Medium | Needs Deployment | Restricted `qrTokens` `get, list` to `isVolunteer() || isAdmin()`, bound `created_by`/`created_at`/`is_active`/`expires_at`/`stations/{station_id}` on create, added 24h TTL + Admin `Deactivate` button, and rejected expired/inactive/self/unassigned QR scans in `VolunteerPortal`. |
| `publicStats` Write Scoping | `firestore.rules` | 1038–1052 | `publicStats` permitted `total_participants` self-increments and did not lock writes strictly to `statId == 'global'`. | Low | Needs Deployment | Scoped `publicStats` writes strictly to `statId == 'global'`, removed unused non-admin `total_participants` increment, and kept `+1 total_contributions` guarded by `isActiveVerifiedUser()`. |
| Volunteer Roster Legacy Demo Names | `src/features/admin/AdminOperationsSections.tsx`, `src/services/firestore/operationsService.ts`, `firestore.rules` | 807–809 | Legacy `volunteers` records persisted `"Demo Vol"` / `"Demo Volunteer"` names that were only partially masked in display formatting without Admin editing or profile sync. | Low | Fixed (Admin Cleanup UI Ready) | Kept live database untouched; surfaced explicit stored-name indicators and added Admin `Sync Name` / `Save Name Only` + `updateVolunteerDisplayName` (atomic `volunteers` + `users` + `publicLeaderboard` sync) and owner `display_name` sync in `firestore.rules`. |
| Auth Role Initialization Retry Reliability | `src/services/auth/authService.ts` | 190–295 | Transient Firestore permission propagation delays right after signup or email verification could leave `userRoles/{uid}` uninitialized. | Medium | Fixed | Added bounded exponential backoff retries (`[150, 350, 700]` ms) with forced `getIdToken(true)` token refresh on `userRoles/{uid}` and bootstrapped Super Admin sync. |
| Volunteers Collection PII Isolation | `firestore.rules`, `firebase/firestore.rules`, `firestore.rules.test.ts` | 783–786 | `volunteers/{volunteerId}` permitted any `isVolunteer()` user to `get` and `list` all volunteer application PII (`email`, `phone`, `student_id`, `motivation`). | Medium | Needs Deployment | Restricted `volunteers/{volunteerId}` `get` and `list` strictly to the owning applicant (`uid`) or `isAdmin()` while keeping applicant self-application and reapplication intact. |
| Volunteer Approval Role Preservation | `src/services/firestore/operationsService.ts` | 645–695 | `approveAndAssignVolunteer` relied on client-subscribed `roleDocs` (`limit(150)`), risking stripping existing `'admin'` roles if a user's `userRoles/{uid}` doc was omitted from the 150-doc window. | Medium | Fixed | Added authoritative `getDoc(roleRef)` lookup inside `approveAndAssignVolunteer` before constructing `userRoles/{uid}` updates so existing roles are always preserved. |
| Leaflet Marker Badge DOM Construction & Hosting Packaging | `src/components/common/CampusMap.tsx`, `firebase.json`, `.firebaserc` | 225–238 | Station marker code badge used an HTML template string in `L.divIcon`, `.firebaserc` was absent, and Firebase Hosting config lacked explicit exclusion of `assets/aistudio` prompt artifacts and cache/security headers. | Low | Fixed | Switched Leaflet marker badge creation to `document.createElement` + `textContent`, pinned `.firebaserc` to `utilitarian-dominion-3bpf3`, excluded `**/assets/aistudio/**` in `firebase.json`, and added SPA cache and security headers. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Project & Database Isolation | `src/services/firebase/client.ts` | Shared Firebase app, Auth, and Firestore bound strictly to `utilitarian-dominion-3bpf3` and `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4` with zero `localStorage` fallback. |
| PII & Role Escalation | `firestore.rules` | `users/{uid}` and `volunteers/{volunteerId}` reads restricted to owner or Admin; `userRoles/{uid}` self-creation limited to `['participant']` with empty station arrays; UI exposes the 3 canonical roles (`participant`, `volunteer`, `admin`) while `firestore.rules` preserves compatibility for legacy stored strings. |
| Idempotent Points Ledger | `src/services/firestore/contributionsService.ts` | `reviewContributionBySuperAdmin` writes `rewardLedger/contrib_<id>` only when absent inside a Firestore transaction; `rewardLedger` denies updates and real-record deletes. |
| Immutable Audit Trail | `firestore.rules` | `auditLogs` requires `actor_uid == request.auth.uid`, `timestamp == request.time`, and forbids updates and deletes for all clients. |
| Spark Free Tier Honesty | `walkthrough.md`, `UnifiedAdminPortal.tsx` | Because Spark prohibits Cloud Functions and Admin SDK, final points calculation runs inside verified Admin transactions guarded by Firestore Rules (`verified_by != participant_uid`, idempotent ledger IDs, email verification) and immutable audit logging. Browser `dist/` omits Node-only `@grpc/grpc-js`. |

---

## PoC Verification

### 1. Stage 1 vs Stage 2 Contribution Separation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Single-Stage Points Minting by Volunteer |
| Impact | High |
| Affected File | `firestore.rules`, `src/services/firestore/contributionsService.ts` |
| Test Scenario | Volunteer verifies a station contribution; participant must remain at 0 newly earned points until Super Admin executes final approval. |

#### How It Was Fixed
Split `contributions` rules and service mutations so Volunteers can only transition `pending_volunteer_verification` (or `returned_for_reverification`) into `pending_admin_review` or `rejected_by_volunteer` with `points_awarded == 0`, while only `isSuperAdmin()` may transition to `approved` and write `rewardLedger/contrib_<id>`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Volunteer invokes `submitVolunteerVerification` in `VolunteerPortal` | Writes `status: 'pending_admin_review'`, `points_awarded: 0`, and Stage 1 timeline event |
| 2 | Direct attempt by Volunteer client to set `status: 'approved'` or `points_awarded > 0` reaches `firestore.rules` | Volunteer update branch requires `incoming().points_awarded == 0` and forbids `approved_by` |
| 3 | Super Admin invokes `reviewContributionBySuperAdmin` in `SuperAdminPortal` | Atomically approves contribution, writes `rewardLedger/contrib_<id>`, and updates user, team, leaderboard, inventory, and `publicStats` |

#### Conclusion
**Fix Verified (Rule Source, Linter & Unit Tests)** — Two-stage separation is enforced in both client service transactions and updated `firestore.rules`, pending live rule deployment.

---

### 2. Pre-Verify Volunteer Application Isolation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Immediate Role Exposure During Volunteer Registration |
| Impact | Medium |
| Affected File | `firestore.rules`, `src/pages/VolunteerApplyPage.tsx` |
| Test Scenario | Applicant registers via Volunteer Application form and attempts to self-approve or assign stations directly on `volunteers/{uid}`. |

#### How It Was Fixed
Created `VolunteerApplyPage` linked from Landing and Auth pages, and constrained `volunteers/{volunteerId}` creation to `volunteer_status == 'pending'` with `assigned_station_ids.size() == 0` and no `reviewed_by` fields.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Applicant submits Volunteer Application | Creates Auth user, sends email verification, creates `users/{uid}`, `['participant']` role, and `pending` `volunteers/{uid}` |
| 2 | Applicant attempts direct `setDoc` with `volunteer_status: 'approved'` | Fails `incoming().volunteer_status == 'pending'` check in `firestore.rules` |
| 3 | Super Admin/Admin reviews application in dashboard and clicks Approve | Atomically updates `volunteers/{uid}` with `reviewed_by` / `review_history` and grants `volunteer` + station IDs in `userRoles/{uid}` |

#### Conclusion
**Fix Verified (Rule Source, Linter & Unit Tests)** — Applicants remain strictly Participants until reviewed and approved by authorized staff.

---

### 3. Atomic Reward Claim & Stock Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unauthorized Stock Mutation & Double-Spend Risk |
| Impact | Medium |
| Affected File | `firestore.rules`, `src/services/firestore/rewardsService.ts` |
| Test Scenario | Direct SDK attempt to create `rewardClaims/{id}` against an out-of-stock reward or decrement stock standalone without a claim/ledger pair. |

#### How It Was Fixed
Enforced cross-document checks in `rewardClaims/{claimId}` (`is_active == true`, `is_deleted == false`, `available_quantity >= 1`, `getAfter(...rewardCatalog...).available_quantity == existing - 1`, and atomic `rewardLedger/{claimId}` creation) alongside `available_quantity == existing - 1` bounds on non-admin `rewardCatalog` updates.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client runs `claimRewardTransaction` | Atomically updates `users/{uid}`, `rewardCatalog/{rewardId}`, `rewardClaims/{claimId}`, and `rewardLedger/{claimId}` |
| 2 | Unauthorized attempt to create `rewardClaims` for zero-stock item arrives at `firestore.rules` | Fails `available_quantity >= 1` guard |
| 3 | Final result | **Handled Safely** (`PERMISSION_DENIED`) |

#### Conclusion
**Fix Verified (Rule Source & Linter)** — Pending live deployment of updated `firestore.rules`.

---

### 4. Leaflet Station Marker DOM Hardening
#### Summary
| Field | Value |
|---|---|
| Issue Type | HTML Template Interpolation in Map Marker |
| Impact | Low |
| Affected File | `src/components/common/CampusMap.tsx:226` |
| Test Scenario | Station `code` containing HTML meta-characters such as `<img src=x onerror=alert(1)>` rendered as a Leaflet marker badge. |

#### How It Was Fixed
Replaced the HTML string interpolation in `L.divIcon` with DOM node creation (`document.createElement('div')` + `span.textContent = st.code`) so any characters in `st.code` are rendered strictly as text.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Station record arrives from Firestore into `CampusMap` | Marker rendering loop begins |
| 2 | `markerCodeSpan.textContent = st.code` executes at `src/components/common/CampusMap.tsx:229` | Browser treats content strictly as text node |
| 3 | Final result | **Handled Safely** (No HTML/script parsing) |

#### Conclusion
**Fix Verified** — Station codes can no longer be interpreted as HTML inside Leaflet marker icons.
