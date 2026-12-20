# Campus ambassador dashboard (`ambassador/`)

The site at `https://ambassador.<domain>`. Astro, built to static files and served by Caddy. Plain JavaScript, no framework.
It looks like the public website (same colours and font) and talks to the same API through `/api`.

Campus ambassadors share a referral code. Here they follow who signed up with it, who has paid, and what they earned.

## What an ambassador does

1. **Logs in** with their normal OJASS email or username and password (`POST /auth/login`). There is no separate account.
   The session is kept under its own key in `localStorage` because this site has its own address.
2. **Sees the dashboard** (`GET /ambassador/me`): referrals, paid, not paid, earnings, their code, and a sign-up link to copy or share on WhatsApp.
3. **Browses referrals** (`GET /ambassador/referrals`): name, college, sign-up date and payment status, with search, a paid / not paid filter and *Load more*.

The numbers refresh by themselves every minute while the page is open and visible (the list reloads only when a total changes), and with the *Refresh* button.

A participant who is not an ambassador (or whose ambassador access was switched off) sees an explanation instead of the dashboard.
Who is an ambassador, their code and their rate are managed by a SUPERADMIN in the admin panel (*Ambassadors*).

Ambassadors never see a referred person's email, phone, username or OJASS ID; the API does not send them.

## Pages

| Page | What it does |
|---|---|
| `/` | The dashboard (sends you to `/login/` without a session) |
| `/login/` | Log in. *Forgot password* and *Create an account* link to the main website |

## Code layout

```
src/
  pages/        index.astro (dashboard), login/index.astro
  layouts/      Base.astro: head, top bar, footer
  components/   each .astro component has its own .css next to it
  scripts/      api.js (fetch helper), session.js (login in localStorage), form.js, format.js,
                login.js, topbar.js, dashboard.js
  styles/       global.css: theme colours, fonts, base styles (same theme as web/)
public/         favicon and the display font
```

Names and other text from the API are put on the page with `textContent`, never `innerHTML`.

## Working on it without Docker

The API must be running on port 8000 (the dev stack does that). Log in with an account that a SUPERADMIN has made an ambassador.

```bash
cd ambassador
npm install
npm run dev        # http://localhost:4323
```

`/api` is proxied to the running API (see `astro.config.mjs`; set `API_TARGET` to use another address).
In this mode the *Forgot password* link points at the same address, so try those links on the Docker stack instead.
