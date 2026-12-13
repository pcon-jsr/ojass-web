const KEY = 'ojass.staff.session';

export function session() {
    try {
        return JSON.parse(sessionStorage.getItem(KEY) || 'null');
    }
    catch {
        return null;
    }
}

export function saveSession(data) {
    sessionStorage.setItem(KEY, JSON.stringify({ token: data.token, expires_at: data.expires_at }));
}

export function clearSession() {
    sessionStorage.removeItem(KEY);
}

export function query(params = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params))
        if (v !== '' && v != null)
            q.set(k, String(v));
    return q.size ? `?${q}` : '';
}

export async function api(path, { method = 'GET', body, raw = false, anonymous = false } = {}) {
    const headers = new Headers();
    const s = session();
    if (!anonymous && s?.token)
        headers.set('Authorization', `Bearer ${s.token}`);
    if (body !== undefined && !(body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(body);
    }
    const response = await fetch(`/api${path}`, {
        method,
        headers,
        body,
        cache: 'no-store'
    });
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        const detail = data?.detail;
        const message = Array.isArray(detail) ? detail.map(x => `${(x.loc || []).join('.')}: ${x.msg}`).join('; ') : typeof detail === 'string' ? detail : `Request failed (${response.status})`;
        if (response.status === 401 && !anonymous) {
            clearSession();
            window.dispatchEvent(new Event('session-expired'));
        }
        throw new Error(message);
    }
    if (raw)
        return response;
    return response.status === 204 ? null : response.json();
}

export function fileLink(value) {
    try {
        const url = new URL(value, location.origin);
        if (url.pathname.startsWith('/files/'))
            return url.pathname;
    }
    catch { }
    return null;
}

export async function download(path, filename) {
    const response = await api(path, { raw: true });
    const url = URL.createObjectURL(await response.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
