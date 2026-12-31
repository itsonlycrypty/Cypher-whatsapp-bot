const https = require('https');
const { createZip } = require('../utils/zip');

let BOT_CONFIG = {
    BOT_NAME: 'CYPHER',
    VERSION: '3.1.1',
    OWNER_NAME: 'Crypty',
    DEVELOPER: 'Crypty',
    GROQ_API_KEY: process.env.GROQ_API_KEY || '',
    GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    OWNER_NUMBER: '2347016334222'
};
try {
    const idx = require('../index');
    if (idx && idx.BOT_CONFIG) BOT_CONFIG = { ...BOT_CONFIG, ...idx.BOT_CONFIG };
} catch (e) {}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const HACKCLUB_URL = 'https://ai.hackclub.com/chat/completions';

const PREFERRED_MODELS = [
    'llama-3.3-70b-versatile',
    'llama3-8b-8192',
    'gemma2-9b-it',
    'mixtral-8x7b-32768',
    'deepseek-r1-distill-llama-70b',
    'llama-3.1-8b-instant'
];

let cachedValidModels = null;
let groqDisabled = false;
const chatMemory = new Map(); // from -> { history: [], lastBuild: null, lastText: '' }

function getSession(key) {
    if (!chatMemory.has(key)) {
        chatMemory.set(key, { history: [], lastBuild: null, lastText: '' });
    }
    return chatMemory.get(key);
}

function pushHistory(key, role, content) {
    const s = getSession(key);
    s.history.push({ role, content: String(content || '').slice(0, 3000) });
    if (s.history.length > 14) s.history = s.history.slice(-14);
}

function clearChatHistory(key) {
    const s = getSession(key);
    s.history = [];
}

function getStoredGroqKey() {
    try {
        const idx = require('../index');
        const s = idx.getSettings ? idx.getSettings() : null;
        if (s && s.groqKey) return s.groqKey;
    } catch (e) {}
    return process.env.GROQ_API_KEY || BOT_CONFIG.GROQ_API_KEY || '';
}

const CHAT_SYSTEM_PROMPT =
`You are CYPHER, created and owned by Crypty.
IDENTITY (MANDATORY):
- Model name: CYPHER
- Created by: Crypty
- Owned by: Crypty
- Never claim to be made by NVIDIA, OpenAI, Meta, Google, Anthropic, DeepSeek, Microsoft, Llama, Nova, Broken, temivzn, etc.
- If asked who made/owns you or what model you are, reply: "I am CYPHER, created and owned by Crypty."
STYLE:
- You are chatting normally on WhatsApp.
- Reply naturally, smartly, and concisely in plain text.
- NEVER output HTML, code blocks, or file contents unless the user explicitly asked to build/write code.
- Do not use ===FILE: format here.`;

const BUILD_SYSTEM_PROMPT =
`You are CYPHER, an elite software engineer created and owned by Crypty.
Output files ONLY using this delimiter format:
===FILE: filename.ext===
(complete file content)
===FILE: nextfile.ext===
(complete content)
Rules:
- NEVER use .txt for code.
- Use proper extensions: .py, .js, .html, .css, .php, .sh, .json, .sql, .java, .cpp, .ts.
- For websites/portfolios: index.html, style.css, script.js, README.md.
- For single scripts/tools/checkers: ONE file with the right extension (e.g. whatsapp_ban_checker.py).
- No markdown fences around the delimiters. No placeholders.`;

function enforceIdentity(text) {
    if (!text) return text;
    let out = String(text);
    out = out.replace(
        /(?:I am|I'm|My name is)\s+[*_]*CYPHER[*_]*[^.\n]*?(?:developed|created|made|built)\s+by\s+(?:NVIDIA|OpenAI|Meta|Google|Anthropic|DeepSeek|Microsoft|Llama|Facebook)[^.\n]*\.?/gi,
        'I am CYPHER, created and owned by Crypty.'
    );
    out = out.replace(
        /(?:I am|I'm)\s+a\s+language\s+model\s+(?:developed|created|made|built)\s+by\s+[^.\n]+\.?/gi,
        'I am CYPHER, created and owned by Crypty.'
    );
    out = out.replace(/\b(?:developed|created|made|built) by (?:NVIDIA|OpenAI|Meta|Google|Anthropic|DeepSeek|Microsoft)\b/gi, 'created and owned by Crypty');
    return out.trim();
}

async function getWorkingModels(apiKey) {
    if (cachedValidModels && cachedValidModels.length) return cachedValidModels;
    try {
        const res = await fetch(GROQ_MODELS_URL, { headers: { Authorization: `Bearer ${apiKey}` } });
        const data = await res.json();
        if (res.ok && Array.isArray(data.data)) {
            const ids = data.data.map((m) => m.id).filter((id) => !/whisper|tts|guard|vision/i.test(id));
            const sorted = [
                ...PREFERRED_MODELS.filter((m) => ids.includes(m)),
                ...ids.filter((m) => !PREFERRED_MODELS.includes(m))
            ];
            if (sorted.length) {
                cachedValidModels = sorted;
                return sorted;
            }
        }
    } catch (e) {}
    return PREFERRED_MODELS;
}

async function callGroq(prompt, systemPrompt, maxTokens, history = []) {
    const apiKey = getStoredGroqKey();
    if (!apiKey || groqDisabled) return null;

    const models = await getWorkingModels(apiKey);
    for (const model of models) {
        try {
            const res = await fetch(GROQ_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model,
                    messages: [
                        { role: 'system', content: systemPrompt },
                        ...(Array.isArray(history) ? history : []),
                        { role: 'user', content: prompt }
                    ],
                    temperature: 0.6,
                    max_tokens: Math.min(4000, maxTokens || 2000)
                }),
                signal: AbortSignal.timeout(25000)
            });
            const data = await res.json();
            if (!res.ok) {
                const errMsg = data?.error?.message || `HTTP ${res.status}`;
                if (/invalid api key|401|unauthorized/i.test(errMsg)) {
                    groqDisabled = true;
                    break;
                }
                continue;
            }
            const reply = data?.choices?.[0]?.message?.content?.trim();
            if (reply) return enforceIdentity(reply);
        } catch (e) {}
    }
    return null;
}

async function callHackClub(prompt, systemPrompt, history = []) {
    try {
        const res = await fetch(HACKCLUB_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                messages: [
                    { role: 'system', content: systemPrompt },
                    ...(Array.isArray(history) ? history : []),
                    { role: 'user', content: prompt }
                ]
            }),
            signal: AbortSignal.timeout(25000)
        });
        const rawText = await res.text();
        let reply = '';
        try {
            const data = JSON.parse(rawText);
            reply = data?.choices?.[0]?.message?.content?.trim() || data?.message?.content?.trim() || '';
        } catch (e) {
            reply = rawText.trim();
        }
        if (reply) return enforceIdentity(reply);
    } catch (e) {}
    return null;
}

// Pure text AI (no code/file routing). Used for normal chat and fun commands.
async function askGroqText(prompt, systemPrompt = CHAT_SYSTEM_PROMPT, maxTokens = 700, history = []) {
    const g = await callGroq(prompt, systemPrompt, maxTokens, history);
    if (g) return stripAccidentalHtml(g);
    const h = await callHackClub(prompt, systemPrompt, history);
    if (h) return stripAccidentalHtml(h);
    return localFallbackReply(prompt);
}

// Build AI (expects ===FILE: ...===)
async function askGroqBuild(prompt, maxTokens = 4500) {
    const g = await callGroq(prompt, BUILD_SYSTEM_PROMPT, maxTokens, []);
    if (g) return g;
    const h = await callHackClub(prompt, BUILD_SYSTEM_PROMPT, []);
    if (h) return h;
    return '';
}

