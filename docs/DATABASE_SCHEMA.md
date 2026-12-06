# GreenFest — Firestore Database Schema

All collections, required fields, types, and schema rules are codified in `/firebase-blueprint.json` and enforced by `/firestore.rules`.

## Collections (22)
1. `universities/{universityId}` — Partner campuses (`baust` primary, plus demo/partner campuses).
2. `users/{uid}` — Private user PII, account status, `email_verified`, `total_points`, `total_verified_weight`, `team_id`.
3. `userRoles/{uid}` — RBAC role array (`participant`, `volunteer`, `waste_manager`, `admin`, `super_admin`), `assigned_station_ids`, `assigned_zones`.
4. `teams/{teamId}` — Campus teams with `leader_uid`, `member_uids`, and verified totals.
5. `stations/{stationId}` — Campus waste stations with coordinates (`latitude`, `longitude`), `is_demo_coordinates`, `accepted_categories`, `operating_status`.
6. `contributions/{contributionId}` — Waste logs (`estimated_weight`, `verified_weight`, `submission_status`, `verification_status`, `points_awarded`, soft-delete metadata).
7. `volunteers/{volunteerId}` — Volunteer applications (`pending` / `approved` / `suspended`), availability, and assigned stations.
8. `shifts/{shiftId}` — Scheduled volunteer shifts per station and time window.
9. `attendance/{attendanceId}` — Shift check-in / check-out records.
10. `rewardCatalog/{rewardId}` — Active reward items, point costs, stock counts, and local asset image paths.
11. `rewardClaims/{claimId}` — Participant reward redemptions (`pending` / `approved` / `rejected` / `fulfilled`). Document ID matches `rewardLedger/{claimId}` for atomic claim+ledger verification.
12. `rewardLedger/{ledgerId}` — Immutable points ledger (`earn`, `spend`, `refund`, `adjustment`). Uses deterministic IDs (`contrib_<contributionId>`, `<claimId>`, `refund_<claimId>`) to guarantee idempotency.
13. `announcements/{announcementId}` — Broadcasts targeted by audience (`all`, `participants`, `volunteers`, `staff`).
14. `tickets/{ticketId}` — Participant support tickets and staff resolution notes.
15. `incidents/{incidentId}` — Station operational issues (`overflow`, `contamination`, `equipment`, `safety`, `other`).
16. `inventory/{inventoryId}` — Per-station, per-category live stock (`<stationId>_<category>`).
17. `handovers/{handoverId}` — Recycling partner handovers that atomically deduct inventory and increment `total_recycled_weight`.
18. `auditLogs/{auditId}` — Append-only audit trail for critical mutations.
19. `publicLeaderboard/{entryId}` — Non-PII public ranking document (`display_name`, `university_id`, `points`, `verified_weight`).
20. `publicStats/{statId}` — Global KPI counters (`publicStats/global`) separating real `total_*` and `demo_*` totals.
21. `system/{configId}` — `system/config` storing `points_per_kg`, `rounding_mode`, `platform_status`, and demo seed status.
22. `qrTokens/{tokenId}` — Station verification QR token records.
