const KEY = 'ojass.session';
export const state = { me: null };
export const token = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

export async function api(path, body, method = body ? 'POST' : 'GET') {
    const headers = {};
    if (token()) headers.Authorization = `Bearer ${token()}`;
    if (body) headers['Content-Type'] = 'application/json';
    const res = await fetch(`/api${path}`, {
        method,
        headers,
        body: body && JSON.stringify(body),
        cache: 'no-store',
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    if (res.status === 401 && path !== '/auth/login') {
        setToken(null);
        state.me = null;
    }
    const d = data?.detail;
    const msg = Array.isArray(d)
        ? d.map((x) => `${x.loc.at(-1)}: ${x.msg}`).join('; ')
        : d?.reasons
            ? `${d.message}: ${d.reasons.join(', ')}`
            : d;
    throw Object.assign(new Error(msg || `Request failed (${res.status})`), { status: res.status });
}

export function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs))
        if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
    n.append(...kids.flat(9).filter((k) => k != null && k !== false));
    return n;
}
export const link = (text, href) => el('a', { href }, text);
export const date = (v) =>
    new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const rupees = (p) => `₹${p / 100}`;
export const list = (items, row, empty = 'Nothing here yet.') =>
    items.length
        ? el(
            'ul',
            { class: 'list' },
            items.map((i) => el('li', {}, row(i))),
        )
        : el('p', {}, empty);
// head: column titles; rows: arrays of cells
export const table = (head, rows, empty = 'Nothing here yet.') =>
    rows.length
        ? el(
            'div',
            { class: 'scroll' },
            el(
                'table',
                {},
                el(
                    'thead',
                    {},
                    el(
                        'tr',
                        {},
                        head.map((h) => el('th', { scope: 'col' }, h)),
                    ),
                ),
                el(
                    'tbody',
                    {},
                    rows.map((r) =>
                        el(
                            'tr',
                            {},
                            r.map((c) => el('td', {}, c)),
                        ),
                    ),
                ),
            ),
        )
        : el('p', { class: 'empty' }, empty);
// stacked rows for short lists that are not tabular data
export const rows = (_, data, empty) =>
    list(data, (r) => [el('strong', {}, r[0]), ...r.slice(1).map((c) => el('span', {}, c))], empty);
export const title = (main, sub) =>
    el('div', { class: 'title' }, el('h1', {}, main), sub && el('p', {}, sub));
export const num = (i) => String(i + 1).padStart(2, '0');
// popup at the top right; click it to dismiss
export function notice(text, error = false) {
    if (!text) return;
    const t = el(
        'button',
        { type: 'button', class: error ? 'toast error' : 'toast', role: error ? 'alert' : null },
        text,
    );
    t.onclick = () => t.remove();
    document.getElementById('notice').append(t);
    setTimeout(() => t.remove(), error ? 9000 : 6000);
}
export function go(path) {
    history.pushState(null, '', path);
    dispatchEvent(new Event('popstate'));
}
export async function run(control, fn) {
    control.disabled = true;
    try {
        await fn();
    } catch (e) {
        notice(e.message, true);
    } finally {
        control.disabled = false;
    }
}
export function button(text, fn) {
    const b = el('button', { type: 'button' }, text);
    b.onclick = () => run(b, fn);
    return b;
}
// fields: [name, label, attrs, options]; empty optional fields are not sent
export function form(fields, label, submit) {
    const b = el('button', {}, label);
    const f = el(
        'form',
        {},
        fields.map(([name, text, attrs = {}, options]) =>
            el(
                'label',
                {},
                text,
                options
                    ? el(
                        'select',
                        { name, ...attrs },
                        options.map(([v, t]) => el('option', { value: v }, t)),
                    )
                    : el('input', { name, required: true, ...attrs }),
            ),
        ),
        b,
    );
    f.onsubmit = (e) => {
        e.preventDefault();
        run(b, () =>
            submit(Object.fromEntries([...new FormData(f)].filter(([, v]) => v !== '')), f),
        );
    };
    return f;
}