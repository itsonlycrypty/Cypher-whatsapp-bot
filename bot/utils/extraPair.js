const fs = require('fs');
const path = require('path');
const os = require('os');
const pino = require('pino');

const baileys = require('@whiskeysockets/baileys');
const {
    makeWASocket,
    useMultiFileAuthState,
    Browsers,
    DisconnectReason
} = baileys;

const fetchLatestWaWebVersion = baileys.fetchLatestWaWebVersion || null;
const FALLBACK_WA_VERSION = [2, 3000, 1042466098];

const EXTRA_ROOT = path.join(__dirname, '..', '..', 'sessions', 'extra');
const EXTRA_DB = path.join(__dirname, '..', 'data', 'extra_pairs.json');

// clean = normalized phone number
const tempPairs = new Map();       // clean -> { sock, dir, timer, openedOnce }
const persistentPairs = new Map(); // clean -> { sock, dir, openedOnce }

function ensureDirs() {
    if (!fs.existsSync(EXTRA_ROOT)) fs.mkdirSync(EXTRA_ROOT, { recursive: true });
    const dataDir = path.dirname(EXTRA_DB);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
}

function readExtraDB() {
    ensureDirs();
    try {
        if (!fs.existsSync(EXTRA_DB)) {
            fs.writeFileSync(EXTRA_DB, JSON.stringify({ pairs: [] }, null, 2));
            return { pairs: [] };
        }
        const d = JSON.parse(fs.readFileSync(EXTRA_DB, 'utf8'));
        return { pairs: Array.isArray(d.pairs) ? d.pairs : [] };
    } catch (e) {
        return { pairs: [] };
    }
}

function saveExtraDB(db) {
    ensureDirs();
    try { fs.writeFileSync(EXTRA_DB, JSON.stringify(db, null, 2)); } catch (e) {}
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

function cleanupTemp(clean) {
    const rec = tempPairs.get(clean);
    if (!rec) return;
    if (rec.timer) clearTimeout(rec.timer);
    try { rec.sock.end(undefined); } catch (e) {}
    try { fs.rmSync(rec.dir, { recursive: true, force: true }); } catch (e) {}
    tempPairs.delete(clean);
    console.log(`[Extra Temp Pair] Removed temp session for +${clean}`);
}

function cleanupPersistent(clean, removeCreds = false) {
    const rec = persistentPairs.get(clean);
    if (rec) {
        try { rec.sock.end(undefined); } catch (e) {}
        if (removeCreds) {
            try { fs.rmSync(rec.dir, { recursive: true, force: true }); } catch (e) {}
        }
        persistentPairs.delete(clean);
    }
    if (removeCreds) {
        const db = readExtraDB();
        db.pairs = (db.pairs || []).filter((n) => n !== clean);
        saveExtraDB(db);
    }
}

function cleanupAllTempPairs() {
    for (const clean of Array.from(tempPairs.keys())) cleanupTemp(clean);
}

async function startExtraSocket({ clean, dir, temporary, currentSock, notifyJid, isReconnect = false }) {
    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const alreadyRegistered = Boolean(state.creds && state.creds.me);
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

    const record = {
        sock,
        dir,
        temporary,
        number: clean,
        openedOnce: false,
        timer: null
    };

    if (temporary) tempPairs.set(clean, record);
    else persistentPairs.set(clean, record);

    let code = null;
    let sentToTarget = false;

    // Only request pairing code if this session is not already registered
    if (!alreadyRegistered) {
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('QR timeout - WhatsApp did not become ready')), 15000);
            sock.ev.on('connection.update', (u) => {
                if (u.qr) { clearTimeout(timer); resolve(); }
                if (u.connection === 'close') { clearTimeout(timer); reject(new Error('Socket closed before QR')); }
            });
        });

        code = await sock.requestPairingCode(clean);
        console.log(`[Extra Pair ${clean}] Pairing code: ${code}`);

        const targetJid = notifyJid || `${clean}@s.whatsapp.net`;
        if (currentSock) {
            try {
                await currentSock.sendMessage(targetJid, {
                    text:
`🔐 *CYPHER PAIRING CODE*

Number: +${clean}
Code: *${code}*

Open WhatsApp → Linked Devices → Link with phone number → enter this code.

${temporary
    ? '⚠️ Temporary pairing: if the bot goes offline/restarts or disconnects, this session ends.'
    : '✅ Persistent pairing: reconnects automatically after restarts.'}`
                });
                sentToTarget = true;
            } catch (e) {
                console.log(`[Extra Pair ${clean}] Could not DM target:`, e.message);
            }
        }
    } else {
        console.log(`[Extra Pair ${clean}] Session already registered, connecting...`);
    }

    // Attach bot command handlers to this extra socket
    try {
        const { attachBotHandlers } = require('../index');
        attachBotHandlers(sock, `extra_${clean}`, 0, clean);
    } catch (e) {
        console.error('attachBotHandlers error for extra pair:', e.message);
    }

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'open') {
            record.openedOnce = true;
            if (record.timer) { clearTimeout(record.timer); record.timer = null; }
            console.log(`[Extra Pair ${clean}] ONLINE (${temporary ? 'TEMP' : 'PERSISTENT'})`);

            if (!temporary) {
                const db = readExtraDB();
                db.pairs = Array.from(new Set([...(db.pairs || []), clean]));
                saveExtraDB(db);
            }
        } else if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            console.log(`[Extra Pair ${clean}] CLOSED code=${statusCode}`);

            if (temporary) {
                // After entering code WhatsApp closes with 515 restartRequired before first open.
                if (statusCode === DisconnectReason.restartRequired && !record.openedOnce) {
                    tempPairs.delete(clean);
                    setTimeout(() => {
                        startExtraSocket({ clean, dir, temporary: true, currentSock: null, isReconnect: true })
                            .catch(() => cleanupTemp(clean));
                    }, 1200);
                } else {
                    // Any other disconnect ends the temporary session
                    cleanupTemp(clean);
                }
            } else {
                if (statusCode === DisconnectReason.loggedOut) {
                    cleanupPersistent(clean, true);
                } else {
                    // Persistent: auto-reconnect after short delay
                    setTimeout(() => {
                        if (persistentPairs.has(clean)) return;
                        startExtraSocket({ clean, dir, temporary: false, currentSock: null, isReconnect: true })
                            .catch((e) => console.log(`[Extra Pair ${clean}] reconnect failed:`, e.message));
                    }, 3000);
                }
            }
        }
    });

    // Pairing timeout for temp (if never linked in 2 minutes)
    if (temporary && !alreadyRegistered) {
        record.timer = setTimeout(() => {
            const r = tempPairs.get(clean);
            if (r && !r.openedOnce) cleanupTemp(clean);
        }, 120000);
    }

    return { code, sentToTarget, temporary, number: clean, alreadyRegistered };
}

