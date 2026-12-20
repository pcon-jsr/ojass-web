import { toast } from './toast.js';

export const roles = ['SUPERADMIN', 'EVENT_COORDINATOR', 'VOLUNTEER', 'VIEWER'];
export const statuses = ['DRAFT', 'OPEN', 'CLOSED', 'ONGOING', 'COMPLETED', 'CANCELLED'];
// suggestions only: a superadmin can type a new category
export const categories = ['AeroBlitz', 'CodeStorm', 'Departmental', 'Entreprenia', 'Genesis', 'Hydrobotica', 'Pixelverse', 'Quizchronicals', 'Reverberate', 'RoboRealm', 'Verve'];
export const regStatuses = ['ACTIVE', 'WITHDRAWN', 'DISQUALIFIED'];
export const payStatuses = ['PENDING', 'SUCCESS', 'FAILED', 'REFUNDED'];
export const tiers = ['TITLE', 'PLATINUM', 'GOLD', 'SILVER', 'PARTNER'];
export const isSuper = staff => staff.role === 'SUPERADMIN';
export const canEditEvent = staff => ['SUPERADMIN', 'EVENT_COORDINATOR'].includes(staff.role);
export const canCheckIn = staff => ['SUPERADMIN', 'EVENT_COORDINATOR', 'VOLUNTEER'].includes(staff.role);
export const canAllot = isSuper;
export const boolOptions = [['', 'All'], ['true', 'Yes'], ['false', 'No']];
export const show = v => v == null || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
export const date = v => v ? new Date(v).toLocaleString('en-IN').replace(/\s/g, '\u00a0') : '—';
export const money = (v, c = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: c }).format(v / 100);
export const num = v => v === '' || v == null ? null : Number(v);
// what to call a staff member: their name when the API has one, else the username
export const staffLabel = s => s.name || s.full_name || s.username || `#${s.id}`;

export function el(tag, attrs = {}, ...children) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false)
            continue;
        if (k === 'class')
            n.className = v;
        else if (k === 'text')
            n.textContent = v;
        else if (k === 'value')
            n.value = v;
        else if (k === 'checked')
            n.checked = v;
        else
            n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat(Infinity))
        if (c != null)
            n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
}

// Result of an action, shown as a coloured toast: green (done), red (error), yellow (warning) or blue (info).
//   notice('Saved.')                       green
//   notice(err.message, true)              red
//   notice('Nothing to save.', 'info')     blue
//   notice('Careful.', 'warning')          yellow
// Calling it with no message does nothing; toasts dismiss themselves or with their × button.
export function notice(message = '', kind = false) {
    if (!message)
        return;
    const type = kind === true || kind === 'error' ? 'error' : kind === 'warning' ? 'warning' : kind === 'info' ? 'info' : 'success';
    if (type === 'error')
        toast({ type, title: 'Something went wrong', message });
    else
        toast({ type, title: message });
}

const busy = new WeakSet();

export async function run(control, action) {
    if (control.disabled || busy.has(control))
        return;
    busy.add(control);
    control.setAttribute('aria-busy', 'true');
    notice();
    try {
        await action();
    }
    catch (e) {
        notice(e.message || String(e), true);
    }
    finally {
        busy.delete(control);
        control.removeAttribute('aria-busy');
    }
}

export function button(label, fn, { danger = false, primary = false, disabled = false } = {}) {
    const b = el('button', {
        type: 'button',
        class: danger ? 'danger' : primary ? 'primary' : '',
        disabled
    }, label);
    b.addEventListener('click', () => run(b, fn));
    return b;
}

// Prominent "+ Add …" button, pushed to the right of a toolbar
export function addButton(label, fn) {
    const b = button(`+ ${label}`, fn, { primary: true });
    b.classList.add('add');
    return b;
}

export function actions(...children) {
    return el('div', { class: 'actions' }, children);
}

// A boxed block with a grey title bar. `actions` sit at the right of the bar;
// `flush` puts a table straight against the box edges instead of inside padding.
export function panel(title, { actions: bar = null, flush = false, className = '' } = {}, ...children) {
    return el(
        'section',
        { class: ['panel', flush ? 'flush' : '', className].filter(Boolean).join(' ') },
        el('div', { class: 'panel-header' }, el('h2', {}, title), bar),
        flush ? children : el('div', { class: 'panel-body' }, children)
    );
}

