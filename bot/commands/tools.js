const https = require('https');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');
const { downloadMediaMessage } = require('@whiskeysockets/baileys');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function extractEmojis(str) {
    if (!str) return [];
    const matches = String(str).match(/(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)/gu);
    return matches ? [...new Set(matches)] : [];
}

function normalizeNum(input) {
    return String(input || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function resolveTarget({ msg, args }) {
    const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    if (mentioned.length) return normalizeNum(mentioned[0]);
    const quotedParticipant = msg.message?.extendedTextMessage?.contextInfo?.participant;
    if (quotedParticipant) return normalizeNum(quotedParticipant);
    const argNum = (args.find((a) => /\d{7,}/.test(a)) || '').replace(/\D/g, '');
    return argNum || '';
}

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'CYPHER-Bot/2.0' } }, (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => { try { resolve(JSON.parse(data)); } catch (e) { reject(new Error('Invalid JSON')); } });
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    });
}

function fetchText(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'CYPHER-Bot/2.0' } }, (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve(data));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    });
}

module.exports = [
    {
        name: 'autoreact',
        aliases: ['areact'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Toggle auto-reaction or customise count/emojis (up to 1000).',
        usage: 'on/off [count] [emojis] | count <n> | emoji <emojis> | reset',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const raw = args.join(' ').trim();
            const first = (args[0] || '').toLowerCase();

            if (!raw) {
                return sock.sendMessage(from, {
                    text:
`AUTOREACT STATUS : ${s.autoreact ? 'ON' : 'OFF'}
COUNT : ${s.autoReactCount || 1} (max 1000)
EMOJIS : ${(s.autoReactEmojis || ['⚡']).join(' ')}

Examples:
.autoreact on 500 🔥😍🚀
.autoreact count 500
.autoreact emoji 🔥😍
.autoreact off
.autoreact reset`
                }, { quoted: msg });
            }

            if (first === 'reset') {
                s.autoreact = false;
                s.autoReactCount = 1;
                s.autoReactEmojis = ['⚡'];
                saveSettings(s);
                return sock.sendMessage(from, { text: 'AUTOREACT RESET : OFF | COUNT 1 | EMOJI ⚡' }, { quoted: msg });
            }

            if (first === 'count') {
                const n = Math.min(1000, Math.max(1, Number(args[1]) || 1));
                s.autoReactCount = n;
                saveSettings(s);
                return sock.sendMessage(from, { text: `AUTOREACT COUNT : ${n}` }, { quoted: msg });
            }

            if (first === 'emoji' || first === 'emojis') {
                const em = extractEmojis(args.slice(1).join(' '));
                if (!em.length) return sock.sendMessage(from, { text: 'Provide at least one emoji, e.g. .autoreact emoji 🔥😍' }, { quoted: msg });
                s.autoReactEmojis = em.slice(0, 20);
                saveSettings(s);
                return sock.sendMessage(from, { text: `AUTOREACT EMOJIS : ${s.autoReactEmojis.join(' ')}` }, { quoted: msg });
            }

            if (first === 'on') s.autoreact = true;
            else if (first === 'off') s.autoreact = false;
            else s.autoreact = !s.autoreact;

            const countArg = args.find((a) => /^\d+$/.test(a));
            if (countArg) s.autoReactCount = Math.min(1000, Math.max(1, Number(countArg)));

            const emojis = extractEmojis(raw);
            if (emojis.length) s.autoReactEmojis = emojis.slice(0, 20);

            saveSettings(s);
            await sock.sendMessage(from, {
                text: `AUTOREACT : ${s.autoreact ? 'ON' : 'OFF'}\nCOUNT : ${s.autoReactCount || 1}\nEMOJIS : ${(s.autoReactEmojis || ['⚡']).join(' ')}`
            }, { quoted: msg });
        }
    },
    {
        name: 'channelautoreact',
        aliases: ['chreact'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Auto-react on channels you are admin on (up to 1000 reactions).',
        usage: 'on/off [count] [emojis] | count <n> | emoji <emojis> | reset',
        async execute({ sock, msg, from, args, getSettings, saveSettings, isOwner }) {
            if (!isOwner) return sock.sendMessage(from, { text: 'Only the paired bot owner can configure channel auto-react.' }, { quoted: msg });

            const s = getSettings();
            const raw = args.join(' ').trim();
            const first = (args[0] || '').toLowerCase();

            if (!raw) {
                return sock.sendMessage(from, {
                    text:
`CHANNEL AUTOREACT STATUS : ${s.channelautoreact ? 'ON' : 'OFF'}
COUNT : ${s.channelReactCount || 1} (max 1000)
EMOJIS : ${(s.channelReactEmojis || ['💚']).join(' ')}

Examples:
.channelautoreact on 500 🔥😍🚀
.channelautoreact count 500
.channelautoreact emoji 🔥😍💯
.channelautoreact off
.channelautoreact reset`
                }, { quoted: msg });
            }

            if (first === 'reset') {
                s.channelautoreact = false;
                s.channelReactCount = 1;
                s.channelReactEmojis = ['💚'];
                saveSettings(s);
                return sock.sendMessage(from, { text: 'CHANNEL AUTOREACT RESET : OFF | COUNT 1 | EMOJI 💚' }, { quoted: msg });
            }

            if (first === 'count') {
                const n = Math.min(1000, Math.max(1, Number(args[1]) || 1));
                s.channelReactCount = n;
                saveSettings(s);
                return sock.sendMessage(from, { text: `CHANNEL AUTOREACT COUNT : ${n}` }, { quoted: msg });
            }

            if (first === 'emoji' || first === 'emojis') {
                const em = extractEmojis(args.slice(1).join(' '));
                if (!em.length) return sock.sendMessage(from, { text: 'Provide at least one emoji, e.g. .channelautoreact emoji 🔥😍' }, { quoted: msg });
                s.channelReactEmojis = em.slice(0, 20);
                saveSettings(s);
                return sock.sendMessage(from, { text: `CHANNEL AUTOREACT EMOJIS : ${s.channelReactEmojis.join(' ')}` }, { quoted: msg });
            }

            if (first === 'on') s.channelautoreact = true;
            else if (first === 'off') s.channelautoreact = false;
            else if (/^\d+$/.test(first)) s.channelautoreact = true;
            else s.channelautoreact = !s.channelautoreact;

            const countArg = args.find((a) => /^\d+$/.test(a));
            if (countArg) s.channelReactCount = Math.min(1000, Math.max(1, Number(countArg)));

            const emojis = extractEmojis(raw);
            if (emojis.length) s.channelReactEmojis = emojis.slice(0, 20);

            saveSettings(s);
            await sock.sendMessage(from, {
                text: `CHANNEL AUTOREACT : ${s.channelautoreact ? 'ON (Admin channels only)' : 'OFF'}\nCOUNT : ${s.channelReactCount || 1}\nEMOJIS : ${(s.channelReactEmojis || ['💚']).join(' ')}`
            }, { quoted: msg });
        }
    },
    {
        name: 'statusautoreact',
        aliases: ['streact'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Toggle auto reaction on status updates (up to 1000 reactions).',
        usage: 'on/off [count] [emojis] | count <n> | emoji <emojis> | reset',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const raw = args.join(' ').trim();
            const first = (args[0] || '').toLowerCase();

            if (!raw) {
                return sock.sendMessage(from, {
                    text:
`STATUS AUTOREACT STATUS : ${s.statusautoreact ? 'ON' : 'OFF'}
COUNT : ${s.statusReactCount || 1} (max 1000)
EMOJIS : ${(s.statusReactEmojis || ['🔥']).join(' ')}

Examples:
.statusautoreact on 500 🔥❤️
.statusautoreact emoji 🔥❤️
.statusautoreact count 500`
                }, { quoted: msg });
            }

            if (first === 'reset') {
                s.statusautoreact = false;
                s.statusReactCount = 1;
                s.statusReactEmojis = ['🔥'];
                saveSettings(s);
                return sock.sendMessage(from, { text: 'STATUS AUTOREACT RESET : OFF | COUNT 1 | EMOJI 🔥' }, { quoted: msg });
            }

            if (first === 'count') {
                const n = Math.min(1000, Math.max(1, Number(args[1]) || 1));
                s.statusReactCount = n;
                saveSettings(s);
                return sock.sendMessage(from, { text: `STATUS AUTOREACT COUNT : ${n}` }, { quoted: msg });
            }

            if (first === 'emoji' || first === 'emojis') {
                const em = extractEmojis(args.slice(1).join(' '));
                if (!em.length) return sock.sendMessage(from, { text: 'Provide at least one emoji, e.g. .statusautoreact emoji 🔥❤️' }, { quoted: msg });
                s.statusReactEmojis = em.slice(0, 20);
                saveSettings(s);
                return sock.sendMessage(from, { text: `STATUS AUTOREACT EMOJIS : ${s.statusReactEmojis.join(' ')}` }, { quoted: msg });
            }

            if (first === 'on') s.statusautoreact = true;
            else if (first === 'off') s.statusautoreact = false;
            else s.statusautoreact = !s.statusautoreact;

            const countArg = args.find((a) => /^\d+$/.test(a));
            if (countArg) s.statusReactCount = Math.min(1000, Math.max(1, Number(countArg)));

            const emojis = extractEmojis(raw);
            if (emojis.length) s.statusReactEmojis = emojis.slice(0, 20);

            saveSettings(s);
            await sock.sendMessage(from, {
                text: `STATUS AUTOREACT : ${s.statusautoreact ? 'ON' : 'OFF'}\nCOUNT : ${s.statusReactCount || 1}\nEMOJIS : ${(s.statusReactEmojis || ['🔥']).join(' ')}`
            }, { quoted: msg });
        }
    },
    {
        name: 'autobio',
        aliases: ['autostatus'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Automatically update WhatsApp profile bio.',
        usage: 'on/off [custom text]',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const first = (args[0] || '').toLowerCase();
            if (first === 'on') s.autobio = true;
            else if (first === 'off') s.autobio = false;
            else s.autobio = !s.autobio;

            const custom = args.slice(first === 'on' || first === 'off' ? 1 : 0).join(' ').trim();
            if (custom) s.autoBioText = custom;
            saveSettings(s);
            if (s.autobio) {
                try { await sock.updateProfileStatus((s.autoBioText || '⚡ CYPHER v2 | Online 24/7').slice(0, 120)); } catch (e) {}
            }
            await sock.sendMessage(from, { text: `AUTOBIO : ${s.autobio ? 'ON' : 'OFF'}${s.autoBioText ? ` | TEXT : ${s.autoBioText}` : ''}` }, { quoted: msg });
        }
    },
    {
        name: 'autotyping',
        aliases: ['atyping'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Show typing indicator while processing.',
        usage: 'on/off',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const sub = (args[0] || '').toLowerCase();
            s.autotyping = sub === 'on' ? true : sub === 'off' ? false : !s.autotyping;
            saveSettings(s);
            await sock.sendMessage(from, { text: `AUTOTYPING : ${s.autotyping ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'autorecording',
        aliases: ['arecording'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Show recording indicator while processing.',
        usage: 'on/off',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const sub = (args[0] || '').toLowerCase();
            s.autorecording = sub === 'on' ? true : sub === 'off' ? false : !s.autorecording;
            saveSettings(s);
            await sock.sendMessage(from, { text: `AUTORECORDING : ${s.autorecording ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    // ================= SPAM (WORKS IN GROUPS + DMS, OWNER ONLY) =================
    {
        name: 'spam',
        aliases: ['spamtext'],
        category: 'TOOLS',
        ownerOnly: true,
        destructive: true,
        description: 'Spam text in the current group or DM. Use at your own risk.',
        usage: '<count> <text>',
        async execute({ sock, msg, from, args }) {
            const count = Math.min(50, Math.max(1, Number(args[0]) || 0));
            const text = args.slice(1).join(' ').trim();
            if (!count || !text) return sock.sendMessage(from, { text: '⚠️ Usage: .spam 5 Hello (max 50)' }, { quoted: msg });
            const where = from.endsWith('@g.us') ? 'THIS GROUP' : 'this chat';
            await sock.sendMessage(from, { text: `⚠️ Spamming ${count} text messages into ${where}... Use at your own risk.` }, { quoted: msg });
            for (let i = 0; i < count; i++) {
                try { await sock.sendMessage(from, { text }); } catch (e) {}
                await sleep(300);
            }
        }
    },
    {
        name: 'spamcontacts',
        aliases: ['spamcontact'],
        category: 'TOOLS',
        ownerOnly: true,
        destructive: true,
        description: 'Spam contact cards in the current group or DM. Use at your own risk.',
        usage: '<count> <name> <number>',
        async execute({ sock, msg, from, args }) {
            const count = Math.min(30, Math.max(1, Number(args[0]) || 0));
            if (!count) return sock.sendMessage(from, { text: '⚠️ Usage: .spamcontacts 5 John 2348012345678' }, { quoted: msg });

            let name = 'CYPHER Contact';
            let num = '';
            if (args.length >= 3) {
                name = args[1];
                num = args[2].replace(/\D/g, '');
            } else if (args.length >= 2) {
                num = args[1].replace(/\D/g, '');
            }
            if (!num) return sock.sendMessage(from, { text: '⚠️ Provide a number.' }, { quoted: msg });

            const where = from.endsWith('@g.us') ? 'THIS GROUP' : 'this chat';
            await sock.sendMessage(from, { text: `⚠️ Spamming ${count} contact cards into ${where}... Use at your own risk.` }, { quoted: msg });
            const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nTEL;TYPE=CELL:+${num}\nEND:VCARD`;
            for (let i = 0; i < count; i++) {
                try {
                    await sock.sendMessage(from, { contacts: { displayName: name, contacts: [{ vcard }] } });
                } catch (e) {}
                await sleep(300);
            }
        }
    },
    // ================= BANGROUP / BANCONTACT (OWNER ONLY, USE AT YOUR OWN RISK) =================
    {
        name: 'bangroup',
        aliases: ['banuser', 'kickban', 'gb'],
        category: 'TOOLS',
        ownerOnly: true,
        destructive: true,
        description: 'Kick & ban a user from the current group so they are auto-kicked if re-added. Use at your own risk.',
        usage: '@user | reply | <number>',
        async execute({ sock, msg, from, args, getBans, saveBans, normalizeNumber }) {
            if (!from.endsWith('@g.us')) {
                return sock.sendMessage(from, { text: '⚠️ .bangroup can only be used inside a group.' }, { quoted: msg });
            }

            const targetNum = resolveTarget({ msg, args });
            if (!targetNum) {
                return sock.sendMessage(from, { text: '⚠️ Mention a user, reply to their message, or pass a number.\nUsage: .bangroup @user' }, { quoted: msg });
            }

            const targetJid = `${targetNum}@s.whatsapp.net`;
            const bans = getBans();
            if (!Array.isArray(bans.groups[from])) bans.groups[from] = [];
            if (!bans.groups[from].map(normalizeNumber).includes(targetNum)) {
                bans.groups[from].push(targetNum);
            }
            saveBans(bans);

            try {
                await sock.groupParticipantsUpdate(from, [targetJid], 'remove');
                await sock.sendMessage(from, {
                    text: `⛔ BANNED FROM GROUP\nUser: +${targetNum}\nStatus: Removed & blocked from rejoining (auto-kick if re-added).\n\n⚠️ Use at your own risk.`,
                    mentions: [targetJid]
                }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `⚠️ Ban saved, but could not kick: ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'unbangroup',
        aliases: ['unbanuser', 'ungb'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Remove a user from this group ban list.',
        usage: '@user | <number>',
        async execute({ sock, msg, from, args, getBans, saveBans, normalizeNumber }) {
            if (!from.endsWith('@g.us')) return sock.sendMessage(from, { text: 'Group only.' }, { quoted: msg });
            const targetNum = resolveTarget({ msg, args });
            if (!targetNum) return sock.sendMessage(from, { text: 'Mention/reply/number required.' }, { quoted: msg });

            const bans = getBans();
            const list = (bans.groups[from] || []).map(normalizeNumber);
            bans.groups[from] = list.filter((n) => n !== targetNum);
            saveBans(bans);

            await sock.sendMessage(from, { text: `✅ Removed +${targetNum} from this group's ban list.` }, { quoted: msg });
        }
    },
    {
        name: 'bancontact',
        aliases: ['ban', 'blockban', 'banusercontact'],
        category: 'TOOLS',
        ownerOnly: true,
        destructive: true,
        description: 'Block a WhatsApp contact and blacklist them from using the bot. Use at your own risk.',
        usage: '@user | reply | <number>',
        async execute({ sock, msg, from, args, getBans, saveBans, normalizeNumber }) {
            const targetNum = resolveTarget({ msg, args });
            if (!targetNum) {
                return sock.sendMessage(from, { text: '⚠️ Mention a user, reply to their message, or pass a number.\nUsage: .bancontact 2348012345678' }, { quoted: msg });
            }

            const targetJid = `${targetNum}@s.whatsapp.net`;
            const bans = getBans();
            if (!bans.contacts.map(normalizeNumber).includes(targetNum)) {
                bans.contacts.push(targetNum);
            }
            saveBans(bans);

            try {
                await sock.updateBlockStatus(targetJid, 'block');
            } catch (e) {}

            await sock.sendMessage(from, {
                text: `⛔ CONTACT BANNED & BLOCKED\nNumber: +${targetNum}\nThe bot will block/ignore this contact.\n\n⚠️ Use at your own risk.`
            }, { quoted: msg });
        }
    },
    {
        name: 'unbancontact',
        aliases: ['unban', 'unblockban'],
        category: 'TOOLS',
        ownerOnly: true,
        description: 'Unblock a contact and remove from bot blacklist.',
        usage: '@user | <number>',
        async execute({ sock, msg, from, args, getBans, saveBans, normalizeNumber }) {
            const targetNum = resolveTarget({ msg, args });
            if (!targetNum) return sock.sendMessage(from, { text: 'Mention/reply/number required.' }, { quoted: msg });

            const bans = getBans();
            bans.contacts = (bans.contacts || []).map(normalizeNumber).filter((n) => n !== targetNum);
            saveBans(bans);

            try {
                await sock.updateBlockStatus(`${targetNum}@s.whatsapp.net`, 'unblock');
            } catch (e) {}

            await sock.sendMessage(from, { text: `✅ Unbanned & unblocked +${targetNum}.` }, { quoted: msg });
        }
    },
    {
        name: 'vv',
        aliases: ['viewonce'],
        category: 'TOOLS',
        description: 'Reveal view-once media.',
        async execute({ sock, msg, from }) {
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
            const inner = quoted?.viewOnceMessage?.message || quoted?.viewOnceMessageV2?.message || quoted?.viewOnceMessageV2Extension?.message;
            if (!inner) return sock.sendMessage(from, { text: 'Reply to a view-once image/video/audio with .vv' }, { quoted: msg });
            const buf = await downloadMediaMessage({ message: inner, key: msg.key }, 'buffer', {});
            const img = inner.imageMessage, vid = inner.videoMessage, aud = inner.audioMessage;
            if (img) await sock.sendMessage(from, { image: buf, caption: img.caption || 'View once revealed' }, { quoted: msg });
            else if (vid) await sock.sendMessage(from, { video: buf, caption: vid.caption || 'View once revealed' }, { quoted: msg });
            else if (aud) await sock.sendMessage(from, { audio: buf, mimetype: 'audio/mp4', ptt: true }, { quoted: msg });
            else await sock.sendMessage(from, { text: 'Unsupported view-once type.' }, { quoted: msg });
        }
    },
    {
        name: 'sticker',
        aliases: ['s'],
        category: 'TOOLS',
        description: 'Convert quoted image to sticker.',
        async execute({ sock, msg, from }) {
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage || msg.message?.imageMessage;
            const imgMsg = quoted?.imageMessage || quoted;
            if (!imgMsg || !imgMsg.mimetype?.startsWith('image/')) return sock.sendMessage(from, { text: 'Reply to an image with .sticker' }, { quoted: msg });
            const buf = await downloadMediaMessage({ message: { imageMessage: imgMsg }, key: msg.key }, 'buffer', {});
            await sock.sendMessage(from, { sticker: buf }, { quoted: msg });
        }
    },
    {
        name: 'toimage',
        aliases: ['img'],
        category: 'TOOLS',
        description: 'Convert quoted sticker to image.',
        async execute({ sock, msg, from }) {
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.stickerMessage;
            if (!quoted) return sock.sendMessage(from, { text: 'Reply to a sticker with .toimage' }, { quoted: msg });
            const buf = await downloadMediaMessage({ message: { stickerMessage: quoted }, key: msg.key }, 'buffer', {});
            await sock.sendMessage(from, { image: buf, caption: 'CONVERTED FROM STICKER' }, { quoted: msg });
        }
    },
    {
        name: 'toaudio',
        aliases: ['mp3'],
        category: 'TOOLS',
        description: 'Extract/resend quoted audio or video audio.',
        async execute({ sock, msg, from }) {
            const q = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
            const media = q?.audioMessage || q?.videoMessage;
            if (!media) return sock.sendMessage(from, { text: 'Reply to audio/video with .toaudio' }, { quoted: msg });
            const buf = await downloadMediaMessage({ message: q, key: msg.key }, 'buffer', {});
            await sock.sendMessage(from, { audio: buf, mimetype: 'audio/mp4', ptt: true }, { quoted: msg });
        }
    },
    {
        name: 'tts',
        aliases: ['speak'],
        category: 'TOOLS',
        description: 'Real Google TTS audio.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const text = args.join(' ').trim();
            if (!text) return sock.sendMessage(from, { text: 'Usage: .tts hello world' }, { quoted: msg });
            const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text.slice(0, 150))}&tl=en&client=tw-ob`;
            await sock.sendMessage(from, { audio: { url }, mimetype: 'audio/mpeg', ptt: true }, { quoted: msg });
        }
    },
    {
        name: 'translate',
        aliases: ['trt'],
        category: 'TOOLS',
        description: 'Real translation via MyMemory API.',
        usage: '<lang> <text>',
        async execute({ sock, msg, from, args }) {
            const lang = args.shift() || 'en';
            const q = args.join(' ');
            if (!q) return sock.sendMessage(from, { text: 'Usage: .translate es Hello world' }, { quoted: msg });
            const data = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=auto|${encodeURIComponent(lang)}`);
            await sock.sendMessage(from, { text: `TRANSLATED (${lang}):\n${data.responseData?.translatedText || 'No result'}` }, { quoted: msg });
        }
    },
    {
        name: 'calc',
        aliases: ['math'],
        category: 'TOOLS',
        description: 'Safe math calculation.',
        usage: '<expr>',
        async execute({ sock, msg, from, args }) {
            const expr = args.join(' ').replace(/[^0-9+\-*/%^().\s]/g, '').replace(/\^/g, '**');
            if (!expr) return sock.sendMessage(from, { text: 'Usage: .calc 2+2*5' }, { quoted: msg });
            try {
                const result = Function(`"use strict"; return (${expr})`)();
                await sock.sendMessage(from, { text: `RESULT : ${result}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: 'INVALID MATH EXPRESSION.' }, { quoted: msg });
            }
        }
    },
    { name: 'weather', aliases: ['wthr'], category: 'TOOLS', description: 'Real weather via wttr.in.', usage: '<city>', async execute({ sock, msg, from, args }) { const city = args.join(' ') || 'Lagos'; const text = await fetchText(`https://wttr.in/${encodeURIComponent(city)}?format=3`); await sock.sendMessage(from, { text: `WEATHER : ${text.trim()}` }, { quoted: msg }); } },
    { name: 'qr', aliases: ['makeqr'], category: 'TOOLS', description: 'Generate real QR image.', usage: '<text>', async execute({ sock, msg, from, args }) { const t = args.join(' ') || 'CYPHER'; const url = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(t)}`; await sock.sendMessage(from, { image: { url }, caption: `QR CODE : ${t}` }, { quoted: msg }); } },
    { name: 'readqr', aliases: ['scanqr'], category: 'TOOLS', description: 'Inspect QR image.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Send QR image with caption .readqr' }, { quoted: msg }); } },
    { name: 'shorturl', aliases: ['short'], category: 'TOOLS', description: 'Shorten URL via TinyURL.', usage: '<url>', async execute({ sock, msg, from, args }) { const u = args[0]; if (!u) return sock.sendMessage(from, { text: 'Usage: .shorturl https://example.com' }, { quoted: msg }); const short = await fetchText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(u)}`); await sock.sendMessage(from, { text: `SHORT URL : ${short.trim()}` }, { quoted: msg }); } },
    { name: 'expandurl', aliases: ['unshort'], category: 'TOOLS', description: 'Check redirect target of URL.', usage: '<url>', async execute({ sock, msg, from, args }) { const u = args[0]; if (!u) return sock.sendMessage(from, { text: 'Usage: .expandurl https://tinyurl.com/...' }, { quoted: msg }); const res = await fetch(u, { method: 'HEAD', redirect: 'manual' }); await sock.sendMessage(from, { text: `REDIRECT : ${res.headers.get('location') || u}` }, { quoted: msg }); } },
    { name: 'base64', aliases: ['b64'], category: 'TOOLS', description: 'Encode Base64.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: Buffer.from(args.join(' ')).toString('base64') || 'EMPTY' }, { quoted: msg }); } },
    { name: 'decode64', aliases: ['unb64'], category: 'TOOLS', description: 'Decode Base64.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: Buffer.from(args.join(' '), 'base64').toString('utf8') || 'EMPTY' }, { quoted: msg }); } },
    { name: 'md5', aliases: [], category: 'TOOLS', description: 'MD5 hash.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: crypto.createHash('md5').update(args.join(' ')).digest('hex') }, { quoted: msg }); } },
    { name: 'sha256', aliases: [], category: 'TOOLS', description: 'SHA256 hash.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: crypto.createHash('sha256').update(args.join(' ')).digest('hex') }, { quoted: msg }); } },
    { name: 'ipinfo', aliases: ['ip'], category: 'TOOLS', description: 'Real IP info.', usage: '<ip>', async execute({ sock, msg, from, args }) { const ip = args[0] || ''; const d = await fetchJson(`https://ipinfo.io/${encodeURIComponent(ip)}/json`); await sock.sendMessage(from, { text: `IP : ${d.ip}\nCITY : ${d.city}\nREGION : ${d.region}\nCOUNTRY : ${d.country}\nORG : ${d.org}` }, { quoted: msg }); } },
    { name: 'dns', aliases: ['dnslookup'], category: 'TOOLS', description: 'Real DNS A/MX lookup.', usage: '<domain>', async execute({ sock, msg, from, args }) { const domain = args[0]; if (!domain) return sock.sendMessage(from, { text: 'Usage: .dns google.com' }, { quoted: msg }); const a = await dns.resolve4(domain).catch(() => []); const mx = await dns.resolveMx(domain).catch(() => []); await sock.sendMessage(from, { text: `A RECORDS : ${a.join(', ') || 'None'}\nMX : ${mx.map((m) => m.exchange).join(', ') || 'None'}` }, { quoted: msg }); } },
    { name: 'pinghost', aliases: [], category: 'TOOLS', description: 'Real TCP connect ping to host:80.', usage: '<host>', async execute({ sock, msg, from, args }) { const host = args[0]; if (!host) return sock.sendMessage(from, { text: 'Usage: .pinghost google.com' }, { quoted: msg }); const t0 = Date.now(); await new Promise((resolve) => { const s = net.createConnection({ host, port: 80, timeout: 4000 }); s.on('connect', () => { s.destroy(); resolve(); }); s.on('error', () => resolve()); s.on('timeout', () => { s.destroy(); resolve(); }); }); await sock.sendMessage(from, { text: `TCP PING ${host} : ${Date.now() - t0} ms` }, { quoted: msg }); } },
    { name: 'currency', aliases: ['rate'], category: 'TOOLS', description: 'Real currency conversion.', usage: '<amount> <FROM> <TO>', async execute({ sock, msg, from, args }) { const amount = Number(args[0] || 1); const fromCur = (args[1] || 'USD').toUpperCase(); const toCur = (args[2] || 'NGN').toUpperCase(); const d = await fetchJson(`https://open.er-api.com/v6/latest/${fromCur}`); const rate = d.rates?.[toCur]; if (!rate) return sock.sendMessage(from, { text: 'Unsupported currency code.' }, { quoted: msg }); await sock.sendMessage(from, { text: `${amount} ${fromCur} = ${(amount * rate).toFixed(2)} ${toCur}` }, { quoted: msg }); } },
    { name: 'time', aliases: ['clock'], category: 'TOOLS', description: 'Show current time.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `TIME : ${new Date().toLocaleTimeString()}` }, { quoted: msg }); } },
    { name: 'date', aliases: ['today'], category: 'TOOLS', description: 'Show current date.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `DATE : ${new Date().toLocaleDateString()}` }, { quoted: msg }); } },
    { name: 'timer', aliases: ['countdown'], category: 'TOOLS', description: 'Real timer notification.', usage: '<seconds>', async execute({ sock, msg, from, args }) { const sec = Math.min(300, Math.max(1, Number(args[0]) || 10)); await sock.sendMessage(from, { text: `TIMER STARTED : ${sec}s` }, { quoted: msg }); setTimeout(() => sock.sendMessage(from, { text: `TIMER DONE : ${sec}s elapsed.` }).catch(() => {}), sec * 1000); } },
    { name: 'reminder', aliases: ['remind'], category: 'TOOLS', description: 'Real reminder after 30s.', usage: '<text>', async execute({ sock, msg, from, args }) { const t = args.join(' ') || 'Reminder'; await sock.sendMessage(from, { text: `REMINDER SET : ${t}` }, { quoted: msg }); setTimeout(() => sock.sendMessage(from, { text: `REMINDER : ${t}` }).catch(() => {}), 30000); } },
    { name: 'todo', aliases: ['task'], category: 'TOOLS', description: 'Persist todo list.', usage: 'add <text> | list | clear', async execute({ sock, msg, from, args, getNotes, saveNotes }) { const n = getNotes(); const sub = (args[0] || '').toLowerCase(); if (sub === 'list') return sock.sendMessage(from, { text: (n.todos || []).join('\n') || 'No todos.' }, { quoted: msg }); if (sub === 'clear') { n.todos = []; saveNotes(n); return sock.sendMessage(from, { text: 'TODOS CLEARED.' }, { quoted: msg }); } const t = args.slice(1).join(' ') || args.join(' '); if (!t) return sock.sendMessage(from, { text: 'Usage: .todo add buy milk' }, { quoted: msg }); n.todos = [...(n.todos || []), t]; saveNotes(n); await sock.sendMessage(from, { text: `TODO ADDED : ${t}` }, { quoted: msg }); } },
    { name: 'note', aliases: ['savenote'], category: 'TOOLS', description: 'Persist notes.', usage: '<text>', async execute({ sock, msg, from, args, getNotes, saveNotes }) { const n = getNotes(); const t = args.join(' '); if (!t) return sock.sendMessage(from, { text: 'Usage: .note your text' }, { quoted: msg }); n.notes = [...(n.notes || []), t]; saveNotes(n); await sock.sendMessage(from, { text: `NOTE SAVED : ${t}` }, { quoted: msg }); } },
    { name: 'savecontact', aliases: ['vcard'], category: 'TOOLS', description: 'Send real vCard.', usage: '<name> <number>', async execute({ sock, msg, from, args }) { const name = args.shift() || 'Contact'; const num = (args[0] || '').replace(/\D/g, ''); if (!num) return sock.sendMessage(from, { text: 'Usage: .savecontact John 2348012345678' }, { quoted: msg }); const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${name}\nTEL;TYPE=CELL:+${num}\nEND:VCARD`; await sock.sendMessage(from, { contacts: { displayName: name, contacts: [{ vcard }] } }, { quoted: msg }); } },
    { name: 'fakechat', aliases: ['fake'], category: 'TOOLS', description: 'Generate fake chat bubble text.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `╭─〈 FAKE CHAT 〉──\n│ ${args.join(' ') || 'Hello'}\n╰──────────•○` }, { quoted: msg }); } },
    { name: 'quote', aliases: ['quoted'], category: 'TOOLS', description: 'Quote replied message.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: '> Quoted message' }, { quoted: msg }); } },
    { name: 'screenshotweb', aliases: ['ssweb'], category: 'TOOLS', description: 'Real website screenshot image.', usage: '<url>', async execute({ sock, msg, from, args }) { const url = args[0]; if (!url) return sock.sendMessage(from, { text: 'Usage: .ssweb https://example.com' }, { quoted: msg }); const img = `https://image.thum.io/get/width/800/${encodeURIComponent(url)}`; await sock.sendMessage(from, { image: { url: img }, caption: `SCREENSHOT : ${url}` }, { quoted: msg }); } },
    { name: 'websearch', aliases: ['google'], category: 'TOOLS', description: 'Real DuckDuckGo search.', usage: '<query>', async execute({ sock, msg, from, args }) { const q = args.join(' '); if (!q) return sock.sendMessage(from, { text: 'Usage: .websearch query' }, { quoted: msg }); const html = await fetchText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`); const matches = [...html.matchAll(/result__a[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)].slice(0, 5).map((m) => `• ${m[2].replace(/<[^>]+>/g, '')}\n${m[1]}`); await sock.sendMessage(from, { text: matches.join('\n\n') || 'No results.' }, { quoted: msg }); } },
    { name: 'wiki', aliases: ['wikipedia'], category: 'TOOLS', description: 'Real Wikipedia summary.', usage: '<query>', async execute({ sock, msg, from, args }) { const q = args.join(' '); if (!q) return sock.sendMessage(from, { text: 'Usage: .wiki Nigeria' }, { quoted: msg }); const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`); await sock.sendMessage(from, { text: `${d.title}\n\n${d.extract || 'No summary.'}` }, { quoted: msg }); } },
    { name: 'define', aliases: ['dict'], category: 'TOOLS', description: 'Real dictionary lookup.', usage: '<word>', async execute({ sock, msg, from, args }) { const w = args[0]; if (!w) return sock.sendMessage(from, { text: 'Usage: .define word' }, { quoted: msg }); const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`); const def = d[0]?.meanings?.[0]?.definitions?.[0]?.definition; await sock.sendMessage(from, { text: `${w} : ${def || 'No definition found.'}` }, { quoted: msg }); } },
    { name: 'lyrics', aliases: ['lyric'], category: 'TOOLS', description: 'Real lyrics lookup.', usage: '<artist> - <title>', async execute({ sock, msg, from, args }) { const parts = args.join(' ').split('-').map((x) => x.trim()); const d = await fetchJson(`https://api.lyrics.ovh/v1/${encodeURIComponent(parts[0] || '')}/${encodeURIComponent(parts[1] || '')}`); await sock.sendMessage(from, { text: (d.lyrics || 'No lyrics found.').slice(0, 1500) }, { quoted: msg }); } },
    {
        name: 'movie',
        aliases: ['film', 'series'],
        category: 'TOOLS',
        description: 'Search movie/series info including upcoming titles.',
        usage: '<title>',
        async execute({ sock, msg, from, args }) {
            const query = args.join(' ').trim();
            if (!query) return sock.sendMessage(from, { text: '🎬 Usage: .movie Avengers Doomsday' }, { quoted: msg });

            try {
                const d = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=movie&limit=1`);
                const m = d?.results?.[0];
                if (m && m.trackName) {
                    return sock.sendMessage(from, {
                        text: `🎬 *MOVIE FOUND*\nTitle : ${m.trackName}\nYear : ${m.releaseDate ? m.releaseDate.slice(0, 4) : 'Unknown'}\nGenre : ${m.primaryGenreName || 'Movie'}\n${m.trackViewUrl ? `Link : ${m.trackViewUrl}\n` : ''}\n${(m.longDescription || m.shortDescription || 'No description.').slice(0, 700)}`
                    }, { quoted: msg });
                }
            } catch (e) {}

            try {
                const search = await fetchJson(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query + ' film')}&format=json&utf8=1&srlimit=1`);
                const hit = search?.query?.search?.[0];
                if (hit && hit.title) {
                    const summary = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`);
                    if (summary && summary.extract) {
                        return sock.sendMessage(from, {
                            text: `🎬 *MOVIE INFO*\nTitle : ${summary.title}\n${summary.description ? `Type : ${summary.description}\n` : ''}${summary.extract.slice(0, 900)}`
                        }, { quoted: msg });
                    }
                }
            } catch (e) {}

            try {
                const { askGroq } = require('./ai');
                const aiInfo = await askGroq(`Provide concise details about the movie or series "${query}". Include: title, release date/year, status, genre, director, main cast, and a short plot summary.`, 'You are a movie database assistant.', 350);
                return sock.sendMessage(from, { text: `🎬 *MOVIE INFO*\n\n${aiInfo.slice(0, 1500)}` }, { quoted: msg });
            } catch (e) {
                return sock.sendMessage(from, { text: `❌ Movie lookup failed: ${e.message}` }, { quoted: msg });
            }
        }
    },
    { name: 'ocr', aliases: ['readtext'], category: 'TOOLS', description: 'Reply to image with OCR.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Reply to an image with caption .ocr' }, { quoted: msg }); } },
    { name: 'pdf2img', aliases: [], category: 'TOOLS', description: 'PDF conversion helper.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Send PDF with .pdf2img' }, { quoted: msg }); } },
    { name: 'img2pdf', aliases: [], category: 'TOOLS', description: 'Image to PDF helper.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: 'Send image with .img2pdf' }, { quoted: msg }); } }
];
