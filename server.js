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
    fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');

const { startBot } = require('./bot/index');

const app = express();

// ✅ PORT FIX FOR BOT-HOSTING.NET
const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;

// Persistent auth folder
const AUTH_DIR = path.join(__dirname, 'auth_info_baileys');
if (!fs.existsSync(AUTH_DIR)) fs.mkdirSync(AUTH_DIR, { recursive: true });

// Enable CORS so Netlify frontend can call this backend if needed
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(200);
    next();
});

const publicPath = path.join(__dirname, 'public');
app.use(express.static(publicPath));

app.get('/', (req, res) => {
    res.sendFile(path.join(publicPath, 'index.html'));
});

let pairingInProgress = false;

app.get('/api/pair', async (req, res) => {
    res.setHeader('Content-Type', 'application/json');

    if (req.query.ping === 'true') {
        return res.json({ status: 'online' });
    }

    let phone = (req.query.phone || '').replace(/\D/g, '');
    if (phone.startsWith('0')) phone = phone.substring(1);

    if (!phone || phone.length < 10) {
        return res.status(400).json({
            success: false,
            error: 'Valid phone number required (with country code, no leading zero)'
        });
    }

    if (pairingInProgress) {
        return res.status(429).json({
            success: false,
            error: 'Pairing already in progress. Please wait...'
        });
    }

    pairingInProgress = true;

    try {
        const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

        if (state.creds.registered) {
            pairingInProgress = false;
            return res.json({
                success: false,
                error: 'This bot is already paired. Delete auth_info_baileys folder to re-pair.'
            });
        }

        let version;
        try {
            const latest = await fetchLatestBaileysVersion();
            version = latest.version;
        } catch (e) {
            console.log('Using default WA version');
        }

        const sock = makeWASocket({
            version,
            auth: state,
            printQRInTerminal: false,
            syncFullHistory: false,
            browser: Browsers.macOS('Safari'),
            logger: pino({ level: 'silent' })
        });

        sock.ev.on('creds.update', saveCreds);

        // Wait briefly for socket to be ready before requesting pairing code
        await new Promise((resolve) => {
            const timer = setTimeout(resolve, 2500);
            sock.ev.on('connection.update', (u) => {
                if (u.qr || u.connection) {
                    clearTimeout(timer);
                    resolve();
                }
            });
        });

        if (sock.authState.creds.registered) {
            pairingInProgress = false;
            return res.json({ success: false, error: 'Already registered' });
        }

        console.log(`Requesting pairing code for ${phone}...`);
        const code = await sock.requestPairingCode(phone);
        console.log('Generated pairing code:', code);

        // Return code to user, keep socket alive so pairing can complete
        res.json({ success: true, code });

        // Listen for successful link
        sock.ev.on('connection.update', async (update) => {
            const { connection } = update;
            if (connection === 'open') {
                console.log('✅ WhatsApp paired successfully!');
                pairingInProgress = false;
                try {
                    await startBot(sock);
                } catch (err) {
                    console.error('Failed to attach bot:', err.message);
                }
            } else if (connection === 'close') {
                console.log('Pairing socket closed.');
                pairingInProgress = false;
            }
        });

        // Keep pairing socket open for 2 minutes for user to type code
        setTimeout(() => {
            if (!sock.authState.creds.registered) {
                console.log('Pairing window timed out.');
                pairingInProgress = false;
                try { sock.end(); } catch (e) {}
            }
        }, 120000);

    } catch (error) {
        console.error('Pairing error:', error.message);
        pairingInProgress = false;
        return res.status(500).json({
            success: false,
            error: error.message || 'Failed to generate pairing code'
        });
    }
});

// If already paired previously, start bot automatically
const credsFile = path.join(AUTH_DIR, 'creds.json');
if (fs.existsSync(credsFile)) {
    try {
        const creds = JSON.parse(fs.readFileSync(credsFile, 'utf8'));
        if (creds && creds.me) {
            console.log('Existing session found. Starting bot...');
            startBot().catch(err => console.error('Bot startup error:', err.message));
        }
    } catch (e) {
        console.log('No valid existing session.');
    }
}

app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});
