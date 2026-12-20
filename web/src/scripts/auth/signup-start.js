// Step 1 of signup: only an email. The API always answers the same way,
// so we never learn (or reveal) whether the address already has an account.
import { post } from '../api.js';
import { bind } from '../form.js';
import { referralCode } from '../referral.js';

const form = document.getElementById('email-form');
const sent = document.getElementById('email-sent');

const code = referralCode();
if (code) {
    const note = document.getElementById('ref-note');
    note.textContent = `Referral code ${code} will be applied.`;
    note.hidden = false;
}

bind(form, async ({ email }) => {
    const body = { email: email.trim() };
    if (code) body.referral_code = code;
    const { message } = await post('/auth/signup/start', body);
    document.getElementById('email-sent-text').textContent = message;
    form.hidden = true;
    sent.hidden = false;
});
