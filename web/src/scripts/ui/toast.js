// Toasts and a confirm dialog that match the site, instead of the browser's alert() and confirm().
//   toast.success('Saved'), toast.error('Could not save'), toast.info('Heads up'), toast.warning('Careful')
//   Standard colours: green success, blue info, amber warning, red error. Each has a default title;
//   pass { title: '' } for a message without one.
//   toast.info('Message', { title: 'Team invite', duration: 7000 })
//   if (await confirmDialog({ title: 'Leave team?', message: '...', confirmLabel: 'Leave', danger: true })) ...
import './ui.css';

const NS = 'http://www.w3.org/2000/svg';
const GLYPH = {      // simple stroke icons, drawn white inside a coloured circle
    success: 'M5 12.5l4.5 4.5L19 7.5',
    info: 'M12 11v6M12 7.2v.1',
    warning: 'M12 6.5v7M12 17.5v.1',
    error: 'M7.5 7.5l9 9M16.5 7.5l-9 9',
    close: 'M6 6l12 12M18 6L6 18',
};
const TITLE = { success: 'Success', info: 'Heads up', warning: 'Warning', error: 'Something went wrong' };
let box;

function svg(name, size) {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('width', size);
    s.setAttribute('height', size);
    s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2.4');
    s.setAttribute('stroke-linecap', 'round');
    s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', GLYPH[name]);
    s.append(path);
    return s;
}

function container() {
    if (!box) {
        box = document.createElement('div');
        box.className = 'oj-toasts';
        box.setAttribute('role', 'region');
        box.setAttribute('aria-label', 'Notifications');
        document.body.append(box);
    }
    return box;
}

function show(type, message, { title = TITLE[type], duration = 4500 } = {}) {
    const node = document.createElement('div');
    node.className = `oj-toast oj-toast--${type}`;
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const icon = document.createElement('span');
    icon.className = 'oj-toast-icon';
    icon.append(svg(type, 20));

    const body = document.createElement('div');
    body.className = 'oj-toast-body';
    if (title) {
        const t = document.createElement('strong');
        t.className = 'oj-toast-title';
        t.textContent = title;
        body.append(t);
    }
    const msg = document.createElement('span');
    msg.className = 'oj-toast-msg';
    msg.textContent = message;
    body.append(msg);

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'oj-toast-close';
    close.setAttribute('aria-label', 'Dismiss');
    close.append(svg('close', 18));

    node.append(icon, body, close);

    const parent = container();
    while (parent.children.length >= 4) parent.firstChild.remove();     // never let them pile up
    parent.append(node);

    let timer;
    const remove = () => {
        clearTimeout(timer);
        node.classList.add('leaving');
        setTimeout(() => node.remove(), 200);
    };
    const start = () => { timer = setTimeout(remove, duration); };
    close.addEventListener('click', remove);
    node.addEventListener('mouseenter', () => clearTimeout(timer));      // reading it: do not take it away
    node.addEventListener('mouseleave', start);
    start();
    return remove;
}

export const toast = {
    success: (m, o) => show('success', m, o),
    error: (m, o) => show('error', m, { duration: 6500, ...o }),
    info: (m, o) => show('info', m, o),
    warning: (m, o) => show('warning', m, { duration: 6000, ...o }),
};

export function confirmDialog({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false } = {}) {
    return new Promise(resolve => {
        const dialog = document.createElement('dialog');
        dialog.className = 'oj-dialog';
        const form = document.createElement('form');
        form.method = 'dialog';

        const h = document.createElement('h2');
        h.textContent = title;
        form.append(h);
        if (message) {
            const p = document.createElement('p');
            p.textContent = message;
            form.append(p);
        }
        const actions = document.createElement('div');
        actions.className = 'oj-dialog-actions';
        const cancel = document.createElement('button');
        Object.assign(cancel, { type: 'button', className: 'oj-cancel', textContent: cancelLabel });
        const ok = document.createElement('button');
        Object.assign(ok, { type: 'submit', className: `oj-ok${danger ? ' danger' : ''}`, textContent: confirmLabel });
        actions.append(cancel, ok);
        form.append(actions);
        dialog.append(form);
        document.body.append(dialog);

        let answer = false;
        ok.addEventListener('click', () => { answer = true; });
        cancel.addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // the dim area around it
        dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); });
        dialog.showModal();
        cancel.focus();      // the safe choice is the default one
    });
}