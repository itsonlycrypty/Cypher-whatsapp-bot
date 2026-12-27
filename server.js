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

const activeBots = new Map();
const pairingCache = new Map();

// Hardcoded fallback WA Web version (recent as of 2026)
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
                1: { slot: 1, botId: `${key}_slot1`, phone: '', server: 'ng-lagos', status: 'unpaired' },
                2: { slot: 2, botId: `${key}_slot2`, phone: '', server: 'ng-lagos', status: 'unpaired' },
                3: { slot: 3, botId: `${key}_slot3`, phone: '', server: 'ng-lagos', status: 'unpaired' }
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

// Fetch the real current WhatsApp Web version
async function getWaVersion() {
    try {
        if (typeof fetchLatestWaWebVersion === 'function') {
            const res = await fetchLatestWaWebVersion({});
            if (res && res.version) {
                console.log('WA Web version fetched:', res.version.join('.'));
                return res.version;
            }
        }
    } catch (e) {
        console.log('fetchLatestWaWebVersion failed:', e.message);
    }
    console.log('Using fallback WA Web version:', FALLBACK_WA_VERSION.join('.'));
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
            return {
                ...sv,
                ping: ms,
                online: ms < 1800,
                load: Math.min(99, Math.max(12, Math.round((ms / 250) * 100)))
            };
        })
    );
    res.json({ success: true, timestamp: Date.now(), servers: results });
});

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

        const socketAlive = Boolean(active && active.sock && active.sock.ws && active.sock.ws.readyState === 1);

        let status = 'unpaired';
        let ping = 0;

        if (pairing && pairing.pairing) {
            status = 'pairing';
        } else if (socketAlive) {
            status = 'online';
            ping = active.ping || 24;
        } else if (s.status === 'deactivated' && hasCreds) {
            status = 'deactivated';
        } else if (hasCreds) {
            status = 'offline';
            s.status = 'offline';
        } else {
            status = 'unpaired';
            s.status = 'unpaired';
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
        summary: {
            maxSlots: 3,
            pairedCount,
            onlineCount,
            offlineCount,
            scannedAt: Date.now()
        }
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

function attachBotHandlers(sock, botId, slotNum, phone) {
    const PREFIX = '.';
    const OWNER_NUMBER = (phone || '').replace(/\D/g, '');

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

async function connectExistingBot(user, slotNum) {
    const slotData = user.slots[slotNum];
    const sessionDir = getSessionDir(user.key, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');

    if (!fs.existsSync(credsPath)) {
        slotData.status = 'unpaired';
        saveDB(loadDB());
        return;
    }

    try {
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (!creds || !creds.me) {
            console.log(`Slot ${slotNum}: creds.json exists but no 'me' – marking unpaired`);
            slotData.status = 'unpaired';
            saveDB(loadDB());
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
            markOnlineOnConnect: false,
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);
        attachBotHandlers(sock, slotData.botId, slotNum, slotData.phone || creds.me.id);

        activeBots.set(slotData.botId, { sock, slot: slotNum, userKey: user.key, ping: 24 });
        slotData.status = 'online';

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === 'open') {
                slotData.status = 'online';
                const db = loadDB();
                if (db.users[user.key]) {
                    db.users[user.key].slots[slotNum].status = 'online';
                    saveDB(db);
                }
            } else if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                console.log(`Slot ${slotNum} closed. Status: ${statusCode}`);
                activeBots.delete(slotData.botId);

                if (statusCode === DisconnectReason.restartRequired) {
                    console.log(`Slot ${slotNum}: restartRequired (515) – reconnecting...`);
                    setTimeout(() => connectExistingBot(user, slotNum), 1000);
                } else if (statusCode === DisconnectReason.loggedOut) {
                    console.log(`Slot ${slotNum}: loggedOut (401) – clearing session`);
                    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}
                    slotData.status = 'unpaired';
                    slotData.phone = '';
                    saveDB(loadDB());
                } else {
                    const db = loadDB();
                    if (db.users[user.key]) {
                        db.users[user.key].slots[slotNum].status = 'offline';
                        saveDB(db);
                    }
                }
            }
        });
    } catch (e) {
        console.error(`Auto-connect slot ${slotNum} failed:`, e.message);
        slotData.status = 'offline';
        saveDB(loadDB());
    }
}

