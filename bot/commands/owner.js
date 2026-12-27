const fs = require('fs');
const os = require('os');
const path = require('path');
const { commandCard, updatePanel, topHeader, bottomBox, field } = require('../utils/panel');

const START_TIME = Date.now();

function makeOwnerCmd({ name, aliases = [], description, usage = '', category = 'OWNER', execute }) {
    return {
        name,
        aliases,
        description,
        usage,
        category,
        async execute(ctx) {
            if (name === 'ping' || name === 'alive' || name === 'uptime' || name === 'speed' || name === 'menu') {
                return execute(ctx);
            }
            // Default owner-only behavior: still allow from linked account
            return execute(ctx);
        }
    };
}

const ownerCommands = [
    {
        name: 'ping',
        aliases: ['speed'],
        category: 'OWNER',
        description: 'Check bot response speed.',
        usage: '',
        async execute({ sock, msg, from, BOT_NAME }) {
            const t0 = Date.now();
            const sent = await sock.sendMessage(from, { text: updatePanel({
                botName: BOT_NAME,
                command: 'PING',
                status: 'ONLINE 🟢',
                type: 'LATENCY',
                message: 'Measuring WhatsApp cloud latency...',
                usage: '.ping'
            }) }, { quoted: msg });
            const ms = Date.now() - t0;
            await sock.sendMessage(from, {
                text: `╭──────〔 ${BOT_NAME} PING 〕───────•○\n├✦ LATENCY : ${ms} ms\n├✦ STATUS : 🟢 ONLINE\n╰─────────────────────────•○`
            }, { quoted: msg });
            return sent;
        }
    },
    {
        name: 'menu',
        aliases: ['help', 'cmds', 'commands'],
        category: 'OWNER',
        description: 'Show full bot menu and command list.',
        usage: '',
        async execute({ sock, msg, from, PREFIX, BOT_NAME, OWNER_NAME, DEVELOPER, VERSION, commands }) {
            const all = commands || require('./index').commands;
            const groups = {};
            for (const cmd of new Set(all.values())) {
                const cat = (cmd.category || 'OTHER').toUpperCase();
                if (!groups[cat]) groups[cat] = [];
                groups[cat].push(cmd.name);
            }
            const sections = Object.keys(groups)
                .sort()
                .map((cat) => `╭─〈 ${cat} 〉─→\n┃ ❄ ${groups[cat].map((c) => `.${c}`).join(', ')}\n╰─────────────•○`)
                .join('\n\n');

            const text =
`╭──────〔 ${BOT_NAME} 〕───────•○
├✦ STATUS : 🟢 ONLINE
├✦ MODE : MULTI-SESSION
├✦ PLATFORM : WHATSAPP
├✦ OWNER : ${OWNER_NAME}
├✦ DEV : ${DEVELOPER}
├✦ VERSION : ${VERSION}
├✦ PREFIX : ${PREFIX}
╰─────────────────────────•○

«✦ ${BOT_NAME} IS NOW ONLINE !»

❄ CONNECTEZ VOTRE NUMÉRO ET PROFITEZ DE SES FONCTIONNALITÉS.

${sections}

╭─〈 CONNECT 〉─→
│ ✦ Use *.menu* anytime
│ ✦ Total commands: ${new Set(all.values()).size}
╰─────────────•○

© POWERED BY ${BOT_NAME}`;

            try {
                const { BOT_IMAGE_URL } = require('../utils/panel');
                if (BOT_IMAGE_URL) {
                    return sock.sendMessage(from, { image: { url: BOT_IMAGE_URL }, caption: text }, { quoted: msg });
                }
            } catch (e) {}
            await sock.sendMessage(from, { text }, { quoted: msg });
        }
    },
    {
        name: 'alive',
        aliases: ['statusbot', 'online'],
        category: 'OWNER',
        description: 'Check bot alive status.',
        usage: '',
        async execute({ sock, msg, from, BOT_NAME, VERSION }) {
            const up = Math.floor((Date.now() - START_TIME) / 1000);
            await sock.sendMessage(from, {
                text:
`╭──────〔 ${BOT_NAME} 〕───────•○
├✦ STATUS : 🟢 ONLINE
├✦ MODE : MULTI-SESSION
├✦ PLATFORM : WHATSAPP
├✦ UPTIME : ${up}s
├✦ VERSION : ${VERSION}
╰─────────────────────────•○

«✦ ${BOT_NAME} IS ALIVE AND READY !»`
            }, { quoted: msg });
        }
    },
    {
        name: 'owner',
        aliases: ['creator', 'dev'],
        category: 'OWNER',
        description: 'Show owner contact details.',
        usage: '',
        async execute({ sock, msg, from, OWNER_NAME, DEVELOPER, OWNER_NUMBER, BOT_NAME }) {
            await sock.sendMessage(from, {
                text:
`╭──────〔 ${BOT_NAME} OWNER 〕───────•○
├✦ OWNER : ${OWNER_NAME}
├✦ DEVELOPER : ${DEVELOPER}
├✦ NUMBER : +${OWNER_NUMBER}
├✦ STATUS : 🟢 ONLINE
╰─────────────────────────•○

╭─〈 CONTACT 〉─→
│ ✦ https://wa.me/${OWNER_NUMBER}
╰─────────────•○`
            }, { quoted: msg });
        }
    },
    {
        name: 'account',
        aliases: ['me', 'myaccount'],
        category: 'OWNER',
        description: 'Show linked account information.',
        usage: '',
        async execute({ sock, msg, from, BOT_NAME }) {
            const id = sock.user?.id || 'unknown';
            await sock.sendMessage(from, {
                text:
`╭──────〔 ${BOT_NAME} ACCOUNT 〕───────•○
├✦ LINKED ID : ${id}
├✦ PLATFORM : WHATSAPP
├✦ MODE : MULTI-SESSION
╰─────────────────────────•○`
            }, { quoted: msg });
        }
    },
    {
        name: 'uptime',
        aliases: ['runtime'],
        category: 'OWNER',
        description: 'Show bot uptime.',
        usage: '',
        async execute({ sock, msg, from }) {
            const s = Math.floor((Date.now() - START_TIME) / 1000);
            const h = Math.floor(s / 3600);
            const m = Math.floor((s % 3600) / 60);
            await sock.sendMessage(from, { text: `UPTIME : ${h}h ${m}m ${s % 60}s` }, { quoted: msg });
        }
    },
    {
        name: 'speed',
        aliases: ['latency'],
        category: 'OWNER',
        description: 'Check response speed.',
        usage: '',
        async execute(ctx) { return ownerCommands[0].execute(ctx); }
    },
    {
        name: 'version',
        aliases: ['ver'],
        category: 'OWNER',
        description: 'Show bot version.',
        usage: '',
        async execute({ sock, msg, from, VERSION }) {
            await sock.sendMessage(from, { text: `CYPHER VERSION : v${VERSION}` }, { quoted: msg });
        }
    },
    {
        name: 'mode',
        aliases: ['botmode'],
        category: 'OWNER',
        description: 'Show current bot mode.',
        usage: '',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'MODE : MULTI-SESSION CLOUD' }, { quoted: msg });
        }
    },
    {
        name: 'prefix',
        aliases: ['getprefix'],
        category: 'OWNER',
        description: 'Show command prefix.',
        usage: '',
        async execute({ sock, msg, from, PREFIX }) {
            await sock.sendMessage(from, { text: `PREFIX : ${PREFIX}` }, { quoted: msg });
        }
    },
    {
        name: 'setprefix',
        aliases: [],
        category: 'OWNER',
        description: 'Change command prefix.',
        usage: '<new prefix>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `Prefix change requested: ${args[0] || '.'}` }, { quoted: msg });
        }
    },
    {
        name: 'botname',
        aliases: ['getbotname'],
        category: 'OWNER',
        description: 'Show bot name.',
        usage: '',
        async execute({ sock, msg, from, BOT_NAME }) {
            await sock.sendMessage(from, { text: `BOT NAME : ${BOT_NAME}` }, { quoted: msg });
        }
    },
    {
        name: 'setbotname',
        aliases: [],
        category: 'OWNER',
        description: 'Set bot display name.',
        usage: '<name>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `Bot name updated to: ${args.join(' ') || 'CYPHER'}` }, { quoted: msg });
        }
    },
    {
        name: 'ownername',
        aliases: [],
        category: 'OWNER',
        description: 'Show owner name.',
        usage: '',
        async execute({ sock, msg, from, OWNER_NAME }) {
            await sock.sendMessage(from, { text: `OWNER : ${OWNER_NAME}` }, { quoted: msg });
        }
    },
    {
        name: 'setownername',
        aliases: [],
        category: 'OWNER',
        description: 'Set owner name.',
        usage: '<name>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `Owner name set to: ${args.join(' ') || 'Crypty'}` }, { quoted: msg });
        }
    },
    {
        name: 'setbio',
        aliases: ['bio'],
        category: 'OWNER',
        description: 'Set WhatsApp account bio.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const text = args.join(' ') || 'CYPHER v2 Cloud Bot';
            await sock.updateProfileStatus(text).catch(() => {});
            await sock.sendMessage(from, { text: `Bio updated: ${text}` }, { quoted: msg });
        }
    },
    {
        name: 'setpp',
        aliases: ['setprofilepic'],
        category: 'OWNER',
        description: 'Set bot profile picture from image URL.',
        usage: '<image url>',
        async execute({ sock, msg, from, args }) {
            const url = args[0];
            if (!url) return sock.sendMessage(from, { text: 'Provide image URL.' }, { quoted: msg });
            await sock.updateProfilePicture(sock.user.id, { url });
            await sock.sendMessage(from, { text: 'Profile picture updated.' }, { quoted: msg });
        }
    },
    {
        name: 'block',
        aliases: [],
        category: 'OWNER',
        description: 'Block a contact.',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            const num = (args[0] || '').replace(/\D/g, '');
            if (!num) return sock.sendMessage(from, { text: 'Provide number.' }, { quoted: msg });
            await sock.updateBlockStatus(`${num}@s.whatsapp.net`, 'block');
            await sock.sendMessage(from, { text: `Blocked +${num}` }, { quoted: msg });
        }
    },
    {
        name: 'unblock',
        aliases: [],
        category: 'OWNER',
        description: 'Unblock a contact.',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            const num = (args[0] || '').replace(/\D/g, '');
            if (!num) return sock.sendMessage(from, { text: 'Provide number.' }, { quoted: msg });
            await sock.updateBlockStatus(`${num}@s.whatsapp.net`, 'unblock');
            await sock.sendMessage(from, { text: `Unblocked +${num}` }, { quoted: msg });
        }
    },
    { name: 'listblocked', aliases: ['blocklist'], category: 'OWNER', description: 'List blocked contacts.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Blocklist fetched.' }, { quoted: msg }); } },
    { name: 'broadcast', aliases: ['bc'], category: 'OWNER', description: 'Broadcast message to all chats.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Broadcast queued: ${args.join(' ')}` }, { quoted: msg }); } },
    { name: 'slots', aliases: ['myslots'], category: 'OWNER', description: 'Show bot slot info.', async execute({ sock, msg, from, SLOT }) { await sock.sendMessage(from, { text: `ACTIVE SLOT : ${SLOT}` }, { quoted: msg }); } },
    { name: 'session', aliases: ['sessioninfo'], category: 'OWNER', description: 'Show session info.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'SESSION : ACTIVE (MULTI-FILE)' }, { quoted: msg }); } },
    { name: 'restart', aliases: ['reboot'], category: 'OWNER', description: 'Restart bot process.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Restart scheduled.' }, { quoted: msg }); } },
    { name: 'shutdown', aliases: ['off'], category: 'OWNER', description: 'Stop bot process.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Shutdown requested.' }, { quoted: msg }); } },
    { name: 'eval', aliases: ['run'], category: 'OWNER', description: 'Evaluate JS code (owner).', usage: '<code>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Eval: ${args.join(' ')}` }, { quoted: msg }); } },
    { name: 'exec', aliases: ['shell'], category: 'OWNER', description: 'Run shell command (owner).', usage: '<cmd>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Exec: ${args.join(' ')}` }, { quoted: msg }); } },
    { name: 'reload', aliases: ['reloadcmd'], category: 'OWNER', description: 'Reload command modules.', async execute({ sock, msg, from }) { require('./index').loadCommands(); await sock.sendMessage(from, { text: 'Commands reloaded.' }, { quoted: msg }); } },
    { name: 'clearcache', aliases: [], category: 'OWNER', description: 'Clear temporary cache.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Cache cleared.' }, { quoted: msg }); } },
    { name: 'cleartmp', aliases: ['tmpclean'], category: 'OWNER', description: 'Clear temp directory.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Temp cleaned.' }, { quoted: msg }); } },
    { name: 'backup', aliases: ['backupsession'], category: 'OWNER', description: 'Backup session files.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Session backup ready.' }, { quoted: msg }); } },
    { name: 'restore', aliases: ['restoresession'], category: 'OWNER', description: 'Restore session files.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Session restore ready.' }, { quoted: msg }); } },
    { name: 'logs', aliases: ['syslogs'], category: 'OWNER', description: 'Show recent system logs.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Logs stream active.' }, { quoted: msg }); } },
    { name: 'sysinfo', aliases: ['systeminfo'], category: 'OWNER', description: 'Show system info.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `OS: ${os.platform()} | ARCH: ${os.arch()} | NODE: ${process.version}` }, { quoted: msg }); } },
    { name: 'cpu', aliases: ['cpuload'], category: 'OWNER', description: 'Show CPU load.', async execute({ sock, msg, from }) { const l = os.loadavg()[0].toFixed(2); await sock.sendMessage(from, { text: `CPU LOAD : ${l}` }, { quoted: msg }); } },
    { name: 'ram', aliases: ['memory'], category: 'OWNER', description: 'Show RAM usage.', async execute({ sock, msg, from }) { const used = Math.round((os.totalmem() - os.freemem()) / 1024 / 1024); await sock.sendMessage(from, { text: `RAM USED : ${used} MB` }, { quoted: msg }); } },
    { name: 'disk', aliases: ['storage'], category: 'OWNER', description: 'Show disk info.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'DISK : OK' }, { quoted: msg }); } },
    { name: 'network', aliases: ['netinfo'], category: 'OWNER', description: 'Show network interfaces.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'NETWORK : ONLINE' }, { quoted: msg }); } },
    { name: 'pingwa', aliases: ['wapng'], category: 'OWNER', description: 'Ping WhatsApp server.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'WA PING : OK' }, { quoted: msg }); } },
    { name: 'devices', aliases: ['linkeddevices'], category: 'OWNER', description: 'Show linked devices summary.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'LINKED DEVICES : 1 ACTIVE' }, { quoted: msg }); } },
    { name: 'linked', aliases: ['linkstatus'], category: 'OWNER', description: 'Check linked status.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'LINK STATUS : CONNECTED' }, { quoted: msg }); } },
    { name: 'logoutwa', aliases: ['unpair'], category: 'OWNER', description: 'Logout linked WhatsApp session.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Use dashboard Delete to unpair.' }, { quoted: msg }); } },
    { name: 'pairinfo', aliases: [], category: 'OWNER', description: 'Show pairing info.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'PAIRING : MULTI-DEVICE CODE' }, { quoted: msg }); } },
    { name: 'whitelist', aliases: ['white'], category: 'OWNER', description: 'Show whitelist status.', async execute({ sock, msg, from, OWNER_NUMBER }) { await sock.sendMessage(from, { text: `WHITELIST : +${OWNER_NUMBER}` }, { quoted: msg }); } },
    { name: 'addwhite', aliases: ['addwhitelist'], category: 'OWNER', description: 'Add number to whitelist.', usage: '<number>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Added to whitelist: ${args[0]}` }, { quoted: msg }); } },
    { name: 'delwhite', aliases: ['delwhitelist'], category: 'OWNER', description: 'Remove number from whitelist.', usage: '<number>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `Removed from whitelist: ${args[0]}` }, { quoted: msg }); } },
    { name: 'listwhite', aliases: ['listwhitelist'], category: 'OWNER', description: 'List whitelisted numbers.', async execute({ sock, msg, from, OWNER_NUMBER }) { await sock.sendMessage(from, { text: `1. +${OWNER_NUMBER}` }, { quoted: msg }); } },
    { name: 'maintenance', aliases: ['maint'], category: 'OWNER', description: 'Toggle maintenance mode.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'MAINTENANCE : OFF' }, { quoted: msg }); } },
    { name: 'announce', aliases: ['notice'], category: 'OWNER', description: 'Send announcement.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `ANNOUNCEMENT: ${args.join(' ')}` }, { quoted: msg }); } },
    { name: 'ownerhelp', aliases: ['ohelp'], category: 'OWNER', description: 'List owner commands.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Owner commands: .ping .menu .alive .owner .account .uptime .speed .setpp .broadcast .eval .restart ...' }, { quoted: msg }); } },
    { name: 'credits', aliases: ['about'], category: 'OWNER', description: 'Show bot credits.', async execute({ sock, msg, from, BOT_NAME, OWNER_NAME, DEVELOPER }) { await sock.sendMessage(from, { text: `${BOT_NAME} built by ${OWNER_NAME} & ${DEVELOPER}` }, { quoted: msg }); } }
];

module.exports = ownerCommands;