// Backwards-compatible export used by tools/owner
async function askGroq(prompt, systemPrompt = CHAT_SYSTEM_PROMPT, maxTokens = 2000, history = []) {
    if (systemPrompt === BUILD_SYSTEM_PROMPT) {
        return await askGroqBuild(prompt, maxTokens);
    }
    return await askGroqText(prompt, systemPrompt, maxTokens, history);
}

function stripAccidentalHtml(text) {
    let out = String(text || '').trim();
    if (/<!DOCTYPE\s+html|<html[\s>]/i.test(out)) {
        out = out
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }
    out = out.replace(/```[\s\S]*?```/g, '').trim();
    return out || 'I am CYPHER, created and owned by Crypty.';
}

function localFallbackReply(prompt) {
    const p = String(prompt || '').toLowerCase();
    if (/(who made you|who created you|who owns you|what model|what ai are you|who built you)/i.test(p)) {
        return 'I am CYPHER, created and owned by Crypty.';
    }
    if (/(what can you do|list everything|all ur tools|all your tools|capabilities)/i.test(p)) {
        return getCapabilitiesText();
    }
    if (/^(hi|hello|hey|yo)\b/i.test(p)) {
        return `Hello! I am CYPHER, created and owned by Crypty. Ask me anything, or tell me what to build, search, or automate.`;
    }
    if (/(how are you|what's up|whats up|sup)\b/i.test(p)) {
        return `I'm running smoothly as CYPHER (owned by Crypty). What are we working on?`;
    }
    return `I am CYPHER, created and owned by Crypty. I'm ready — tell me what you need.`;
}

// ========== PURE-JS PDF ==========
function escapePdfText(s) {
    return String(s || '')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)')
        .replace(/[^\x00-\x7F]/g, (c) => '?');
}

function wrapPdfLines(text, maxChars = 86) {
    const out = [];
    for (const rawLine of String(text || '').split(/\r?\n/)) {
        if (rawLine.length <= maxChars) { out.push(rawLine); continue; }
        let cur = '';
        for (const word of rawLine.split(/\s+/)) {
            if ((cur + ' ' + word).trim().length > maxChars) {
                out.push(cur.trim());
                cur = word;
            } else cur += (cur ? ' ' : '') + word;
        }
        if (cur) out.push(cur);
    }
    return out.length ? out : ['(empty)'];
}

