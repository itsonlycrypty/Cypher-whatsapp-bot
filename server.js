const express = require('express');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const pino = require('pino');

if (typeof globalThis.crypto === 'undefined') globalThis.crypto = crypto;

const {
    makeWASocket,
    useMultiFileAuthState,
    Browsers,
    fetchLatestBaileysVersion,
    DisconnectReason
} = require('@whiskeysockets/baileys');

const { loadCommands } = require('./bot/commands');
const { handleAI } = require('./bot/commands/ai');

const app = express();
app.use(express.json());

// ✅ Bot-Hosting.net port support
const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';

// CORS
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});

const publicPath = path.join(__dirname, 'public');
app.use(express.static(publicPath));
app.get('/', (req, res) => res.sendFile(path.join(publicPath, 'index.html')));

// ========== DATA & SESSION DIRECTORIES ==========
const SESSIONS_ROOT = path.join(__dirname, 'sessions');
const DATA_FILE = path.join(__dirname, 'user_bots.json');
if (!fs.existsSync(SESSIONS_ROOT)) fs.mkdirSync(SESSIONS_ROOT, { recursive: true });

// Load commands once
loadCommands();

// Server regions (selectable before pairing)
const SERVERS = [
    { id: 'ng-lagos', name: 'Africa — Lagos', flag: '🇳🇬', code: 'ng-west-1', basePing: 18, speed: 'Ultra Fast' },
    { id: 'eu-london', name: 'Europe — London', flag: '🇬🇧', code: 'eu-west-1', basePing: 44, speed: 'Fast' },
    { id: 'us-central', name: 'US — Central', flag: '🇺🇸', code: 'us-east-1', basePing: 92, speed: 'Normal' },
    { id: 'ap-singapore', name: 'Asia — Singapore', flag: '🇸🇬', code: 'ap-south-1', basePing: 135, speed: 'Standard' }
];

// In-memory active sockets: botId -> { sock, ping, slot, userKey }
const activeBots = new Map();
const pairingCache = new Map(); // botId -> { code, sock, pairing: true }

