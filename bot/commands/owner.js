const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const { commandCard, updatePanel, topHeader, bottomBox, field } = require('../utils/panel');

const DATA_DIR = path.join(__dirname, '..', 'data');

module.exports = [
    {
        name: 'ping',
        aliases: ['speed'],
        category: 'OWNER',
        description: 'Check real bot response speed.',
        async execute({ sock, msg, from, BOT_NAME, PREFIX }) {
            const t0 = Date.now();
            const sent = await sock.sendMessage(from, { text: updatePanel({
                botName: BOT_NAME,
                command: 'PING',
                status: 'ONLINE 🟢',
                type: 'LATENCY',
                message: 'Measuring real WhatsApp socket round-trip...',
                usage: `${PREFIX}ping`
            }) }, { quoted: msg });
            const ms = Date.now() - t0;
            await sock.sendMessage(from, {
                text: `${topHeader(BOT_NAME + ' PING')}\n${field('LATENCY', `${ms} ms`)}\n${field('STATUS', '🟢 ONLINE')}\n${bottomBox()}`
            }, { quoted: msg });
            return sent;
        }
    },
    {
        name: 'menu',
        aliases: ['help', 'cmds', 'commands'],
        category: 'OWNER',
        description: 'Show all commands grouped vertically with bot image in one message.',
        async execute({ sock, msg, from, PREFIX, BOT_NAME, OWNER_NAME, DEVELOPER, VERSION, commands, BOT_CONFIG, getImagePayload }) {
            const all = commands || require('./index').commands;
            const unique = [...new Set(all.values())];

            const groups = {};
            for (const cmd of unique) {
                const cat = (cmd.category || 'OTHER').toUpperCase();
                if (!groups[cat]) groups[cat] = [];
                groups[cat].push(`.${cmd.name}`);
            }

            const sections = Object.keys(groups)
                .sort()
                .map((cat) => {
                    const lines = groups[cat].map((c) => `│ ❄ ${c}`).join('\n');
                    return `╭─〈 ${cat} 〉──\n${lines}\n╰──────────•○`;
                })
                .join('\n\n');

            const text =
`╭──〔 ${BOT_NAME} 〕──•○
├✦ STATUS : 🟢 ONLINE
├✦ MODE : MULTI-SESSION
├✦ PLATFORM : WHATSAPP
├✦ OWNER : ${OWNER_NAME}
├✦ DEV : ${DEVELOPER}
├✦ VERSION : ${VERSION}
├✦ PREFIX : ${PREFIX}
╰────────────────•○

«✦ ${BOT_NAME} IS NOW ONLINE !»

❄ CONNECTEZ VOTRE NUMÉRO ET PROFITEZ DE SES FONCTIONNALITÉS.

${sections}

╭─〈 CONNECT 〉──
│ ✦ Type *.menu* anytime
│ ✦ Total commands: ${unique.length}
╰──────────•○

© POWERED BY ${BOT_NAME}`;

            const img = BOT_CONFIG?.BOT_IMAGE_URL;
            if (img) {
                const helper = getImagePayload || require('../index').getImagePayload;
                const payload = helper ? helper(img) : null;
                if (payload) {
                    return sock.sendMessage(from, { ...payload, caption: text }, { quoted: msg });
                }
            }
            await sock.sendMessage(from, { text }, { quoted: msg });
        }
    },
    {
        name: 'pairtemp',
        aliases: ['pair-temp', 'temppair'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Temporarily pair another WhatsApp number. Ends on disconnect or bot restart.',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            let number = args.join('').replace(/\D/g, '');
            if (number.startsWith('0')) number = number.substring(1);
            if (!number || number.length < 10) {
                return sock.sendMessage(from, { text: 'Usage: .pairtemp 2348012345678' }, { quoted: msg });
            }

            const { createExtraPair } = require('../utils/extraPair');
            try {
                await sock.sendMessage(from, { text: `⏳ Generating temporary pairing code for +${number}...` }, { quoted: msg });
                const res = await createExtraPair({ currentSock: sock, number, temporary: true });
                await sock.sendMessage(from, {
                    text:
`🔐 TEMP PAIR CODE for +${number}: *${res.code}*

${res.sentToTarget ? `✅ Code also sent directly to +${number} on WhatsApp.` : `⚠️ Could not DM target (${res.sentError || 'unknown reason'}). Share code manually.`}

⚠️ Temporary session: if the bot goes offline/restarts or disconnects, the pairing ends.`
                }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `Pairtemp error: ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'pair',
        aliases: ['pairperm', 'pairuser'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Pair another WhatsApp number persistently and send code immediately to that user.',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            let number = args.join('').replace(/\D/g, '');
            if (number.startsWith('0')) number = number.substring(1);
            if (!number || number.length < 10) {
                return sock.sendMessage(from, { text: 'Usage: .pair 2348012345678' }, { quoted: msg });
            }

            const { createExtraPair } = require('../utils/extraPair');
            try {
                await sock.sendMessage(from, { text: `⏳ Generating pairing code for +${number}...` }, { quoted: msg });
                const res = await createExtraPair({ currentSock: sock, number, temporary: false });
                await sock.sendMessage(from, {
                    text:
`🔐 PAIR CODE for +${number}: *${res.code || 'ALREADY REGISTERED'}*

${res.sentToTarget ? `✅ Code sent immediately to +${number} on WhatsApp.` : `⚠️ Could not DM target (${res.sentError || 'unknown reason'}).`}

✅ Persistent session: reconnects automatically after bot restarts.`
                }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `Pair error: ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'alive',
        aliases: ['statusbot', 'online'],
        category: 'OWNER',
        description: 'Check bot alive status and uptime.',
        async execute({ sock, msg, from, BOT_NAME, VERSION, START_TIME }) {
            const up = Math.floor((Date.now() - START_TIME) / 1000);
            await sock.sendMessage(from, {
                text:
`╭──〔 ${BOT_NAME} 〕──•○
├✦ STATUS : 🟢 ONLINE
├✦ MODE : MULTI-SESSION
├✦ PLATFORM : WHATSAPP
├✦ UPTIME : ${up}s
├✦ VERSION : ${VERSION}
╰────────────────•○

«✦ ${BOT_NAME} IS ALIVE AND READY !»`
            }, { quoted: msg });
        }
    },
    {
        name: 'owner',
        aliases: ['creator', 'dev'],
        category: 'OWNER',
        description: 'Show owner contact details.',
        async execute({ sock, msg, from, OWNER_NAME, DEVELOPER, OWNER_NUMBER, BOT_NAME }) {
            await sock.sendMessage(from, {
                text:
`╭──〔 ${BOT_NAME} OWNER 〕──•○
├✦ OWNER : ${OWNER_NAME}
├✦ DEVELOPER : ${DEVELOPER}
├✦ NUMBER : +${OWNER_NUMBER}
├✦ STATUS : 🟢 ONLINE
╰────────────────•○

╭─〈 CONTACT 〉──
│ ✦ https://wa.me/${OWNER_NUMBER}
╰──────────•○`
            }, { quoted: msg });
        }
    },
    {
        name: 'account',
        aliases: ['me', 'myaccount'],
        category: 'OWNER',
        description: 'Show linked WhatsApp account info.',
        async execute({ sock, msg, from, BOT_NAME }) {
            const id = sock.user?.id || 'unknown';
            const name = sock.user?.name || 'Linked Account';
            await sock.sendMessage(from, {
                text:
`╭──〔 ${BOT_NAME} ACCOUNT 〕──•○
├✦ NAME : ${name}
├✦ LINKED ID : ${id}
├✦ PLATFORM : WHATSAPP
├✦ MODE : MULTI-SESSION
╰────────────────•○`
            }, { quoted: msg });
        }
    },
    {
        name: 'uptime',
        aliases: ['runtime'],
        category: 'OWNER',
        description: 'Show real bot uptime.',
        async execute({ sock, msg, from, START_TIME }) {
            const s = Math.floor((Date.now() - START_TIME) / 1000);
            const h = Math.floor(s / 3600);
            const m = Math.floor((s % 3600) / 60);
            await sock.sendMessage(from, { text: `UPTIME : ${h}h ${m}m ${s % 60}s` }, { quoted: msg });
        }
    },
    {
        name: 'version',
        aliases: ['ver'],
        category: 'OWNER',
        description: 'Show bot version.',
        async execute({ sock, msg, from, VERSION }) {
            await sock.sendMessage(from, { text: `CYPHER VERSION : v${VERSION}` }, { quoted: msg });
        }
    },
    {
        name: 'mode',
        aliases: ['botmode'],
        category: 'OWNER',
        description: 'Show current bot mode.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'MODE : MULTI-SESSION CLOUD (3 SLOTS MAX)' }, { quoted: msg });
        }
    },
    {
        name: 'prefix',
        aliases: ['getprefix'],
        category: 'OWNER',
        description: 'Show current command prefix.',
        async execute({ sock, msg, from, PREFIX }) {
            await sock.sendMessage(from, { text: `PREFIX : ${PREFIX}` }, { quoted: msg });
        }
    },
    {
        name: 'setprefix',
        aliases: [],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Persist a new command prefix.',
        usage: '<symbol>',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const p = args[0];
            if (!p) return sock.sendMessage(from, { text: 'Usage: .setprefix !' }, { quoted: msg });
            const s = getSettings();
            s.prefix = p.slice(0, 3);
            saveSettings(s);
            await sock.sendMessage(from, { text: `PREFIX UPDATED : ${s.prefix}` }, { quoted: msg });
        }
    },
    {
        name: 'botname',
        aliases: ['getbotname'],
        category: 'OWNER',
        description: 'Show configured bot name.',
        async execute({ sock, msg, from, BOT_NAME }) {
            await sock.sendMessage(from, { text: `BOT NAME : ${BOT_NAME}` }, { quoted: msg });
        }
    },
    {
        name: 'setbotname',
        aliases: [],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Persist new bot name.',
        usage: '<name>',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const n = args.join(' ').trim();
            if (!n) return sock.sendMessage(from, { text: 'Usage: .setbotname CYPHER X' }, { quoted: msg });
            const s = getSettings();
            s.botName = n.slice(0, 24);
            saveSettings(s);
            await sock.sendMessage(from, { text: `BOT NAME UPDATED : ${s.botName}` }, { quoted: msg });
        }
    },
    {
        name: 'ownername',
        aliases: [],
        category: 'OWNER',
        description: 'Show owner display name.',
        async execute({ sock, msg, from, OWNER_NAME }) {
            await sock.sendMessage(from, { text: `OWNER : ${OWNER_NAME}` }, { quoted: msg });
        }
    },
    {
        name: 'setownername',
        aliases: [],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Persist new owner name.',
        usage: '<name>',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const n = args.join(' ').trim();
            if (!n) return sock.sendMessage(from, { text: 'Usage: .setownername Crypty' }, { quoted: msg });
            const s = getSettings();
            s.ownerName = n.slice(0, 24);
            saveSettings(s);
            await sock.sendMessage(from, { text: `OWNER NAME UPDATED : ${s.ownerName}` }, { quoted: msg });
        }
    },
    {
        name: 'setbio',
        aliases: ['bio'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Update WhatsApp profile bio (About).',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const text = args.join(' ').trim() || 'CYPHER v2 Cloud Bot';
            await sock.updateProfileStatus(text);
            await sock.sendMessage(from, { text: `BIO UPDATED : ${text}` }, { quoted: msg });
        }
    },
    {
        name: 'setpp',
        aliases: ['setprofilepic'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Set WhatsApp profile picture from URL or quoted image.',
        usage: '<image url>',
        async execute({ sock, msg, from, args }) {
            const url = args[0];
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
            if (quoted?.imageMessage) {
                const { downloadMediaMessage } = require('@whiskeysockets/baileys');
                const buf = await downloadMediaMessage({ message: quoted, key: msg.key }, 'buffer', {});
                await sock.updateProfilePicture(sock.user.id, { image: buf });
                return sock.sendMessage(from, { text: 'PROFILE PICTURE UPDATED FROM QUOTED IMAGE.' }, { quoted: msg });
            }
            if (!url) return sock.sendMessage(from, { text: 'Provide image URL or reply to an image with .setpp' }, { quoted: msg });
            await sock.updateProfilePicture(sock.user.id, { url });
            await sock.sendMessage(from, { text: 'PROFILE PICTURE UPDATED.' }, { quoted: msg });
        }
    },
    {
        name: 'block',
        aliases: [],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Block a WhatsApp contact.',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            const num = (args.join('') || '').replace(/\D/g, '');
            if (!num) return sock.sendMessage(from, { text: 'Provide a number.' }, { quoted: msg });
            await sock.updateBlockStatus(`${num}@s.whatsapp.net`, 'block');
            await sock.sendMessage(from, { text: `BLOCKED : +${num}` }, { quoted: msg });
        }
    },
    {
        name: 'unblock',
        aliases: [],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Unblock a WhatsApp contact.',
        usage: '<number>',
        async execute({ sock, msg, from, args }) {
            const num = (args.join('') || '').replace(/\D/g, '');
            if (!num) return sock.sendMessage(from, { text: 'Provide a number.' }, { quoted: msg });
            await sock.updateBlockStatus(`${num}@s.whatsapp.net`, 'unblock');
            await sock.sendMessage(from, { text: `UNBLOCKED : +${num}` }, { quoted: msg });
        }
    },
    {
        name: 'listblocked',
        aliases: ['blocklist'],
        category: 'OWNER',
        description: 'Fetch real blocked contacts list.',
        async execute({ sock, msg, from }) {
            const list = await sock.fetchBlocklist();
            const text = list.length ? list.map((j) => `+${j.split('@')[0]}`).join('\n') : 'No blocked contacts.';
            await sock.sendMessage(from, { text: `BLOCKLIST :\n${text}` }, { quoted: msg });
        }
    },
    {
        name: 'broadcast',
        aliases: ['bc'],
        category: 'OWNER',
        ownerOnly: true,
        destructive: true,
        description: 'Broadcast to recent groups/chats.',
        usage: '<message>',
        async execute({ sock, msg, from, args }) {
            const text = args.join(' ');
            if (!text) return sock.sendMessage(from, { text: 'Provide message text.' }, { quoted: msg });
            const chats = Object.keys(await sock.groupFetchAllParticipating().catch(() => ({})));
            for (const jid of chats) {
                try { await sock.sendMessage(jid, { text }); } catch (e) {}
            }
            await sock.sendMessage(from, { text: `BROADCAST SENT TO ${chats.length} GROUPS.` }, { quoted: msg });
        }
    },
    {
        name: 'slots',
        aliases: ['myslots'],
        category: 'OWNER',
        description: 'Show active slot info.',
        async execute({ sock, msg, from, SLOT }) {
            await sock.sendMessage(from, { text: `ACTIVE SLOT : ${SLOT}` }, { quoted: msg });
        }
    },
    {
        name: 'session',
        aliases: ['sessioninfo'],
        category: 'OWNER',
        description: 'Show session details.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: `SESSION : ACTIVE (MULTI-FILE AUTH)` }, { quoted: msg });
        }
    },
    {
        name: 'update',
        aliases: ['pull', 'gitpull', 'updatebot'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Pull latest bot code from GitHub and restart.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: '🔄 Updating bot from GitHub...' }, { quoted: msg });
            exec('git pull', { cwd: path.join(__dirname, '..', '..') }, async (err, stdout, stderr) => {
                const out = (stdout || stderr || err?.message || 'Done').slice(0, 800);
                for (const key of Object.keys(require.cache)) {
                    if (key.includes(`${path.sep}bot${path.sep}`)) delete require.cache[key];
                }
                try { require('./index').loadCommands(); } catch (e) {}
                await sock.sendMessage(from, { text: `✅ UPDATE RESULT:\n${out}\n\nRestarting bot...` }, { quoted: msg });
                setTimeout(() => process.exit(1), 1500);
            });
        }
    },
    {
        name: 'restart',
        aliases: ['reboot'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Restart the Node process.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'RESTARTING BOT PROCESS...' }, { quoted: msg });
            setTimeout(() => process.exit(1), 800);
        }
    },
    {
        name: 'shutdown',
        aliases: ['off'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Stop the bot process.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'SHUTDOWN REQUESTED.' }, { quoted: msg });
            setTimeout(() => process.exit(0), 800);
        }
    },
    {
        name: 'eval',
        aliases: ['run'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Evaluate JavaScript expression.',
        usage: '<code>',
        async execute({ sock, msg, from, text }) {
            const code = text.replace(/^\.(eval|run)\s*/i, '');
            try {
                const result = await eval(`(async () => { return (${code}); })()`);
                await sock.sendMessage(from, { text: `RESULT : ${String(result)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `EVAL ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'exec',
        aliases: ['shell'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Run shell command on host.',
        usage: '<cmd>',
        async execute({ sock, msg, from, args }) {
            const cmd = args.join(' ');
            if (!cmd) return sock.sendMessage(from, { text: 'Provide a command.' }, { quoted: msg });
            exec(cmd, { timeout: 8000 }, async (err, stdout, stderr) => {
                const out = (stdout || stderr || err?.message || 'No output').slice(0, 1500);
                await sock.sendMessage(from, { text: `EXEC OUTPUT :\n${out}` }, { quoted: msg });
            });
        }
    },
    {
        name: 'reload',
        aliases: ['reloadcmd'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Reload command modules.',
        async execute({ sock, msg, from }) {
            require('./index').loadCommands();
            await sock.sendMessage(from, { text: 'COMMANDS RELOADED.' }, { quoted: msg });
        }
    },
    {
        name: 'clearcache',
        aliases: [],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Clear node module cache for bot commands.',
        async execute({ sock, msg, from }) {
            for (const key of Object.keys(require.cache)) {
                if (key.includes(`${path.sep}bot${path.sep}commands`)) delete require.cache[key];
            }
            await sock.sendMessage(from, { text: 'COMMAND CACHE CLEARED.' }, { quoted: msg });
        }
    },
    {
        name: 'cleartmp',
        aliases: ['tmpclean'],
        category: 'OWNER',
        description: 'Clear temp pairing folders in OS tmp.',
        async execute({ sock, msg, from }) {
            let removed = 0;
            for (const f of fs.readdirSync(os.tmpdir())) {
                if (f.startsWith('pair-') || f.startsWith('cypher-temp-pair-')) {
                    try { fs.rmSync(path.join(os.tmpdir(), f), { recursive: true, force: true }); removed++; } catch (e) {}
                }
            }
            await sock.sendMessage(from, { text: `TEMP CLEANED : ${removed} folders removed.` }, { quoted: msg });
        }
    },
    {
        name: 'backup',
        aliases: ['backupsession'],
        category: 'OWNER',
        description: 'Show session folder size and file count.',
        async execute({ sock, msg, from, SLOT }) {
            const dir = path.join(__dirname, '..', '..', 'sessions');
            let files = 0;
            const walk = (d) => {
                if (!fs.existsSync(d)) return;
                for (const f of fs.readdirSync(d)) {
                    const p = path.join(d, f);
                    if (fs.statSync(p).isDirectory()) walk(p);
                    else files++;
                }
            };
            walk(dir);
            await sock.sendMessage(from, { text: `SESSION BACKUP READY\nSLOT : ${SLOT}\nFILES : ${files}` }, { quoted: msg });
        }
    },
    {
        name: 'restore',
        aliases: ['restoresession'],
        category: 'OWNER',
        description: 'Verify session credentials exist on disk.',
        async execute({ sock, msg, from, SLOT, BOT_ID }) {
            const creds = path.join(__dirname, '..', '..', 'sessions', String(BOT_ID).split('_slot')[0], `slot_${SLOT}`, 'creds.json');
            const ok = fs.existsSync(creds);
            await sock.sendMessage(from, { text: `SESSION RESTORE CHECK : ${ok ? 'VALID CREDS FOUND' : 'NO CREDS'}` }, { quoted: msg });
        }
    },
    {
        name: 'logs',
        aliases: ['syslogs'],
        category: 'OWNER',
        description: 'Show recent runtime info.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: `LOGS ACTIVE\nPID : ${process.pid}\nNODE : ${process.version}` }, { quoted: msg });
        }
    },
    {
        name: 'sysinfo',
        aliases: ['systeminfo'],
        category: 'OWNER',
        description: 'Show real OS / CPU / Node info.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, {
                text: `OS : ${os.platform()} ${os.release()}\nARCH : ${os.arch()}\nNODE : ${process.version}\nCPUS : ${os.cpus().length}\nHOST : ${os.hostname()}`
            }, { quoted: msg });
        }
    },
    {
        name: 'cpu',
        aliases: ['cpuload'],
        category: 'OWNER',
        description: 'Show real 1-min CPU load average.',
        async execute({ sock, msg, from }) {
            const l = os.loadavg()[0].toFixed(2);
            await sock.sendMessage(from, { text: `CPU LOAD (1m) : ${l}` }, { quoted: msg });
        }
    },
    {
        name: 'ram',
        aliases: ['memory'],
        category: 'OWNER',
        description: 'Show real RAM usage.',
        async execute({ sock, msg, from }) {
            const total = Math.round(os.totalmem() / 1024 / 1024);
            const free = Math.round(os.freemem() / 1024 / 1024);
            const used = total - free;
            await sock.sendMessage(from, { text: `RAM USED : ${used} MB / ${total} MB` }, { quoted: msg });
        }
    },
    {
        name: 'disk',
        aliases: ['storage'],
        category: 'OWNER',
        description: 'Check bot directory writability.',
        async execute({ sock, msg, from }) {
            try {
                fs.accessSync(DATA_DIR, fs.constants.W_OK);
                await sock.sendMessage(from, { text: 'DISK : WRITABLE (OK)' }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: 'DISK : READ-ONLY' }, { quoted: msg });
            }
        }
    },
    {
        name: 'network',
        aliases: ['netinfo'],
        category: 'OWNER',
        description: 'Show real network interfaces.',
        async execute({ sock, msg, from }) {
            const nets = os.networkInterfaces();
            const lines = [];
            for (const [name, arr] of Object.entries(nets)) {
                for (const n of arr || []) {
                    if (n.family === 'IPv4') lines.push(`${name}: ${n.address}`);
                }
            }
            await sock.sendMessage(from, { text: `NETWORK :\n${lines.join('\n') || 'No IPv4'}` }, { quoted: msg });
        }
    },
    {
        name: 'pingwa',
        aliases: ['wapng'],
        category: 'OWNER',
        description: 'Real HTTPS ping to WhatsApp servers.',
        async execute({ sock, msg, from }) {
            const https = require('https');
            const t0 = Date.now();
            await new Promise((resolve) => {
                const req = https.get('https://web.whatsapp.com', { timeout: 4000 }, (r) => {
                    r.resume();
                    resolve();
                });
                req.on('error', resolve);
                req.on('timeout', () => { req.destroy(); resolve(); });
            });
            await sock.sendMessage(from, { text: `WA SERVER PING : ${Date.now() - t0} ms` }, { quoted: msg });
        }
    },
    {
        name: 'devices',
        aliases: ['linkeddevices'],
        category: 'OWNER',
        description: 'Show linked device summary.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: `LINKED DEVICE : ${sock.user?.id || 'unknown'}` }, { quoted: msg });
        }
    },
    {
        name: 'linked',
        aliases: ['linkstatus'],
        category: 'OWNER',
        description: 'Check link status.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: `LINK STATUS : ${sock.user ? 'CONNECTED' : 'DISCONNECTED'}` }, { quoted: msg });
        }
    },
    {
        name: 'logoutwa',
        aliases: ['unpair'],
        category: 'OWNER',
        ownerOnly: true,
        destructive: true,
        description: 'Logout WhatsApp session on phone.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'LOGGING OUT LINKED SESSION...' }, { quoted: msg });
            await sock.logout();
        }
    },
    {
        name: 'pairinfo',
        aliases: [],
        category: 'OWNER',
        description: 'Show pairing type info.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'PAIRING : MULTI-DEVICE PHONE CODE' }, { quoted: msg });
        }
    },
    {
        name: 'whitelist',
        aliases: ['white'],
        category: 'OWNER',
        description: 'Show whitelisted numbers.',
        async execute({ sock, msg, from, getSettings, OWNER_NUMBER }) {
            const s = getSettings();
            await sock.sendMessage(from, { text: `WHITELIST :\n+${OWNER_NUMBER}\n${(s.whitelist || []).map((x) => `+${x}`).join('\n')}` }, { quoted: msg });
        }
    },
    {
        name: 'addwhite',
        aliases: ['addwhitelist'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Add number to whitelist.',
        usage: '<number>',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const num = (args.join('') || '').replace(/\D/g, '');
            if (!num) return sock.sendMessage(from, { text: 'Provide a number.' }, { quoted: msg });
            const s = getSettings();
            s.whitelist = Array.from(new Set([...(s.whitelist || []), num]));
            saveSettings(s);
            await sock.sendMessage(from, { text: `ADDED TO WHITELIST : +${num}` }, { quoted: msg });
        }
    },
    {
        name: 'delwhite',
        aliases: ['delwhitelist'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Remove number from whitelist.',
        usage: '<number>',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const num = (args.join('') || '').replace(/\D/g, '');
            const s = getSettings();
            s.whitelist = (s.whitelist || []).filter((x) => x !== num);
            saveSettings(s);
            await sock.sendMessage(from, { text: `REMOVED FROM WHITELIST : +${num}` }, { quoted: msg });
        }
    },
    {
        name: 'listwhite',
        aliases: ['listwhitelist'],
        category: 'OWNER',
        description: 'List whitelisted numbers.',
        async execute(ctx) { return module.exports.find((c) => c.name === 'whitelist').execute(ctx); }
    },
    {
        name: 'maintenance',
        aliases: ['maint'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Toggle maintenance mode (persisted).',
        async execute({ sock, msg, from, getSettings, saveSettings }) {
            const s = getSettings();
            s.maintenance = !s.maintenance;
            saveSettings(s);
            await sock.sendMessage(from, { text: `MAINTENANCE MODE : ${s.maintenance ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'announce',
        aliases: ['notice'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Send announcement to self chat.',
        usage: '<text>',
        async execute({ sock, msg, from, args, BOT_NAME }) {
            const t = args.join(' ') || 'Announcement';
            await sock.sendMessage(from, { text: updatePanel({ botName: BOT_NAME, command: 'ANNOUNCE', message: t, usage: '.announce <text>' }) }, { quoted: msg });
        }
    },
    {
        name: 'ownerhelp',
        aliases: ['ohelp'],
        category: 'OWNER',
        description: 'List owner management commands.',
        async execute({ sock, msg, from }) {
            await sock.sendMessage(from, { text: 'Owner: .ping .menu .pairtemp .pair .alive .owner .account .uptime .speed .setpp .setbio .block .unblock .listblocked .broadcast .eval .exec .update .restart .shutdown .reload .sysinfo .cpu .ram .maintenance .setprefix .setbotname .setownername' }, { quoted: msg });
        }
    },
    {
        name: 'credits',
        aliases: ['about'],
        category: 'OWNER',
        description: 'Show bot credits.',
        async execute({ sock, msg, from, BOT_NAME, OWNER_NAME, DEVELOPER }) {
            await sock.sendMessage(from, { text: `${BOT_NAME} built by ${OWNER_NAME} & ${DEVELOPER}` }, { quoted: msg });
        }
    }
];
