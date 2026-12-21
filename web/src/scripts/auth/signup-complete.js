// Step 2 of signup: the emailed link brings the token; the candidate adds their details.
import { post } from '../api.js';
import { bind, show } from '../form.js';
import { saveSession, tokenParam } from '../session.js';
import { cleanCode, referralCode } from '../referral.js';

const form = document.getElementById('signup-form');
const token = tokenParam();
const out = form.querySelector('.form-status');

if (!token) {
    form.querySelector('button[type="submit"]').disabled = true;
    show(out, 'This link is incomplete. Open the link from your email, or start again.', 'bad');
}

// the emailed link carries ?ref=CODE; it can still be changed or cleared by hand
form.elements.referral_code.value = referralCode();
form.elements.referral_code.addEventListener('input', e => { e.target.value = cleanCode(e.target.value); });

form.elements.username.addEventListener('input', e => { e.target.value = e.target.value.toLowerCase(); });

bind(form, async data => {
    if (data.password !== data.confirm) throw new Error('The two passwords do not match.');

    const body = { token, name: data.name.trim(), username: data.username, password: data.password, gender: data.gender };
    for (const key of ['college', 'phone', 'city']) if (data[key].trim()) body[key] = data[key].trim();
    if (data.year_of_study) body.year_of_study = Number(data.year_of_study);
    if (data.referral_code.trim()) body.referral_code = data.referral_code.trim();

    saveSession(await post('/auth/signup/complete', body));
    show(out, 'Account created. Taking you in…', 'ok');
    location.href = '/account';
});