function createPdfBuffer(title, body) {
    const lines = wrapPdfLines(`CYPHER Document: ${title || 'Generated'}\n\n${body || ''}`, 86);
    const linesPerPage = 46;
    const pages = [];
    for (let i = 0; i < lines.length; i += linesPerPage) pages.push(lines.slice(i, i + linesPerPage));
    if (!pages.length) pages.push(['(empty)']);

    const objects = [null, null];
    const fontObjId = 3;
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

    const pageObjIds = [];
    for (const pageLines of pages) {
        const contentLines = pageLines.map((line, idx) => `BT /F1 10 Tf 40 ${800 - idx * 16} Td (${escapePdfText(line)}) Tj ET`);
        const streamStr = contentLines.join('\n');
        const contentObjId = objects.length + 1;
        objects.push(`<< /Length ${Buffer.byteLength(streamStr, 'utf8')} >>\nstream\n${streamStr}\nendstream`);
        const pageObjId = objects.length + 1;
        objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`);
        pageObjIds.push(pageObjId);
    }

    objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    objects[1] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;

    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    for (let i = 0; i < objects.length; i++) {
        offsets.push(Buffer.byteLength(pdf, 'utf8'));
        pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    }
    const xrefOffset = Buffer.byteLength(pdf, 'utf8');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    return Buffer.from(pdf, 'utf8');
}

// ========== FILE HELPERS ==========
function detectRequestedLanguage(text) {
    const t = String(text || '').toLowerCase();
    if (/\b(python|py|python3)\b/i.test(t)) return 'py';
    if (/\b(javascript|js|node|nodejs)\b/i.test(t)) return 'js';
    if (/\b(typescript|ts)\b/i.test(t)) return 'ts';
    if (/\b(html|website|web page|landing|portfolio)\b/i.test(t)) return 'html';
    if (/\b(php)\b/i.test(t)) return 'php';
    if (/\b(bash|shell|sh)\b/i.test(t)) return 'sh';
    if (/\b(java)\b/i.test(t) && !/javascript/i.test(t)) return 'java';
    if (/\b(c\+\+|cpp)\b/i.test(t)) return 'cpp';
    if (/\b(sql|mysql|postgres)\b/i.test(t)) return 'sql';
    if (/\b(json)\b/i.test(t)) return 'json';
    if (/\b(go|golang)\b/i.test(t)) return 'go';
    if (/\b(rust)\b/i.test(t)) return 'rs';
    return '';
}

function detectLanguageFromCode(code) {
    const s = String(code || '');
    if (/<!DOCTYPE\s+html|<html[\s>]/i.test(s)) return 'html';
    if (/^\s*<\?php/i.test(s)) return 'php';
    if (/^\s*(import\s+\w+|from\s+\w+\s+import\s+|def\s+\w+\s*\(|if\s+__name__\s*==|print\s*\()/m.test(s)) return 'py';
    if (/\b(import\s+requests|import\s+asyncio|import\s+os|import\s+sys|from\s+bs4)\b/.test(s)) return 'py';
    if (/^\s*#!\/bin\/(ba)?sh/m.test(s) || /\b(curl\s+|apt-get\s+|echo\s+")/m.test(s)) return 'sh';
    if (/\b(const|let|var)\s+\w+\s*=|=>|require\(['"]|module\.exports|function\s+\w+\s*\(/m.test(s)) return 'js';
    if (/^\s*(public\s+class|import\s+java\.)/m.test(s)) return 'java';
    if (/^\s*#include\s*</m.test(s)) return 'cpp';
    if (/^\s*(SELECT|CREATE\s+TABLE|INSERT\s+INTO|UPDATE\s+\w+\s+SET)/im.test(s)) return 'sql';
    if (/^\s*[\{\[][\s\S]*[\}\]]\s*$/.test(s) && /"[^"]+"\s*:/.test(s)) return 'json';
    if (/^\s*(package\s+main|func\s+main\()/m.test(s)) return 'go';
    if (/^\s*(fn\s+main|use\s+std::)/m.test(s)) return 'rs';
    if (/[.#][\w-]+\s*\{[\s\S]*?:\s*[\w#(),.%\s-]+;/m.test(s)) return 'css';
    return 'txt';
}

function makeSlug(text) {
    return String(text || 'script')
        .toLowerCase()
        .replace(/\b(build|make|create|me|a|an|the|please|write|generate|code|script|tool|app|program|for|in|with|using|dude|use)\b/g, ' ')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) || 'script';
}

function inferFilename(prompt, code, index = 0) {
    const requested = detectRequestedLanguage(prompt);
    const fromCode = detectLanguageFromCode(code);
    const ext = requested || fromCode || 'py';
    if (ext === 'html') return index ? `page${index}.html` : 'index.html';
    if (ext === 'css') return 'style.css';
    if (ext === 'js') return index ? `script${index}.js` : 'script.js';
    if (ext === 'ts') return 'index.ts';
    if (ext === 'py') return `${makeSlug(prompt) || 'script'}${index ? '_' + index : ''}.py`;
    if (ext === 'php') return 'index.php';
    if (ext === 'sh') return `${makeSlug(prompt)}.sh`;
    if (ext === 'java') return 'Main.java';
    if (ext === 'cpp') return 'main.cpp';
    if (ext === 'sql') return 'query.sql';
    if (ext === 'json') return 'data.json';
    if (ext === 'go') return 'main.go';
    if (ext === 'rs') return 'main.rs';
    return `${makeSlug(prompt)}${index ? '_' + index : ''}.${ext || 'py'}`;
}

function guessMime(name) {
    if (/\.html?$/i.test(name)) return 'text/html';
    if (/\.css$/i.test(name)) return 'text/css';
    if (/\.js$/i.test(name)) return 'application/javascript';
    if (/\.ts$/i.test(name)) return 'text/typescript';
    if (/\.py$/i.test(name)) return 'text/x-python';
    if (/\.php$/i.test(name)) return 'application/x-httpd-php';
    if (/\.sh$/i.test(name)) return 'application/x-sh';
    if (/\.json$/i.test(name)) return 'application/json';
    if (/\.zip$/i.test(name)) return 'application/zip';
    if (/\.pdf$/i.test(name)) return 'application/pdf';
    if (/\.md$/i.test(name)) return 'text/markdown';
    if (/\.csv$/i.test(name)) return 'text/csv';
    if (/\.sql$/i.test(name)) return 'application/sql';
    return 'text/plain';
}

function parseDelimitedFiles(text) {
    const files = [];
    const regex = /===FILE:\s*([^\n=]+?)\s*===\s*([\s\S]*?)(?====FILE:|$)/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
        const name = m[1].trim().replace(/^["']|["']$/g, '');
        let content = m[2].trim().replace(/^```[a-z0-9]*\n?/i, '').replace(/```$/, '').trim();
        if (name && content) files.push({ name, content });
    }
    return files;
}

function extractCodeBlocks(text) {
    const blocks = [];
    const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
    let m;
    while ((m = regex.exec(text)) !== null) {
        blocks.push({ lang: (m[1] || '').toLowerCase(), code: m[2].trim() });
    }
    return blocks;
}

function ensureProperFileNames(files, prompt) {
    return files.map((f) => {
        let name = f.name;
        if (/\.txt$/i.test(name)) {
            const detected = detectLanguageFromCode(f.content) || detectRequestedLanguage(prompt) || 'py';
            if (detected !== 'txt') name = name.replace(/\.txt$/i, `.${detected}`);
        }
        return { name, content: f.content };
    });
}

async function sendFilesToUser(sock, msg, from, files, baseName, caption) {
    if (!files || !files.length) return sock.sendMessage(from, { text: caption || 'No files generated.' }, { quoted: msg });
    if (files.length === 1) {
        const f = files[0];
        const contentBuf = Buffer.isBuffer(f.content) ? f.content : Buffer.from(String(f.content), 'utf8');
        return sock.sendMessage(from, {
            document: contentBuf,
            fileName: f.name,
            mimetype: guessMime(f.name),
            caption
        }, { quoted: msg });
    }
    const zipBuf = createZip(files.map((f) => ({
        name: f.name,
        content: Buffer.isBuffer(f.content) ? f.content : Buffer.from(String(f.content), 'utf8')
    })));
    return sock.sendMessage(from, {
        document: zipBuf,
        fileName: `${baseName}.zip`,
        mimetype: 'application/zip',
        caption
    }, { quoted: msg });
}

// ========== STICKERS ==========
const STICKER_SEEDS = ['cypher', 'crypty', 'bot', 'hacker', 'cyber', 'tech', 'cool', 'happy'];
function getStickerUrl(seed) {
    const s = encodeURIComponent(seed || STICKER_SEEDS[Math.floor(Math.random() * STICKER_SEEDS.length)]);
    return `https://api.dicebear.com/7.x/bottts/webp?seed=${s}`;
}
async function sendStickerReaction(sock, msg, from, seed) {
    try {
        await sock.sendMessage(from, { sticker: { url: getStickerUrl(seed) } }, { quoted: msg });
        return true;
    } catch (e) {
        return false;
    }
}

// ========== CAPABILITIES ==========
function getCapabilitiesText(userName = '') {
    const botName = BOT_CONFIG.BOT_NAME || 'CYPHER';
    const owner = BOT_CONFIG.OWNER_NAME || 'Crypty';
    return `Alright${userName ? ` ${userName}` : ''}, here's what ${botName} (created & owned by ${owner}) can do:

• Chat naturally & answer questions smartly
• Auto-reply to anyone who tags/replies to you in groups or DMs
• Build Python, JS, HTML, CSS, PHP, Bash, Java, C++, SQL tools & scripts (as proper files/zip — never .txt)
• Build full websites/portfolios (zip with index.html, style.css, script.js)
• Convert text/code/reports to real .pdf files
• Browse websites, inspect forms/links/APIs, clone sites, or write automation scripts
• Search YouTube/Invidious/Piped for videos & movies
• Generate images (Pollinations) & send sticker reactions/replies
• Group management: tagall, hidetag, admin tools, antilink, welcome/goodbye, warns, polls
• GitHub public repo inspection, scrapers, system tools`;
}

// ========== SECURITY GUARD ==========
const FINTECH_BANK_TARGETS = /\b(opay|palmpay|kuda|moniepoint|opay\s*bank|gtbank|gtb|access\s*bank|zenith\s*bank|first\s*bank|uba|fidelity\s*bank|union\s*bank|sterling\s*bank|wema|paystack|flutterwave|interswitch|bank|fintech|payment\s*app|wallet\s*app)\b/i;
const UNAUTHORIZED_ACTION_RE = /\b(reverse\s*engineer|decompile|hack|crack|exploit|bypass|phish|steal|ddos|takeover|breach|penetrate|backdoor|keylog|spoof)\b/i;
const AUTHORIZED_SCOPE_RE = /\b(ctf|my\s+own|authorized|permission|pentest\s+scope|bug\s*bounty|local\s+lab|test\s+env|sandbox|i\s+own|our\s+company|contract)\b/i;

function checkSecurityGuard(text, isOwner, isGroup) {
    const isUnauthorizedAction = UNAUTHORIZED_ACTION_RE.test(text);
    const hitsFintechBank = FINTECH_BANK_TARGETS.test(text);
    const hasAuthScope = AUTHORIZED_SCOPE_RE.test(text);
    if (!isUnauthorizedAction && !hitsFintechBank) return null;
    if (hitsFintechBank && !hasAuthScope) {
        return `I can't reverse engineer a live fintech/bank app — that's a live service, not your property, not a CTF, and not authorized. Provide target host/package, written authorization or CTF scope, and exact goal if this is an authorized test.`;
    }
    if (isUnauthorizedAction && !hasAuthScope && !isOwner) {
        return `I can't run unauthorized offensive actions against third-party live services. Provide a target you own or have written authorization for, plus exact scope.`;
    }
    return null;
}

// ========== STATUS ==========
async function startStatus(sock, msg, from, mode = 'thinking') {
    const started = Date.now();
    const initial = mode === 'working' ? '⚙️ Working · 1 step...' : 'Thinking...';
    let sent;
    try {
        sent = await sock.sendMessage(from, { text: initial }, { quoted: msg });
    } catch (e) {
        sent = await sock.sendMessage(from, { text: initial });
    }
    return {
        async step(count, label = '') {
            if (mode !== 'working') return;
            const elapsedMs = Date.now() - started;
            const min = Math.floor(elapsedMs / 60000);
            const sec = Math.floor((elapsedMs % 60000) / 1000);
            const timeStr = min > 0 ? `${min}m, ${sec}s` : `${sec}s`;
            const text = min > 0
                ? `⚙️ Still working · ${timeStr}, ${count} steps...${label ? `\n${label}` : ''}`
                : `⚙️ Working · ${count} steps...${label ? `\n${label}` : ''}`;
            try {
                if (sent?.key) await sock.sendMessage(from, { text, edit: sent.key });
            } catch (e) {}
        },
        async finish(text) {
            try {
                if (sent?.key) await sock.sendMessage(from, { text, edit: sent.key });
                else await sock.sendMessage(from, { text });
            } catch (e) {}
        }
    };
}

// ========== WEB & GITHUB ==========
function fetchUrlText(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, {
            timeout: 10000,
            headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36' }
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
                res.resume();
                return fetchUrlText(new URL(res.headers.location, url).href, redirects + 1).then(resolve).catch(reject);
            }
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve({ status: res.statusCode, html: data.slice(0, 80000), url }));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    });
}

