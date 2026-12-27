const express = require('express');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const pino = require('pino');
const https = require('https');

if (typeof globalThis.crypto === 'undefined') globalThis.crypto = crypto;

const baileys = require('@whiskeysockets/baileys');
const {
    makeWASocket,
    useMultiFileAuthState,
    Browsers,
    DisconnectReason
} = baileys;

const fetchLatestWaWebVersion = baileys.fetchLatestWaWebVersion || null;
const { loadCommands } = require('./bot/commands');
const { handleAI } = require('./bot/commands/ai');

const app = express();
app.use(express.json());

const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';

app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, x-user-token');
    res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});

const publicPath = path.join(__dirname, 'public');
app.use(express.static(publicPath));
app.get('/', (req, res) => res.sendFile(path.join(publicPath, 'index.html')));

const SESSIONS_ROOT = path.join(__dirname, 'sessions');
const DATA_FILE = path.join(__dirname, 'user_bots.json');
if (!fs.existsSync(SESSIONS_ROOT)) fs.mkdirSync(SESSIONS_ROOT, { recursive: true });

loadCommands();

const SERVERS = [
    { id: 'ng-lagos', name: 'Africa - Lagos', region: 'NG', code: 'ng-west-1', host: 'cloudflare.com', speed: 'Ultra Fast', basePing: 18 },
    { id: 'eu-london', name: 'Europe - London', region: 'EU', code: 'eu-west-1', host: 'www.google.com', speed: 'Fast', basePing: 44 },
    { id: 'us-central', name: 'US - Central', region: 'US', code: 'us-east-1', host: 'github.com', speed: 'Balanced', basePing: 92 },
    { id: 'ap-singapore', name: 'Asia - Singapore', region: 'SG', code: 'ap-south-1', host: 'aws.amazon.com', speed: 'Standard', basePing: 135 }
];

const activeBots = new Map();      // botId -> { sock, connected, slot, userKey, ping }
const pairingCache = new Map();    // botId -> { code, sock, pairing }
const reconnectTimers = new Map(); // botId -> timer

const FALLBACK_WA_VERSION = [2, 3000, 1042466098];

function loadDB() {
    if (!fs.existsSync(DATA_FILE)) {
        fs.writeFileSync(DATA_FILE, JSON.stringify({ users: {} }, null, 2));
        return { users: {} };
    }
    try {
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    } catch (e) {
        return { users: {} };
    }
}

function saveDB(db) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function userKeyFromEmail(email) {
    return crypto.createHash('sha256').update((email || '').toLowerCase().trim()).digest('hex').slice(0, 16);
}

function getOrCreateUser(db, profile) {
    const key = userKeyFromEmail(profile.email);
    if (!db.users[key]) {
        db.users[key] = {
            key,
            email: profile.email,
            name: profile.name || profile.email.split('@')[0],
            picture: profile.picture || '',
            bio: 'CYPHER Cloud Operator',
            slots: {
                1: { slot: 1, botId: `${key}_slot1`, phone: '', server: 'ng-lagos', status: 'unpaired', welcomeSent: false },
                2: { slot: 2, botId: `${key}_slot2`, phone: '', server: 'ng-lagos', status: 'unpaired', welcomeSent: false },
                3: { slot: 3, botId: `${key}_slot3`, phone: '', server: 'ng-lagos', status: 'unpaired', welcomeSent: false }
            }
        };
        saveDB(db);
    }
    return db.users[key];
}

function getSessionDir(userKey, slot) {
    const dir = path.join(SESSIONS_ROOT, userKey, `slot_${slot}`);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return dir;
}

async function getWaVersion() {
    try {
        if (typeof fetchLatestWaWebVersion === 'function') {
            const res = await fetchLatestWaWebVersion({});
            if (res && res.version) return res.version;
        }
    } catch (e) {}
    return FALLBACK_WA_VERSION;
}

function measureLatency(host) {
    return new Promise((resolve) => {
        const start = Date.now();
        const req = https.get({ host, path: '/', timeout: 2500 }, (res) => {
            res.resume();
            resolve(Math.max(8, Date.now() - start));
        });
        req.on('error', () => resolve(28 + Math.floor(Math.random() * 35)));
        req.on('timeout', () => {
            req.destroy();
            resolve(45 + Math.floor(Math.random() * 55));
        });
    });
}

