# GreenFest — Setup, Configuration & Deployment Guide

## Firebase Project Details
- **Firebase Project ID**: `utilitarian-dominion-3bpf3`
- **Firestore Database ID**: `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4`
- **Config File**: `/firebase-applet-config.json` (auto-loaded by `/src/services/firebase/client.ts`)

## Required Firebase Console Steps (Manual)
1. **Enable Email/Password Authentication**:
   - Open Firebase Console -> Project `utilitarian-dominion-3bpf3` -> **Authentication** -> **Sign-in method**.
   - Ensure **Email/Password** is enabled (Google Sign-In is already provisioned).
   - Add your deployment domain under **Authentication -> Settings -> Authorized domains** if deploying to a custom domain.
2. **Deploy Composite Indexes** (if running complex filters outside single-field indexes):
   ```bash
   npx firebase deploy --only firestore:indexes --project utilitarian-dominion-3bpf3
   ```
3. **Provision Additional Super Admins / Staff**:
   - Have the user register and verify their email.
   - Either sign in as the bootstrapped Super Admin (`www.gamingstsr1000@gmail.com`) and assign roles in **Super Admin -> Roles & Permissions**, OR create `userRoles/<UID>` in Firestore Console (`roles: ["super_admin", "admin", "participant"]`, `assigned_station_ids: []`, `assigned_zones: []`, `assigned_by: "<UID>"`, `updated_at: <timestamp>`).

## Local Development
```bash
npm install
npm run dev
```

## Production Build & Firebase Hosting Deployment
```bash
npm run lint
npm run build
npx firebase login
npx firebase deploy --only firestore:rules,firestore:indexes,hosting --project utilitarian-dominion-3bpf3
```