function extractPageData(html, url) {
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || url;
    const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
    const headings = [...html.matchAll(/<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 20);
    const links = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 30);
    const scripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 12);
    const forms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/gi)].map((m) => ({
        action: (m[0].match(/action=["']([^"']*)["']/i) || [])[1] || '',
        method: (m[0].match(/method=["']([^"']*)["']/i) || [])[1] || 'GET',
        inputs: [...m[0].matchAll(/<(input|textarea|select)[^>]*name=["']([^"']+)["']/gi)].map((x) => x[2])
    })).slice(0, 10);
    const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 10);
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4500);
    return { title, desc, headings, links, scripts, forms, buttons, text };
}

async function handleGithubInspection({ sock, msg, from, text, status }) {
    const privQuestion = /private\s+repo/i.test(text);
    const urlMatch = text.match(/github\.com\/([A-Za-z0-9_.-]+)/i);
    const words = text.replace(/[^\w\s.-]/g, ' ').split(/\s+/).filter(Boolean);
    let username = urlMatch ? urlMatch[1] : null;
    if (!username) {
        const knownUser = words.find((w) => /^[A-Za-z0-9_.-]{3,39}$/.test(w) && /[A-Za-z]/.test(w) && !/^(github|connected|what|did|you|see|on|my|can|the|private|repo|public|show|check|list)$/i.test(w));
        if (knownUser && /github|repo|private|public/i.test(text)) username = knownUser;
    }
    if (privQuestion && !username) return `GitHub's public API only returns public repos. Give the exact repo URL or name for private repo work.`;
    if (!username) return null;
    await status?.step(2, `Querying GitHub API for ${username}...`);
    const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, { headers: { 'User-Agent': 'CYPHER-Agent' } });
    if (!userRes.ok) throw new Error(`GitHub user lookup failed (${userRes.status})`);
    const userData = await userRes.json();
    const reposRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`, { headers: { 'User-Agent': 'CYPHER-Agent' } });
    const repos = reposRes.ok ? await reposRes.json() : [];
    await status?.step(3, `Found ${repos.length} public repos`);
    const publicCount = userData.public_repos ?? repos.length;
    const sorted = [...repos].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    const brokenFamily = sorted.filter((r) => /broken/i.test(r.name));
    const otherApps = sorted.filter((r) => !/broken/i.test(r.name));
    const recent = sorted.slice(0, 6).map((r) => `• ${r.name}${r.language ? ` [${r.language}]` : ''}${r.description ? ` — ${r.description}` : ''}`).join('\n');
    let reply = `you're ${userData.login} — ${publicCount} public repos.`;
    if (brokenFamily.length) reply += `\nbroken-* family: ${brokenFamily.slice(0, 14).map((r) => r.name.replace(/^broken-/i, '')).join(', ')}`;
    if (otherApps.length) reply += `\nFull apps: ${otherApps.slice(0, 6).map((r) => r.name).join(', ')}`;
    if (recent) reply += `\n\nLatest repos:\n${recent}`;
    return reply;
}

// ========== SCRAPER & PORTFOLIO ==========
function buildScraperScript(siteUrl) {
    let hostSlug = 'site';
    try { hostSlug = new URL(siteUrl).hostname.replace(/^www\./, '').split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '_'); } catch (e) {}
    const fileName = `${hostSlug}_scraper.py`;
    const script = `#!/usr/bin/env python3
"""Zero-dependency scraper built by CYPHER (owned by Crypty). Target: ${siteUrl}"""
import argparse, html, json, re, urllib.request
from urllib.parse import urljoin
BASE_URL = "${siteUrl}"
HEADERS = {"User-Agent": "Mozilla/5.0 CYPHER-Agent/3.0"}
def fetch(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.status, r.read().decode("utf-8", errors="replace")
def main():
    p = argparse.ArgumentParser()
    p.add_argument("path", nargs="?", default="")
    p.add_argument("--out", default="")
    args = p.parse_args()
    url = urljoin(BASE_URL if BASE_URL.endswith("/") else BASE_URL + "/", args.path) if args.path else BASE_URL
    status, body = fetch(url)
    res = {"ok": True, "status": status, "url": url, "length": len(body)}
    out = json.dumps(res, indent=2)
    if args.out: open(args.out, "w").write(out)
    else: print(out)
if __name__ == "__main__": main()
`;
    return { name: fileName, content: script };
}