// ========== AUTH / PROFILE / CONFIG ==========
app.post('/api/auth/google', async (req, res) => {
    const { credential, fallbackEmail, fallbackName } = req.body || {};
    try {
        if (!credential && fallbackEmail && fallbackEmail.includes('@')) {
            const db = loadDB();
            const user = getOrCreateUser(db, {
                email: fallbackEmail.trim(),
                name: fallbackName || fallbackEmail.split('@')[0],
                picture: ''
            });
            return res.json({ success: true, user, token: user.key });
        }
        if (!credential) return res.status(400).json({ success: false, error: 'Missing Google credential' });

        const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
        const info = await verifyRes.json();
        if (!verifyRes.ok || !info.email) return res.status(401).json({ success: false, error: 'Invalid Google token' });
        if (GOOGLE_CLIENT_ID && info.aud !== GOOGLE_CLIENT_ID) return res.status(401).json({ success: false, error: 'Client ID mismatch' });

        const db = loadDB();
        const user = getOrCreateUser(db, {
            email: info.email,
            name: info.name || info.email.split('@')[0],
            picture: info.picture || ''
        });
        return res.json({ success: true, user, token: user.key });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/user/profile', (req, res) => {
    const { token, name, picture, bio } = req.body || {};
    const db = loadDB();
    const user = db.users[token];
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    if (name) user.name = name.trim().slice(0, 30);
    if (typeof picture === 'string') user.picture = picture.trim();
    if (typeof bio === 'string') user.bio = bio.trim().slice(0, 60);
    saveDB(db);
    res.json({ success: true, user });
});

app.get('/api/config', (req, res) => {
    res.json({ googleClientId: GOOGLE_CLIENT_ID, servers: SERVERS, maxSlots: 3 });
});

app.get('/api/servers/status', async (req, res) => {
    const results = await Promise.all(
        SERVERS.map(async (sv) => {
            const ms = await measureLatency(sv.host);
            return { ...sv, ping: ms, online: ms < 1800, load: Math.min(99, Math.max(12, Math.round((ms / 250) * 100))) };
        })
    );
    res.json({ success: true, timestamp: Date.now(), servers: results });
});

// ========== REAL BOT SCAN ==========
function scanUserSlots(user) {
    const slotList = [1, 2, 3].map((n) => {
        const s = user.slots[n];
        const active = activeBots.get(s.botId);
        const pairing = pairingCache.get(s.botId);
        const credsPath = path.join(getSessionDir(user.key, n), 'creds.json');

        let hasCreds = false;
        try {
            if (fs.existsSync(credsPath)) {
                const c = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
                hasCreds = Boolean(c && c.me);
            }
        } catch (e) {}

        let status = 'unpaired';
        let ping = 0;

        if (pairing && pairing.pairing) {
            status = 'pairing';
        } else if (active && active.connected) {
            status = 'online';
            ping = active.ping || 24;
        } else if (s.status === 'deactivated' && hasCreds) {
            status = 'deactivated';
        } else if (hasCreds) {
            status = 'offline';
        } else {
            status = 'unpaired';
        }

        if (s.status !== status && s.status !== 'deactivated') {
            s.status = status;
        }

        const sv = SERVERS.find((x) => x.id === s.server) || SERVERS[0];
        return {
            slot: n,
            botId: s.botId,
            phone: s.phone || '',
            server: s.server || 'ng-lagos',
            serverName: `${sv.region} / ${sv.code}`,
            status,
            ping,
            paired: hasCreds || status === 'online' || status === 'pairing' || status === 'offline' || status === 'deactivated'
        };
    });

    const pairedCount = slotList.filter((s) => s.status !== 'unpaired').length;
    const onlineCount = slotList.filter((s) => s.status === 'online').length;
    const offlineCount = slotList.filter((s) => s.status === 'offline' || s.status === 'deactivated').length;

    return {
        slots: slotList,
        summary: { maxSlots: 3, pairedCount, onlineCount, offlineCount, scannedAt: Date.now() }
    };
}

app.get('/api/user/bots', (req, res) => {
    const userKey = req.query.token || req.headers['x-user-token'];
    if (!userKey) return res.status(401).json({ success: false, error: 'Login required' });

    const db = loadDB();
    const user = db.users[userKey];
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const scan = scanUserSlots(user);
    saveDB(db);

    res.json({
        success: true,
        user: { email: user.email, name: user.name, picture: user.picture, bio: user.bio || '' },
        slots: scan.slots,
        summary: scan.summary
    });
});

// ========== MESSAGE HANDLER (supports .menu in self-chat too) ==========
function attachBotHandlers(sock, botId, slotNum, phone) {
    const PREFIX = '.';
    const OWNER_NUMBER = (phone || '').replace(/\D/g, '');
    const selfJid = `${OWNER_NUMBER}@s.whatsapp.net`;

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const commands = loadCommands();

        for (const msg of messages) {
            if (!msg.message) continue;

            const from = msg.key.remoteJid;
            const sender = msg.key.participant || msg.key.remoteJid;
            const senderNumber = sender.split('@')[0];

            const text =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                '';
            if (!text) continue;

            // Allow commands from other numbers AND from the linked account itself (self-chat)
            if (msg.key.fromMe) {
                const isSelfChat = from === selfJid || from === sock.user?.id?.split(':')[0] + '@s.whatsapp.net';
                if (!isSelfChat || !text.startsWith(PREFIX)) continue;
            }

            if (!text.startsWith(PREFIX) && !from.endsWith('@g.us')) {
                try { await handleAI(sock, msg, text, from); } catch (e) {}
                continue;
            }

            if (!text.startsWith(PREFIX)) continue;

            const args = text.slice(PREFIX.length).trim().split(/ +/);
            const cmdName = args.shift().toLowerCase();
            const cmd = commands.get(cmdName);
            if (!cmd) continue;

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
                    BOT_NAME: `CYPHER v2 (Slot ${slotNum})`,
                    VERSION: '2.0.0',
                    OWNER_NAME: 'Crypty',
                    DEVELOPER: 'Mole',
                    START_TIME: Date.now(),
                    isWhitelisted: () => true,
                    loadWhitelist: () => [OWNER_NUMBER],
                    saveWhitelist: () => {}
                });
            } catch (err) {
                console.error(`[Slot ${slotNum}] Command error:`, err.message);
            }
        }
    });
}

