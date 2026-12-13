# TedMas — Teacher & Admin Management System

A web-based school personnel, plantilla, payroll, and faculty portal management system built with HTML, Tailwind CSS, vanilla JavaScript, and Supabase.

## Overview

TedMas provides dual portals for **School Administrators / Principals** and **Teaching Personnel** to streamline faculty administration, plantilla tracking, salary grade synchronization, and daily school operations.

### Key Features

#### Admin Portal
- **Teacher Directory & Plantilla Management:** Add new teachers, manage personnel profiles, assign DepEd Employee IDs, configure homeroom/subject assignments, set appointment statuses, and toggle portal account access.
- **Salary Grade & Payroll Administration:** Manage salary grades (`SG-11` to `SG-20` / step increments), allowances, deductions, and net pay calculations with synchronized rank and position mapping.
- **Attendance, Leave & Service Credits:** Monitor Daily Time Records (DTR), review log correction requests, process leave applications, and track service/SPL/vacation/sick leave credits.
- **Career Progression & Certificates:** Track Expanded Career Progression (ECP) documents and verify teacher certificates.
- **Communications:** Broadcast school-wide memorandums and message teachers directly.

#### Teacher Portal
- **Personalized Dashboard:** View current rank, salary grade, active status, leave balances, service credits, school memos, activities, and deliverables.
- **Profile & Credentials:** Update DepEd email, profile photo, and upload certificates.
- **Requests & Messaging:** File leave requests, submit DTR log corrections, view schedules, and chat with administrators.

---

## Project Structure

```text
├── index.html              # Main application layout, Admin & Teacher views, and UI modals
├── Untitled-1.js           # Core frontend logic, state rendering, modal handlers, and rank/SG sync
├── supabase-backend.js     # Supabase client configuration, authentication, and database sync
├── migrate.html            # Utility page for migrating or inspecting local/remote records
└── README.md               # Project documentation
```

---

## Tech Stack

- **Frontend:** HTML5, Tailwind CSS, Font Awesome, Vanilla JavaScript (ES6+)
- **Backend & Storage:** Supabase (Database & Auth), Browser `localStorage` (offline caching & session state)

---

## Getting Started

### Prerequisites
- A modern web browser (Chrome, Edge, Firefox)
- A local web server extension (e.g., VS Code **Live Server**) — recommended over opening `file://` directly
- A configured Supabase project (URL and publishable key set inside `supabase-config.js`)

### Running Locally
1. Clone or extract the project folder to your local machine.
2. Open the folder in **Visual Studio Code** (or your preferred editor).
3. Configure the Supabase project URL and publishable key in `supabase-config.js`.
4. Apply `supabase/schema.sql` in the Supabase SQL Editor. Its profile-column additions are
   idempotent and preserve existing profile data.
5. Host `index.html` on the same HTTPS site used by desktop and mobile users. A laptop-only
   `localhost` address is not reachable from other devices.

### Secure Sign-In Edge Function

The browser signs in through `admin-users` so ID resolution, password verification, and optional
two-factor verification use the server-side Supabase Auth account. Deploy the function whenever
its implementation changes:

```sh
supabase functions deploy admin-users
```

The function resolves login IDs to private Supabase Auth emails on the server, verifies passwords with Supabase Auth, and sends/validates the configured email OTP before returning a session when 2FA is enabled. Keep the service-role key server-side; the browser must never receive it. The function also requires the project's standard `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` secrets.
`supabase/config.toml` disables gateway JWT pre-validation only for this function because sign-in
must be callable before a user has a session; privileged actions still validate the caller's
Supabase token and active admin profile inside the function.

---

## Data Architecture & State Management

TedMas maintains local state in `localStorage` alongside Supabase synchronization:

| Storage Key | Purpose |
| :--- | :--- |
| `les_teachers` | Master roster of registered teacher accounts and plantilla details |
| `les_admins` | Administrator and principal account records |
| `les_current_user` / `currentUser` | Active logged-in session data |
| `les_teacher_profile_<ID>` | Per-teacher profile overrides (assignment, grade/section, salary grade, status) |
| `les_teacher_salary_profile` | Salary grade, step increment, and paygrade records |
| `les_teacher_payroll_profile` | Payroll breakdown, allowances, and deductions |
| `les_memos` / `les_chats` | Broadcast memorandums and direct messaging threads |
| `les_ecp_docs_<ID>` | Career progression and uploaded certificate metadata |

### Rank & Salary Grade Synchronization
To prevent mismatches across dashboard banners, directory rows, and payroll tables (such as displaying a lower `SG` alongside a stale `Master Teacher III` label), `rank`, `sg`, `position`, and `salaryGrade` are normalized through a single mapping (`SG-11` = `Teacher I` through `SG-20` = `Master Teacher III`).

---

## Maintenance & Troubleshooting Notes

- **Modal Visibility (`hidden` vs. `flex`):** Modals like `#adminManageProfileModal` use Tailwind utility classes (`hidden` / `flex`). When closing modals via JavaScript, ensure inline `style.display` is cleared (`''`) alongside adding `hidden` and removing `flex` so the modal closes reliably.
- **Clearing Stale Cache:** If testing data migrations or schema updates, inspect `localStorage` keys prefixed with `les_` in browser DevTools (`F12` → **Application** → **Local Storage**) to verify clean state sync with Supabase.

---

## Developer

**Leona Angel Tan Dar**  
Full-Stack Web Developer | 3rd-Year BS Computer Engineering Student (De La Salle Araneta University)  

Sole developer of **TedMas (Teacher & Admin Management System)**—responsible for end-to-end system architecture, role-based Admin and Teacher portal interfaces, plantilla and salary grade logic, local state synchronization, and Supabase backend integration.

