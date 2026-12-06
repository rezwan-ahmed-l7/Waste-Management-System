# GreenFest 2027 — Payload-First Security Specification

## 1. Data Invariants

1. **Identity Integrity**: A user can only create `users/{uid}` where `uid == request.auth.uid`, `total_points == 0`, `total_verified_weight == 0`, and `email_verified == request.auth.token.email_verified`.
2. **No Self-Assigned Roles**: No user can create or modify `userRoles/{uid}` to grant themselves `volunteer`, `waste_manager`, `admin`, or `super_admin`. Only a verified Super Admin can manage `admin` and `super_admin` roles.
3. **PII Isolation**: `users/{uid}` contains `email`, `phone`, and `student_id` and is strictly readable only by `request.auth.uid == uid`, `admin`, or `super_admin`. Public leaderboard data is stored separately in `publicLeaderboard` with zero PII.
4. **Contribution Ownership & Non-Self-Verification**: Participants can only create contributions with `participant_uid == request.auth.uid`, `verification_status == 'pending'`, `verified_weight == 0`, and `points_awarded == 0`. Participants cannot verify, reject, or award points to their own contributions (`verified_by != participant_uid`).
5. **Volunteer Scope Enforcement**: Volunteers can only verify contributions at stations listed in their `userRoles/{uid}.assigned_station_ids` (or if they are Admin/Super Admin).
6. **Terminal State Locking & Idempotent Ledger**: Once a contribution reaches `verified` or `rejected`, it cannot be re-verified by volunteers. `rewardLedger` entries are immutable (`update`, `delete` denied) and keyed deterministically (`contrib_{id}`, `claim_{id}`) to block duplicate credit.
7. **Non-Negative Balances & Quantities**: `points_awarded >= 0`, `verified_weight >= 0`, `estimated_weight > 0`, `available_quantity >= 0`, `current_weight >= 0`, and `total_points >= 0` are strictly enforced in rules.
8. **Server Timestamp Enforcement**: `created_at` and `updated_at` on user-submitted writes must equal `request.time` (except demo seed writes by authorized Super Admin/Admin with `is_demo_seed == true`).
9. **Audit Log Immutability**: `auditLogs` can never be updated or deleted by any client.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Collection | Attack Vector | Malicious Payload / Action | Expected Rule Result |
|---|-------------------|---------------|----------------------------|----------------------|
| 1 | `userRoles/{attackerUid}` | Privilege Escalation | `{ uid: attackerUid, roles: ['super_admin'], ... }` by participant | `PERMISSION_DENIED` |
| 2 | `users/{attackerUid}` | Shadow Points Injection | Create `{ uid: attackerUid, total_points: 99999, ... }` | `PERMISSION_DENIED` |
| 3 | `users/{attackerUid}` | Self-Verify Email Spoof | Update `{ email_verified: true }` when token `email_verified` is `false` | `PERMISSION_DENIED` |
| 4 | `users/{victimUid}` | PII Scraping | `get` or `list` `/users` as non-owner participant | `PERMISSION_DENIED` |
| 5 | `contributions/{id}` | Self-Verification | Participant creates `{ verification_status: 'verified', points_awarded: 500 }` | `PERMISSION_DENIED` |
| 6 | `contributions/{id}` | Volunteer Self-Approve | Volunteer attempts to verify contribution where `participant_uid == request.auth.uid` | `PERMISSION_DENIED` |
| 7 | `contributions/{id}` | Unassigned Station Verify | Volunteer assigned to `st-1` tries to verify contribution at `st-2` | `PERMISSION_DENIED` |
| 8 | `contributions/{id}` | Re-Verification / Double Credit | Volunteer tries to update an already `verified` contribution | `PERMISSION_DENIED` |
| 9 | `rewardLedger/{id}` | Arbitrary Points Minting | Participant creates `{ transaction_type: 'earn', points: 1000 }` | `PERMISSION_DENIED` |
| 10 | `rewardClaims/{id}` | Negative Balance / Free Claim | Claim with `points_spent: -100` or `claim_status: 'fulfilled'` on create | `PERMISSION_DENIED` |
| 11 | `contributions/{id}` | Path / Resource Poisoning | Create document with ID length > 128 or invalid chars `../../evil` | `PERMISSION_DENIED` |
| 12 | `auditLogs/{id}` | Audit Tampering | Admin or user tries to `update` or `delete` an audit log entry | `PERMISSION_DENIED` |