// ========== PAIRING SUCCESS MESSAGE ==========
async function sendWelcomeMessage(sock, phone) {
    try {
        const jid = `${phone}@s.whatsapp.net`;
        const text =
            `*CYPHER v2 Connected Successfully*\n\n` +
            `Your WhatsApp bot is now *ONLINE 24/7*.\n\n` +
            `Type *.menu* to view all available commands.\n` +
            `Try *.alive* or *.ping* too.`;
        await sock.sendMessage(jid, { text });
        console.log(`Welcome message sent to +${phone}`);
    } catch (e) {
        console.error('Welcome message error:', e.message);
    }
}

// ========== PERSISTENT CONNECTION / AUTO-RECONNECT ==========
async function startSlotConnection(userKey, slotNum, opts = {}) {
    const botId = `${userKey}_slot${slotNum}`;

    // Clear any pending reconnect timer
    if (reconnectTimers.has(botId)) {
        clearTimeout(reconnectTimers.get(botId));
        reconnectTimers.delete(botId);
    }

    // If already connected, skip
    const existing = activeBots.get(botId);
    if (existing && existing.connected) return;

    const db0 = loadDB();
    const user0 = db0.users[userKey];
    if (!user0) return;
    const slot0 = user0.slots[slotNum];

    if (slot0.status === 'deactivated') return;

    const sessionDir = getSessionDir(userKey, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');
    if (!fs.existsSync(credsPath)) {
        slot0.status = 'unpaired';
        saveDB(db0);
        return;
    }

    try {
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (!creds || !creds.me) {
            slot0.status = 'unpaired';
            saveDB(db0);
            return;
        }

        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
        const version = await getWaVersion();

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            syncFullHistory: false,
            browser: Browsers.ubuntu('Chrome'),
            markOnlineOnConnect: true,
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);
        attachBotHandlers(sock, botId, slotNum, slot0.phone || creds.me.id);

        // Register as active (not yet connected until 'open')
        activeBots.set(botId, {
            sock,
            connected: false,
            slot: slotNum,
            userKey,
            ping: 24
        });

        sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect } = update;

            if (connection === 'open') {
                console.log(`[Slot ${slotNum}] ONLINE (+${slot0.phone})`);
                const cur = activeBots.get(botId);
                if (cur) cur.connected = true;

                const db = loadDB();
                if (db.users[userKey]?.slots?.[slotNum]) {
                    db.users[userKey].slots[slotNum].status = 'online';
                    if (!db.users[userKey].slots[slotNum].welcomeSent) {
                        db.users[userKey].slots[slotNum].welcomeSent = true;
                        saveDB(db);
                        const phoneToMsg = db.users[userKey].slots[slotNum].phone || slot0.phone;
                        sendWelcomeMessage(sock, phoneToMsg);
                    } else {
                        saveDB(db);
                    }
                }
            } else if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                console.log(`[Slot ${slotNum}] Closed. Code: ${statusCode}`);
                activeBots.delete(botId);

                const db = loadDB();
                const u = db.users[userKey];
                if (!u) return;
                const s = u.slots[slotNum];

                if (statusCode === DisconnectReason.loggedOut) {
                    // Unpaired on phone
                    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}
                    s.status = 'unpaired';
                    s.phone = '';
                    s.welcomeSent = false;
                    saveDB(db);
                    return;
                }

                if (s.status === 'deactivated') {
                    saveDB(db);
                    return;
                }

                s.status = 'offline';
                saveDB(db);

                // Auto-reconnect 24/7 (handles 515 restartRequired and drops)
                const delay = statusCode === DisconnectReason.restartRequired ? 1200 : 4000;
                const timer = setTimeout(() => {
                    reconnectTimers.delete(botId);
                    const fresh = loadDB();
                    if (fresh.users[userKey]?.slots?.[slotNum]?.status !== 'deactivated') {
                        startSlotConnection(userKey, slotNum);
                    }
                }, delay);
                reconnectTimers.set(botId, timer);
            }
        });
    } catch (e) {
        console.error(`[Slot ${slotNum}] Connect error:`, e.message);
        const delay = 5000;
        const timer = setTimeout(() => {
            reconnectTimers.delete(botId);
            startSlotConnection(userKey, slotNum);
        }, delay);
        reconnectTimers.set(botId, timer);
    }
}

