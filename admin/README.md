# Admin panel (`admin/`)

The staff panel at `https://admin.<domain>`. Astro, built to static files and served by Caddy. Plain JavaScript, no framework.

Staff log in with the username and password made on first start (`ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env`) or created later under *Staff*.
What a person sees depends on their role (see the root README); the API enforces the same rules.

## Views (`src/scripts/views/`)

| View | For |
|---|---|
| `overview.js` | Dashboard numbers, audit log, own account and password |
| `events.js` | Events list (search, filters, sort, quick-inspect drawer) and the event workspace (Overview, Check-in, Registrations, Results tabs); coordinators are chosen with a search box (`coordinator-picker.js`) |
| `checkin.js` | Volunteers: look a participant up by OJASS ID and check them in |
| `candidates.js`, `payments.js` | Search participants and payments |
| `accommodation.js` | Allot hostels and rooms |
| `ambassadors.js` | Campus ambassadors: add one from an existing participant, set their code and rate, switch them on or off, see each one's referrals and earnings (SUPERADMIN edits, VIEWER reads) |
| `sponsors.js` | Sponsors with tier, order, website and logo (max 3 MB) |
| `staff.js` | Add staff and change roles |

## Code layout

```
src/
  pages/index.astro   the single page; main.js shows the views a role may open
  components/         layout pieces (header, nav, table, form, modal), CSS beside each
  scripts/            api.js (fetch helper and session), ui.js (small DOM helpers), views/
  styles/global.css
```

## Working on it without Docker

```bash
cd admin
npm install
npm run dev        # http://localhost:4321
```