export function section(title, ...children) {
    return panel(title, {}, ...children);
}

// Page title with an optional one-line description. Returns the bar so a page can add buttons to it.
export function heading(root, title, subtitle) {
    const bar = el('div', { class: 'page-header' }, el('div', { class: 'page-titles' }, el('h1', {}, title), subtitle ? el('p', { class: 'muted' }, subtitle) : null));
    root.append(bar);
    return bar;
}

// Breadcrumb in the top bar. Items: { label, href? }; the last one is the current page.
export function setCrumbs(items = []) {
    const n = document.getElementById('crumbs');
    if (!n)
        return;
    n.replaceChildren(...items.flatMap(c => [
        el('span', { 'aria-hidden': 'true' }, '/'),
        c.href ? el('a', { href: c.href }, c.label) : el('strong', { 'aria-current': 'page' }, c.label)
    ]));
}

const tones = { OPEN: 'open', ACTIVE: 'open', SUCCESS: 'open', DRAFT: 'draft', CLOSED: 'draft', PENDING: 'draft', ONGOING: 'live', COMPLETED: 'live', CANCELLED: 'cancelled', WITHDRAWN: 'cancelled', DISQUALIFIED: 'cancelled', FAILED: 'cancelled' };
const ICONS = {
    'arrow-left': '<path d="M19 12H5M11 6l-6 6 6 6" />',
    'chevron-down': '<path d="M6 9l6 6 6-6" />',
    camera: '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.5" />'
};

// small inline SVG icon that takes the text colour of its surroundings
export function icon(name, size = 16) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icon');
    svg.innerHTML = ICONS[name] ?? '';
    return svg;
}

// "← Back to …" link with a drawn arrow instead of a text character
export function backLink(label, href) {
    return el('a', { class: 'back-link', href }, icon('arrow-left'), label);
}

export const statusLabel = s => el('span', { class: `status-label ${tones[s] ?? ''}` }, s ?? '—');

export function field(name, label, {
    type = 'text',
    value = '',
    options,
    required = false,
    fullWidth = false,
    ...attrs
} = {}) {
    let input;

    if (options) {
        input = el('select', { name, required, ...attrs });
        for (const option of options) {
            const [value, text] = Array.isArray(option) ? option : [option, option];
            input.append(el('option', { value }, text));
        }
        input.value = String(value ?? '');
    } else if (type === 'textarea') {
        input = el('textarea', { name, required, ...attrs });
        input.value = value ?? '';
    } else {
        input = el('input', { name, type, required, ...attrs });
        if (type === 'checkbox') {
            input.checked = !!value;
        } else if (type !== 'file') {
            input.value = value ?? '';
        }
    }

    const wide = fullWidth || ['textarea', 'file', 'url'].includes(type);
    return el(
        'label',
        { class: wide ? 'form-field full-width' : 'form-field' },
        el('span', {}, label),
        input
    );
}

// Groups keep related fields together without changing FormData names.
export function formGroup(title, fields) {
    return el(
        'fieldset',
        { class: 'form-group full-width' },
        el('legend', {}, title),
        el('div', { class: 'fields' }, fields)
    );
}

export function form(fields, label, onSubmit, { variant = 'default', onCancel } = {}) {
    const template = document.getElementById('admin-form-template');
    const f = template.content.firstElementChild.cloneNode(true);
    const submit = el('button', { type: 'submit', class: 'primary' }, label);

    if (variant === 'filter') {
        f.classList.add('is-filter');
    }
    f.querySelector('.fields').append(...fields);
    const controls = f.querySelector('.form-actions');
    controls.append(submit);
    if (onCancel) {
        controls.append(button('Cancel', onCancel));
    }

    f.addEventListener('submit', event => {
        event.preventDefault();
        run(submit, () => onSubmit(Object.fromEntries(new FormData(f)), f));
    });
    return f;
}

