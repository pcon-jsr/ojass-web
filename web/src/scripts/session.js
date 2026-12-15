// The logged-in candidate. Kept in localStorage so it survives tabs and restarts;
// the token itself expires on the server (expires_at).
// (The navbar has a tiny inline copy of the read side, see components/Navbar.astro.)
const KEY = 'ojass.session';

export function session() {
    try {
        const s = JSON.parse(localStorage.getItem(KEY) || 'null');
        if (s && new Date(s.expires_at) > new Date()) return s;
    }
    catch { /* fall through */ }
    return null;
}

export function saveSession({ token, expires_at, candidate }) {
    localStorage.setItem(KEY, JSON.stringify({ token, expires_at, username: candidate.username, name: candidate.name }));
}

export const clearSession = () => localStorage.removeItem(KEY);

// For pages that need a login: send visitors to /login and bring them back afterwards.
export function requireSession() {
    if (session()) return true;
    location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    return false;
}

// ?next=/events/foo, only ever a path on this site
export function nextUrl(fallback = '/account') {
    const next = new URLSearchParams(location.search).get('next');
    return next && /^\/(?![/\\])/.test(next) ? next : fallback;
}

export const tokenParam = () => new URLSearchParams(location.search).get('token') || '';
