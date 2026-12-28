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

function fetchJson(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'CYPHER-Bot/3.0' } }, (res) => {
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
        const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'CYPHER-Bot/3.0' } }, (res) => {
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
            else if (/^\d+$/.test(first)) s.autoreact = true;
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
        description: 'Auto-react on channels you are admin on (up to 1000 reactions, custom emojis).',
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
                try { await sock.updateProfileStatus((s.autoBioText || '⚡ CYPHER v3 | Online 24/7').slice(0, 120)); } catch (e) {}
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
    {
        name: 'bangroup',
        aliases: ['banuser', 'kickban', 'gb'],
        category: 'TOOLS',
        ownerOnly: true,
        destructive: true,
        description: 'Kick & ban a user from the current group so they are auto-kicked if re-added. Use at your own risk.',
        usage: '@user | reply | <number>',
        async execute({ sock, msg, from, args, getBans, saveBans, normalizeNumber }) {
            if (!from.endsWith('@g.us')) return sock.sendMessage(from, { text: '⚠️ .bangroup can only be used inside a group.' }, { quoted: msg });

            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.participant;
            const argNum = args.join('').replace(/\D/g, '');
            const targetNum = normalizeNumber(mentioned[0] || quoted || argNum);

            if (!targetNum) return sock.sendMessage(from, { text: '⚠️ Mention a user, reply, or pass a number.\nUsage: .bangroup @user' }, { quoted: msg });

            const targetJid = `${targetNum}@s.whatsapp.net`;
            const bans = getBans();
            if (!Array.isArray(bans.groups[from])) bans.groups[from] = [];
            if (!bans.groups[from].map(normalizeNumber).includes(targetNum)) bans.groups[from].push(targetNum);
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
            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.participant;
            const targetNum = normalizeNumber(mentioned[0] || quoted || args.join('').replace(/\D/g, ''));
            if (!targetNum) return sock.sendMessage(from, { text: 'Mention/reply/number required.' }, { quoted: msg });

            const bans = getBans();
            bans.groups[from] = (bans.groups[from] || []).map(normalizeNumber).filter((n) => n !== targetNum);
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
            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.participant;
            const targetNum = normalizeNumber(mentioned[0] || quoted || args.join('').replace(/\D/g, ''));
            if (!targetNum) return sock.sendMessage(from, { text: '⚠️ Mention, reply, or pass a number.\nUsage: .bancontact 2348012345678' }, { quoted: msg });

            const targetJid = `${targetNum}@s.whatsapp.net`;
            const bans = getBans();
            if (!bans.contacts.map(normalizeNumber).includes(targetNum)) bans.contacts.push(targetNum);
            saveBans(bans);

            try { await sock.updateBlockStatus(targetJid, 'block'); } catch (e) {}

            await sock.sendMessage(from, { text: `⛔ CONTACT BANNED & BLOCKED\nNumber: +${targetNum}\nThe bot will ignore this contact.\n\n⚠️ Use at your own risk.` }, { quoted: msg });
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
            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.participant;
            const targetNum = normalizeNumber(mentioned[0] || quoted || args.join('').replace(/\D/g, ''));
            if (!targetNum) return sock.sendMessage(from, { text: 'Mention/reply/number required.' }, { quoted: msg });

            const bans = getBans();
            bans.contacts = (bans.contacts || []).map(normalizeNumber).filter((n) => n !== targetNum);
            saveBans(bans);
            try { await sock.updateBlockStatus(`${targetNum}@s.whatsapp.net`, 'unblock'); } catch (e) {}
            await sock.sendMessage(from, { text: `✅ Unbanned & unblocked +${targetNum}.` }, { quoted: msg });
        }
    },
    {
        name: 'searchvid',
        aliases: ['vid', 'yt', 'searchvideo'],
        category: 'TOOLS',
        description: 'Search for any video or movie online (YouTube / Invidious / Piped / web).',
        usage: '<query> | movie <title> | send <query>',
        async execute({ sock, msg, from, args, text }) {
            const rawQuery = text.replace(/^\.(searchvid|vid|yt|searchvideo)\s*/i, '').trim();
            if (!rawQuery) {
                return sock.sendMessage(from, {
                    text: `🎬 Usage:\n.searchvid <video query>\n.searchvid movie <movie title>\n.searchvid send <query> (tries to send video/audio directly)`
                }, { quoted: msg });
            }

            const wantsSend = /^(send|play|download)\s+/i.test(rawQuery);
            const isMovie = /^(movie|film)\s+/i.test(rawQuery);
            const query = rawQuery.replace(/^(send|play|download|movie|film)\s+/i, '').trim();

            await sock.sendMessage(from, { text: `🔎 Searching videos for: ${query}...` }, { quoted: msg });

            async function fetchJsonSafe(url) {
                try {
                    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(9000) });
                    if (!res.ok) return null;
                    return await res.json();
                } catch (e) { return null; }
            }

            async function searchVideos(q) {
                const invInstances = ['https://inv.nadeko.net', 'https://invidious.nerdvpn.de', 'https://yewtu.be', 'https://invidious.privacyredirect.com'];
                for (const base of invInstances) {
                    const data = await fetchJsonSafe(`${base}/api/v1/search?q=${encodeURIComponent(q)}&type=video`);
                    if (Array.isArray(data) && data.length) {
                        return data.slice(0, 6).map((v) => ({
                            title: v.title,
                            author: v.author,
                            duration: v.lengthSeconds,
                            views: v.viewCount,
                            url: `https://www.youtube.com/watch?v=${v.videoId}`,
                            thumb: v.videoThumbnails?.[0]?.url || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
                            videoId: v.videoId
                        }));
                    }
                }

                const pipedInstances = ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de', 'https://api.piped.private.coffee'];
                for (const base of pipedInstances) {
                    const data = await fetchJsonSafe(`${base}/search?q=${encodeURIComponent(q)}&filter=videos`);
                    if (data && Array.isArray(data.items) && data.items.length) {
                        return data.items.filter((i) => i.type === 'stream').slice(0, 6).map((v) => ({
                            title: v.title,
                            author: v.uploaderName,
                            duration: v.duration,
                            views: v.views,
                            url: `https://www.youtube.com${v.url || `/watch?v=${v.videoId}`}`,
                            thumb: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
                            videoId: v.videoId
                        }));
                    }
                }

                try {
                    const res = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
                        headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36' },
                        signal: AbortSignal.timeout(10000)
                    });
                    const html = await res.text();
                    const m = html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/);
                    if (m) {
                        const data = JSON.parse(m[1]);
                        const results = [];
                        const walk = (obj) => {
                            if (!obj || typeof obj !== 'object' || results.length >= 6) return;
                            if (obj.videoRenderer) {
                                const v = obj.videoRenderer;
                                if (v.videoId) {
                                    results.push({
                                        title: v.title?.runs?.map((r) => r.text).join('') || 'Untitled',
                                        author: v.ownerText?.runs?.[0]?.text || 'YouTube',
                                        duration: v.lengthText?.simpleText || '',
                                        views: v.viewCountText?.simpleText || '',
                                        url: `https://www.youtube.com/watch?v=${v.videoId}`,
                                        thumb: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
                                        videoId: v.videoId
                                    });
                                }
                            }
                            for (const k of Object.keys(obj)) {
                                if (Array.isArray(obj[k])) obj[k].forEach(walk);
                                else if (typeof obj[k] === 'object') walk(obj[k]);
                            }
                        };
                        walk(data);
                        if (results.length) return results;
                    }
                } catch (e) {}

                return [];
            }

            const results = await searchVideos(isMovie ? `${query} movie trailer` : query);
            if (!results.length) {
                return sock.sendMessage(from, { text: `No video results found for "${query}".` }, { quoted: msg });
            }

            if (wantsSend) {
                const top = results[0];
                try {
                    await sock.sendMessage(from, { text: `⏳ Fetching video stream for: ${top.title}...` }, { quoted: msg });
                    let audioUrl = null, videoUrl = null;

                    for (const base of ['https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de', 'https://api.piped.private.coffee']) {
                        const data = await fetchJsonSafe(`${base}/streams/${top.videoId}`);
                        if (data?.audioStreams?.length || data?.videoStreams?.length) {
                            const aud = data.audioStreams?.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
                            const vid = data.videoStreams?.filter((v) => v.videoOnly === false)?.sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0))[0]
                                || data.videoStreams?.sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0))[0];
                            audioUrl = aud?.url || null;
                            videoUrl = vid?.url || null;
                            if (audioUrl || videoUrl) break;
                        }
                    }

                    if (videoUrl && !/\.m3u8/i.test(videoUrl)) {
                        return sock.sendMessage(from, { video: { url: videoUrl }, mimetype: 'video/mp4', caption: `🎬 ${top.title}\n👤 ${top.author}\n🔗 ${top.url}` }, { quoted: msg });
                    }
                    if (audioUrl && !/\.m3u8/i.test(audioUrl)) {
                        return sock.sendMessage(from, { audio: { url: audioUrl }, mimetype: 'audio/mp4', caption: `🎵 ${top.title} — ${top.author}` }, { quoted: msg });
                    }
                } catch (e) {}
            }

            const top = results[0];
            const listText = results.map((v, i) =>
`${i + 1}. *${v.title}*
👤 ${v.author || 'Unknown'} · ⏱ ${v.duration || 'N/A'}s · 👁 ${v.views || 'N/A'}
🔗 ${v.url}`
            ).join('\n\n');

            try {
                await sock.sendMessage(from, {
                    image: { url: top.thumb },
                    caption: `🎬 *Video results for "${query}"*\n\n${listText.slice(0, 3500)}`
                }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `🎬 *Video results for "${query}"*\n\n${listText.slice(0, 3500)}` }, { quoted: msg });
            }
        }
    },
    { name: 'vv', aliases: ['viewonce'], category: 'TOOLS', description: 'Reveal view-once media.', async execute({ sock, msg, from }) { const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage; const inner = quoted?.viewOnceMessage?.message || quoted?.viewOnceMessageV2?.message || quoted?.viewOnceMessageV2Extension?.message; if (!inner) return sock.sendMessage(from, { text: 'Reply to a view-once image/video/audio with .vv' }, { quoted: msg }); const buf = await downloadMediaMessage({ message: inner, key: msg.key }, 'buffer', {}); const img = inner.imageMessage, vid = inner.videoMessage, aud = inner.audioMessage; if (img) await sock.sendMessage(from, { image: buf, caption: img.caption || 'View once revealed' }, { quoted: msg }); else if (vid) await sock.sendMessage(from, { video: buf, caption: vid.caption || 'View once revealed' }, { quoted: msg }); else if (aud) await sock.sendMessage(from, { audio: buf, mimetype: 'audio/mp4', ptt: true }, { quoted: msg }); else await sock.sendMessage(from, { text: 'Unsupported view-once type.' }, { quoted: msg }); } },
    { name: 'sticker', aliases: ['s'], category: 'TOOLS', description: 'Convert quoted image to sticker.', async execute({ sock, msg, from }) { const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage || msg.message?.imageMessage; const imgMsg = quoted?.imageMessage || quoted; if (!imgMsg || !imgMsg.mimetype?.startsWith('image/')) return sock.sendMessage(from, { text: 'Reply to an image with .sticker' }, { quoted: msg }); const buf = await downloadMediaMessage({ message: { imageMessage: imgMsg }, key: msg.key }, 'buffer', {}); await sock.sendMessage(from, { sticker: buf }, { quoted: msg }); } },
    { name: 'toimage', aliases: ['img'], category: 'TOOLS', description: 'Convert quoted sticker to image.', async execute({ sock, msg, from }) { const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage?.stickerMessage; if (!quoted) return sock.sendMessage(from, { text: 'Reply to a sticker with .toimage' }, { quoted: msg }); const buf = await downloadMediaMessage({ message: { stickerMessage: quoted }, key: msg.key }, 'buffer', {}); await sock.sendMessage(from, { image: buf, caption: 'CONVERTED FROM STICKER' }, { quoted: msg }); } },
    { name: 'toaudio', aliases: ['mp3'], category: 'TOOLS', description: 'Extract/resend quoted audio or video audio.', async execute({ sock, msg, from }) { const q = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage; const media = q?.audioMessage || q?.videoMessage; if (!media) return sock.sendMessage(from, { text: 'Reply to audio/video with .toaudio' }, { quoted: msg }); const buf = await downloadMediaMessage({ message: q, key: msg.key }, 'buffer', {}); await sock.sendMessage(from, { audio: buf, mimetype: 'audio/mp4', ptt: true }, { quoted: msg }); } },
    { name: 'tts', aliases: ['speak'], category: 'TOOLS', description: 'Real Google TTS audio.', usage: '<text>', async execute({ sock, msg, from, args }) { const text = args.join(' ').trim(); if (!text) return sock.sendMessage(from, { text: 'Usage: .tts hello world' }, { quoted: msg }); const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text.slice(0, 150))}&tl=en&client=tw-ob`; await sock.sendMessage(from, { audio: { url }, mimetype: 'audio/mpeg', ptt: true }, { quoted: msg }); } },
    { name: 'translate', aliases: ['trt'], category: 'TOOLS', description: 'Real translation via MyMemory API.', usage: '<lang> <text>', async execute({ sock, msg, from, args }) { const lang = args.shift() || 'en'; const q = args.join(' '); if (!q) return sock.sendMessage(from, { text: 'Usage: .translate es Hello world' }, { quoted: msg }); const data = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=auto|${encodeURIComponent(lang)}`); await sock.sendMessage(from, { text: `TRANSLATED (${lang}):\n${data.responseData?.translatedText || 'No result'}` }, { quoted: msg }); } },
    { name: 'calc', aliases: ['math'], category: 'TOOLS', description: 'Safe math calculation.', usage: '<expr>', async execute({ sock, msg, from, args }) { const expr = args.join(' ').replace(/[^0-9+\-*/%^().\s]/g, '').replace(/\^/g, '**'); if (!expr) return sock.sendMessage(from, { text: 'Usage: .calc 2+2*5' }, { quoted: msg }); try { const result = Function(`"use strict"; return (${expr})`)(); await sock.sendMessage(from, { text: `RESULT : ${result}` }, { quoted: msg }); } catch (e) { await sock.sendMessage(from, { text: 'INVALID MATH EXPRESSION.' }, { quoted: msg }); } } },
    { name: 'weather', aliases: ['wthr'], category: 'TOOLS', description: 'Real weather via wttr.in.', usage: '<city>', async execute({ sock, msg, from, args }) { const city = args.join(' ') || 'Lagos'; const text = await fetchText(`https://wttr.in/${encodeURIComponent(city)}?format=3`); await sock.sendMessage(from, { text: `WEATHER : ${text.trim()}` }, { quoted: msg }); } },
    { name: 'qr', aliases: ['makeqr'], category: 'TOOLS', description: 'Generate real QR image.', usage: '<text>', async execute({ sock, msg, from, args }) { const t = args.join(' ') || 'CYPHER'; const url = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(t)}`; await sock.sendMessage(from, { image: { url }, caption: `QR CODE : ${t}` }, { quoted: msg }); } },
    { name: 'shorturl', aliases: ['short'], category: 'TOOLS', description: 'Shorten URL via TinyURL.', usage: '<url>', async execute({ sock, msg, from, args }) { const u = args[0]; if (!u) return sock.sendMessage(from, { text: 'Usage: .shorturl https://example.com' }, { quoted: msg }); const short = await fetchText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(u)}`); await sock.sendMessage(from, { text: `SHORT URL : ${short.trim()}` }, { quoted: msg }); } },
    { name: 'ipinfo', aliases: ['ip'], category: 'TOOLS', description: 'Real IP info.', usage: '<ip>', async execute({ sock, msg, from, args }) { const ip = args[0] || ''; const d = await fetchJson(`https://ipinfo.io/${encodeURIComponent(ip)}/json`); await sock.sendMessage(from, { text: `IP : ${d.ip}\nCITY : ${d.city}\nREGION : ${d.region}\nCOUNTRY : ${d.country}\nORG : ${d.org}` }, { quoted: msg }); } },
    { name: 'dns', aliases: ['dnslookup'], category: 'TOOLS', description: 'Real DNS A/MX lookup.', usage: '<domain>', async execute({ sock, msg, from, args }) { const domain = args[0]; if (!domain) return sock.sendMessage(from, { text: 'Usage: .dns google.com' }, { quoted: msg }); const a = await dns.resolve4(domain).catch(() => []); const mx = await dns.resolveMx(domain).catch(() => []); await sock.sendMessage(from, { text: `A RECORDS : ${a.join(', ') || 'None'}\nMX : ${mx.map((m) => m.exchange).join(', ') || 'None'}` }, { quoted: msg }); } },
    { name: 'pinghost', aliases: [], category: 'TOOLS', description: 'Real TCP connect ping to host:80.', usage: '<host>', async execute({ sock, msg, from, args }) { const host = args[0]; if (!host) return sock.sendMessage(from, { text: 'Usage: .pinghost google.com' }, { quoted: msg }); const t0 = Date.now(); await new Promise((resolve) => { const s = net.createConnection({ host, port: 80, timeout: 4000 }); s.on('connect', () => { s.destroy(); resolve(); }); s.on('error', () => resolve()); s.on('timeout', () => { s.destroy(); resolve(); }); }); await sock.sendMessage(from, { text: `TCP PING ${host} : ${Date.now() - t0} ms` }, { quoted: msg }); } },
    { name: 'currency', aliases: ['rate'], category: 'TOOLS', description: 'Real currency conversion.', usage: '<amount> <FROM> <TO>', async execute({ sock, msg, from, args }) { const amount = Number(args[0] || 1); const fromCur = (args[1] || 'USD').toUpperCase(); const toCur = (args[2] || 'NGN').toUpperCase(); const d = await fetchJson(`https://open.er-api.com/v6/latest/${fromCur}`); const rate = d.rates?.[toCur]; if (!rate) return sock.sendMessage(from, { text: 'Unsupported currency code.' }, { quoted: msg }); await sock.sendMessage(from, { text: `${amount} ${fromCur} = ${(amount * rate).toFixed(2)} ${toCur}` }, { quoted: msg }); } },
    { name: 'time', aliases: ['clock'], category: 'TOOLS', description: 'Show current time.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `TIME : ${new Date().toLocaleTimeString()}` }, { quoted: msg }); } },
    { name: 'date', aliases: ['today'], category: 'TOOLS', description: 'Show current date.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `DATE : ${new Date().toLocaleDateString()}` }, { quoted: msg }); } },
    { name: 'wiki', aliases: ['wikipedia'], category: 'TOOLS', description: 'Real Wikipedia summary.', usage: '<query>', async execute({ sock, msg, from, args }) { const q = args.join(' '); if (!q) return sock.sendMessage(from, { text: 'Usage: .wiki Nigeria' }, { quoted: msg }); const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`); await sock.sendMessage(from, { text: `${d.title}\n\n${d.extract || 'No summary.'}` }, { quoted: msg }); } },
    { name: 'define', aliases: ['dict'], category: 'TOOLS', description: 'Real dictionary lookup.', usage: '<word>', async execute({ sock, msg, from, args }) { const w = args[0]; if (!w) return sock.sendMessage(from, { text: 'Usage: .define word' }, { quoted: msg }); const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`); const def = d[0]?.meanings?.[0]?.definitions?.[0]?.definition; await sock.sendMessage(from, { text: `${w} : ${def || 'No definition found.'}` }, { quoted: msg }); } },
    { name: 'movie', aliases: ['film', 'series'], category: 'TOOLS', description: 'Search movie/series info including upcoming titles.', usage: '<title>', async execute({ sock, msg, from, args }) { const query = args.join(' ').trim(); if (!query) return sock.sendMessage(from, { text: '🎬 Usage: .movie Avengers Doomsday' }, { quoted: msg }); try { const d = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=movie&limit=1`); const m = d?.results?.[0]; if (m && m.trackName) return sock.sendMessage(from, { text: `🎬 *MOVIE FOUND*\nTitle : ${m.trackName}\nYear : ${m.releaseDate ? m.releaseDate.slice(0, 4) : 'Unknown'}\nGenre : ${m.primaryGenreName || 'Movie'}\n${m.trackViewUrl ? `Link : ${m.trackViewUrl}\n` : ''}\n${(m.longDescription || m.shortDescription || 'No description.').slice(0, 700)}` }, { quoted: msg }); } catch (e) {} try { const { askGroq } = require('./ai'); const aiInfo = await askGroq(`Provide concise details about the movie or series "${query}". Include title, release date/year, status, genre, director, main cast, and a short plot summary.`, 'You are a movie database assistant.', 350); return sock.sendMessage(from, { text: `🎬 *MOVIE INFO*\n\n${aiInfo.slice(0, 1500)}` }, { quoted: msg }); } catch (e) { return sock.sendMessage(from, { text: `❌ Movie lookup failed: ${e.message}` }, { quoted: msg }); } } }
];
