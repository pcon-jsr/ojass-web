import {
    api,
    el,
    link,
    table,
    title,
    button,
    ask,
    popupForm,
    notice,
    go,
    refresh,
    state,
} from '../lib.js';

const reload = (msg) => {
    refresh();
    if (msg) notice(msg);
};
const act = (text, path, method, msg = `${text}: done.`, to) =>
    button(text, async () => {
        if (method === 'DELETE' && !(await ask(`${text}?`, text))) return;
        await api(path, null, method);
        if (to) {
            go(to);
            notice(msg);
        } else reload(msg);
    });
const usernamePattern = {
    pattern: '[a-z0-9_]{3,30}',
    title: '3–30 lowercase letters, digits or _',
};

export async function teams(root) {
    const [mine, invites] = await Promise.all([api('/me/teams'), api('/me/invites')]);
    root.append(title('Teams', 'Invite friends and register together'));
    root.append(
        el(
            'p',
            { class: 'center' },
            popupForm(
                'Create a team',
                [
                    ['name', 'Team name', { minlength: 2 }],
                    ['team_username', 'Team username', usernamePattern],
                ],
                'Create team',
                async (d) => {
                    go(`/teams/${(await api('/teams', d)).id}`);
                    notice('Team created.');
                },
            ),
        ),
    );
    if (invites.length)
        root.append(
            el('h2', {}, 'Invites'),
            table(
                ['Team', 'Invited by', 'Reply'],
                invites.map((i) => [
                    i.team_name,
                    `@${i.invited_by}`,
                    el(
                        'span',
                        {},
                        act('Accept', `/me/invites/${i.team_id}/accept`, 'POST', 'Joined.'),
                        ' ',
                        act('Decline', `/me/invites/${i.team_id}/decline`, 'POST', 'Declined.'),
                    ),
                ]),
            ),
        );
    root.append(
        table(
            ['Team', 'Members', 'Your role'],
            mine.map((t) => [
                link(t.name, `/teams/${t.id}`),
                t.member_count,
                t.is_leader ? 'Leader' : 'Member',
            ]),
            'You are not in a team.',
        ),
    );
}

export async function team(root, id) {
    const base = `/teams/${Number(id)}`;
    const t = await api(base);
    const lead = t.is_leader;
    root.append(
        title(t.name, 'Team'),
        el('h2', {}, 'Members'),
        // people who accepted, then (for the leader) people who have not answered yet
        table(
            ['Name', 'Username', 'Status', 'Action'],
            [
                ...t.members.map((m) => [
                    m.name,
                    `@${m.username}`,
                    m.is_leader ? 'Leader' : 'Accepted',
                    lead &&
                    !m.is_leader &&
                    act('Remove', `${base}/members/${m.username}`, 'DELETE'),
                ]),
                ...t.pending_invites.map((p) => [
                    p.name,
                    `@${p.username}`,
                    'Invited, waiting',
                    act('Cancel invite', `${base}/members/${p.username}`, 'DELETE'),
                ]),
            ],
        ),
    );
    if (lead) {
        root.append(
            el(
                'p',
                { class: 'center' },
                popupForm(
                    'Invite member',
                    [['username', 'Invite by username', usernamePattern]],
                    'Send invite',
                    async (d) => {
                        await api(`${base}/invites`, d);
                        reload('Invite sent.');
                    },
                ),
            ),
            el(
                'p',
                { class: 'center' },
                popupForm(
                    'Rename team',
                    [['name', 'Team name', { minlength: 2, value: t.name }]],
                    'Save name',
                    async (d) => {
                        await api(base, d, 'PATCH');
                        reload('Saved.');
                    },
                ),
            ),
        );
    }
    root.append(
        el('h2', {}, 'Registered events'),
        table(
            ['Event', 'Note', 'Action'],
            t.events.map((e) => [
                link(e.event_name, `/events/${e.event_slug}`),
                !e.roster_in_sync ? 'Members changed: withdraw and register again' : 'Registered',
                lead && act('Withdraw', `${base}/events/${e.event_id}/registration`, 'DELETE'),
            ]),
        ),
    );
    if (lead)
        root.append(
            el('h2', {}, 'Open team events'),
            table(
                ['Event', 'Note', 'Action'],
                (await api(`${base}/eligibility`))
                    .filter((x) => !x.registered)
                    .map((x) => [
                        x.event.name,
                        x.reasons.join(', ') || 'Eligible',
                        x.eligible &&
                        act(
                            'Register team',
                            `${base}/events/${x.event.id}/registration`,
                            'POST',
                            'Team registered.',
                        ),
                    ]),
            ),
        );
    root.append(
        el(
            'p',
            {},
            lead
                ? act('Disband team', base, 'DELETE', 'Team disbanded.', '/teams')
                : act('Leave team', `${base}/membership`, 'DELETE', 'You left the team.', '/teams'),
        ),
    );
}