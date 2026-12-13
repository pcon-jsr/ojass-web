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
// every table starts with a serial number column, unless its first column is already a rank
export const table = (head, rows, empty = 'Nothing here yet.') => {
    if (!rows.length) return el('p', { class: 'empty' }, empty);
    const numbered = head[0] !== 'Rank';
    const columns = numbered ? ['no.', ...head] : head;
    const body = numbered ? rows.map((r, i) => [String(i + 1).padStart(2, '0'), ...r]) : rows;
    return el(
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
                    columns.map((h) => el('th', { scope: 'col' }, h)),
                ),
            ),
            el(
                'tbody',
                {},
                body.map((r) =>
                    el(
                        'tr',
                        {},
                        r.map((c) => el('td', {}, c)),
                    ),
                ),
            ),
        ),
    );
};
export const title = (main, sub) =>
    el('div', { class: 'title' }, el('h1', {}, main), sub && el('p', {}, sub));
export const num = (i) => String(i + 1).padStart(2, '0');
const TOASTS = {
    success: 'Success!',
    info: 'Heads up!',
    warning: 'Warning!',
    error: 'Something went wrong!',
};

// popup at the top right. type: 'success', 'info', 'warning' or 'error' (true also means error)
export function notice(text, type = 'success') {
    if (!text) return;
    if (type === true) type = 'error';
    const close = el('button', { type: 'button', 'aria-label': 'Close message' }, '×');
    const t = el(
        'div',
        { class: `toast ${type}`, role: type === 'error' ? 'alert' : 'status' },
        el('i', { 'aria-hidden': 'true' }),
        el('div', {}, el('strong', {}, TOASTS[type]), el('span', {}, text)),
        close,
    );
    close.onclick = () => t.remove();
    // an open popup covers the page, so show the message inside it
    (document.querySelector('dialog[open]') || document.getElementById('notice')).append(t);
    setTimeout(() => t.remove(), type === 'error' || type === 'warning' ? 9000 : 6000);
}
// replace: true is for redirects, so that the Back button does not loop
export function go(path, { replace = false } = {}) {
    history[replace ? 'replaceState' : 'pushState'](null, '', path);
    scrollTo(0, 0);
    dispatchEvent(new Event('popstate'));
}
// draw the current page again, without a new history entry
export const refresh = () => dispatchEvent(new Event('popstate'));
export async function run(control, fn) {
    control.disabled = true;
    try {
        await fn();
    } catch (e) {
        notice(e.message, true);
        if (e.status === 401 && !token()) go('/login'); // session expired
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

export function closePopups() {
    document.querySelectorAll('dialog').forEach((d) => {
        d.close();
        d.remove();
    });
}

export function popup(heading, ...content) {
    const close = el('button', { type: 'button', class: 'plain' }, 'Close');
    const d = el('dialog', { 'aria-label': heading }, el('h2', {}, heading), ...content, close);
    close.onclick = () => d.close();
    // click outside closes it. Keep the braces: an onclick that returns false
    // cancels the click, which stops the form inside from submitting
    d.onclick = (e) => {
        if (e.target === d) d.close();
    };
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
    return d;
}

// resolves to true only if the person presses the confirm button
export const ask = (question, action) =>
    new Promise((resolve) => {
        const yes = el('button', { type: 'button' }, action);
        const d = popup(question, yes);
        yes.onclick = () => d.close('yes');
        d.addEventListener('close', () => resolve(d.returnValue === 'yes'));
    });

// a button that opens a form in a popup
export function popupForm(label, fields, submitLabel, submit) {
    const open = el('button', { type: 'button' }, label);
    open.onclick = () => popup(label, form(fields, submitLabel, submit));
    return open;
}