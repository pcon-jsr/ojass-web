import { post } from '../api.js';
import { bind, show } from '../form.js';
import { tokenParam } from '../session.js';

const form = document.getElementById('reset-form');
const token = tokenParam();
if (!token) {
    form.querySelector('button[type="submit"]').disabled = true;
    show(form.querySelector('.form-status'), 'This link is incomplete. Request a new one.', 'bad');
}

bind(form, async ({ password, confirm }, out) => {
    if (password !== confirm) throw new Error('The two passwords do not match.');
    const { message } = await post('/auth/reset-password', { token, new_password: password });
    show(out, message, 'ok');
    setTimeout(() => { location.href = '/login'; }, 1500);
});