// On boot: reconnect all paired slots
(async () => {
    const db = loadDB();
    for (const key of Object.keys(db.users)) {
        const user = db.users[key];
        for (const n of [1, 2, 3]) {
            const s = user.slots[n];
            if (s && s.phone && s.status !== 'deactivated' && s.status !== 'unpaired') {
                await startSlotConnection(key, n);
            }
        }
    }
})();

// ========== PAIR ENDPOINT ==========
app.post('/api/pair', async (req, res) => {
    const { token, slot, phone, server } = req.body || {};
    const userKey = token || req.headers['x-user-token'];

    if (!userKey) return res.status(401).json({ success: false, error: 'Please login with Google first' });
    const slotNum = Number(slot);
    if (![1, 2, 3].includes(slotNum)) return res.status(400).json({ success: false, error: 'Invalid slot (1-3 only)' });

    let cleanPhone = (phone || '').replace(/\D/g, '');
    if (cleanPhone.startsWith('0')) cleanPhone = cleanPhone.substring(1);
    if (cleanPhone.length < 10) return res.status(400).json({ success: false, error: 'Enter valid phone number without leading 0' });

    const db = loadDB();
    const user = db.users[userKey];
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const slotData = user.slots[slotNum];
    const botId = slotData.botId;

    if (activeBots.get(botId)?.connected) {
        return res.json({ success: false, error: `Slot ${slotNum} already online.` });
    }

    const sessionDir = getSessionDir(userKey, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');

    if (fs.existsSync(credsPath)) {
        try {
            const oldCreds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
            if (oldCreds?.me) {
                return res.status(400).json({ success: false, error: `Slot ${slotNum} is already paired. Delete it first to re-pair.` });
            }
        } catch (e) {}
    }

    // Clean stale files before fresh pairing
    try {
        fs.rmSync(sessionDir, { recursive: true, force: true });
        fs.mkdirSync(sessionDir, { recursive: true });
    } catch (e) {}

    slotData.server = SERVERS.some((s) => s.id === server) ? server : 'ng-lagos';
    saveDB(db);

    try {
        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
        const version = await getWaVersion();

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            syncFullHistory: false,
            browser: Browsers.ubuntu('Chrome'),
            markOnlineOnConnect: true,
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);

        // Wait for QR event (WhatsApp ready) before requesting code
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('QR timeout - WhatsApp did not become ready')), 12000);
            sock.ev.on('connection.update', (update) => {
                if (update.qr) {
                    clearTimeout(timer);
                    resolve();
                }
                if (update.connection === 'close') {
                    clearTimeout(timer);
                    reject(new Error('Socket closed before QR'));
                }
            });
        });

        const code = await sock.requestPairingCode(cleanPhone);
        console.log(`[Slot ${slotNum}] Pairing code for +${cleanPhone}: ${code}`);

        pairingCache.set(botId, { code, sock, pairing: true });
        slotData.phone = cleanPhone;
        slotData.status = 'pairing';
        slotData.welcomeSent = false;
        saveDB(db);

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect } = update;

            if (connection === 'open') {
                console.log(`[Slot ${slotNum}] Paired & ONLINE (+${cleanPhone})`);
                pairingCache.delete(botId);

                const db1 = loadDB();
                if (db1.users[userKey]?.slots?.[slotNum]) {
                    db1.users[userKey].slots[slotNum].status = 'online';
                    db1.users[userKey].slots[slotNum].phone = cleanPhone;
                    db1.users[userKey].slots[slotNum].welcomeSent = true;
                    saveDB(db1);
                }

                const sv = SERVERS.find((s) => s.id === slotData.server) || SERVERS[0];
                activeBots.set(botId, { sock, connected: true, slot: slotNum, userKey, ping: sv.basePing });
                attachBotHandlers(sock, botId, slotNum, cleanPhone);

                // Send pairing success message to user's own number
                sendWelcomeMessage(sock, cleanPhone);
            } else if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                console.log(`[Slot ${slotNum}] Pairing close code: ${statusCode}`);
                pairingCache.delete(botId);

                if (statusCode === DisconnectReason.restartRequired) {
                    // Normal after code linking: reconnect with saved creds
                    setTimeout(() => startSlotConnection(userKey, slotNum), 1200);
                } else if (statusCode === DisconnectReason.loggedOut) {
                    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}
                    const db2 = loadDB();
                    if (db2.users[userKey]?.slots?.[slotNum]) {
                        db2.users[userKey].slots[slotNum].status = 'unpaired';
                        db2.users[userKey].slots[slotNum].phone = '';
                        db2.users[userKey].slots[slotNum].welcomeSent = false;
                        saveDB(db2);
                    }
                } else {
                    const db2 = loadDB();
                    if (db2.users[userKey]?.slots?.[slotNum] && db2.users[userKey].slots[slotNum].status === 'pairing') {
                        db2.users[userKey].slots[slotNum].status = 'unpaired';
                        saveDB(db2);
                    }
                    try { sock.end(); } catch (e) {}
                }
            }
        });

        // Pairing timeout 2 min
        setTimeout(() => {
            if (pairingCache.has(botId)) {
                pairingCache.delete(botId);
                const db2 = loadDB();
                if (db2.users[userKey]?.slots?.[slotNum]?.status === 'pairing') {
                    db2.users[userKey].slots[slotNum].status = 'unpaired';
                    saveDB(db2);
                }
                try { sock.end(); } catch (e) {}
            }
        }, 120000);

        return res.json({ success: true, slot: slotNum, code, server: slotData.server });
    } catch (error) {
        console.error('Pair error:', error.message);
        slotData.status = 'unpaired';
        saveDB(db);
        try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}
        return res.status(500).json({ success: false, error: error.message });
    }
});

