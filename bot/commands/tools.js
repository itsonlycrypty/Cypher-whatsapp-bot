const https = require('https');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');
const { downloadMediaMessage } = require('@whiskeysockets/baileys');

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
        description: 'Toggle auto-reaction on incoming messages or customize count/emojis.',
        usage: 'on/off | [count] [emojis]',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const first = (args[0] || '').toLowerCase();
            if (first === 'on') s.autoreact = true;
            else if (first === 'off') s.autoreact = false;
            else s.autoreact = !s.autoreact;

            if (args[0] && !isNaN(Number(args[0]))) s.autoReactCount = Math.min(3, Math.max(1, Number(args[0])));
            const emojis = args.join(' ').match(/[\p{Extended_Pictographic}]/gu);
            if (emojis && emojis.length) s.autoReactEmojis = emojis.slice(0, 3);

            saveSettings(s);
            await sock.sendMessage(from, { text: `AUTOREACT : ${s.autoreact ? 'ON' : 'OFF'} | COUNT : ${s.autoReactCount || 1} | EMOJIS : ${(s.autoReactEmojis || ['⚡']).join(' ')}` }, { quoted: msg });
        }
    },
    {
        name: 'channelautoreact',
        aliases: ['chreact'],
        category: 'TOOLS',
        description: 'Auto-react on channels you are admin on. Customize reaction count and emojis.',
        usage: 'on/off | [count] [emojis] (e.g. .channelautoreact on 2 💚🔥)',
        async execute({ sock, msg, from, args, getSettings, saveSettings, isWhitelisted, senderNumber, OWNER_NUMBER }) {
            if (!isWhitelisted(senderNumber) && senderNumber !== OWNER_NUMBER) {
                return sock.sendMessage(from, { text: 'Only the bot owner can configure channel auto-react.' }, { quoted: msg });
            }
            const s = getSettings();
            const first = (args[0] || '').toLowerCase();
            if (first === 'on') s.channelautoreact = true;
            else if (first === 'off') s.channelautoreact = false;
            else s.channelautoreact = !s.channelautoreact;

            const countArg = args.find((a) => !isNaN(Number(a)));
            if (countArg) s.channelReactCount = Math.min(3, Math.max(1, Number(countArg)));

            const emojis = args.join(' ').match(/[\p{Extended_Pictographic}]/gu);
            if (emojis && emojis.length) s.channelReactEmojis = emojis.slice(0, 3);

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
        description: 'Toggle auto reaction on status updates.',
        usage: 'on/off | [count] [emojis]',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const first = (args[0] || '').toLowerCase();
            if (first === 'on') s.statusautoreact = true;
            else if (first === 'off') s.statusautoreact = false;
            else s.statusautoreact = !s.statusautoreact;

            const countArg = args.find((a) => !isNaN(Number(a)));
            if (countArg) s.statusReactCount = Math.min(3, Math.max(1, Number(countArg)));

            const emojis = args.join(' ').match(/[\p{Extended_Pictographic}]/gu);
            if (emojis && emojis.length) s.statusReactEmojis = emojis.slice(0, 3);

            saveSettings(s);
            await sock.sendMessage(from, { text: `STATUS AUTOREACT : ${s.statusautoreact ? 'ON' : 'OFF'} | EMOJIS : ${(s.statusReactEmojis || ['🔥']).join(' ')}` }, { quoted: msg });
        }
    },
    {
        name: 'autobio',
        aliases: ['autostatus'],
        category: 'TOOLS',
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
    {
        name: 'weather',
        aliases: ['wthr'],
        category: 'TOOLS',
        description: 'Real weather via wttr.in.',
        usage: '<city>',
        async execute({ sock, msg, from, args }) {
            const city = args.join(' ') || 'Lagos';
            const text = await fetchText(`https://wttr.in/${encodeURIComponent(city)}?format=3`);
            await sock.sendMessage(from, { text: `WEATHER : ${text.trim()}` }, { quoted: msg });
        }
    },
    {
        name: 'qr',
        aliases: ['makeqr'],
        category: 'TOOLS',
        description: 'Generate real QR image.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ') || 'CYPHER';
            const url = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(t)}`;
            await sock.sendMessage(from, { image: { url }, caption: `QR CODE : ${t}` }, { quoted: msg });
        }
    },
    {
        name: 'shorturl',
        aliases: ['short'],
        category: 'TOOLS',
        description: 'Shorten URL via TinyURL.',
        usage: '<url>',
        async execute({ sock, msg, from, args }) {
            const u = args[0];
            if (!u) return sock.sendMessage(from, { text: 'Usage: .shorturl https://example.com' }, { quoted: msg });
            const short = await fetchText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(u)}`);
            await sock.sendMessage(from, { text: `SHORT URL : ${short.trim()}` }, { quoted: msg });
        }
    },
    {
        name: 'ipinfo',
        aliases: ['ip'],
        category: 'TOOLS',
        description: 'Real IP info.',
        usage: '<ip>',
        async execute({ sock, msg, from, args }) {
            const ip = args[0] || '';
            const d = await fetchJson(`https://ipinfo.io/${encodeURIComponent(ip)}/json`);
            await sock.sendMessage(from, { text: `IP : ${d.ip}\nCITY : ${d.city}\nCOUNTRY : ${d.country}\nORG : ${d.org}` }, { quoted: msg });
        }
    },
    {
        name: 'dns',
        aliases: ['dnslookup'],
        category: 'TOOLS',
        description: 'Real DNS A/MX lookup.',
        usage: '<domain>',
        async execute({ sock, msg, from, args }) {
            const domain = args[0];
            if (!domain) return sock.sendMessage(from, { text: 'Usage: .dns google.com' }, { quoted: msg });
            const a = await dns.resolve4(domain).catch(() => []);
            const mx = await dns.resolveMx(domain).catch(() => []);
            await sock.sendMessage(from, { text: `A RECORDS : ${a.join(', ') || 'None'}\nMX : ${mx.map((m) => m.exchange).join(', ') || 'None'}` }, { quoted: msg });
        }
    },
    {
        name: 'currency',
        aliases: ['rate'],
        category: 'TOOLS',
        description: 'Real currency conversion.',
        usage: '<amount> <FROM> <TO>',
        async execute({ sock, msg, from, args }) {
            const amount = Number(args[0] || 1);
            const fromCur = (args[1] || 'USD').toUpperCase();
            const toCur = (args[2] || 'NGN').toUpperCase();
            const d = await fetchJson(`https://open.er-api.com/v6/latest/${fromCur}`);
            const rate = d.rates?.[toCur];
            if (!rate) return sock.sendMessage(from, { text: 'Unsupported currency code.' }, { quoted: msg });
            await sock.sendMessage(from, { text: `${amount} ${fromCur} = ${(amount * rate).toFixed(2)} ${toCur}` }, { quoted: msg });
        }
    },
    { name: 'time', aliases: ['clock'], category: 'TOOLS', description: 'Show current time.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `TIME : ${new Date().toLocaleTimeString()}` }, { quoted: msg }); } },
    { name: 'date', aliases: ['today'], category: 'TOOLS', description: 'Show current date.', async execute({ sock, msg, from }) { await sock.sendMessage(from, { text: `DATE : ${new Date().toLocaleDateString()}` }, { quoted: msg }); } },
    { name: 'wiki', aliases: ['wikipedia'], category: 'TOOLS', description: 'Real Wikipedia summary.', usage: '<query>', async execute({ sock, msg, from, args }) { const q = args.join(' '); if (!q) return sock.sendMessage(from, { text: 'Usage: .wiki Nigeria' }, { quoted: msg }); const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q)}`); await sock.sendMessage(from, { text: `${d.title}\n\n${d.extract || 'No summary.'}` }, { quoted: msg }); } },
    { name: 'define', aliases: ['dict'], category: 'TOOLS', description: 'Real dictionary lookup.', usage: '<word>', async execute({ sock, msg, from, args }) { const w = args[0]; if (!w) return sock.sendMessage(from, { text: 'Usage: .define word' }, { quoted: msg }); const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`); const def = d[0]?.meanings?.[0]?.definitions?.[0]?.definition; await sock.sendMessage(from, { text: `${w} : ${def || 'No definition found.'}` }, { quoted: msg }); } }
];
