import { api, el, link, rows, title, form, button, notice, go, state } from '../lib.js';

const reload = (msg) => {
    go(location.pathname);
    if (msg) notice(msg);
};
const act = (text, path, method, msg = `${text}: done.`, to) =>
    button(text, async () => {
        if (method === 'DELETE' && !confirm(`${text}?`)) return;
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
    if (invites.length)
        root.append(
            el('h2', {}, 'Invites'),
            rows(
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
        rows(
            ['no.', 'Team', 'Members', 'Your role'],
            mine.map((t) => [
                link(t.name, `/teams/${t.id}`),
                `${t.member_count} members`,
                t.is_leader ? 'Leader' : 'Member',
            ]),
            'You are not in a team.',
        ),
        el('h2', {}, 'Create a team'),
        form(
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
    );
}

export async function team(root, id) {
    const base = `/teams/${Number(id)}`;
    const t = await api(base);
    const lead = t.is_leader;
    root.append(
        title(t.name, 'Team'),
        el('h2', {}, 'Members'),
        rows(
            ['no.', 'Name', 'Username', 'Role', 'Action'],
            t.members.map((m) => [
                m.name,
                `@${m.username}`,
                m.is_leader ? 'Leader' : 'Member',
                lead && !m.is_leader && act('Remove', `${base}/members/${m.username}`, 'DELETE'),
            ]),
        ),
    );
    if (lead) {
        root.append(
            rows(
                ['Invited', 'Action'],
                t.pending_invites.map((p) => [
                    `@${p.username}`,
                    act('Cancel invite', `${base}/members/${p.username}`, 'DELETE'),
                ]),
                'No pending invites.',
            ),
            form(
                [['username', 'Invite by username', usernamePattern]],
                'Send invite',
                async (d) => {
                    await api(`${base}/invites`, d);
                    reload('Invite sent.');
                },
            ),
            el('h2', {}, 'Rename'),
            form(
                [['name', 'Team name', { minlength: 2, value: t.name }]],
                'Save name',
                async (d) => {
                    await api(base, d, 'PATCH');
                    reload('Saved.');
                },
            ),
        );
    }
    root.append(
        el('h2', {}, 'Registered events'),
        rows(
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
            rows(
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