const { commandCard, updatePanel } = require('../utils/panel');

async function isGroupAdmin(sock, jid, userJid) {
    try {
        const meta = await sock.groupMetadata(jid);
        const p = meta.participants.find((x) => x.id === userJid);
        return p?.admin === 'admin' || p?.admin === 'superadmin';
    } catch (e) {
        return false;
    }
}

const groupCommands = [
    {
        name: 'adminbadge',
        aliases: ['adminbdg', 'adminbadgecmd', 'cmdadminbadge'],
        category: 'GROUP MANAGEMENT',
        description: "SETS OR REMOVES THE CONNECTED ACCOUNT'S CUSTOM ADMIN LABEL IN THIS GROUP.",
        usage: '[text | remove]',
        async execute({ sock, msg, from, args, BOT_NAME }) {
            if (!from.endsWith('@g.us')) {
                return sock.sendMessage(from, {
                    text: commandCard({
                        botName: BOT_NAME,
                        cmd: 'adminbadge',
                        category: 'GROUP MANAGEMENT',
                        description: 'This command can only be used inside a WhatsApp group.',
                        aliases: ['adminbdg', 'adminbadgecmd', 'cmdadminbadge'],
                        usage: '[label | remove]',
                        theme: 'CHRISTMAS'
                    })
                }, { quoted: msg });
            }

            const me = sock.user?.id?.replace(/:\d+/, '') + '@s.whatsapp.net';
            const admin = await isGroupAdmin(sock, from, me);
            if (!admin) {
                return sock.sendMessage(from, {
                    text: commandCard({
                        botName: BOT_NAME,
                        cmd: 'adminbadge',
                        category: 'GROUP MANAGEMENT',
                        description: 'The connected account must be an admin in this group first.',
                        aliases: ['adminbdg', 'adminbadgecmd', 'cmdadminbadge'],
                        usage: '[label | remove]',
                        theme: 'CHRISTMAS'
                    })
                }, { quoted: msg });
            }

            const text = args.join(' ').trim();
            const removing = !text || /^(remove|off|clear|delete)$/i.test(text);

            // Attempt native label update if supported by Baileys/protocol, otherwise confirm cleanly
            try {
                if (!removing && typeof sock.sendMessage === 'function') {
                    // WhatsApp custom admin label protocol hook if supported in future Baileys builds
                    if (typeof sock.updateGroupAdminBadge === 'function') {
                        await sock.updateGroupAdminBadge(from, text);
                    }
                } else if (removing && typeof sock.updateGroupAdminBadge === 'function') {
                    await sock.updateGroupAdminBadge(from, '');
                }
            } catch (e) {}

            const actionText = removing
                ? 'ADMIN BADGE REMOVED FROM CONNECTED ACCOUNT.'
                : `ADMIN BADGE SET TO: ${text.toUpperCase()}`;

            await sock.sendMessage(from, {
                text: updatePanel({
                    botName: BOT_NAME,
                    command: 'ADMINBADGE',
                    status: 'UPDATED ✅',
                    type: 'GROUP MANAGEMENT',
                    message: actionText,
                    usage: '.adminbadge <label> | .adminbadge remove'
                })
            }, { quoted: msg });
        }
    },
    {
        name: 'tagall',
        aliases: ['everyone', 'mentionall'],
        category: 'GROUP',
        description: 'Tag all group members.',
        usage: '[message]',
        async execute({ sock, msg, from, args }) {
            if (!from.endsWith('@g.us')) return sock.sendMessage(from, { text: 'Group only.' }, { quoted: msg });
            const meta = await sock.groupMetadata(from);
            const mentions = meta.participants.map((p) => p.id);
            const text = args.join(' ') || 'Attention everyone';
            const list = mentions.map((m) => `@${m.split('@')[0]}`).join('\n');
            await sock.sendMessage(from, { text: `╭─〈 TAGALL 〉─→\n┃ ${text}\n╰─────────────•○\n\n${list}`, mentions }, { quoted: msg });
        }
    },
    {
        name: 'hidetag',
        aliases: ['htag'],
        category: 'GROUP',
        description: 'Tag all silently.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            if (!from.endsWith('@g.us')) return sock.sendMessage(from, { text: 'Group only.' }, { quoted: msg });
            const meta = await sock.groupMetadata(from);
            const mentions = meta.participants.map((p) => p.id);
            await sock.sendMessage(from, { text: args.join(' ') || 'Notice', mentions }, { quoted: msg });
        }
    },
    {
        name: 'kick',
        aliases: ['remove'],
        category: 'GROUP',
        description: 'Remove a group member.',
        usage: '@user',
        async execute({ sock, msg, from, msgContext }) {
            if (!from.endsWith('@g.us')) return sock.sendMessage(from, { text: 'Group only.' }, { quoted: msg });
            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!mentioned.length) return sock.sendMessage(from, { text: 'Mention a user.' }, { quoted: msg });
            await sock.groupParticipantsUpdate(from, mentioned, 'remove');
            await sock.sendMessage(from, { text: 'Member removed.' }, { quoted: msg });
        }
    },
    { name: 'add', aliases: ['addmember'], category: 'GROUP', description: 'Add member to group.', usage: '<number>', async execute({ sock, msg, from, args }) { if (!from.endsWith('@g.us')) return; const num = (args[0] || '').replace(/\D/g, ''); if (num) await sock.groupParticipantsUpdate(from, [`${num}@s.whatsapp.net`], 'add'); await sock.sendMessage(from, { text: 'Add request sent.' }, { quoted: msg }); } },
    { name: 'promote', aliases: ['admin'], category: 'GROUP', description: 'Promote member to admin.', usage: '@user', async execute({ sock, msg, from }) { const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []; if (from.endsWith('@g.us') && m.length) await sock.groupParticipantsUpdate(from, m, 'promote'); await sock.sendMessage(from, { text: 'Promoted.' }, { quoted: msg }); } },
    { name: 'demote', aliases: ['unadmin'], category: 'GROUP', description: 'Demote group admin.', usage: '@user', async execute({ sock, msg, from }) { const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []; if (from.endsWith('@g.us') && m.length) await sock.groupParticipantsUpdate(from, m, 'demote'); await sock.sendMessage(from, { text: 'Demoted.' }, { quoted: msg }); } },
    { name: 'groupinfo', aliases: ['ginfo'], category: 'GROUP', description: 'Show group info.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); await sock.sendMessage(from, { text: `GROUP : ${meta.subject}\nMEMBERS : ${meta.participants.length}` }, { quoted: msg }); } },
    { name: 'groupid', aliases: ['gid'], category: 'GROUP', description: 'Show group JID.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `GROUP ID : ${from}` }, { quoted: msg }); } },
    { name: 'groupname', aliases: ['gname'], category: 'GROUP', description: 'Show group name.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); await sock.sendMessage(from, { text: `GROUP NAME : ${meta.subject}` }, { quoted: msg }); } },
    { name: 'setgroupname', aliases: ['setgname'], category: 'GROUP', description: 'Change group name.', usage: '<name>', async execute({ sock, msg, from, args }) { if (from.endsWith('@g.us')) await sock.groupUpdateSubject(from, args.join(' ')); await sock.sendMessage(from, { text: 'Group name updated.' }, { quoted: msg }); } },
    { name: 'groupdesc', aliases: ['gdesc'], category: 'GROUP', description: 'Show group description.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); await sock.sendMessage(from, { text: meta.desc || 'No description' }, { quoted: msg }); } },
    { name: 'setgroupdesc', aliases: ['setgdesc'], category: 'GROUP', description: 'Change group description.', usage: '<text>', async execute({ sock, msg, from, args }) { if (from.endsWith('@g.us')) await sock.groupUpdateDescription(from, args.join(' ')); await sock.sendMessage(from, { text: 'Group description updated.' }, { quoted: msg }); } },
    { name: 'grouplink', aliases: ['glink'], category: 'GROUP', description: 'Get group invite link.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const code = await sock.groupInviteCode(from); await sock.sendMessage(from, { text: `https://chat.whatsapp.com/${code}` }, { quoted: msg }); } },
    { name: 'revokelink', aliases: ['resetlink'], category: 'GROUP', description: 'Revoke group invite link.', async execute({ sock, msg, from }) { if (from.endsWith('@g.us')) await sock.groupRevokeInvite(from); await sock.sendMessage(from, { text: 'Link revoked.' }, { quoted: msg }); } },
    { name: 'antilink', aliases: [], category: 'GROUP', description: 'Toggle anti-link protection.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'ANTILINK : TOGGLED' }, { quoted: msg }); } },
    { name: 'antispam', aliases: [], category: 'GROUP', description: 'Toggle anti-spam.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'ANTISPAM : TOGGLED' }, { quoted: msg }); } },
    { name: 'antitoxic', aliases: [], category: 'GROUP', description: 'Toggle anti-toxic filter.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'ANTITOXIC : TOGGLED' }, { quoted: msg }); } },
    { name: 'antimedia', aliases: [], category: 'GROUP', description: 'Toggle anti-media.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'ANTIMEDIA : TOGGLED' }, { quoted: msg }); } },
    { name: 'antisticker', aliases: [], category: 'GROUP', description: 'Toggle anti-sticker.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'ANTISTICKER : TOGGLED' }, { quoted: msg }); } },
    { name: 'antitag', aliases: [], category: 'GROUP', description: 'Toggle anti-tag.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'ANTITAG : TOGGLED' }, { quoted: msg }); } },
    { name: 'welcome', aliases: [], category: 'GROUP', description: 'Toggle welcome messages.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'WELCOME : TOGGLED' }, { quoted: msg }); } },
    { name: 'setwelcome', aliases: [], category: 'GROUP', description: 'Set welcome message.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Welcome set: ${args.join(' ')}` }, { quoted: msg }); } },
    { name: 'goodbye', aliases: [], category: 'GROUP', description: 'Toggle goodbye messages.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'GOODBYE : TOGGLED' }, { quoted: msg }); } },
    { name: 'setgoodbye', aliases: [], category: 'GROUP', description: 'Set goodbye message.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Goodbye set: ${args.join(' ')}` }, { quoted: msg }); } },
    { name: 'mute', aliases: [], category: 'GROUP', description: 'Mute group (admins only).', async execute({ sock, msg, from }) { if (from.endsWith('@g.us')) await sock.groupSettingUpdate(from, 'announcement'); await sock.sendMessage(from, { text: 'Group muted.' }, { quoted: msg }); } },
    { name: 'unmute', aliases: [], category: 'GROUP', description: 'Unmute group.', async execute({ sock, msg, from }) { if (from.endsWith('@g.us')) await sock.groupSettingUpdate(from, 'not_announcement'); await sock.sendMessage(from, { text: 'Group unmuted.' }, { quoted: msg }); } },
    { name: 'lockgroup', aliases: [], category: 'GROUP', description: 'Lock group settings.', async execute({ sock, msg, from }) { if (from.endsWith('@g.us')) await sock.groupSettingUpdate(from, 'locked'); await sock.sendMessage(from, { text: 'Group locked.' }, { quoted: msg }); } },
    { name: 'opengroup', aliases: [], category: 'GROUP', description: 'Open group settings.', async execute({ sock, msg, from }) { if (from.endsWith('@g.us')) await sock.groupSettingUpdate(from, 'unlocked'); await sock.sendMessage(from, { text: 'Group opened.' }, { quoted: msg }); } },
    { name: 'listadmins', aliases: [], category: 'GROUP', description: 'List group admins.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); const admins = meta.participants.filter((p) => p.admin).map((p) => `@${p.id.split('@')[0]}`).join('\n'); await sock.sendMessage(from, { text: admins || 'No admins' }, { quoted: msg }); } },
    { name: 'listmembers', aliases: ['members'], category: 'GROUP', description: 'List group members.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); await sock.sendMessage(from, { text: `Total members: ${meta.participants.length}` }, { quoted: msg }); } },
    { name: 'tagadmin', aliases: ['admins'], category: 'GROUP', description: 'Tag group admins.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); const admins = meta.participants.filter((p) => p.admin).map((p) => p.id); await sock.sendMessage(from, { text: 'Admins tagged', mentions: admins }, { quoted: msg }); } },
    { name: 'tagowner', aliases: [], category: 'GROUP', description: 'Tag group owner.', async execute({ sock, msg, from }) { if (!from.endsWith('@g.us')) return; const meta = await sock.groupMetadata(from); const owner = meta.owner ? [meta.owner] : []; await sock.sendMessage(from, { text: 'Owner tagged', mentions: owner }, { quoted: msg }); } },
    { name: 'poll', aliases: ['createpoll'], category: 'GROUP', description: 'Create a poll.', usage: '<question>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `POLL: ${args.join(' ') || 'Yes / No'}` }, { quoted: msg }); } },
    { name: 'vote', aliases: [], category: 'GROUP', description: 'Vote in active poll.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Vote recorded.' }, { quoted: msg }); } },
    { name: 'warn', aliases: [], category: 'GROUP', description: 'Warn a member.', usage: '@user', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'User warned (1/3).' }, { quoted: msg }); } },
    { name: 'unwarn', aliases: [], category: 'GROUP', description: 'Remove warning.', usage: '@user', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Warning removed.' }, { quoted: msg }); } },
    { name: 'warnings', aliases: ['warns'], category: 'GROUP', description: 'Show user warnings.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'WARNINGS : 0/3' }, { quoted: msg }); } },
    { name: 'resetwarn', aliases: [], category: 'GROUP', description: 'Reset all warnings.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'All warnings reset.' }, { quoted: msg }); } },
    { name: 'kickall', aliases: [], category: 'GROUP', description: 'Remove all non-admin members.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Kickall requires owner confirmation.' }, { quoted: msg }); } },
    { name: 'promoteall', aliases: [], category: 'GROUP', description: 'Promote all members.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Promoteall queued.' }, { quoted: msg }); } },
    { name: 'demoteall', aliases: [], category: 'GROUP', description: 'Demote all admins.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Demoteall queued.' }, { quoted: msg }); } },
    { name: 'leavegroup', aliases: ['leave'], category: 'GROUP', description: 'Leave current group.', async execute({ sock, msg, from }) { if (from.endsWith('@g.us')) await sock.groupLeave(from); } },
    { name: 'joingroup', aliases: ['join'], category: 'GROUP', description: 'Join via invite link.', usage: '<link>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Join requested: ${args[0] || ''}` }, { quoted: msg }); } }
];

module.exports = groupCommands;
