// All requests go to the same origin; Caddy forwards /api/* to the backend.
// The logged-in candidate's token is attached automatically.
import { clearSession, session } from './session.js';

export class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

// FastAPI sends { detail: "text" }, { detail: { message, reasons } } or, for validation errors, { detail: [{ loc, msg }] }.
function messageOf(body, status) {
    const d = body?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) return d.map(x => `${String(x.loc?.at(-1) ?? 'field')}: ${x.msg}`).join('. ');
    if (d?.message) return [d.message, ...(d.reasons || [])].join(' · ');
    return status === 429 ? 'Too many attempts. Try again later.' : `Request failed (${status})`;
}

async function request(method, path, body) {
    const token = session()?.token;
    const headers = { Accept: 'application/json' };
    const isForm = body instanceof FormData;     // file uploads: the browser sets the multipart header itself
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`/api${path}`, { method, headers, body: body === undefined || isForm ? body : JSON.stringify(body) });
    const data = res.status === 204 ? null : await res.json().catch(() => null);

    // the session ended (expired or logged out elsewhere): go and log in again
    if (res.status === 401 && token && !path.startsWith('/auth/')) {
        clearSession();
        location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    }
    if (!res.ok) throw new ApiError(messageOf(data, res.status), res.status);
    return data;
}

export const get = path => request('GET', path);
export const post = (path, body) => request('POST', path, body);
export const put = (path, body) => request('PUT', path, body);
export const patch = (path, body) => request('PATCH', path, body);
export const del = path => request('DELETE', path);