// ========== PERSISTENT USER/BOT STORE ==========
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
            slots: {
                1: { slot: 1, botId: `${key}_slot1`, phone: '', server: 'ng-lagos', status: 'unpaired', ping: 0 },
                2: { slot: 2, botId: `${key}_slot2`, phone: '', server: 'ng-lagos', status: 'unpaired', ping: 0 },
                3: { slot: 3, botId: `${key}_slot3`, phone: '', server: 'ng-lagos', status: 'unpaired', ping: 0 }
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

// ========== GOOGLE AUTH VERIFICATION ==========
app.post('/api/auth/google', async (req, res) => {
    const { credential, fallbackEmail, fallbackName } = req.body || {};

    try {
        // Demo/manual fallback if Google Client ID isn't configured yet
        if (!credential && fallbackEmail && fallbackEmail.includes('@')) {
            const db = loadDB();
            const user = getOrCreateUser(db, {
                email: fallbackEmail.trim(),
                name: fallbackName || fallbackEmail.split('@')[0],
                picture: ''
            });
            return res.json({ success: true, user, token: user.key });
        }

        if (!credential) {
            return res.status(400).json({ success: false, error: 'Missing Google credential' });
        }

        // Verify with Google tokeninfo endpoint (no extra library needed)
        const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
        const info = await verifyRes.json();

        if (!verifyRes.ok || !info.email) {
            return res.status(401).json({ success: false, error: 'Invalid Google token' });
        }

        if (GOOGLE_CLIENT_ID && info.aud !== GOOGLE_CLIENT_ID) {
            return res.status(401).json({ success: false, error: 'Google Client ID mismatch' });
        }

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

// ========== CONFIG & SERVERS ==========
app.get('/api/config', (req, res) => {
    res.json({
        googleClientId: GOOGLE_CLIENT_ID,
        servers: SERVERS,
        maxSlots: 3
    });
});

// ========== GET USER BOTS / STATUS ==========
app.get('/api/user/bots', (req, res) => {
    const userKey = req.query.token || req.headers['x-user-token'];
    if (!userKey) return res.status(401).json({ success: false, error: 'Login required' });

    const db = loadDB();
    const user = db.users[userKey];
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const slotList = [1, 2, 3].map((n) => {
        const s = user.slots[n];
        const active = activeBots.get(s.botId);
        const pairing = pairingCache.get(s.botId);
        const serverObj = SERVERS.find((sv) => sv.id === s.server) || SERVERS[0];

        let status = s.status || 'unpaired';
        let ping = 0;

        if (pairing && pairing.pairing) {
            status = 'pairing';
        } else if (active && active.sock) {
            status = 'online';
            ping = active.ping || Math.max(12, serverObj.basePing + Math.floor(Math.random() * 9));
        } else if (status === 'online') {
            status = 'offline';
        }

        return {
            slot: n,
            botId: s.botId,
            phone: s.phone || '',
            server: s.server || 'ng-lagos',
            serverName: `${serverObj.flag} ${serverObj.code}`,
            status,
            ping,
            paired: Boolean(s.phone) && status !== 'unpaired'
        };
    });

    const pairedCount = slotList.filter((s) => s.status === 'online' || s.status === 'pairing' || s.status === 'offline').length;
    const onlineCount = slotList.filter((s) => s.status === 'online').length;
    const offlineCount = slotList.filter((s) => s.status === 'offline' || s.status === 'deactivated').length;

    res.json({
        success: true,
        user: { email: user.email, name: user.name, picture: user.picture },
        slots: slotList,
        summary: {
            maxSlots: 3,
            pairedCount,
            onlineCount,
            offlineCount
        }
    });
});

// ========== ATTACH BOT MESSAGE HANDLERS ==========
function attachBotHandlers(sock, botId, slotNum, phone) {
    const PREFIX = '.';
    const OWNER_NUMBER = phone.replace(/\D/g, '');

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;
        const commands = loadCommands();

        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe) continue;
            const from = msg.key.remoteJid;
            const text =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                '';
            if (!text) continue;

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
                    sender: msg.key.participant || msg.key.remoteJid,
                    senderNumber: (msg.key.participant || msg.key.remoteJid).split('@')[0],
                    args,
                    text,
                    PREFIX,
                    OWNER_NUMBER,
                    BOT_NAME: `CYPHER v1 (Slot ${slotNum})`,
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

// ========== CONNECT EXISTING SAVED BOT ==========
async function connectExistingBot(user, slotNum) {
    const slotData = user.slots[slotNum];
    const sessionDir = getSessionDir(user.key, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');

    if (!fs.existsSync(credsPath)) return;

    try {
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (!creds || !creds.me) return;

        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
        let version;
        try { version = (await fetchLatestBaileysVersion()).version; } catch (e) {}

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            syncFullHistory: false,
            browser: Browsers.macOS('Safari'),
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);
        attachBotHandlers(sock, slotData.botId, slotNum, slotData.phone || creds.me.id);

        activeBots.set(slotData.botId, {
            sock,
            slot: slotNum,
            userKey: user.key,
            ping: 25
        });

        slotData.status = 'online';

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === 'open') {
                slotData.status = 'online';
                saveDB(loadDBWithUser(user.key, user));
            } else if (connection === 'close') {
                const code = lastDisconnect?.error?.output?.statusCode;
                activeBots.delete(slotData.botId);
                if (code === DisconnectReason.loggedOut) {
                    slotData.status = 'unpaired';
                } else {
                    slotData.status = 'offline';
                }
                saveDB(loadDBWithUser(user.key, user));
            }
        });
    } catch (e) {
        console.error(`Auto-connect slot ${slotNum} failed:`, e.message);
    }
}

function loadDBWithUser(userKey, updatedUser) {
    const db = loadDB();
    db.users[userKey] = updatedUser;
    return db;
}

// Reconnect saved bots on server boot
(async () => {
    const db = loadDB();
    for (const key of Object.keys(db.users)) {
        const user = db.users[key];
        for (const n of [1, 2, 3]) {
            if (user.slots[n]?.phone) {
                await connectExistingBot(user, n);
            }
        }
    }
})();

// ========== PAIR A BOT IN A SLOT ==========
app.post('/api/pair', async (req, res) => {
    const { token, slot, phone, server } = req.body || {};
    const userKey = token || req.headers['x-user-token'];

    if (!userKey) return res.status(401).json({ success: false, error: 'Please login with Google first' });
    const slotNum = Number(slot);
    if (![1, 2, 3].includes(slotNum)) {
        return res.status(400).json({ success: false, error: 'Invalid slot (1–3 only)' });
    }

    let cleanPhone = (phone || '').replace(/\D/g, '');
    if (cleanPhone.startsWith('0')) cleanPhone = cleanPhone.substring(1);
    if (cleanPhone.length < 10) {
        return res.status(400).json({ success: false, error: 'Enter valid phone number without leading 0' });
    }

    const db = loadDB();
    const user = db.users[userKey];
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    const slotData = user.slots[slotNum];
    if (activeBots.has(slotData.botId)) {
        return res.json({ success: false, error: `Slot ${slotNum} already has an active bot. Deactivate or delete it first.` });
    }

    const sessionDir = getSessionDir(userKey, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');

    // Check if this slot has an old registered session
    if (fs.existsSync(credsPath)) {
        try {
            const oldCreds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
            if (oldCreds?.me) {
                return res.status(400).json({
                    success: false,
                    error: `Slot ${slotNum} is already paired. Delete the slot first to re-pair.`
                });
            }
        } catch (e) {}
    }

    slotData.server = SERVERS.some((s) => s.id === server) ? server : 'ng-lagos';
    saveDB(db);

    try {
        const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
        let version;
        try { version = (await fetchLatestBaileysVersion()).version; } catch (e) {}

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            syncFullHistory: false,
            browser: Browsers.macOS('Safari'),
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);

        // Wait for socket init
        await new Promise((resolve) => {
            const timer = setTimeout(resolve, 2500);
            sock.ev.on('connection.update', (u) => {
                if (u.qr || u.connection) {
                    clearTimeout(timer);
                    resolve();
                }
            });
        });

        const code = await sock.requestPairingCode(cleanPhone);

        // Mark pairing in progress
        pairingCache.set(slotData.botId, { code, sock, pairing: true });
        slotData.phone = cleanPhone;
        slotData.status = 'pairing';
        saveDB(loadDBWithUser(userKey, user));

        // Keep socket alive and watch for successful pairing
        sock.ev.on('connection.update', (update) => {
            const { connection } = update;
            if (connection === 'open') {
                console.log(`✅ Slot ${slotNum} paired (${cleanPhone})`);
                pairingCache.delete(slotData.botId);
                slotData.status = 'online';
                saveDB(loadDBWithUser(userKey, user));

                activeBots.set(slotData.botId, {
                    sock,
                    slot: slotNum,
                    userKey,
                    ping: (SERVERS.find((s) => s.id === slotData.server)?.basePing || 25)
                });

                attachBotHandlers(sock, slotData.botId, slotNum, cleanPhone);
            } else if (connection === 'close') {
                pairingCache.delete(slotData.botId);
                if (slotData.status === 'pairing') {
                    slotData.status = 'unpaired';
                    saveDB(loadDBWithUser(userKey, user));
                }
            }
        });

        // Timeout pairing after 2 minutes
        setTimeout(() => {
            if (pairingCache.has(slotData.botId)) {
                pairingCache.delete(slotData.botId);
                if (slotData.status === 'pairing') {
                    slotData.status = 'unpaired';
                    saveDB(loadDBWithUser(userKey, user));
                }
                try { sock.end(); } catch (e) {}
            }
        }, 120000);

        return res.json({
            success: true,
            slot: slotNum,
            code,
            server: slotData.server
        });
    } catch (error) {
        console.error('Pair error:', error.message);
        slotData.status = 'unpaired';
        saveDB(loadDBWithUser(userKey, user));
        return res.status(500).json({ success: false, error: error.message });
    }
});

// ========== DEACTIVATE BOT SLOT ==========
app.post('/api/bot/:slot/deactivate', (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    const slotData = user.slots[slotNum];
    const active = activeBots.get(slotData.botId);
    if (active?.sock) {
        try { active.sock.end(undefined); } catch (e) {}
        activeBots.delete(slotData.botId);
    }
    pairingCache.delete(slotData.botId);

    slotData.status = slotData.phone ? 'deactivated' : 'unpaired';
    saveDB(db);

    res.json({ success: true, message: `Slot ${slotNum} deactivated` });
});

// ========== REACTIVATE BOT SLOT ==========
app.post('/api/bot/:slot/reactivate', async (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    const slotData = user.slots[slotNum];
    if (activeBots.has(slotData.botId)) {
        return res.json({ success: false, error: 'Bot already active' });
    }

    await connectExistingBot(user, slotNum);
    saveDB(db);
    res.json({ success: true, message: `Slot ${slotNum} reactivated` });
});

// ========== DELETE / UNPAIR BOT SLOT ==========
app.post('/api/bot/:slot/delete', (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    const slotData = user.slots[slotNum];
    const active = activeBots.get(slotData.botId);
    if (active?.sock) {
        try { active.sock.end(undefined); } catch (e) {}
        activeBots.delete(slotData.botId);
    }
    pairingCache.delete(slotData.botId);

    const sessionDir = getSessionDir(userKey, slotNum);
    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}

    slotData.phone = '';
    slotData.status = 'unpaired';
    saveDB(db);

    res.json({ success: true, message: `Slot ${slotNum} deleted and unpair done` });
});

// ========== LIVE PING HEARTBEAT ==========
app.get('/api/ping', (req, res) => {
    res.json({ online: true, timestamp: Date.now() });
});

app.listen(PORT, () => {
    console.log(`🚀 CYPHER v2 Advanced Multi-Bot Server running on port ${PORT}`);
});
