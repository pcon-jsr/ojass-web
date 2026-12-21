# Website (`web/`)

The public OJASS site. Astro, built to static files and served by Caddy. Event and sponsor data is fetched in the browser from the API,
so new events and sponsors show up without a rebuild.

## Pages

| Page | What it does |
|---|---|
| `/` | Home: hero, three events, sponsor slider |
| `/events`, `/events/<slug>` | All events with a category filter; one event with its details, coordinator, rulebooks, Register box and (once published) results |
| `/sponsors` | Sponsors grouped by tier: Title, Platinum, Gold, Silver, Partner |
| `/signup`, `/signup/complete`, `/login`, `/forgot-password`, `/reset-password` | Accounts: an emailed link, then the details form. `/signup?ref=<CODE>` carries a campus ambassador's referral code through to the form (`scripts/referral.js`) |
| `/account` | Profile, activation, ticket, event registrations, accommodation pass |
| `/teams`, `/team?id=` | Create teams, invite people, manage members, register a team |

An event shows on the site once it is not a DRAFT and has a banner. Caddy serves the single page `src/pages/event/` for every `/events/<slug>`.

## How activation works

1. **Profile picture.** The photo must show the participant's face. The server cannot check that, so the participant confirms it and the desk compares it at check-in.
2. **Payment** through Razorpay Checkout. The account gets its OJASS ID once the payment is confirmed.

Registering for events and creating teams need an activated account. Once activated, `/account` offers **Download my ticket**:
a JPEG with a QR code of the OJASS ID, the profile picture, the name and the OJASS ID. It is drawn in the browser (`src/scripts/account/ticket.js`); the server does nothing.

Every image upload is limited to 3 MB (PNG, JPEG or WebP).

## Code layout

```
src/
  pages/        one file per route (thin: they only place components)
  components/   each .astro component has its own .css next to it
  layouts/      Base.astro: head, navbar, footer
  scripts/      browser code: api.js (fetch helper), session.js (login in localStorage),
                format.js / form.js (small helpers), one folder or file per page
  styles/       global.css: theme colours, fonts, base styles
public/         favicon and the display font
```

The theme is *Berry Sunrise* in `src/styles/global.css`. The hero's WebGL scene reads its colours from there.

## Working on it without Docker

The API must be running on port 8000 (the dev stack does that):

```bash
cd web
npm install
npm run dev        # http://localhost:4322
```

`/api` and `/files` are proxied to the running API and Caddy (see `astro.config.mjs`).
