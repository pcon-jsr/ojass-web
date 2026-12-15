// The /account page: loads the candidate once, then fills each card.
import { get } from '../api.js';
import { $ } from '../format.js';
import { requireSession } from '../session.js';
import { renderAccommodation } from './accommodation.js';
import { renderActivation } from './activation.js';
import { renderProfile } from './profile.js';
import { renderRegistrations } from './registrations.js';

async function load() {
    let me;
    try { me = await get('/me'); }
    catch { return $('profile-body').replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Could not load your account. Please try again later.' })); }

    renderProfile(me);
    renderActivation(me, load);       // load again after paying, so every card shows the new state
    renderRegistrations(me);
    renderAccommodation(me);
}

if (requireSession()) load();
