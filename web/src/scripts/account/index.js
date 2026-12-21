// The /account page: loads the candidate once, then fills each card. The cards are the panels of the tabs.
import { get } from '../api.js';
import { $, el, h, initials } from '../format.js';
import { requireSession } from '../session.js';
import { initTabs } from '../ui/tabs.js';
import { toast } from '../ui/toast.js';
import { renderAccommodation } from './accommodation.js';
import { renderActivation } from './activation.js';
import { renderProfile } from './profile.js';
import { renderRegistrations } from './registrations.js';

const PANELS = ['registrations', 'profile', 'activation', 'accommodation'];
for (const id of PANELS) $(id).setAttribute('role', 'tabpanel');

// #profile, #activation ... in the address opens that tab, and picking a tab updates it
const tabs = initTabs($('acct-tabs'), 'registrations', (key, { user }) => {
    for (const id of PANELS) $(id).hidden = id !== key;
    if (user) history.replaceState(null, '', `#${key}`);
});

let first = true;
async function load() {
    let me;
    try { me = await get('/me'); }
    catch {
        toast.error('Could not load your account. Please try again later.');
        $('account-sub').textContent = 'Could not load your account.';
        return;
    }
    $('account').dataset.activated = me.paid ? 'yes' : 'no';
    renderProfile(me);
    renderActivation(me, load);       // load again after paying, so every card shows the new state
    renderRegistrations(me);

    // first load: open the tab from the address, else Registrations (Activation while not activated yet)
    const wanted = location.hash.slice(1);
    if (first) tabs.activate(PANELS.includes(wanted) ? wanted : me.paid ? 'registrations' : 'activation');
    const revealed = renderAccommodation(me);
    if (first && wanted === 'accommodation') revealed.then(() => tabs.activate('accommodation'));
    first = false;
}

if (requireSession()) load();