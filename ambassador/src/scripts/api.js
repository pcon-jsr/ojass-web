// All requests go to the same origin; Caddy forwards /api/* to the OJASS backend.
// The logged-in ambassador's token is attached automatically.
import { clearSession, session } from './session.js';

export class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

// FastAPI sends { detail: "text" } or, for validation errors, { detail: [{ loc, msg }] }.
function messageOf(body, status) {
    const d = body?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) return d.map(x => `${String(x.loc?.at(-1) ?? 'field')}: ${x.msg}`).join('. ');
    return status === 429 ? 'Too many attempts. Try again later.' : `Request failed (${status})`;
}

async function request(method, path, body) {
    const token = session()?.token;
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    try {
        res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    }
    catch {
        throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);

    // the session ended (expired or logged out elsewhere): log in again
    if (res.status === 401 && token && !path.startsWith('/auth/')) {
        clearSession();
        location.href = '/login/';
    }
    if (!res.ok) throw new ApiError(messageOf(data, res.status), res.status);
    return data;
}

export const get = path => request('GET', path);
export const post = (path, body) => request('POST', path, body);
