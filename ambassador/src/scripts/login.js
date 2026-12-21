import { post } from './api.js';
import { bind } from './form.js';
import { mainSite, $ } from './format.js';
import { saveSession, session } from './session.js';

// already logged in
if (session()) location.replace('/');

// password reset and sign-up live on the main OJASS website
$('forgot-link').href = mainSite('/forgot-password');
$('signup-link').href = mainSite('/signup');

bind($('login-form'), async ({ identifier, password }) => {
    saveSession(await post('/auth/login', { identifier: identifier.trim(), password }));
    location.href = '/';
});