(async () => {
    const db = loadDB();
    for (const key of Object.keys(db.users)) {
        const user = db.users[key];
        for (const n of [1, 2, 3]) {
            if (user.slots[n]?.phone && user.slots[n]?.status !== 'deactivated') {
                await connectExistingBot(user, n);
            }
        }
    }
})();

// ========== FIXED PAIRING ENDPOINT ==========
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
    if (activeBots.has(slotData.botId)) {
        return res.json({ success: false, error: `Slot ${slotNum} already has an active bot.` });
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

    // Clean stale session files before requesting a fresh code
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
            markOnlineOnConnect: false,
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);

        // WAIT FOR QR EVENT (WhatsApp ready) before requesting code
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('QR timeout – WhatsApp did not become ready')), 10000);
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

        console.log(`Requesting pairing code for +${cleanPhone} on slot ${slotNum}...`);
        const code = await sock.requestPairingCode(cleanPhone);
        console.log(`Pairing code generated for +${cleanPhone}: ${code}`);

        pairingCache.set(slotData.botId, { code, sock, pairing: true });
        slotData.phone = cleanPhone;
        slotData.status = 'pairing';
        saveDB(db);

        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect } = update;
            if (connection === 'open') {
                console.log(`Slot ${slotNum} paired successfully (+${cleanPhone})`);
                pairingCache.delete(slotData.botId);
                slotData.status = 'online';
                saveDB(db);

                const sv = SERVERS.find((s) => s.id === slotData.server) || SERVERS[0];
                activeBots.set(slotData.botId, { sock, slot: slotNum, userKey, ping: sv.basePing });
                attachBotHandlers(sock, slotData.botId, slotNum, cleanPhone);
            } else if (connection === 'close') {
                const statusCode = lastDisconnect?.error?.output?.statusCode;
                console.log(`Slot ${slotNum} pairing socket closed. Status: ${statusCode}`);
                pairingCache.delete(slotData.botId);

                if (statusCode === DisconnectReason.restartRequired) {
                    console.log(`Slot ${slotNum}: restartRequired (515) – reconnecting with new creds...`);
                    setTimeout(async () => {
                        await connectExistingBot(user, slotNum);
                    }, 1000);
                } else if (statusCode === DisconnectReason.loggedOut) {
                    console.log(`Slot ${slotNum}: loggedOut (401) – clearing session`);
                    try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}
                    slotData.status = 'unpaired';
                    slotData.phone = '';
                    saveDB(db);
                } else {
                    if (slotData.status === 'pairing') {
                        slotData.status = 'unpaired';
                        saveDB(db);
                    }
                    try { sock.end(); } catch (e) {}
                }
            }
        });

        // Pairing window timeout (2 minutes)
        setTimeout(() => {
            if (pairingCache.has(slotData.botId)) {
                pairingCache.delete(slotData.botId);
                if (slotData.status === 'pairing') {
                    slotData.status = 'unpaired';
                    saveDB(db);
                }
                try { sock.end(); } catch (e) {}
            }
        }, 120000);

        return res.json({ success: true, slot: slotNum, code, server: slotData.server });
    } catch (error) {
        console.error('Pair error:', error.message);
        slotData.status = 'unpaired';
        saveDB(db);
        // Clean failed session
        try { fs.rmSync(sessionDir, { recursive: true, force: true }); } catch (e) {}
        return res.status(500).json({ success: false, error: error.message });
    }
});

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

app.post('/api/bot/:slot/reactivate', async (req, res) => {
    const userKey = req.body.token || req.headers['x-user-token'];
    const slotNum = Number(req.params.slot);
    const db = loadDB();
    const user = db.users[userKey];
    if (!user || !user.slots[slotNum]) return res.status(404).json({ success: false, error: 'Slot not found' });

    if (activeBots.has(user.slots[slotNum].botId)) return res.json({ success: false, error: 'Bot already active' });

    const sessionDir = getSessionDir(userKey, slotNum);
    const credsPath = path.join(sessionDir, 'creds.json');
    if (!fs.existsSync(credsPath)) {
        user.slots[slotNum].status = 'unpaired';
        saveDB(db);
        return res.status(400).json({ success: false, error: 'No valid session found. Please pair again.' });
    }

    await connectExistingBot(user, slotNum);
    saveDB(db);
    res.json({ success: true, message: `Slot ${slotNum} reactivated` });
});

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
    res.json({ success: true, message: `Slot ${slotNum} deleted` });
});

app.listen(PORT, () => {
    console.log(`CYPHER v2 Cloud Server running on port ${PORT}`);
});
