const fs = require('fs');
const path = require('path');
const pino = require('pino');
const {
    makeWASocket,
    useMultiFileAuthState,
    Browsers,
    DisconnectReason
} = require('@whiskeysockets/baileys');

const BOT_CONFIG = {
    BOT_NAME: 'CYPHER',
    VERSION: '3.3.0',
    OWNER_NAME: 'Crypty',
    DEVELOPER: 'Crypty',
    OWNER_NUMBER: '2347016334222',
    PREFIX: '.',
    BOT_IMAGE_URL: './public/bot.jpg',
    GROQ_API_KEY: process.env.GROQ_API_KEY || '',
    GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    START_TIME: Date.now()
};

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const GROUP_FILE = path.join(DATA_DIR, 'groups.json');
const NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const WARNS_FILE = path.join(DATA_DIR, 'warns.json');
const BANS_FILE = path.join(DATA_DIR, 'bans.json');

const pendingChoices = new Map();
const socketPool = new Map();

function registerSocket(sock, label = 'bot') {
    if (sock) socketPool.set(sock, label);
}

function readJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) {
            fs.writeFileSync(file, JSON.stringify(fallback, null, 2));
            return fallback;
        }
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) { return fallback; }
}

function writeJson(file, data) {
    try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch (e) {}
}

