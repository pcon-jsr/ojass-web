// Step 1 of signup: only an email. The API always answers the same way,
// so we never learn (or reveal) whether the address already has an account.
import { post } from '../api.js';
import { bind } from '../form.js';

const form = document.getElementById('email-form');
const sent = document.getElementById('email-sent');

bind(form, async ({ email }) => {
    const { message } = await post('/auth/signup/start', { email: email.trim() });
    document.getElementById('email-sent-text').textContent = message;
    form.hidden = true;
    sent.hidden = false;
});
