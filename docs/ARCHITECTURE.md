# GreenFest — System Architecture (BAUST CSE Fest 2027)

## Overview
GreenFest is a client-rendered React + TypeScript Single-Page Application (SPA) backed directly by **Firebase Authentication** and **Cloud Firestore** under Firebase Spark (Free-Tier) constraints—without Cloud Functions, Firebase Admin SDK, Cloud Run backend proxies, or Firebase Storage.

## Technology Stack
- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`).
- **Authentication**: Firebase Auth (`Email/Password` + `GoogleAuthProvider`), browser local persistence, and `email_verified` token enforcement.
- **Database**: Cloud Firestore (`utilitarian-dominion-3bpf3` / `ai-studio-853ea243-c0d3-4b8a-a498-955241de40e4`) using real-time `onSnapshot` listeners, cursor pagination (`startAfter`), `runTransaction`, and chunked `writeBatch`.
- **Mapping & Charts**: Leaflet + OpenStreetMap tiles (free, no API key), Recharts (`ResponsiveContainer`, `BarChart`, `PieChart`, `AreaChart`).
- **Localization & Theme**: Built-in English (`en`) and Bangla (`bn`) UI dictionary + Light/Dark theme persistence.

## Role-Based Portal Architecture
| Portal | Roles Allowed | Primary Responsibilities |
| --- | --- | --- |
| Public Landing | Unauthenticated + Any | View non-PII campus metrics, OpenStreetMap station map, live leaderboard, announcements, waste guide. |
| Participant | `participant` | Log contributions, track points & ledger history, redeem rewards, manage teams, apply as volunteer, open tickets. |
| Volunteer | `volunteer`, `admin`, `super_admin` | Scan/select stations, verify/reject/flag pending contributions atomically, check in/out of shifts, report incidents. |
| Waste Manager | `waste_manager`, `admin`, `super_admin` | Monitor real-time station inventory by category, adjust station statuses, log partner recycling handovers, triage incidents. |
| Admin | `admin`, `super_admin` | Approve/assign volunteers, manage stations & shifts, handle reward claims & catalog, publish announcements, soft-delete/restore records, export CSV. |
| Super Admin | `super_admin` | Manage `userRoles` RBAC permissions, configure points-per-kg & rounding rules, add universities, seed/clear `is_demo_seed: true` dataset, inspect audit logs. |

## Real vs. Demo Data Separation
- All demonstration records carry `is_demo_seed: true`, `dataset_id: "greenfest_demo_2027_v1"`, and `seed_version: 1`.
- Aggregate metrics in `publicStats/global` store real totals (`total_*`) separately from demo totals (`demo_*`).
- `clearDemoDatasetOnly()` queries `where('is_demo_seed', '==', true)` across collections and leaves all real campus records untouched.
