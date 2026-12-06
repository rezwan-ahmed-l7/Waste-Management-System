# GreenFest — Testing & Verification Guide

## Automated Checks
1. **TypeScript Static Check**:
   ```bash
   npm run lint
   ```
2. **Production Bundle**:
   ```bash
   npm run build
   ```
3. **Firestore Security Rules ESLint**:
   ```bash
   npx eslint -f json firestore.rules
   ```
4. **Unit, Validation, Schema Parity & Security Invariant Tests**:
   ```bash
   npx tsx --test tests/platform.test.ts firestore.rules.test.ts
   ```

## Firestore Emulator Integration Testing (Optional Local Emulator)
If Java + Firebase CLI Emulator Suite are installed locally:
```bash
npx firebase emulators:exec --only firestore "npx tsx --test firestore.rules.test.ts"
```

## Manual End-to-End Verification Checklist
- Public Landing Page loads `publicStats/global`, `stations` on Leaflet OpenStreetMap, `publicLeaderboard`, and `announcements` without signing in.
- New Email/Password or Google Sign-In creates `users/{uid}` with `total_points: 0`.
- Unverified email accounts cannot submit contributions or claim rewards.
- Volunteer verifies a pending contribution at an assigned station -> `contributions`, `rewardLedger/contrib_<id>`, `users/{uid}`, `publicLeaderboard`, `inventory`, `teams`, and `publicStats` update atomically.
- Participant claims reward -> `users/{uid}.total_points` decrements, `rewardCatalog.available_quantity` decrements, and `rewardClaims/{claimId}` + `rewardLedger/{claimId}` are written together.
- Super Admin seeds `greenfest_demo_2027_v1` idempotently and clears `is_demo_seed == true` without affecting real records.
