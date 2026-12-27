const { commandCard, updatePanel } = require('../utils/panel');

async function getRole(sock, jid, userJid) {
    try {
        const meta = await sock.groupMetadata(jid);
        const clean = (userJid || '').split('@')[0].split(':')[0];
        const p = meta.participants.find((x) => x.id.split('@')[0].split(':')[0] === clean);
        return p?.admin === 'admin' || p?.admin === 'superadmin';
    } catch (e) {
        return false;
    }
}

async function requireBotAdmin(sock, from) {
    const botJid = (sock.user?.id || '').replace(/:\d+/, '') + '@s.whatsapp.net';
    return getRole(sock, from, botJid);
}

module.exports = [
    {
        name: 'adminbadge',
        aliases: ['adminbdg', 'adminbadgecmd', 'cmdadminbadge'],
        category: 'GROUP MANAGEMENT',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: "SETS OR REMOVES THE CONNECTED ACCOUNT'S CUSTOM ADMIN LABEL IN THIS GROUP.",
        usage: '[text | remove]',
        async execute({ sock, msg, from, args, BOT_NAME, getGroupCfg, setGroupCfg }) {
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

            const botAdmin = await requireBotAdmin(sock, from);
            if (!botAdmin) {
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

            if (typeof sock.updateGroupAdminBadge === 'function') {
                try { await sock.updateGroupAdminBadge(from, removing ? '' : text); } catch (e) {}
            }

            setGroupCfg(from, { adminBadge: removing ? '' : text.slice(0, 30) });

            await sock.sendMessage(from, {
                text: updatePanel({
                    botName: BOT_NAME,
                    command: 'ADMINBADGE',
                    status: 'UPDATED ✅',
                    type: 'GROUP MANAGEMENT',
                    message: removing ? 'ADMIN BADGE REMOVED FROM CONNECTED ACCOUNT.' : `ADMIN BADGE SET TO: ${text.toUpperCase()}`,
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
            await sock.sendMessage(from, { text: `╭─〈 TAGALL 〉──\n│ ${text}\n╰──────────•○\n\n${list}`, mentions }, { quoted: msg });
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
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Remove a group member (Admins only).',
        usage: '@user',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return sock.sendMessage(from, { text: 'Group only.' }, { quoted: msg });
            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!mentioned.length) return sock.sendMessage(from, { text: 'Mention a user.' }, { quoted: msg });
            await sock.groupParticipantsUpdate(from, mentioned, 'remove');
            await sock.sendMessage(from, { text: 'MEMBER REMOVED.' }, { quoted: msg });
        }
    },
    {
        name: 'add',
        aliases: ['addmember'],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Add member to group (Admins only).',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            if (!from.endsWith('@g.us')) return;
            const num = (args[0] || '').replace(/\D/g, '');
            if (!num) return sock.sendMessage(from, { text: 'Provide a number.' }, { quoted: msg });
            await sock.groupParticipantsUpdate(from, [`${num}@s.whatsapp.net`], 'add');
            await sock.sendMessage(from, { text: 'ADD REQUEST SENT.' }, { quoted: msg });
        }
    },
    {
        name: 'promote',
        aliases: ['admin'],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Promote member to admin (Admins only).',
        usage: '@user',
        async execute({ sock, msg, from }) {
            const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!from.endsWith('@g.us') || !m.length) return sock.sendMessage(from, { text: 'Mention a user in a group.' }, { quoted: msg });
            await sock.groupParticipantsUpdate(from, m, 'promote');
            await sock.sendMessage(from, { text: 'PROMOTED.' }, { quoted: msg });
        }
    },
    {
        name: 'demote',
        aliases: ['unadmin'],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Demote group admin (Admins only).',
        usage: '@user',
        async execute({ sock, msg, from }) {
            const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!from.endsWith('@g.us') || !m.length) return sock.sendMessage(from, { text: 'Mention a user in a group.' }, { quoted: msg });
            await sock.groupParticipantsUpdate(from, m, 'demote');
            await sock.sendMessage(from, { text: 'DEMOTED.' }, { quoted: msg });
        }
    },
    {
        name: 'groupinfo',
        aliases: ['ginfo'],
        category: 'GROUP',
        description: 'Show group info.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            await sock.sendMessage(from, { text: `GROUP : ${meta.subject}\nMEMBERS : ${meta.participants.length}\nDESC : ${meta.desc || 'None'}` }, { quoted: msg });
        }
    },
    {
        name: 'groupid',
        aliases: ['gid'],
        category: 'GROUP',
        description: 'Show group JID.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: `GROUP ID : ${from}` }, { quoted: msg });
        }
    },
    {
        name: 'groupname',
        aliases: ['gname'],
        category: 'GROUP',
        description: 'Show group name.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            await sock.sendMessage(from, { text: `GROUP NAME : ${meta.subject}` }, { quoted: msg });
        }
    },
    {
        name: 'setgroupname',
        aliases: ['setgname'],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Change group name (Admins only).',
        usage: '<name>',
        async execute({ sock, msg, from, args }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupUpdateSubject(from, args.join(' '));
            await sock.sendMessage(from, { text: 'GROUP NAME UPDATED.' }, { quoted: msg });
        }
    },
    {
        name: 'groupdesc',
        aliases: ['gdesc'],
        category: 'GROUP',
        description: 'Show group description.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            await sock.sendMessage(from, { text: meta.desc || 'No description' }, { quoted: msg });
        }
    },
    {
        name: 'setgroupdesc',
        aliases: ['setgdesc'],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Change group description (Admins only).',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupUpdateDescription(from, args.join(' '));
            await sock.sendMessage(from, { text: 'GROUP DESCRIPTION UPDATED.' }, { quoted: msg });
        }
    },
    {
        name: 'grouplink',
        aliases: ['glink'],
        category: 'GROUP',
        description: 'Get group invite link.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const code = await sock.groupInviteCode(from);
            await sock.sendMessage(from, { text: `https://chat.whatsapp.com/${code}` }, { quoted: msg });
        }
    },
    {
        name: 'revokelink',
        aliases: ['resetlink'],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Revoke group invite link (Admins only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupRevokeInvite(from);
            await sock.sendMessage(from, { text: 'LINK REVOKED.' }, { quoted: msg });
        }
    },
    {
        name: 'antilink',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle real anti-link protection.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).antilink;
            setGroupCfg(from, { antilink: !cur });
            await sock.sendMessage(from, { text: `ANTILINK : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'antispam',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle anti-spam.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).antispam;
            setGroupCfg(from, { antispam: !cur });
            await sock.sendMessage(from, { text: `ANTISPAM : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'antitoxic',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle real anti-toxic filter.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).antitoxic;
            setGroupCfg(from, { antitoxic: !cur });
            await sock.sendMessage(from, { text: `ANTITOXIC : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'antimedia',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle real anti-media.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).antimedia;
            setGroupCfg(from, { antimedia: !cur });
            await sock.sendMessage(from, { text: `ANTIMEDIA : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'antisticker',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle real anti-sticker.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).antisticker;
            setGroupCfg(from, { antisticker: !cur });
            await sock.sendMessage(from, { text: `ANTISTICKER : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'antitag',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle real anti-tag.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).antitag;
            setGroupCfg(from, { antitag: !cur });
            await sock.sendMessage(from, { text: `ANTITAG : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'welcome',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle welcome messages.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).welcome;
            setGroupCfg(from, { welcome: !cur });
            await sock.sendMessage(from, { text: `WELCOME : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'setwelcome',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Set welcome message.',
        usage: '<text with @user/@group>',
        async execute({ sock, msg, from, args, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            setGroupCfg(from, { welcomeText: args.join(' ') });
            await sock.sendMessage(from, { text: 'WELCOME MESSAGE UPDATED.' }, { quoted: msg });
        }
    },
    {
        name: 'goodbye',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Toggle goodbye messages.',
        async execute({ sock, msg, from, getGroupCfg, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            const cur = getGroupCfg(from).goodbye;
            setGroupCfg(from, { goodbye: !cur });
            await sock.sendMessage(from, { text: `GOODBYE : ${!cur ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'setgoodbye',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Set goodbye message.',
        usage: '<text>',
        async execute({ sock, msg, from, args, setGroupCfg }) {
            if (!from.endsWith('@g.us')) return;
            setGroupCfg(from, { goodbyeText: args.join(' ') });
            await sock.sendMessage(from, { text: 'GOODBYE MESSAGE UPDATED.' }, { quoted: msg });
        }
    },
    {
        name: 'mute',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Mute group (Admins only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupSettingUpdate(from, 'announcement');
            await sock.sendMessage(from, { text: 'GROUP MUTED.' }, { quoted: msg });
        }
    },
    {
        name: 'unmute',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Unmute group (Admins only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupSettingUpdate(from, 'not_announcement');
            await sock.sendMessage(from, { text: 'GROUP UNMUTED.' }, { quoted: msg });
        }
    },
    {
        name: 'lockgroup',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Lock group settings (Admins only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupSettingUpdate(from, 'locked');
            await sock.sendMessage(from, { text: 'GROUP LOCKED.' }, { quoted: msg });
        }
    },
    {
        name: 'opengroup',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Open group settings (Admins only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            await sock.groupSettingUpdate(from, 'unlocked');
            await sock.sendMessage(from, { text: 'GROUP OPENED.' }, { quoted: msg });
        }
    },
    {
        name: 'listadmins',
        aliases: [],
        category: 'GROUP',
        description: 'List real group admins.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            const admins = meta.participants.filter((p) => p.admin).map((p) => `@${p.id.split('@')[0]}`).join('\n');
            await sock.sendMessage(from, { text: admins || 'No admins' }, { quoted: msg });
        }
    },
    {
        name: 'listmembers',
        aliases: ['members'],
        category: 'GROUP',
        description: 'List group members count.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            await sock.sendMessage(from, { text: `Total members: ${meta.participants.length}` }, { quoted: msg });
        }
    },
    {
        name: 'tagadmin',
        aliases: ['admins'],
        category: 'GROUP',
        description: 'Tag group admins.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            const admins = meta.participants.filter((p) => p.admin).map((p) => p.id);
            await sock.sendMessage(from, { text: 'ADMINS TAGGED', mentions: admins }, { quoted: msg });
        }
    },
    {
        name: 'tagowner',
        aliases: [],
        category: 'GROUP',
        description: 'Tag group owner.',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            const owner = meta.owner ? [meta.owner] : [];
            await sock.sendMessage(from, { text: 'OWNER TAGGED', mentions: owner }, { quoted: msg });
        }
    },
    {
        name: 'poll',
        aliases: ['createpoll'],
        category: 'GROUP',
        description: 'Create a WhatsApp poll.',
        usage: '<question>',
        async execute({ sock, msg, from, args }) {
            const q = args.join(' ') || 'Yes or No?';
            await sock.sendMessage(from, { poll: { name: q, values: ['Yes', 'No'], selectableCount: 1 } }, { quoted: msg });
        }
    },
    {
        name: 'vote',
        aliases: [],
        category: 'GROUP',
        description: 'Vote reminder.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'TAP THE POLL ABOVE TO VOTE.' }, { quoted: msg });
        }
    },
    {
        name: 'warn',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Warn a member (persisted).',
        usage: '@user',
        async execute({ sock, msg, from, getWarns, saveWarns }) {
            const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!m.length) return sock.sendMessage(from, { text: 'Mention a user.' }, { quoted: msg });
            const w = getWarns();
            const k = `${from}_${m[0]}`;
            w[k] = (w[k] || 0) + 1;
            saveWarns(w);
            await sock.sendMessage(from, { text: `WARNED @${m[0].split('@')[0]} (${w[k]}/3)`, mentions: m }, { quoted: msg });
            if (w[k] >= 3) {
                try { await sock.groupParticipantsUpdate(from, m, 'remove'); } catch (e) {}
                w[k] = 0;
                saveWarns(w);
            }
        }
    },
    {
        name: 'unwarn',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Remove warning.',
        usage: '@user',
        async execute({ sock, msg, from, getWarns, saveWarns }) {
            const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!m.length) return;
            const w = getWarns();
            delete w[`${from}_${m[0]}`];
            saveWarns(w);
            await sock.sendMessage(from, { text: 'WARNING REMOVED.' }, { quoted: msg });
        }
    },
    {
        name: 'warnings',
        aliases: ['warns'],
        category: 'GROUP',
        description: 'Show user warnings.',
        async execute({ sock, msg, from, getWarns }) {
            const m = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            if (!m.length) return;
            const w = getWarns();
            await sock.sendMessage(from, { text: `WARNINGS : ${w[`${from}_${m[0]}`] || 0}/3` }, { quoted: msg });
        }
    },
    {
        name: 'resetwarn',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Reset all warnings.',
        async execute({ sock, msg, from, saveWarns }) {
            saveWarns({});
            await sock.sendMessage(from, { text: 'ALL WARNINGS RESET.' }, { quoted: msg });
        }
    },
    {
        name: 'kickall',
        aliases: [],
        category: 'GROUP',
        ownerOnly: true,
        destructive: true,
        description: 'Remove all non-admin members (Owner only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            const targets = meta.participants.filter((p) => !p.admin).map((p) => p.id);
            for (const t of targets) {
                try { await sock.groupParticipantsUpdate(from, [t], 'remove'); } catch (e) {}
            }
            await sock.sendMessage(from, { text: `REMOVED ${targets.length} MEMBERS.` }, { quoted: msg });
        }
    },
    {
        name: 'promoteall',
        aliases: [],
        category: 'GROUP',
        groupAdminOnly: true,
        botAdminRequired: true,
        description: 'Promote all members (Admins only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            const targets = meta.participants.filter((p) => !p.admin).map((p) => p.id);
            if (targets.length) await sock.groupParticipantsUpdate(from, targets, 'promote');
            await sock.sendMessage(from, { text: 'ALL PROMOTED.' }, { quoted: msg });
        }
    },
    {
        name: 'demoteall',
        aliases: [],
        category: 'GROUP',
        ownerOnly: true,
        destructive: true,
        description: 'Demote all admins (Owner only).',
        async execute({ sock, msg, from }) {
            if (!from.endsWith('@g.us')) return;
            const meta = await sock.groupMetadata(from);
            const targets = meta.participants.filter((p) => p.admin && p.id !== meta.owner).map((p) => p.id);
            if (targets.length) await sock.groupParticipantsUpdate(from, targets, 'demote');
            await sock.sendMessage(from, { text: 'ADMINS DEMOTED.' }, { quoted: msg });
        }
    },
    {
        name: 'leavegroup',
        aliases: ['leave'],
        category: 'GROUP',
        ownerOnly: true,
        destructive: true,
        description: 'Leave current group (Owner only).',
        async execute({ sock, msg, from }) {
            if (from.endsWith('@g.us')) {
                await sock.sendMessage(from, { text: 'LEAVING GROUP...' }, { quoted: msg });
                await sock.groupLeave(from);
            }
        }
    },
    {
        name: 'joingroup',
        aliases: ['join'],
        category: 'GROUP',
        ownerOnly: true,
        description: 'Join via invite link (Owner only).',
        usage: '<link>',
        async execute({ sock, msg, from, args }) {
            const link = args[0] || '';
            const code = link.split('/').pop();
            if (!code) return sock.sendMessage(from, { text: 'Provide invite link.' }, { quoted: msg });
            await sock.groupAcceptInvite(code);
            await sock.sendMessage(from, { text: 'JOINED GROUP.' }, { quoted: msg });
        }
    }
];
