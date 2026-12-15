import { post } from '../api.js';
import { bind } from '../form.js';
import { nextUrl, saveSession } from '../session.js';

bind(document.getElementById('login-form'), async ({ identifier, password }) => {
    saveSession(await post('/auth/login', { identifier: identifier.trim(), password }));
    location.href = nextUrl();
});