// Popup form: native <dialog>, closes on Esc, Cancel or backdrop click.
// Errors are shown inside the popup because the page notice sits behind it.
export function modal(title, fields, label, onSubmit, { wide = false, setup } = {}) {
    const dlg = el('dialog', { class: wide ? 'modal wide' : 'modal' });
    const err = el('p', { class: 'modal-error', role: 'alert', hidden: true });
    const close = () => dlg.close();
    const f = form(fields, label, async (d, formEl) => {
        err.hidden = true;
        try {
            await onSubmit(d, close, formEl);
        }
        catch (e) {
            err.textContent = e.message || String(e);
            err.hidden = false;
        }
    }, { onCancel: close });
    if (setup)
        setup(f);
    dlg.append(el('div', { class: 'modal-header' }, el('h2', {}, title)), el('div', { class: 'modal-body' }, err, f));
    dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
}

// headers: a string, or { label, key } for a column that can be sorted (needs opts.sort and opts.onSort).
// opts.onRow(index) makes the rows clickable.
export function table(headers, rows, { onRow, sort, onSort, empty = 'No records found.' } = {}) {
    if (!rows.length) {
        return el('p', { class: 'empty' }, empty);
    }

    const template = document.getElementById('admin-table-template');
    const wrapper = template.content.firstElementChild.cloneNode(true);
    const header = wrapper.querySelector('thead tr');
    const body = wrapper.querySelector('tbody');

    header.append(...headers.map(h => {
        const { label, key } = typeof h === 'string' ? { label: h } : h;
        const sorted = key && sort?.key === key;
        const th = el('th', {
            scope: 'col',
            class: key ? 'sortable' : '',
            'aria-sort': sorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : null
        }, label, sorted ? el('span', { class: 'sort-ind', 'aria-hidden': 'true' }, sort.dir === 'asc' ? '▲' : '▼') : null);
        if (key && onSort)
            th.addEventListener('click', () => onSort(key));
        return th;
    }));
    rows.forEach((row, i) => {
        const tr = el('tr', { class: onRow ? 'clickable' : '' }, row.map(value => el('td', {}, value instanceof Node ? value : show(value))));
        if (onRow) {
            tr.tabIndex = 0;
            tr.addEventListener('click', () => onRow(i));
            tr.addEventListener('keydown', e => {
                if (e.key === 'Enter' && e.target === tr)
                    onRow(i);
            });
        }
        body.append(tr);
    });
    return wrapper;
}

const labels = { ojass_id: 'OJASS ID', is_nitjsr: 'NIT JSR', id: 'ID', gateway_order_id: 'Order ID', gateway_payment_id: 'Payment ID' };
const labelOf = k => labels[k] ?? k.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());

export function details(data) {
    return el('dl', {}, Object.entries(data).flatMap(([k, v]) => [el('dt', {}, labelOf(k)), el('dd', {}, v instanceof Node ? v : show(v))]));
}

export function jsonDetails(label, value) {
    return el('details', {}, el('summary', {}, label), el('pre', {}, JSON.stringify(value, null, 2) ?? '—'));
}

export function link(label, hash) {
    return el('a', { href: hash }, label);
}

export function external(label, url) {
    try {
        const u = new URL(url, location.origin);
        if (!['http:', 'https:'].includes(u.protocol))
            return show(url);
        return el('a', {
            href: u.href,
            target: '_blank',
            rel: 'noopener noreferrer'
        }, label);
    }
    catch {
        return show(url);
    }
}

export function confirmAction(message) {
    return window.confirm(message);
}

// Styled replacement for window.confirm. Resolves true on the confirm button, false on anything else.
export function confirmModal({ title, message, confirmLabel = 'Confirm', danger = false }) {
    return new Promise(resolve => {
        const dlg = el('dialog', { class: 'modal confirm' });
        let result = false;
        const cancel = el('button', { type: 'button' }, 'Cancel');
        const ok = el('button', { type: 'button', class: danger ? 'danger' : 'primary' }, confirmLabel);
        ok.addEventListener('click', () => { result = true; dlg.close(); });
        cancel.addEventListener('click', () => dlg.close());
        dlg.append(
            el('div', { class: 'modal-header' }, el('h2', {}, title)),
            el('div', { class: 'modal-body' }, message),
            el('div', { class: 'modal-footer' }, ok, cancel)
        );
        dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
        dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
        document.body.append(dlg);
        dlg.showModal();
        cancel.focus();
    });
}

