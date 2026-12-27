const fs = require('fs');
const path = require('path');
const os = require('os');
const pino = require('pino');
const {
    makeWASocket,
    useMultiFileAuthState,
    Browsers,
    DisconnectReason
} = require('@whiskeysockets/baileys');

// ================= CENTRAL BOT CONFIG =================
const BOT_CONFIG = {
    BOT_NAME: 'CYPHER',
    VERSION: '2.1.0',
    OWNER_NAME: 'Crypty',
    DEVELOPER: 'Crypty',
    OWNER_NUMBER: '2347016334222',
    PREFIX: '.',
    BOT_IMAGE_URL: './public/bot.jpg',
    GROQ_API_KEY: process.env.GROQ_API_KEY || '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',
    GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    GROQ_FALLBACK_MODEL: 'llama-3.1-8b-instant',
    START_TIME: Date.now()
};

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const GROUP_FILE = path.join(DATA_DIR, 'groups.json');
const NOTES_FILE = path.join(DATA_DIR, 'notes.json');
const WARNS_FILE = path.join(DATA_DIR, 'warns.json');

function readJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) {
            fs.writeFileSync(file, JSON.stringify(fallback, null, 2));
            return fallback;
        }
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
        return fallback;
    }
}

function writeJson(file, data) {
    try {
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (e) {}
}

function getSettings() {
    return readJson(SETTINGS_FILE, {
        prefix: BOT_CONFIG.PREFIX,
        botName: BOT_CONFIG.BOT_NAME,
        ownerName: BOT_CONFIG.OWNER_NAME,
        autoreact: false,
        channelautoreact: false,
        statusautoreact: false,
        maintenance: false,
        whitelist: [BOT_CONFIG.OWNER_NUMBER]
    });
}

function saveSettings(s) {
    writeJson(SETTINGS_FILE, s);
}

function getGroupSettings() {
    return readJson(GROUP_FILE, {});
}

function saveGroupSettings(g) {
    writeJson(GROUP_FILE, g);
}

function getGroupCfg(jid) {
    const all = getGroupSettings();
    if (!all[jid]) {
        all[jid] = {
            antilink: false,
            antispam: false,
            antitoxic: false,
            antimedia: false,
            antisticker: false,
            antitag: false,
            welcome: false,
            goodbye: false,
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

function getNotes() {
    return readJson(NOTES_FILE, {});
}

function saveNotes(n) {
    writeJson(NOTES_FILE, n);
}

function getWarns() {
    return readJson(WARNS_FILE, {});
}

function saveWarns(w) {
    writeJson(WARNS_FILE, w);
}

function getPrefix() {
    const s = getSettings();
    return s.prefix || BOT_CONFIG.PREFIX;
}

function isWhitelisted(number) {
    const clean = String(number || '').replace(/\D/g, '');
    const s = getSettings();
    return clean === BOT_CONFIG.OWNER_NUMBER || (s.whitelist || []).includes(clean);
}

// ================= LOCAL/URL IMAGE HELPER =================
function getImagePayload(imagePathOrUrl) {
    if (!imagePathOrUrl) return null;

    if (/^https?:\/\//i.test(imagePathOrUrl)) {
        return { image: { url: imagePathOrUrl } };
    }

    const clean = imagePathOrUrl.replace(/^\.\//, '');
    const candidates = [
        path.isAbsolute(imagePathOrUrl) ? imagePathOrUrl : null,
        path.join(__dirname, '..', clean),
        path.join(__dirname, '..', 'public', path.basename(clean)),
        path.join(process.cwd(), clean)
    ].filter(Boolean);

    for (const filePath of candidates) {
        if (fs.existsSync(filePath)) {
            try {
                return { image: fs.readFileSync(filePath) };
            } catch (e) {}
        }
    }

    return null;
}

// ================= MESSAGE HANDLER =================
function attachBotHandlers(sock, botId, slotNum, phone) {
    const { loadCommands } = require('./commands');

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        const settings = getSettings();
        const PREFIX = settings.prefix || BOT_CONFIG.PREFIX;

        for (const msg of messages) {
            if (!msg.message) continue;

            const from = msg.key.remoteJid || '';
            const isStatus = from === 'status@broadcast';
            const isChannel = from.endsWith('@newsletter');
            const isGroup = from.endsWith('@g.us');

            // Auto-react features
            try {
                if (isStatus && settings.statusautoreact) {
                    await sock.sendMessage('status@broadcast', {
                        react: { text: '🔥', key: msg.key }
                    });
                } else if (isChannel && settings.channelautoreact) {
                    await sock.sendMessage(from, {
                        react: { text: '💚', key: msg.key }
                    });
                } else if (!isStatus && !isChannel && settings.autoreact) {
                    await sock.sendMessage(from, {
                        react: { text: '⚡', key: msg.key }
                    });
                }
            } catch (e) {}

            if (isStatus || isChannel) continue;

            const sender = msg.key.participant || msg.key.remoteJid;
            const senderNumber = sender.split('@')[0];

            const text =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                msg.message.videoMessage?.caption ||
                msg.message.documentMessage?.caption ||
                '';

            // Group anti-features enforcement
            if (isGroup && senderNumber !== BOT_CONFIG.OWNER_NUMBER) {
                const gcfg = getGroupCfg(from);

                if (gcfg.antilink && /chat\.whatsapp\.com|wa\.me|http:\/\/|https:\/\//i.test(text)) {
                    try {
                        await sock.sendMessage(from, { delete: msg.key });
                        await sock.sendMessage(from, {
                            text: `@${senderNumber} links are not allowed here.`,
                            mentions: [sender]
                        });
                        continue;
                    } catch (e) {}
                }

                if (gcfg.antisticker && msg.message.stickerMessage) {
                    try { await sock.sendMessage(from, { delete: msg.key }); continue; } catch (e) {}
                }

                if (gcfg.antimedia && (msg.message.imageMessage || msg.message.videoMessage || msg.message.documentMessage)) {
                    try { await sock.sendMessage(from, { delete: msg.key }); continue; } catch (e) {}
                }

                if (gcfg.antitoxic && /\b(fuck|shit|bitch|idiot|stupid|asshole)\b/i.test(text)) {
                    try {
                        await sock.sendMessage(from, { delete: msg.key });
                        await sock.sendMessage(from, { text: `@${senderNumber} toxic language removed.`, mentions: [sender] });
                        continue;
                    } catch (e) {}
                }

                if (gcfg.antitag && (text.match(/@\d+/g) || []).length > 4) {
                    try { await sock.sendMessage(from, { delete: msg.key }); continue; } catch (e) {}
                }
            }

            // Self-chat: allow prefix commands, ignore normal chatter (prevents AI loop)
            if (msg.key.fromMe && !text.startsWith(PREFIX)) continue;

            // Handle AI / non-prefix private messages from other users
            if (!text.startsWith(PREFIX) && !isGroup && !msg.key.fromMe) {
                const { handleAI } = require('./commands/ai');
                try { await handleAI(sock, msg, text, from); } catch (e) {}
                continue;
            }

            if (!text.startsWith(PREFIX)) continue;

            const args = text.slice(PREFIX.length).trim().split(/ +/);
            const cmdName = args.shift().toLowerCase();
            if (!cmdName) continue;

            const commands = loadCommands();
            const cmd = commands.get(cmdName);
            if (!cmd) continue;

            // Maintenance mode blocks non-owner commands
            if (settings.maintenance && senderNumber !== BOT_CONFIG.OWNER_NUMBER && !['ping', 'owner', 'alive'].includes(cmdName)) {
                await sock.sendMessage(from, { text: 'Bot is under maintenance. Try again later.' }, { quoted: msg });
                continue;
            }

            const ctx = {
                sock,
                msg,
                from,
                sender,
                senderNumber,
                args,
                text,
                PREFIX,
                BOT_ID: botId,
                SLOT: slotNum,
                BOT_CONFIG,
                BOT_NAME: settings.botName || BOT_CONFIG.BOT_NAME,
                OWNER_NAME: settings.ownerName || BOT_CONFIG.OWNER_NAME,
                DEVELOPER: BOT_CONFIG.DEVELOPER,
                OWNER_NUMBER: BOT_CONFIG.OWNER_NUMBER,
                VERSION: BOT_CONFIG.VERSION,
                START_TIME: BOT_CONFIG.START_TIME,
                commands,
                getSettings,
                saveSettings,
                getGroupCfg,
                setGroupCfg,
                getNotes,
                saveNotes,
                getWarns,
                saveWarns,
                isWhitelisted,
                getImagePayload
            };

            try {
                await cmd.execute(ctx);
            } catch (err) {
                console.error(`[Slot ${slotNum}] Command ${cmdName} error:`, err.message);
                await sock.sendMessage(from, {
                    text: `Error running .${cmdName}: ${err.message}`
                }, { quoted: msg });
            }
        }
    });

    // Group participant join/leave welcome & goodbye
    sock.ev.on('group-participants.update', async (update) => {
        try {
            const { id, participants, action } = update;
            const gcfg = getGroupCfg(id);
            let meta;
            try { meta = await sock.groupMetadata(id); } catch (e) { return; }

            for (const p of participants) {
                const jid = typeof p === 'string' ? p : p.id;
                const num = jid.split('@')[0];

                if (action === 'add' && gcfg.welcome) {
                    const caption = (gcfg.welcomeText || 'Welcome @user to @group!')
                        .replace('@user', `@${num}`)
                        .replace('@group', meta.subject || '');
                    await sock.sendMessage(id, { text: caption, mentions: [jid] });
                }

                if (action === 'remove' && gcfg.goodbye) {
                    const caption = (gcfg.goodbyeText || 'Goodbye @user!')
                        .replace('@user', `@${num}`)
                        .replace('@group', meta.subject || '');
                    await sock.sendMessage(id, { text: caption });
                }
            }
        } catch (e) {}
    });
}

// ================= STANDALONE START BOT =================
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
    getImagePayload,
    getSettings,
    saveSettings,
    getGroupCfg,
    setGroupCfg,
    getPrefix
};
