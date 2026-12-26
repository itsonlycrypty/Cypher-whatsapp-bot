const {
    makeWASocket,
    useMultiFileAuthState,
    Browsers,
    fetchLatestBaileysVersion,
    DisconnectReason
} = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { commands, loadCommands } = require('./commands');
const { handleAI } = require('./commands/ai');

// ========== BOT CONFIG ==========
const PREFIX = ".";
const OWNER_NUMBER = "2347016334222";
const BOT_NAME = "CYPHER v1";
const VERSION = "1.0.0";
const OWNER_NAME = "Crypty";
const DEVELOPER = "Mole";
const START_TIME = Date.now();

// ========== WHITELIST SYSTEM ==========
const AUTH_DIR = path.join(__dirname, '..', 'auth_info_baileys');
const WHITELIST_FILE = path.join(__dirname, '..', 'whitelist.json');

function loadWhitelist() {
    if (!fs.existsSync(WHITELIST_FILE)) {
        fs.writeFileSync(WHITELIST_FILE, JSON.stringify([OWNER_NUMBER], null, 2));
        return [OWNER_NUMBER];
    }
    try {
        return JSON.parse(fs.readFileSync(WHITELIST_FILE, 'utf8'));
    } catch (e) {
        return [OWNER_NUMBER];
    }
}

function saveWhitelist(list) {
    fs.writeFileSync(WHITELIST_FILE, JSON.stringify(list, null, 2));
}

function isWhitelisted(number) {
    const clean = number.replace(/\D/g, '');
    const list = loadWhitelist();
    return clean === OWNER_NUMBER || list.includes(clean);
}

// ========== START BOT ==========
async function startBot(existingSock = null) {
    loadCommands();

    let sock = existingSock;
    let saveCreds = null;

    if (!sock) {
        const { state, saveCreds: save } = await useMultiFileAuthState(AUTH_DIR);
        saveCreds = save;

        let version;
        try {
            const latest = await fetchLatestBaileysVersion();
            version = latest.version;
        } catch (e) {}

        sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            syncFullHistory: false,
            browser: Browsers.macOS('Safari'),
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
                console.log('Connection closed. Reconnecting:', shouldReconnect);
                if (shouldReconnect) {
                    setTimeout(() => startBot(), 5000);
                }
            } else if (connection === 'open') {
                console.log(`✅ ${BOT_NAME} is online!`);
            }
        });
    }

    // Message handler
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
            if (!msg.message) continue;
            if (msg.key.fromMe) continue;

            const from = msg.key.remoteJid;
            const sender = msg.key.participant || msg.key.remoteJid;
            const senderNumber = sender.split('@')[0];

            const text =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                '';

            if (!text) continue;

            // AI auto-response in private chats or when tagged / no prefix
            if (!text.startsWith(PREFIX) && !from.endsWith('@g.us')) {
                try {
                    await handleAI(sock, msg, text, from);
                } catch (e) {
                    console.error('AI error:', e.message);
                }
                continue;
            }

            if (!text.startsWith(PREFIX)) continue;

            const args = text.slice(PREFIX.length).trim().split(/ +/);
            const commandName = args.shift().toLowerCase();

            const cmd = commands.get(commandName);
            if (!cmd) continue;

            // Owner/Whitelist check
            if (cmd.ownerOnly && senderNumber !== OWNER_NUMBER) {
                await sock.sendMessage(from, { text: '❌ Owner only command.' }, { quoted: msg });
                continue;
            }

            try {
                await cmd.execute({
                    sock,
                    msg,
                    from,
                    sender,
                    senderNumber,
                    args,
                    text,
                    PREFIX,
                    OWNER_NUMBER,
                    BOT_NAME,
                    VERSION,
                    OWNER_NAME,
                    DEVELOPER,
                    START_TIME,
                    isWhitelisted,
                    loadWhitelist,
                    saveWhitelist
                });
            } catch (err) {
                console.error(`Command ${commandName} error:`, err.message);
                await sock.sendMessage(from, { text: `❌ Error: ${err.message}` }, { quoted: msg });
            }
        }
    });

    return sock;
}

module.exports = { startBot };
