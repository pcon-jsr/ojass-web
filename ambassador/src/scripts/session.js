// The logged-in ambassador. This site has its own address, so it keeps its own login
// (the same OJASS account, a separate session). The token expires on the server (expires_at).
const KEY = 'ojass.ambassador.session';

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

// For pages that need a login.
export function requireSession() {
    if (session()) return true;
    location.replace('/login/');
    return false;
}