async function createExtraPair({ currentSock, number, temporary = true, notifyJid }) {
    ensureDirs();
    let clean = String(number || '').replace(/\D/g, '');
    if (clean.startsWith('0')) clean = clean.substring(1);
    if (!clean || clean.length < 10) throw new Error('Valid phone number required');

    if (temporary) {
        const existing = tempPairs.get(clean);
        if (existing && existing.sock) throw new Error('Temporary pair already active for this number');
    } else {
        const existing = persistentPairs.get(clean);
        if (existing && existing.sock) throw new Error('Persistent pair already active for this number');
    }

    const dir = temporary
        ? path.join(os.tmpdir(), `cypher-temp-pair-${clean}-${Date.now()}`)
        : path.join(EXTRA_ROOT, `pair_${clean}`);

    fs.mkdirSync(dir, { recursive: true });

    return await startExtraSocket({
        clean,
        dir,
        temporary,
        currentSock,
        notifyJid
    });
}

async function loadAllPersistentPairs() {
    ensureDirs();
    const db = readExtraDB();
    for (const clean of db.pairs || []) {
        const dir = path.join(EXTRA_ROOT, `pair_${clean}`);
        const credsPath = path.join(dir, 'creds.json');
        if (!fs.existsSync(credsPath)) continue;
        if (persistentPairs.has(clean)) continue;
        try {
            await startExtraSocket({ clean, dir, temporary: false, currentSock: null, isReconnect: true });
        } catch (e) {
            console.log(`[Extra Pair] Load failed for +${clean}:`, e.message);
        }
    }
}

module.exports = {
    createExtraPair,
    loadAllPersistentPairs,
    cleanupTemp,
    cleanupPersistent,
    cleanupAllTempPairs,
    tempPairs,
    persistentPairs
};
