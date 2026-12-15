// Step 2 of signup: the emailed link brings the token; the candidate adds their details.
import { post } from '../api.js';
import { bind, show } from '../form.js';
import { saveSession, tokenParam } from '../session.js';

const form = document.getElementById('signup-form');
const token = tokenParam();
const out = form.querySelector('.form-status');

if (!token) {
    form.querySelector('button[type="submit"]').disabled = true;
    show(out, 'This link is incomplete. Open the link from your email, or start again.', 'bad');
}

form.elements.username.addEventListener('input', e => { e.target.value = e.target.value.toLowerCase(); });

bind(form, async data => {
    if (data.password !== data.confirm) throw new Error('The two passwords do not match.');

    const body = { token, name: data.name.trim(), username: data.username, password: data.password, gender: data.gender };
    for (const key of ['college', 'phone', 'city']) if (data[key].trim()) body[key] = data[key].trim();
    if (data.year_of_study) body.year_of_study = Number(data.year_of_study);

    saveSession(await post('/auth/signup/complete', body));
    show(out, 'Account created. Taking you in…', 'ok');
    location.href = '/account';
});