function normalizeNumber(input) {
    return String(input || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function getSettings() {
    const s = readJson(SETTINGS_FILE, {
        prefix: BOT_CONFIG.PREFIX,
        botName: BOT_CONFIG.BOT_NAME,
        ownerName: BOT_CONFIG.OWNER_NAME,
        autoreact: false,
        autoReactEmojis: ['⚡'],
        autoReactCount: 1,
        channelautoreact: false,
        channelReactEmojis: ['💚'],
        channelReactCount: 1,
        statusautoreact: false,
        statusReactEmojis: ['🔥'],
        statusReactCount: 1,
        chatbot: false,
        replyMentions: false,
        autobio: false,
        autoBioText: '',
        autotyping: false,
        autorecording: false,
        maintenance: false,
        groqKey: '',
        githubToken: '',
        vercelToken: '',
        autoSticker: false,
        whitelist: [BOT_CONFIG.OWNER_NUMBER]
    });
    if (typeof s.chatbot !== 'boolean') s.chatbot = false;
    if (typeof s.replyMentions !== 'boolean') s.replyMentions = false;
    return s;
}

function saveSettings(s) { writeJson(SETTINGS_FILE, s); }
function getGroupSettings() { return readJson(GROUP_FILE, {}); }
function saveGroupSettings(g) { writeJson(GROUP_FILE, g); }

function getGroupCfg(jid) {
    const all = getGroupSettings();
    if (!all[jid]) {
        all[jid] = {
            antilink: false, antispam: false, antitoxic: false,
            antimedia: false, antisticker: false, antitag: false,
            welcome: false, goodbye: false,
            welcomeText: 'Welcome @user to @group!',
            goodbyeText: 'Goodbye @user!',
            adminBadge: ''
        };
        saveGroupSettings(all);
    }
    return all[jid];
}

function setGroupCfg(jid, patch) {
    const all = getGroupSettings();
    all[jid] = { ...(all[jid] || {}), ...patch };
    saveGroupSettings(all);
    return all[jid];
}

function getNotes() { return readJson(NOTES_FILE, {}); }
function saveNotes(n) { writeJson(NOTES_FILE, n); }
function getWarns() { return readJson(WARNS_FILE, {}); }
function saveWarns(w) { writeJson(WARNS_FILE, w); }

function getBans() {
    const b = readJson(BANS_FILE, { contacts: [], groups: {} });
    if (!Array.isArray(b.contacts)) b.contacts = [];
    if (!b.groups || typeof b.groups !== 'object') b.groups = {};
    return b;
}
function saveBans(b) { writeJson(BANS_FILE, b); }

function isContactBanned(number) {
    return getBans().contacts.map(normalizeNumber).includes(normalizeNumber(number));
}

function getGroupBans(groupJid) {
    return (getBans().groups[groupJid] || []).map(normalizeNumber);
}

function getPrefix() {
    const s = getSettings();
    return s.prefix || BOT_CONFIG.PREFIX;
}

function isWhitelisted(number) {
    const clean = normalizeNumber(number);
    const s = getSettings();
    const list = (s.whitelist || []).map(normalizeNumber);
    return clean === normalizeNumber(BOT_CONFIG.OWNER_NUMBER) || list.includes(clean);
}

function getImagePayload(imagePathOrUrl) {
    if (!imagePathOrUrl) return null;
    if (/^https?:\/\//i.test(imagePathOrUrl)) return { image: { url: imagePathOrUrl } };
    const clean = imagePathOrUrl.replace(/^\.\//, '');
    const candidates = [
        path.isAbsolute(imagePathOrUrl) ? imagePathOrUrl : null,
        path.join(__dirname, '..', clean),
        path.join(__dirname, '..', 'public', path.basename(clean)),
        path.join(process.cwd(), clean)
    ].filter(Boolean);
    for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
            try { return { image: fs.readFileSync(filePath) }; } catch (e) {}
        }
    }
    return null;
}

function isQuestion(text) {
    const t = (text || '').trim();
    if (!t) return false;
    if (t.endsWith('?')) return true;
    if (/^(hi|hello|hey|yo|ok|okay|sorry|thanks|thank you|good morning|good night|yes|no|yeah|nah|done|cool|alright|fine|ok boss)\b/i.test(t) && !t.includes('?')) return false;
    return /^(what|who|where|when|why|how|can|could|would|should|do|does|did|is|are|am|will|have|has|tell me|explain|define|translate|write|generate|create|build|make|code|help|cypher|portfolio|clone|give me)\b/i.test(t);
}

async function getGroupParticipantRole(sock, jid, userJid) {
    try {
        const meta = await sock.groupMetadata(jid);
        const clean = normalizeNumber(userJid);
        const p = meta.participants.find((x) => normalizeNumber(x.id) === clean);
        return p?.admin === 'admin' || p?.admin === 'superadmin';
    } catch (e) { return false; }
}

const reactionLocks = new Map();

async function sendMultipleReactions(sock, jid, msgOrKey, count, emojis) {
    const list = emojis && emojis.length ? emojis : ['⚡'];
    const total = Math.min(1000, Math.max(1, Number(count) || 1));
    const msg = msgOrKey;
    const key = msg?.key || msgOrKey;
    const serverId = key?.server_id || key?.serverId || msg?.message?.serverId;

    const lockKey = `${jid}_${key?.id || 'x'}`;
    const now = Date.now();
    if (reactionLocks.has(lockKey) && now - reactionLocks.get(lockKey) < 2500) return;
    reactionLocks.set(lockKey, now);
    if (reactionLocks.size > 300) reactionLocks.clear();

    const pool = Array.from(new Set([sock, ...socketPool.keys()].filter((s) => s && s.user)));
    if (!pool.length) return;

    const reactOnce = async (targetSock, emoji) => {
        try {
            if (jid.endsWith('@newsletter')) {
                if (typeof targetSock.newsletterReactMessage === 'function' && serverId) {
                    await targetSock.newsletterReactMessage(jid, serverId, emoji);
                } else {
                    await targetSock.sendMessage(jid, { react: { text: emoji, key } });
                }
            } else {
                await targetSock.sendMessage(jid, { react: { text: emoji, key } });
            }
        } catch (e) {
            if (/rate-overlimit/i.test(e.message || '')) await new Promise((r) => setTimeout(r, 1200));
        }
    };

    for (let i = 0; i < total; i++) {
        const targetSock = pool[i % pool.length];
        const emoji = list[i % list.length];
        await reactOnce(targetSock, emoji);
        if (total > 3) await new Promise((r) => setTimeout(r, 40));
    }
}

const autoBioIntervals = new Map();

function startAutoBio(sock, botId) {
    if (autoBioIntervals.has(botId)) clearInterval(autoBioIntervals.get(botId));
    const interval = setInterval(async () => {
        const s = getSettings();
        if (!s.autobio) return;
        try {
            const up = Math.floor((Date.now() - BOT_CONFIG.START_TIME) / 1000);
            const bio = s.autoBioText || `⚡ CYPHER v3 | Owned by Crypty | ${up}s`;
            await sock.updateProfileStatus(bio.slice(0, 120));
        } catch (e) {}
    }, 60000);
    autoBioIntervals.set(botId, interval);
}

function extractQuotedContext(msg) {
    const m = msg.message || {};
    const ctxInfo =
        m.extendedTextMessage?.contextInfo ||
        m.imageMessage?.contextInfo ||
        m.videoMessage?.contextInfo ||
        m.documentMessage?.contextInfo ||
        m.audioMessage?.contextInfo ||
        m.stickerMessage?.contextInfo ||
        null;
    if (!ctxInfo) return { quotedText: '', quotedType: '', quotedSender: '', hasQuoted: false };

    const q = ctxInfo.quotedMessage || {};
    let quotedText = '';
    let quotedType = '';
    if (q.conversation) { quotedText = q.conversation; quotedType = 'text'; }
    else if (q.extendedTextMessage?.text) { quotedText = q.extendedTextMessage.text; quotedType = 'text'; }
    else if (q.imageMessage) { quotedText = q.imageMessage.caption || '[Image]'; quotedType = 'image'; }
    else if (q.videoMessage) { quotedText = q.videoMessage.caption || '[Video]'; quotedType = 'video'; }
    else if (q.documentMessage) { quotedText = q.documentMessage.caption || q.documentMessage.fileName || '[Document]'; quotedType = 'document'; }
    else if (q.audioMessage) { quotedText = '[Audio/Voice note]'; quotedType = 'audio'; }
    else if (q.stickerMessage) { quotedText = '[Sticker]'; quotedType = 'sticker'; }

    return {
        quotedText: String(quotedText || '').trim(),
        quotedType,
        quotedSender: normalizeNumber(ctxInfo.participant || ''),
        hasQuoted: Boolean(ctxInfo.quotedMessage)
    };
}

function attachBotHandlers(sock, botId, slotNum, phone) {
    const { loadCommands } = require('./commands');
    registerSocket(sock, botId);
    startAutoBio(sock, botId);

    sock.ev.on('connection.update', ({ connection }) => {
        if (connection === 'close') socketPool.delete(sock);
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        const settings = getSettings();
        const PREFIX = settings.prefix || BOT_CONFIG.PREFIX;

        const slotPhone = normalizeNumber(phone || sock.user?.id || '');
        const mainOwner = normalizeNumber(BOT_CONFIG.OWNER_NUMBER);
        const botNumber = normalizeNumber(sock.user?.id || slotPhone || mainOwner);

        for (const msg of messages) {
            if (!msg.message) continue;

            const from = msg.key.remoteJid || '';
            const isStatus = from === 'status@broadcast';
            const isChannel = from.endsWith('@newsletter');
            const isGroup = from.endsWith('@g.us');

            // Auto-react
            try {
                if (isStatus && settings.statusautoreact) {
                    const count = Math.min(1000, Math.max(1, Number(settings.statusReactCount || 1)));
                    const emojis = settings.statusReactEmojis || ['🔥'];
                    sendMultipleReactions(sock, 'status@broadcast', msg, count, emojis).catch(() => {});
                } else if (isChannel && settings.channelautoreact) {
                    const count = Math.min(1000, Math.max(1, Number(settings.channelReactCount || 1)));
                    const emojis = settings.channelReactEmojis || ['💚'];
                    sendMultipleReactions(sock, from, msg, count, emojis).catch(() => {});
                } else if (!isStatus && !isChannel && settings.autoreact) {
                    const count = Math.min(1000, Math.max(1, Number(settings.autoReactCount || 1)));
                    const emojis = settings.autoReactEmojis || ['⚡'];
                    sendMultipleReactions(sock, from, msg, count, emojis).catch(() => {});
                }
            } catch (e) {}

            if (isStatus || isChannel) continue;

            const senderJid = msg.key.participant || msg.key.remoteJid;
            const senderNumber = normalizeNumber(senderJid);
            const isOwner =
                Boolean(msg.key.fromMe) ||
                senderNumber === slotPhone ||
                senderNumber === mainOwner ||
                isWhitelisted(senderNumber);

            if (!isOwner && isContactBanned(senderNumber)) continue;

            const { quotedText, quotedType, quotedSender, hasQuoted } = extractQuotedContext(msg);
            const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            const isMentioningBot =
                mentioned.some((j) => normalizeNumber(j) === botNumber) ||
                (hasQuoted && quotedSender === botNumber) ||
                (msg.message?.extendedTextMessage?.text || '').includes(`@${botNumber}`);
            const isMentioningOwner =
                mentioned.some((j) => normalizeNumber(j) === mainOwner || normalizeNumber(j) === slotPhone) ||
                (hasQuoted && (quotedSender === mainOwner || quotedSender === slotPhone));
            const isQuotedBot = hasQuoted && (quotedSender === botNumber || quotedSender === slotPhone || quotedSender === mainOwner);

            const rawText =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                msg.message.videoMessage?.caption ||
                msg.message.documentMessage?.caption ||
                '';

            const text = rawText.replace(new RegExp(`@${botNumber}\\b`, 'g'), '').trim();

            // Prefix commands
            if (text.startsWith(PREFIX)) {
                const args = text.slice(PREFIX.length).trim().split(/ +/);
                const cmdName = args.shift().toLowerCase();
                if (!cmdName) continue;

                const commands = loadCommands();
                const cmd = commands.get(cmdName);
                if (!cmd) continue;

                if (settings.maintenance && !isOwner && !['ping', 'owner', 'alive'].includes(cmdName)) {
                    await sock.sendMessage(from, { text: 'Bot is under maintenance. Try again later.' }, { quoted: msg });
                    continue;
                }
                if (cmd.ownerOnly && !isOwner) {
                    await sock.sendMessage(from, { text: `❌ Owner only command (.${cmdName})` }, { quoted: msg });
                    continue;
                }
                if (isGroup && (cmd.groupAdminOnly || cmd.botAdminRequired || cmd.destructive)) {
                    const botJid = (sock.user?.id || '').replace(/:\d+/, '') + '@s.whatsapp.net';
                    const botIsAdmin = await getGroupParticipantRole(sock, from, botJid);
                    const senderIsAdmin = await getGroupParticipantRole(sock, from, senderJid) || isOwner;
                    if (cmd.destructive && !isOwner) {
                        await sock.sendMessage(from, { text: `❌ Only the paired bot owner can use .${cmdName}` }, { quoted: msg });
                        continue;
                    }
                    if (cmd.groupAdminOnly && !senderIsAdmin && !isOwner) {
                        await sock.sendMessage(from, { text: `❌ Group admins only (.${cmdName})` }, { quoted: msg });
                        continue;
                    }
                    if (cmd.botAdminRequired && !botIsAdmin) {
                        await sock.sendMessage(from, { text: `❌ Bot must be a group admin to run .${cmdName}` }, { quoted: msg });
                        continue;
                    }
                }

                try {
                    if (settings.autotyping) await sock.sendPresenceUpdate('composing', from);
                    else if (settings.autorecording) await sock.sendPresenceUpdate('recording', from);
                } catch (e) {}

                const ctx = {
                    sock, msg, from, sender: senderJid, senderNumber, args, text, PREFIX,
                    BOT_ID: botId, SLOT: slotNum, BOT_CONFIG,
                    BOT_NAME: settings.botName || BOT_CONFIG.BOT_NAME,
                    OWNER_NAME: settings.ownerName || BOT_CONFIG.OWNER_NAME,
                    DEVELOPER: BOT_CONFIG.DEVELOPER,
                    OWNER_NUMBER: slotPhone || mainOwner,
                    MAIN_OWNER: mainOwner,
                    VERSION: BOT_CONFIG.VERSION,
                    START_TIME: BOT_CONFIG.START_TIME,
                    commands,
                    getSettings, saveSettings,
                    getGroupCfg, setGroupCfg,
                    getNotes, saveNotes,
                    getWarns, saveWarns,
                    getBans, saveBans,
                    isContactBanned, getGroupBans,
                    isWhitelisted, getImagePayload,
                    isOwner,
                    pendingChoices,
                    quotedText,
                    quotedType
                };

                try {
                    await cmd.execute(ctx);
                } catch (err) {
                    console.error(`[Slot ${slotNum}] Command ${cmdName} error:`, err.message);
                    await sock.sendMessage(from, { text: `Error running .${cmdName}: ${err.message}` }, { quoted: msg });
                } finally {
                    try { await sock.sendPresenceUpdate('paused', from); } catch (e) {}
                }
                continue;
            }

            // No-prefix meta controls in owner self-chat
            if (msg.key.fromMe && !text.startsWith(PREFIX)) {
                const lower = text.toLowerCase();
                if (/\b(reply to anyone|reply anyone|autoreply on|enable autoreply|answer anyone|chatbot on|reply to people|reply them)\b/i.test(lower)) {
                    const s = getSettings();
                    s.chatbot = true;
                    s.replyMentions = true;
                    saveSettings(s);
                    await sock.sendMessage(from, { text: '✅ Auto-reply enabled: I will now reply to anyone who messages you in DMs or tags/replies to you in groups.' }, { quoted: msg });
                } else if (/\b(stop reply|autoreply off|disable autoreply|chatbot off|stop replying|stop answering)\b/i.test(lower)) {
                    const s = getSettings();
                    s.chatbot = false;
                    s.replyMentions = false;
                    saveSettings(s);
                    await sock.sendMessage(from, { text: '🛑 Auto-reply disabled.' }, { quoted: msg });
                }
                continue;
            }

            // Natural language agent trigger (NO PREFIX) for others (and quoted replies)
            const { handleNaturalTask } = require('./commands/ai');
            const isBuildIntent = /\b(portfolio|website|build|clone|code|script|tool|app|generate|create|make|image|video|browse|inspect|scraper|github|what can you do|list everything|searchvid|sticker|pdf|roast|joke|jailbreak|prompt|deploy|vercel|download|apk)\b/i.test(text + ' ' + quotedText);
            const hasUrl = /https?:\/\/[^\s]+/i.test(text + ' ' + quotedText);

            if (isGroup) {
                if (senderNumber === slotPhone || senderNumber === mainOwner) continue;
                const shouldReply =
                    isMentioningBot ||
                    hasUrl ||
                    ((settings.chatbot || settings.replyMentions) && (isMentioningOwner || isQuotedBot || isBuildIntent));
                if (shouldReply) {
                    await handleNaturalTask({
                        sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG,
                        replyToOther: !isOwner, quotedText, quotedType
                    });
                }
                continue;
            }

            // DM
            if (!msg.key.fromMe) {
                const shouldReply =
                    settings.chatbot ||
                    settings.replyMentions ||
                    isQuestion(text) ||
                    isBuildIntent ||
                    hasUrl ||
                    isMentioningBot ||
                    isQuotedBot;
                if (shouldReply) {
                    await handleNaturalTask({
                        sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG,
                        replyToOther: true, quotedText, quotedType
                    });
                }
            }
        }
    });

    sock.ev.on('group-participants.update', async (update) => {
        try {
            const { id, participants, action } = update;
            const gcfg = getGroupCfg(id);
            let meta;
            try { meta = await sock.groupMetadata(id); } catch (e) { return; }

            const bannedList = getGroupBans(id);
            const botJid = (sock.user?.id || '').replace(/:\d+/, '') + '@s.whatsapp.net';
            const botIsAdmin = await getGroupParticipantRole(sock, id, botJid);

            for (const p of participants) {
                const jid = typeof p === 'string' ? p : p.id;
                const num = normalizeNumber(jid);

                if (action === 'add' && bannedList.includes(num)) {
                    if (botIsAdmin) {
                        try {
                            await sock.groupParticipantsUpdate(id, [jid], 'remove');
                            await sock.sendMessage(id, { text: `⛔ @${num} is banned from this group and was removed.`, mentions: [jid] });
                        } catch (e) {}
                    }
                    continue;
                }
                if (action === 'add' && gcfg.welcome) {
                    const caption = (gcfg.welcomeText || 'Welcome @user to @group!').replace('@user', `@${num}`).replace('@group', meta.subject || '');
                    await sock.sendMessage(id, { text: caption, mentions: [jid] });
                }
                if (action === 'remove' && gcfg.goodbye) {
                    const caption = (gcfg.goodbyeText || 'Goodbye @user!').replace('@user', `@${num}`).replace('@group', meta.subject || '');
                    await sock.sendMessage(id, { text: caption });
                }
            }
        } catch (e) {}
    });
}

async function startBot(existingSock = null) {
    if (existingSock) {
        attachBotHandlers(existingSock, 'standalone', 1, BOT_CONFIG.OWNER_NUMBER);
        return existingSock;
    }
    const AUTH_DIR = path.join(__dirname, '..', 'auth_info_baileys');
    if (!fs.existsSync(AUTH_DIR)) fs.mkdirSync(AUTH_DIR, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const sock = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        syncFullHistory: false,
        browser: Browsers.ubuntu('Chrome'),
        markOnlineOnConnect: true,
        logger: pino({ level: 'silent' })
    });

    sock.ev.on('creds.update', saveCreds);
    attachBotHandlers(sock, 'standalone', 1, BOT_CONFIG.OWNER_NUMBER);

    sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            if (code !== DisconnectReason.loggedOut) {
                setTimeout(() => startBot(), 3000);
            }
        }
    });
    return sock;
}

module.exports = {
    BOT_CONFIG,
    attachBotHandlers,
    startBot,
    registerSocket,
    socketPool,
    getImagePayload,
    getSettings,
    saveSettings,
    getGroupCfg,
    setGroupCfg,
    getBans,
    saveBans,
    isContactBanned,
    getGroupBans,
    getPrefix,
    normalizeNumber
};

setTimeout(() => {
    try {
        require('./utils/extraPair').loadAllPersistentPairs();
    } catch (e) {
        console.error('Extra pair loader error:', e.message);
    }
}, 2500);
