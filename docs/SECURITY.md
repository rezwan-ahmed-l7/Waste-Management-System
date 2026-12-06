# GreenFest — Security Model & Spark-Tier Architecture Notes

## Firestore Rules Enforcement
Security rules are defined in `/firestore.rules` (mirrored to `/firebase/firestore.rules`) and validated with `@firebase/eslint-plugin-security-rules`:
- **Default-Deny Net**: `match /{document=**} { allow read, write: if false; }` denies all unconfigured paths.
- **Email Verification Gate**: Critical writes (`contributions`, `rewardClaims`, `rewardLedger`, `teams`, `tickets`, `volunteers`, `attendance`, `auditLogs`) require `request.auth.token.email_verified == true`.
- **PII Protection**: `users/{uid}` is readable only by the owner or verified Admins/Super Admins; public visitors read only non-PII `publicLeaderboard` and `publicStats`.
- **Anti-Self-Verification**: Volunteers cannot verify their own contributions (`existing().participant_uid != request.auth.uid`) and must be assigned to the target station (`isVolunteerForStation(existing().station_id)`).
- **Idempotent Immutable Ledger**: `rewardLedger` forbids updates (`allow update: if false`) and prevents duplicate credits using deterministic IDs (`contrib_<contributionId>`, `<claimId>`).
- **Atomic Reward Claims**: `rewardClaims/{claimId}` `create` verifies via `get()`/`getAfter()`/`existsAfter()` that the user's `total_points` is decremented by exact `points_required` and `rewardLedger/{claimId}` is created in the same transaction.
- **Strict Demo Deletion**: Hard deletes are restricted to `isSuperAdmin() && existing().is_demo_seed == true` so real campus data uses reversible soft-delete (`is_deleted: true`).

## Spark Free-Tier Limitations & Trust Boundaries
Because Cloud Functions and Admin SDK are excluded under Spark-only constraints:
1. **Trusted Server Computation**: Points calculations (`calculateContributionPoints`), leaderboard updates, and `publicStats` increments run inside client-initiated Firestore `runTransaction()` batches guarded by Security Rules (`getAfter`/`existsAfter` and field whitelists). Users with `volunteer` or `admin` roles are trusted staff for verifying weights; regular participants cannot modify points, verification status, or leaderboard balances directly.
2. **Initial Super Admin Bootstrapping**: `www.gamingstsr1000@gmail.com` is bootstrapped in rules (`isBootstrappedSuperAdmin()`) once verified, and additional `super_admin`/`admin` accounts are provisioned via `userRoles/{uid}`.
3. **Production Hardening Note**: If upgrading to Blaze in the future, move contribution verification, reward claim processing, and aggregate counter updates into callable Cloud Functions (`firebase-admin`) for full server-side authority.
