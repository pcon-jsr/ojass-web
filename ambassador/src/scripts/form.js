// Shared form plumbing: validate, disable the button while sending, show errors.
export function show(out, text, tone = '') {
    out.textContent = text;
    out.className = `form-status ${tone}`.trim();
    out.hidden = !text;
}

export function bind(form, handler) {
    const button = form.querySelector('button[type="submit"]');
    const out = form.querySelector('.form-status');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        show(out, '');
        try {
            await handler(Object.fromEntries(new FormData(form)), out);
        }
        catch (err) {
            show(out, err.message || 'Something went wrong. Please try again.', 'bad');
        }
        finally {
            button.disabled = false;
            button.removeAttribute('aria-busy');
        }
    });
}