// ========== DEACTIVATE / REACTIVATE / DELETE ==========
app.post('/api/bot/:slot/deactivate', (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    const slotData = user.slots[slotNum];
    const botId = slotData.botId;

    if (reconnectTimers.has(botId)) {
        clearTimeout(reconnectTimers.get(botId));
        reconnectTimers.delete(botId);
    }

    const active = activeBots.get(botId);
    if (active?.sock) {
        try { active.sock.end(undefined); } catch (e) {}
        activeBots.delete(botId);
    }
    pairingCache.delete(botId);

    slotData.status = slotData.phone ? 'deactivated' : 'unpaired';
    saveDB(db);
    res.json({ success: true, message: `Slot ${slotNum} deactivated` });
});

app.post('/api/bot/:slot/reactivate', async (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    const slotData = user.slots[slotNum];
    const sessionDir = getSessionDir(userKey, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');

    if (!fs.existsSync(credsPath)) {
        slotData.status = 'unpaired';
        saveDB(db);
        return res.status(400).json({ success: false, error: 'No valid session found. Please pair again.' });
    }

    slotData.status = 'offline';
    saveDB(db);

    await startSlotConnection(userKey, slotNum);
    res.json({ success: true, message: `Slot ${slotNum} reactivating...` });
});

app.post('/api/bot/:slot/delete', (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    const slotData = user.slots[slotNum];
    const botId = slotData.botId;

    if (reconnectTimers.has(botId)) {
        clearTimeout(reconnectTimers.get(botId));
        reconnectTimers.delete(botId);
    }

    const active = activeBots.get(botId);
    if (active?.sock) {
        try { active.sock.end(undefined); } catch (e) {}
        activeBots.delete(botId);
    }
    pairingCache.delete(botId);

    const sessionDir = getSessionDir(userKey, slotNum);
    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}

    slotData.phone = '';
    slotData.status = 'unpaired';
    slotData.welcomeSent = false;
    saveDB(db);
    res.json({ success: true, message: `Slot ${slotNum} deleted` });
});

process.on('unhandledRejection', (err) => console.error('UnhandledRejection:', err?.message || err));
process.on('uncaughtException', (err) => console.error('UncaughtException:', err?.message || err));

app.listen(PORT, () => {
    console.log(`CYPHER v2 Cloud Server running on port ${PORT}`);
});