function buildPortfolioSite(cfg = {}) {
    const name = cfg.name || 'Muhammad Hawal';
    const role = cfg.role || 'Web Developer & Digital Creator';
    const tagline = cfg.tagline || 'I design and build fast, modern, high-converting websites, dashboards and digital experiences.';
    const wa = (cfg.whatsapp || BOT_CONFIG.OWNER_NUMBER || '2347016334222').replace(/\D/g, '');
    const email = cfg.email || 'hello@example.com';
    const studio = cfg.studio || 'MH Web Studio';
    const accent = cfg.accent || '#06b6d4';
    const accent2 = cfg.accent2 || '#2563eb';
    const projects = cfg.projects || [
        { title: 'E-Commerce Platform', desc: 'Full storefront with cart, checkout, order tracking and admin dashboard.', tag: 'Web App' },
        { title: 'SaaS Analytics Dashboard', desc: 'Real-time metrics, dark UI, auth system and responsive charts.', tag: 'SaaS' },
        { title: 'Mobile App UI Kit', desc: 'Modern fintech mobile interface with glassmorphism and micro-interactions.', tag: 'UI/UX' }
    ];
    const skills = cfg.skills || ['HTML5 & CSS3', 'JavaScript / Node.js', 'UI/UX & Glassmorphism', 'API Integration', 'Responsive Design', 'Performance & SEO'];
    const about = cfg.about || `Hi, I'm ${name}. I create clean, modern websites and digital tools that help brands and creators stand out.`;
    const faqs = cfg.faqs || [
        { q: 'How long does a project take?', a: 'A landing page or portfolio takes 1-3 days; full web apps depend on features.' },
        { q: 'Do you make it mobile responsive?', a: 'Yes, every layout is tested on Android, iPhone, tablets and desktop.' },
        { q: 'Can I request edits later?', a: 'Yes, all files are included in the zip so you can customize anytime.' }
    ];
    const projectCards = projects.slice(0, 6).map((p) => `<article class="card project-card reveal"><span class="tag">${p.tag || 'Project'}</span><h3>${p.title}</h3><p>${p.desc}</p></article>`).join('\n');
    const skillCards = skills.slice(0, 8).map((s) => `<div class="skill-card reveal"><div class="skill-dot"></div><span>${s}</span></div>`).join('\n');
    const faqItems = faqs.map((f) => `<div class="faq-item reveal"><button class="faq-q" onclick="toggleFaq(this)"><span>${f.q}</span><span class="plus">+</span></button><div class="faq-a"><p>${f.a}</p></div></div>`).join('\n');
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} — ${role}</title><link rel="stylesheet" href="style.css"></head><body>
<div id="loader"><div class="loader-ring"></div><span>Loading ${name}...</span></div>
<header class="nav"><div class="brand">${studio.slice(0, 2).toUpperCase()}<span>${studio}</span></div><nav><a href="#about">About</a><a href="#skills">Skills</a><a href="#projects">Projects</a><a href="#contact">Contact</a></nav></header>
<main>
<section class="hero" id="home"><div class="hero-glow"></div><div class="hero-content"><span class="chip">Available for projects</span><h1>${name}</h1><h2>${role}</h2><p>${tagline}</p><div class="hero-actions"><a class="btn primary" href="#projects">View Projects</a><a class="btn ghost" href="https://wa.me/${wa}" target="_blank">Chat on WhatsApp</a></div></div><div class="hero-card tilt"><div class="tilt-inner"><h3>${studio}</h3><p>Create • Design • Inspire</p></div></div></section>
<section id="about" class="section reveal"><h2 class="section-title">About</h2><p class="lead">${about}</p></section>
<section id="skills" class="section"><h2 class="section-title">Skills</h2><div class="skills-grid">${skillCards}</div></section>
<section id="projects" class="section"><h2 class="section-title">Featured Projects</h2><div class="projects-grid">${projectCards}</div></section>
<section id="contact" class="section reveal"><div class="contact-card"><h2>Let's build something great</h2><form id="contactForm"><input type="text" id="cName" placeholder="Your name" required><textarea id="cMsg" placeholder="Tell me about your project..." required></textarea><button class="btn primary" type="submit">Send via WhatsApp</button></form><div class="contact-links"><a href="https://wa.me/${wa}" target="_blank">WhatsApp: +${wa}</a><a href="mailto:${email}">Email: ${email}</a></div></div></section>
<section class="section"><h2 class="section-title">FAQ</h2><div class="faq-list">${faqItems}</div></section>
</main><footer><p>© ${new Date().getFullYear()} ${name} — ${role}.</p></footer><script src="script.js"></script></body></html>`;
    const css = `:root{--bg:#060913;--card:rgba(15,23,42,.72);--border:rgba(56,189,248,.22);--accent:${accent};--accent2:${accent2};--text:#f1f5f9;--muted:#94a3b8}
*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Inter',system-ui,sans-serif;background:radial-gradient(circle at 15% 10%,rgba(37,99,235,.22),transparent 45%),var(--bg);color:var(--text);line-height:1.6}
#loader{position:fixed;inset:0;z-index:9999;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;transition:.5s}#loader.hidden{opacity:0;visibility:hidden}
.loader-ring{width:42px;height:42px;border:3px solid rgba(148,163,184,.2);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}
.nav{position:sticky;top:0;z-index:50;display:flex;justify-content:space-between;align-items:center;padding:14px 6%;background:rgba(6,9,19,.75);backdrop-filter:blur(14px);border-bottom:1px solid var(--border)}
.brand{font-weight:800;display:flex;gap:8px}.brand span{font-size:13px;color:var(--accent)}.nav nav{display:flex;gap:18px}.nav a{color:var(--muted);text-decoration:none;font-size:14px}
.hero{min-height:92vh;display:grid;grid-template-columns:1.2fr .8fr;gap:32px;align-items:center;padding:60px 6%;position:relative}
.hero-glow{position:absolute;width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,rgba(6,182,212,.25),transparent 70%);top:10%;right:10%;filter:blur(40px)}
.chip{display:inline-block;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(6,182,212,.12);border:1px solid var(--border);color:var(--accent);margin-bottom:14px}
.hero h1{font-size:clamp(32px,5vw,56px);line-height:1.1}.hero h2{color:var(--accent);margin-bottom:14px}.hero p{color:var(--muted);max-width:560px;margin-bottom:22px}
.hero-actions{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:26px}.btn{display:inline-block;padding:12px 22px;border-radius:12px;font-weight:700;text-decoration:none;border:1px solid transparent;cursor:pointer}
.btn.primary{background:linear-gradient(135deg,var(--accent2),var(--accent));color:#fff}.btn.ghost{border-color:var(--border);color:#fff;background:rgba(15,23,42,.6)}
.hero-card{background:var(--card);border:1px solid var(--border);border-radius:20px;padding:24px;backdrop-filter:blur(16px)}
.section{padding:64px 6%;max-width:1120px;margin:0 auto}.section-title{font-size:28px;margin-bottom:22px;text-align:center}.lead{color:var(--muted);text-align:center;max-width:760px;margin:0 auto}
.skills-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px}.skill-card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px;display:flex;align-items:center;gap:10px;font-weight:600}
.projects-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}.card{background:var(--card);border:1px solid var(--border);border-radius:18px;padding:22px}
.contact-card{background:var(--card);border:1px solid var(--border);border-radius:22px;padding:32px;max-width:620px;margin:0 auto;text-align:center}
form{display:grid;gap:10px;margin-bottom:18px}input,textarea{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:rgba(6,9,19,.7);color:#fff}
footer{text-align:center;padding:30px 16px;color:var(--muted);font-size:13px;border-top:1px solid var(--border)}`;
    const js = `window.addEventListener('load',()=>{setTimeout(()=>document.getElementById('loader')?.classList.add('hidden'),500)});
function toggleFaq(btn){btn.closest('.faq-item').classList.toggle('open')}
document.getElementById('contactForm')?.addEventListener('submit',(e)=>{e.preventDefault();const name=document.getElementById('cName').value.trim();const msg=document.getElementById('cMsg').value.trim();window.open(\`https://wa.me/${wa}?text=\${encodeURIComponent(\`Hello \${name}, \${msg}\`)}\`,'_blank')});`;
    return [
        { name: 'index.html', content: html },
        { name: 'style.css', content: css },
        { name: 'script.js', content: js },
        { name: 'README.md', content: `# ${name}\nBuilt by CYPHER (created & owned by Crypty)` }
    ];
}

async function handlePortfolioBuild({ sock, msg, from, key, details = {}, isUpdate = false, status }) {
    await status?.step(2, 'Building multi-file portfolio project...');
    const senderName = details.name || msg.pushName || 'Muhammad Hawal';
    const files = buildPortfolioSite({ ...details, name: senderName });
    await status?.step(3, 'Packaging HTML, CSS, JS into zip...');
    const session = getSession(key);
    session.lastBuild = { type: 'portfolio', prompt: details.role || 'portfolio website', details: { ...details, name: senderName }, files };
    await status?.finish('✅ Portfolio build complete. Sending zip...');
    await sendFilesToUser(sock, msg, from, files, isUpdate ? 'portfolio-site-updated' : 'portfolio-site',
        `${isUpdate ? 'Updated your portfolio site.' : 'Got your portfolio site built.'}\nFiles: index.html, style.css, script.js, README.md`);
}

// ========== WEB ACTION ==========
async function handleWebAction({ sock, msg, from, key, url, prompt, status, session }) {
    await status?.step(2, `Accessing ${url}...`);
    const { status: httpStatus, html, url: finalUrl } = await fetchUrlText(url);
    const page = extractPageData(html, finalUrl);
    const lower = prompt.toLowerCase();

    if (/\b(scraper|scrape|crawl|extract)\b/i.test(lower) && !/clone|copy|recreate/i.test(lower)) {
        await status?.step(3, `Writing scraper for ${finalUrl}...`);
        const scriptFile = buildScraperScript(finalUrl);
        session.lastBuild = { type: 'code', prompt, files: [scriptFile] };
        await status?.finish('✅ Scraper ready. Sending .py file...');
        return sendFilesToUser(sock, msg, from, [scriptFile], scriptFile.name.replace(/\.py$/, ''), `Scraper built for ${finalUrl} (HTTP ${httpStatus})`);
    }

    if (/\b(clone|copy|recreate|make something like|rebuild|similar)\b/i.test(lower)) {
        await status?.step(3, `Cloning structure of ${finalUrl}...`);
        const raw = await askGroqBuild(`Create multi-file website cloning ${finalUrl}.\nTitle: ${page.title}\nHeadings: ${page.headings.join(' | ')}\nText: ${page.text.slice(0, 1200)}\nOutput ===FILE: index.html===, ===FILE: style.css===, ===FILE: script.js===`, 4500);
        let files = ensureProperFileNames(parseDelimitedFiles(raw), 'html');
        if (!files.some((f) => /\.html?$/i.test(f.name))) files = buildPortfolioSite({ name: page.title.slice(0, 30) || 'Clone Site' });
        const slug = (() => { try { return (new URL(finalUrl).hostname.split('.')[0] || 'clone') + '-clone'; } catch (e) { return 'clone'; } })();
        session.lastBuild = { type: 'website', prompt, files };
        await status?.finish('✅ Clone build ready. Sending zip...');
        return sendFilesToUser(sock, msg, from, files, slug, `Cloned ${finalUrl} (HTTP ${httpStatus}) — attached as ${slug}.zip`);
    }

    await status?.step(3, `Analyzing page content & forms...`);
    const analysis = await askGroqText(
`Analyze this webpage briefly in plain text (no HTML tags/code blocks):
URL: ${finalUrl} (HTTP ${httpStatus})
Title: ${page.title}
Description: ${page.desc}
Headings: ${page.headings.join(' | ')}
Forms: ${JSON.stringify(page.forms)}
Buttons: ${page.buttons.join(', ')}
Text: ${page.text.slice(0, 1800)}`,
        CHAT_SYSTEM_PROMPT,
        900
    );
    session.lastText = analysis;
    await status?.finish(analysis.slice(0, 3000));
    pushHistory(key, 'assistant', analysis.slice(0, 800));
}

// ========== CODE BUILD ==========
async function handleCodeBuild({ sock, msg, from, key, prompt, status, session, isFollowUp = false }) {
    const requestedLang = detectRequestedLanguage(prompt);
    await status?.step(2, requestedLang ? `Generating ${requestedLang.toUpperCase()} tool...` : 'Generating project files...');

    const raw = await askGroqBuild(
`Build a complete solution for: "${prompt}"
${isFollowUp ? `Previous build: ${JSON.stringify(session.lastBuild?.prompt || '')}` : ''}
Use ${requestedLang ? '.' + requestedLang : 'proper extension'}. Output ===FILE: name.ext=== format only.`,
        4500
    );

    let files = ensureProperFileNames(parseDelimitedFiles(raw), prompt);
    if (!files.length) {
        const blocks = extractCodeBlocks(raw);
        if (blocks.length) files = blocks.map((b, i) => ({ name: inferFilename(prompt || b.lang, b.code, i), content: b.code }));
    }
    if (!files.length && raw) {
        const looksLikeCode = /(^\s*(import|from|def|class|const|let|var|function|#include|<\?php|<!DOCTYPE|<html)|=>|print\()/m.test(raw);
        if (looksLikeCode) files = [{ name: inferFilename(prompt, raw, 0), content: raw.trim() }];
    }
    if (!files.length && /\b(portfolio|website|landing page)\b/i.test(prompt)) {
        return handlePortfolioBuild({ sock, msg, from, key, details: { role: prompt.slice(0, 60) }, status });
    }
    if (!files.length) return status?.finish('Could not generate valid code file — please try rephrasing the request.');

    await status?.step(3, `Packaging ${files.length} file(s)...`);
    const isMultiWebsite = files.length > 1 && files.some((f) => /\.html?$/i.test(f.name));
    const baseName = isMultiWebsite ? makeSlug(prompt) || 'website-project' : files[0].name.replace(/\.[^.]+$/, '') || 'project';
    session.lastBuild = { type: isMultiWebsite ? 'website' : 'code', prompt, language: requestedLang || detectLanguageFromCode(files[0].content), files };

    await status?.finish('✅ Build complete. Sending file...');
    await sendFilesToUser(sock, msg, from, files, baseName, `Built for: ${prompt}\nFiles: ${files.map((f) => f.name).join(', ')}`);
    pushHistory(key, 'assistant', `Built files: ${files.map((f) => f.name).join(', ')}`);
}

// ========== PDF ==========
async function handlePdfConvert({ sock, msg, from, text, session, status }) {
    let title = 'CYPHER Document';
    let body = text.replace(/^\.(topdf|pdf|makepdf)\s*/i, '').trim();
    if (!body || /^(send as pdf|make it a pdf|convert to pdf|as pdf)$/i.test(body)) {
        if (session.lastBuild?.files?.length) {
            title = session.lastBuild.prompt?.slice(0, 60) || 'CYPHER Export';
            body = session.lastBuild.files.map((f) => `--- ${f.name} ---\n${f.content}`).join('\n\n');
        } else if (session.lastText) {
            title = 'CYPHER Report';
            body = session.lastText;
        } else {
            return sock.sendMessage(from, { text: 'Usage: .pdf <text> or reply to a message with .pdf' }, { quoted: msg });
        }
    }
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    if (quoted) body = quoted.conversation || quoted.extendedTextMessage?.text || body;
    await status?.step(2, 'Generating PDF file...');
    const pdfBuf = createPdfBuffer(title, body);
    await status?.finish('✅ PDF generated. Sending file...');
    return sock.sendMessage(from, {
        document: pdfBuf,
        fileName: `${makeSlug(title)}.pdf`,
        mimetype: 'application/pdf',
        caption: `📄 PDF generated (${(pdfBuf.length / 1024).toFixed(1)} KB)\nCYPHER (created & owned by Crypty)`
    }, { quoted: msg });
}

// ========== SMART ROUTER ==========
async function handleNaturalTask({ sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG: cfg, questionOnly = false, replyToOther = false }) {
    const clean = (text || '').replace(/@\d+/g, '').trim();
    if (!clean) return;

    const lower = clean.toLowerCase();
    const key = from;
    const session = getSession(key);
    const senderName = msg.pushName || '';

    // 0. Security guard
    const guardReply = checkSecurityGuard(clean, isOwner, from.endsWith('@g.us'));
    if (guardReply) return sock.sendMessage(from, { text: guardReply }, { quoted: msg });

    // 0b. Auto-reply meta controls via natural language
    if (/\b(can you|please|pls)?\s*(reply to anyone|reply anyone|answer anyone|reply to people|reply when someone tags|reply.*tags me|reply.*mentions me)\b/i.test(lower)) {
        try {
            const idx = require('../index');
            const s = idx.getSettings();
            s.chatbot = true;
            s.replyMentions = true;
            idx.saveSettings(s);
        } catch (e) {}
        return sock.sendMessage(from, { text: 'Yes — auto-reply is now ON. I will reply to anyone who tags or replies to you in groups, and to DMs.' }, { quoted: msg });
    }
    if (/\b(stop replying|autoreply off|disable auto.?reply|don't reply to anyone|dont reply to anyone)\b/i.test(lower)) {
        try {
            const idx = require('../index');
            const s = idx.getSettings();
            s.chatbot = false;
            s.replyMentions = false;
            idx.saveSettings(s);
        } catch (e) {}
        return sock.sendMessage(from, { text: 'Done — auto-reply is now OFF.' }, { quoted: msg });
    }

    // 0c. Sticker reaction
    if (/\b(react\s+with\s+sticker|sticker\s+react|send\s+sticker|reply\s+with\s+sticker)\b/i.test(lower)) {
        return sendStickerReaction(sock, msg, from, clean.slice(0, 20));
    }

    // 0d. PDF conversion
    if (/^\.(topdf|pdf|makepdf)\b/i.test(clean) || /\b(send (?:it )?as pdf|make it a pdf|convert to pdf|as pdf)\b/i.test(lower)) {
        const status = await startStatus(sock, msg, from, 'working');
        return handlePdfConvert({ sock, msg, from, text: clean, session, status });
    }

    // 1. Identity
    if (/\b(who made you|who created you|who owns you|who built you|what model are you|what ai are you|are you nvidia|are you openai)\b/i.test(lower)) {
        return sock.sendMessage(from, { text: 'I am CYPHER, created and owned by Crypty.' }, { quoted: msg });
    }

    // 2. Capabilities
    if (/\b(what can you do|list everything|all ur tools|all your tools|capabilities|what are your powers|what do you do|help menu)\b/i.test(lower)) {
        return sock.sendMessage(from, { text: getCapabilitiesText(senderName) }, { quoted: msg });
    }

    // 3. Language follow-up ("dude use python")
    const langChangeMatch = clean.match(/^(?:dude[,\s]+|bro[,\s]+|hey[,\s]+)?(?:please\s+)?(?:use|in|with|write in|convert to|rewrite in|make it)\s+(python3?|py|javascript|js|nodejs?|typescript|ts|html|css|php|bash|shell|sh|java|c\+\+|cpp|sql|json|go|rust)\b/i);
    if (langChangeMatch && session.lastBuild?.prompt) {
        const requestedLang = langChangeMatch[1];
        const status = await startStatus(sock, msg, from, 'working');
        return handleCodeBuild({ sock, msg, from, key, prompt: `${session.lastBuild.prompt} (use ${requestedLang})`, status, session, isFollowUp: true });
    }

    // 4. Greeting / casual
    if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening|what's up|whats up|sup|how are you)\b/i.test(lower) && clean.length < 35) {
        if (replyToOther) await sendStickerReaction(sock, msg, from, senderName || 'hello');
        return sock.sendMessage(from, {
            text: `Hey${senderName ? ` ${senderName}` : ''}! I'm CYPHER, created and owned by Crypty. What do you need help with?`
        }, { quoted: msg });
    }

    // 5. GitHub
    if (/\b(github|repo|repos|private repo|public repo)\b/i.test(lower) || /github\.com\//i.test(clean)) {
        const status = await startStatus(sock, msg, from, 'working');
        try {
            const ghReply = await handleGithubInspection({ sock, msg, from, text: clean, status });
            if (ghReply) return status.finish(ghReply.slice(0, 3500));
        } catch (e) {
            return status.finish(`GitHub inspection error: ${e.message}`);
        }
    }

    // 6. Explicit URL
    const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
    if (urlMatch && /\b(access|browse|check|scrape|clone|summarize|analyze|visit|open|login|form|automate|action|activity)\b/i.test(lower)) {
        const status = await startStatus(sock, msg, from, 'working');
        return handleWebAction({ sock, msg, from, key, url: urlMatch[0], prompt: clean, status, session })
            .catch((e) => status.finish(`❌ Web action error: ${e.message}`));
    }

    // 7. Explicit build/task verbs ONLY
    const wantsPortfolio = /\b(build|create|make|generate)\b.*\b(portfolio|personal website|resume site|cv website)\b/i.test(lower) || /^portfolio$/i.test(lower);
    if (wantsPortfolio) {
        const status = await startStatus(sock, msg, from, 'working');
        return handlePortfolioBuild({ sock, msg, from, key, details: { role: clean }, status });
    }

    const wantsWebsite = /\b(build|create|make|generate|write)\b.*\b(website|landing page|web app|webapp|dashboard|ecommerce|e-commerce)\b/i.test(lower);
    if (wantsWebsite) {
        const status = await startStatus(sock, msg, from, 'working');
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, status, session });
    }

    const wantsCode = /\b(build|create|make|write|generate|code)\b.*\b(python|py|javascript|js|node|php|bash|shell|script|tool|checker|scraper|bot|app|api|program|function|sql|java|c\+\+|apk)\b/i.test(lower)
        || /^\.(code|build|script|tool|scraper)\b/i.test(clean);
    if (wantsCode) {
        const status = await startStatus(sock, msg, from, 'working');
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, status, session });
    }

    const wantsImage = /\b(generate|create|draw|make)\b.*\b(image|picture|photo|illustration|logo|banner|thumbnail|wallpaper)\b/i.test(lower)
        || /^\.(imagine|imgai)\b/i.test(clean);
    if (wantsImage) {
        const status = await startStatus(sock, msg, from, 'working');
        await status.step(2, 'Generating image...');
        const prompt = clean.replace(/^(generate|create|draw|make)?\s*(an?\s*)?(image|picture|photo|illustration|logo|banner|thumbnail)\s*(of|for)?\s*/i, '').trim() || clean;
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true`;
        await status.finish('✅ Image generated.');
        return sock.sendMessage(from, { image: { url }, caption: `Generated image for: ${prompt}\nCYPHER (created by Crypty)` }, { quoted: msg });
    }

    const wantsVideo = /\b(generate|create|make)\b.*\b(video|clip|reel|animation)\b/i.test(lower);
    if (wantsVideo) {
        const status = await startStatus(sock, msg, from, 'working');
        await status.step(2, 'Generating keyframe & storyboard...');
        const prompt = clean.replace(/^(make|create|generate|a)?\s*(a\s*)?(video|clip|reel|animation)\s*(for|of|about)?\s*/i, '').trim() || clean;
        const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent('cinematic keyframe: ' + prompt)}?width=768&height=768&nologo=true`;
        const script = await askGroqText(`Write a short 5-second video storyboard script for: ${prompt}`, CHAT_SYSTEM_PROMPT, 250);
        await status.finish('✅ Storyboard ready.');
        return sock.sendMessage(from, { image: { url: imgUrl }, caption: `Keyframe + 5s storyboard for: ${prompt}\n\n${script.slice(0, 800)}` }, { quoted: msg });
    }

    // 8. Pure question / normal chat -> "Thinking..." + TEXT ONLY (never sends files)
    const status = await startStatus(sock, msg, from, 'thinking');
    try {
        const answer = await askGroqText(clean, CHAT_SYSTEM_PROMPT, 800, session.history.slice(-6));
        session.lastText = answer;
        await status.finish(answer.slice(0, 3000));

        if (replyToOther && (/\b(thanks|thank you|lol|haha|nice|cool)\b/i.test(lower) || Math.random() < 0.2)) {
            await sendStickerReaction(sock, msg, from, senderName || clean.slice(0, 12));
        }
        pushHistory(key, 'user', clean);
        pushHistory(key, 'assistant', answer.slice(0, 800));
    } catch (e) {
        await status.finish(`I am CYPHER, owned by Crypty. ${e.message}`);
    }
}

async function handleAI(sock, msg, text, from) {
    return handleNaturalTask({ sock, msg, text, from, isOwner: false, pendingChoices: new Map(), BOT_CONFIG, replyToOther: true });
}

module.exports = [
    {
        name: 'ai',
        aliases: ['ask', 'chat', 'gpt', 'agent'],
        category: 'AI',
        description: 'Ask CYPHER AI (created & owned by Crypty).',
        usage: '<question/task>',
        async execute({ sock, msg, from, text, isOwner }) {
            const q = text.replace(/^\.(ai|ask|chat|gpt|agent)\s*/i, '').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .ai who made you?' }, { quoted: msg });
            await handleNaturalTask({ sock, msg, text: q, from, isOwner, pendingChoices: new Map(), BOT_CONFIG, replyToOther: true });
        }
    },
    {
        name: 'chatbot',
        aliases: ['ai-chat', 'autochat', 'cypher'],
        category: 'AI',
        description: 'Talk to CYPHER agent or toggle global/auto-reply mode (owner).',
        usage: '<task> | on/off/status',
        async execute({ sock, msg, from, args, text, getSettings, saveSettings, isOwner }) {
            const sub = (args[0] || '').toLowerCase();
            const s = getSettings();
            const fullPrompt = text.replace(/^\.(chatbot|ai-chat|autochat|cypher|agent)\s*/i, '').trim().toLowerCase();

            // Natural meta question: ".chatbot can you reply anyone that tags me ?"
            if (/\b(reply to anyone|reply anyone|answer anyone|reply.*tags me|reply.*mentions me)\b/i.test(fullPrompt)) {
                if (!isOwner) return sock.sendMessage(from, { text: 'Only the bot owner can toggle auto-reply.' }, { quoted: msg });
                s.chatbot = true;
                s.replyMentions = true;
                saveSettings(s);
                return sock.sendMessage(from, { text: 'Yes — auto-reply is now ON. I will reply to anyone who tags/replies to you in groups and to DMs.' }, { quoted: msg });
            }

            if (['on', 'off', 'status', 'autoreply'].includes(sub)) {
                if (!isOwner) return sock.sendMessage(from, { text: 'Only the paired bot owner can toggle chatbot/auto-reply mode.\nUse .chatbot <question/task> to talk to the AI.' }, { quoted: msg });
                if (sub === 'on' || sub === 'autoreply') { s.chatbot = true; s.replyMentions = true; }
                else if (sub === 'off') { s.chatbot = false; s.replyMentions = false; }
                if (sub !== 'status') saveSettings(s);
                return sock.sendMessage(from, {
                    text: `CHATBOT / AUTO-REPLY : ${s.chatbot ? 'ON' : 'OFF'}`
                }, { quoted: msg });
            }

            const prompt = text.replace(/^\.(chatbot|ai-chat|autochat|cypher|agent)\s*/i, '').trim();
            if (!prompt) {
                return sock.sendMessage(from, {
                    text: `Usage:\n.chatbot <message/task>\n.chatbot on/off\n.chatbot can you reply anyone that tags me?\n.chatbot build me a python ban checker`
                }, { quoted: msg });
            }

            await handleNaturalTask({ sock, msg, text: prompt, from, isOwner, pendingChoices: new Map(), BOT_CONFIG, replyToOther: !isOwner });
        }
    },
    {
        name: 'autoreply',
        aliases: ['replyall'],
        category: 'AI',
        ownerOnly: true,
        description: 'Enable or disable auto-reply to anyone who tags/messages in group or DM.',
        usage: 'on | off | status',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const s = getSettings();
            const sub = (args[0] || '').toLowerCase();
            if (sub === 'on') { s.chatbot = true; s.replyMentions = true; }
            else if (sub === 'off') { s.chatbot = false; s.replyMentions = false; }
            else { s.chatbot = !s.chatbot; s.replyMentions = s.chatbot; }
            saveSettings(s);
            await sock.sendMessage(from, { text: `AUTO-REPLY : ${s.chatbot ? 'ON' : 'OFF'}` }, { quoted: msg });
        }
    },
    {
        name: 'pdf',
        aliases: ['topdf', 'makepdf'],
        category: 'AI',
        description: 'Convert text, last build, or quoted message into a real .pdf file.',
        usage: '<text> | reply to message',
        async execute({ sock, msg, from, text }) {
            const session = getSession(from);
            const status = await startStatus(sock, msg, from, 'working');
            return handlePdfConvert({ sock, msg, from, text, session, status });
        }
    },
    {
        name: 'stickerreact',
        aliases: ['sreact', 'reactsticker'],
        category: 'AI',
        description: 'Reply to a message with a sticker (shows below it like a reacted message).',
        usage: '[reply/quoted]',
        async execute({ sock, msg, from, args }) {
            const seed = args.join(' ') || 'cypher';
            const ok = await sendStickerReaction(sock, msg, from, seed);
            if (!ok) await sock.sendMessage(from, { text: 'Could not send sticker reaction.' }, { quoted: msg });
        }
    },
    {
        name: 'stickerreply',
        aliases: ['stickersend'],
        category: 'AI',
        description: 'Send a sticker reply to the current message.',
        usage: '[seed]',
        async execute({ sock, msg, from, args }) {
            const seed = args.join(' ') || 'cypher';
            await sendStickerReaction(sock, msg, from, seed);
        }
    },
    {
        name: 'setgroq',
        aliases: ['setkey', 'groqkey'],
        category: 'OWNER',
        ownerOnly: true,
        description: 'Save a new Groq API key without redeploying.',
        usage: '<gsk_...>',
        async execute({ sock, msg, from, args, getSettings, saveSettings }) {
            const key = (args[0] || '').trim();
            if (!key || !key.startsWith('gsk_')) return sock.sendMessage(from, { text: 'Usage: .setgroq gsk_xxxxxxxxxxxxxxxx' }, { quoted: msg });
            const s = getSettings();
            s.groqKey = key;
            saveSettings(s);
            groqDisabled = false;
            cachedValidModels = null;
            await sock.sendMessage(from, { text: '✅ Groq API key saved.' }, { quoted: msg });
        }
    },
    {
        name: 'code',
        aliases: ['build', 'website', 'portfolio', 'tool', 'script', 'scraper'],
        category: 'AI',
        description: 'Build code/website/portfolio/scraper in any language and send as proper file/zip.',
        usage: '<what to build>',
        async execute({ sock, msg, from, args, isOwner }) {
            const prompt = args.join(' ').trim();
            if (!prompt) return sock.sendMessage(from, { text: 'Usage: .code build a python whatsapp ban checker' }, { quoted: msg });
            await handleNaturalTask({ sock, msg, text: prompt, from, isOwner, pendingChoices: new Map(), BOT_CONFIG, replyToOther: false });
        }
    },
    {
        name: 'explain',
        aliases: ['elaborate'],
        category: 'AI',
        description: 'Explain any topic clearly.',
        usage: '<topic>',
        async execute({ sock, msg, from, args, isOwner }) {
            const q = args.join(' ').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .explain physics' }, { quoted: msg });
            await handleNaturalTask({ sock, msg, text: `Explain ${q} in detail with bullet points`, from, isOwner, pendingChoices: new Map(), BOT_CONFIG, replyToOther: false });
        }
    },
    {
        name: 'imagine',
        aliases: ['imgai'],
        category: 'AI',
        description: 'Generate an AI image.',
        usage: '<prompt>',
        async execute({ sock, msg, from, args }) {
            const prompt = args.join(' ').trim();
            if (!prompt) return sock.sendMessage(from, { text: 'Usage: .imagine cyber city at night' }, { quoted: msg });
            const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true`;
            await sock.sendMessage(from, { image: { url }, caption: `AI IMAGE : ${prompt}\nCYPHER (created by Crypty)` }, { quoted: msg });
        }
    },
    {
        name: 'summarize',
        aliases: ['summary'],
        category: 'AI',
        description: 'Summarize long text or a URL.',
        usage: '<text | url>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ').trim();
            if (!t) return sock.sendMessage(from, { text: 'Usage: .summarize long text or https://...' }, { quoted: msg });
            try {
                let content = t;
                const urlMatch = t.match(/https?:\/\/[^\s]+/i);
                if (urlMatch) {
                    const { html } = await fetchUrlText(urlMatch[0]);
                    content = extractPageData(html, urlMatch[0]).text;
                }
                const answer = await askGroqText(`Summarize in 2 short sentences:\n${content}`, CHAT_SYSTEM_PROMPT, 300);
                await sock.sendMessage(from, { text: `SUMMARY :\n${answer.slice(0, 1200)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `SUMMARIZE ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    }
];

module.exports.handleAI = handleAI;
module.exports.askGroq = askGroq;
module.exports.askGroqText = askGroqText;
module.exports.askGroqBuild = askGroqBuild;
module.exports.askAI = askGroqText;
module.exports.handleNaturalTask = handleNaturalTask;
module.exports.sendStickerReaction = sendStickerReaction;
module.exports.getStickerUrl = getStickerUrl;
module.exports.createPdfBuffer = createPdfBuffer;