// Unsaved-changes guard. A view that holds edits the user has not saved registers itself:
//   guardUnsaved(node, () => number of unsaved changes)
// `node` is the view's root element; once it has been shown and later removed from the page the guard drops itself.
// The browser warns on reload / tab close, and main.js asks before moving to another page.
const guards = new Set();

export function guardUnsaved(node, count) {
    guards.add({ node, count, seen: false });
}

export function hasUnsaved() {
    let dirty = false;
    for (const g of guards) {
        if (g.node.isConnected)
            g.seen = true;
        else if (g.seen) {
            guards.delete(g);
            continue;
        }
        if (g.node.isConnected && g.count() > 0)
            dirty = true;
    }
    return dirty;
}

window.addEventListener('beforeunload', e => {
    if (hasUnsaved()) {
        e.preventDefault();
        e.returnValue = '';
    }
});

// Resolves true when there is nothing unsaved or the user agrees to throw it away.
export async function confirmDiscard(message = 'You have unsaved changes that will be lost if you leave.') {
    if (!hasUnsaved())
        return true;
    return confirmModal({ title: 'Unsaved changes', message, confirmLabel: 'Discard changes', danger: true });
}

// Right-hand detail drawer. Only one is open at a time; Esc, the backdrop or Close dismiss it.
let dismissDrawer = null;

export function closeDrawer() {
    dismissDrawer?.();
}

export function drawer({ eyebrow, title, body, footer, onClose }) {
    closeDrawer();
    const previous = document.activeElement;
    const overlay = el('div', { class: 'overlay' });
    const closeButton = el('button', { type: 'button' }, 'Close');
    const aside = el(
        'aside',
        { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        el('div', { class: 'drawer-header' }, el('div', {}, eyebrow ? el('div', { class: 'mono muted' }, eyebrow) : null, el('div', { class: 'drawer-title' }, title)), closeButton),
        el('div', { class: 'drawer-body' }, body),
        footer?.filter?.(Boolean).length ? el('div', { class: 'drawer-footer' }, footer) : null
    );
    const onKey = e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) closeDrawer(); };
    const close = () => {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        aside.remove();
        if (dismissDrawer === close)
            dismissDrawer = null;
        onClose?.();
        if (previous?.isConnected)
            previous.focus?.();
    };
    dismissDrawer = close;
    overlay.addEventListener('click', close);
    closeButton.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.append(overlay, aside);
    closeButton.focus();
    return close;
}

export function paginated(root, fields, loader, render, { limit = 50, initial = {} } = {}) {
    let filters = { ...initial }, offset = 0, pageLimit = limit, version = 0;
    const content = el('div'), status = el('span', { class: 'meta' });
    let prev, next;
    async function load() {
        const id = ++version;
        status.textContent = 'Loading…';
        prev.disabled = next.disabled = true;
        try {
            const rows = await loader({
                ...filters,
                limit: pageLimit,
                offset
            });
            if (id !== version)
                return;
            content.replaceChildren(render(rows, load));
            status.textContent = rows.length ? `Showing ${offset + 1}–${offset + rows.length}` : 'No records';
            prev.disabled = offset === 0;
            next.disabled = rows.length < pageLimit;
        }
        catch (e) {
            if (id === version) {
                status.textContent = 'Could not load';
                prev.disabled = offset === 0;
            }
            throw e;
        }
    }
    const f = form([...fields, field('limit', 'Page size', { options: [25, 50, 100, 200], value: limit })], 'Apply filters', async (d) => {
        pageLimit = Number(d.limit);
        delete d.limit;
        filters = d;
        offset = 0;
        await load();
    }, { variant: 'filter' });
    prev = button('Previous', async () => {
        offset = Math.max(0, offset - pageLimit);
        await load();
    }, { disabled: true });
    next = button('Next', async () => {
        offset += pageLimit;
        await load();
    }, { disabled: true });
    root.append(el(
        'section',
        { class: 'panel flush' },
        f,
        el('div', { class: 'toolbar' }, el('div', { class: 'toolbar-group' }, button('Refresh', load), status), el('div', { class: 'toolbar-group' }, prev, next)),
        content
    ));
    return load();
}