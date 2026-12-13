export const roles = ['SUPERADMIN', 'EVENT_COORDINATOR', 'DESK_VOLUNTEER', 'VIEWER'];
export const statuses = ['DRAFT', 'OPEN', 'CLOSED', 'ONGOING', 'COMPLETED', 'CANCELLED'];
export const categories = ['CULTURAL', 'TECHNICAL', 'GENERAL', 'MISCELLANEOUS'];
export const regStatuses = ['ACTIVE', 'WITHDRAWN', 'DISQUALIFIED'];
export const payStatuses = ['PENDING', 'SUCCESS', 'FAILED', 'REFUNDED'];
export const tiers = ['TITLE', 'PLATINUM', 'GOLD', 'SILVER', 'PARTNER'];
export const isSuper = staff => staff.role === 'SUPERADMIN';
export const canEditEvent = staff => ['SUPERADMIN', 'EVENT_COORDINATOR'].includes(staff.role);
export const canCheckIn = staff => ['SUPERADMIN', 'EVENT_COORDINATOR', 'DESK_VOLUNTEER'].includes(staff.role);
export const canAllot = staff => ['SUPERADMIN', 'DESK_VOLUNTEER'].includes(staff.role);
export const boolOptions = [['', 'All'], ['true', 'Yes'], ['false', 'No']];
export const show = v => v == null || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
export const date = v => v ? new Date(v).toLocaleString('en-IN') : '—';
export const money = (v, c = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: c }).format(v / 100);
export const num = v => v === '' || v == null ? null : Number(v);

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

export function notice(message = '', error = false) {
    const n = document.getElementById('notice');
    n.textContent = message;
    n.dataset.error = String(error);
    n.hidden = !message;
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

export function section(title, ...children) {
    return el('section', {}, el('h2', {}, title), children);
}

export function heading(root, title, subtitle) {
    root.append(el('h1', {}, title));
    if (subtitle)
        root.append(el('p', { class: 'muted' }, subtitle));
}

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
    dlg.append(el('h2', {}, title), err, f);
    dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
}

export function table(headers, rows) {
    if (!rows.length) {
        return el('p', { class: 'muted' }, 'No records found.');
    }

    const template = document.getElementById('admin-table-template');
    const wrapper = template.content.firstElementChild.cloneNode(true);
    const header = wrapper.querySelector('thead tr');
    const body = wrapper.querySelector('tbody');

    header.append(...headers.map(label => el('th', { scope: 'col' }, label)));
    for (const row of rows) {
        const cells = row.map(value => el('td', {}, value instanceof Node ? value : show(value)));
        body.append(el('tr', {}, cells));
    }
    return wrapper;
}

export function details(data) {
    return el('dl', {}, Object.entries(data).flatMap(([k, v]) => [el('dt', {}, k.replaceAll('_', ' ')), el('dd', {}, v instanceof Node ? v : show(v))]));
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

export function paginated(root, fields, loader, render, { limit = 50, initial = {} } = {}) {
    let filters = { ...initial }, offset = 0, pageLimit = limit, version = 0;
    const content = el('div'), status = el('span', { class: 'muted' });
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
            status.textContent = rows.length ? `${offset + 1}–${offset + rows.length}` : 'No records';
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
    root.append(f, el('div', { class: 'toolbar' }, prev, next, button('Refresh', load), status), content);
    return load();
}

export const dateInput = v => {
    if (!v)
        return '';
    const d = new Date(v);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};