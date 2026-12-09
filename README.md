# GreenFest - BAUST CSE Fest 2027

GreenFest is a role-based campus waste-management and sustainability platform built for the BAUST CSE Fest. It combines public campaign information, waste contribution tracking, volunteer verification, team leaderboards, rewards, station operations, and administrative controls in a React single-page application backed by Firebase.

**Live application:** https://greenfest-baust-2027.ai.studio/

## Features

### Public
- Campus waste station map with Leaflet and OpenStreetMap
- Live station status, public statistics, and leaderboard
- Announcements and waste-sorting guide
- Public issue reporting
- English and Bangla interface support
- Light and dark themes

### Participants
- Email/password or Google registration and sign-in
- Submit waste contributions with weight and station details
- Track contribution status and points
- View personal history and team progress
- Apply for volunteer access
- Browse and claim available rewards
- Open and track support tickets

### Volunteers
- Review contributions at assigned stations
- Stage 1 verification or rejection
- Check in and out of scheduled shifts
- Report station incidents
- View personal verification history

### Administrators
- Approve volunteer applications and assign stations
- Manage stations, shifts, rewards, announcements, and teams
- Review reward claims and contribution workflows
- Monitor inventory and recycling handovers
- Manage account status and role assignments
- Export operational data and inspect audit logs

### Super Administrators
- Configure point rules and platform settings
- Manage universities and role assignments
- Finalize contribution approvals
- Seed or clear demo data
- Inspect the audit trail

## Technology Stack

- React 19
- TypeScript
- Vite 8
- Firebase Authentication
- Cloud Firestore
- Firebase Hosting
- Leaflet and OpenStreetMap
- Recharts
- Tailwind CSS v4
- Lucide React

The application uses a Firebase client/serverless architecture. It does not use a separate Express API or PostgreSQL database. The browser communicates directly with Firebase, with Firestore Security Rules providing authorization boundaries.

## Project Structure

```text
src/
  components/       Shared UI, layout, map, dialogs, and form components
  context/          Authentication and theme/language state
  features/         Participant, volunteer, cleaner, and admin portals
  pages/            Public routes and authentication pages
  services/         Firebase Auth and Firestore operations
  schemas/          Input validation
  types/            Shared domain models
  utils/            Campus, display, export, and workflow helpers

docs/               Architecture, database, security, setup, and testing guides
tests/              Platform, role architecture, and campus operation checks
```

## Prerequisites

- Node.js 20 or newer
- npm
- A Firebase project with Authentication and Cloud Firestore enabled
- Firebase CLI for emulator and deployment workflows

## Local Setup

1. Clone the repository and enter the project directory:

   ```bash
   git clone https://github.com/rezwan-ahmed-l7/Waste-Management-System.git
   cd Waste-Management-System
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Configure Firebase.

   The repository includes `firebase-applet-config.json`, which is loaded by `src/services/firebase/client.ts`. For an independent Firebase project, update that file or the Firebase client configuration and ensure the values match the target project.

   Enable these Firebase services:
   - Email/Password Authentication
   - Google Authentication, if Google sign-in is required
   - Cloud Firestore
   - Firebase Hosting

4. Start the development server:

   ```bash
   npm run dev
   ```

   Vite serves the application on port `3000` by default.

## Firebase Configuration

The project is currently configured for Firebase project `utilitarian-dominion-3bpf3` and Firestore database `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4`.

Before using a new environment:

- Enable the required authentication providers.
- Add the deployed domain to Firebase Authentication authorized domains.
- Deploy the Firestore rules and indexes.
- Configure at least one authorized Super Administrator through `userRoles/{uid}` or the application's role bootstrap.
- Ensure public pages do not expose private `users/{uid}` or `volunteers/{uid}` data.

Deploy hosting and Firestore configuration:

```bash
npx firebase login
npx firebase deploy --only firestore:rules,firestore:indexes,hosting --project utilitarian-dominion-3bpf3
```

Deploy only the component you changed:

```bash
npx firebase deploy --only firestore:rules --project utilitarian-dominion-3bpf3
npx firebase deploy --only firestore:indexes --project utilitarian-dominion-3bpf3
npx firebase deploy --only hosting --project utilitarian-dominion-3bpf3
```

## Available Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server on port 3000 |
| `npm run lint` | Run the TypeScript no-emission check |
| `npm run build` | Create a production build in `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run clean` | Remove generated `dist/` and `server.js` files |
| `npx tsx --test tests/platform.test.ts firestore.rules.test.ts` | Run platform and Firestore rules tests |

Additional test commands and emulator setup are documented in [Testing and Verification](docs/TESTING.md).

## Validation

Run the following before submitting changes:

```bash
npm run lint
npm run build
npx eslint -f json firestore.rules
npx tsx --test tests/platform.test.ts firestore.rules.test.ts
```

Optional Firestore Emulator test:

```bash
npx firebase emulators:exec --only firestore "npx tsx --test firestore.rules.test.ts"
```

## Firestore Data Model

The system uses 22 top-level Firestore collections, including:

- `users` and `userRoles` for profiles and role-based access
- `teams`, `contributions`, and `publicLeaderboard`
- `stations`, `inventory`, `shifts`, and `attendance`
- `volunteers`, `handovers`, and `incidents`
- `rewardCatalog`, `rewardClaims`, and `rewardLedger`
- `announcements`, `tickets`, and `auditLogs`
- `publicStats`, `system`, `universities`, and `qrTokens`

The canonical schema and field definitions are maintained in [firebase-blueprint.json](firebase-blueprint.json). See [Database Schema](docs/DATABASE_SCHEMA.md) for the collection overview.

## Security Model

- Firestore Rules are the primary authorization boundary.
- Critical writes require a verified and active authenticated user.
- Participants cannot approve their own contributions or create points directly.
- Contribution verification uses a two-stage volunteer/admin workflow.
- Reward claims and points spending are bound to atomic ledger and stock updates.
- Private user and volunteer records are isolated from public visitors.
- Audit records are append-only.
- Demo records are separated from real records and can be cleared without affecting real data.

Important Firebase Spark-tier constraint: Firestore transactions and rules run from trusted client workflows in this implementation. Cloud Functions/Admin SDK would be required for moving critical authority fully to a privileged server. Review [Security Documentation](docs/SECURITY.md) before production use.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [Security Model](docs/SECURITY.md)
- [Setup and Deployment](docs/SETUP_AND_DEPLOYMENT.md)
- [Testing and Verification](docs/TESTING.md)
- [Walkthrough and Verification Summary](walkthrough.md)
- [Assignment Output](assignment-output/GreenFest_DBMS_Assignment.md)

## Current Status

The core React/Firebase implementation is available and Firebase Hosting configuration is included. Before production use:

- Deploy and verify the latest Firestore Rules and indexes.
- Test authentication and all role workflows against the target Firebase project.
- Verify the Super Administrator bootstrap and role provisioning process.
- Replace or remove demo data.
- Complete privacy, retention, and operational policy review.
- Decide whether to retain Spark-tier client transactions or migrate critical operations to Cloud Functions.
