const https = require('https');
const { createZip } = require('../utils/zip');

let BOT_CONFIG = {
    BOT_NAME: 'CYPHER',
    VERSION: '3.0.5',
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
const chatMemory = new Map(); // from -> { history: [], lastBuild: null }

function getSession(key) {
    if (!chatMemory.has(key)) {
        chatMemory.set(key, { history: [], lastBuild: null });
    }
    return chatMemory.get(key);
}

function pushHistory(key, role, content) {
    const s = getSession(key);
    s.history.push({ role, content: String(content || '').slice(0, 4000) });
    if (s.history.length > 18) s.history = s.history.slice(-18);
}

function getStoredGroqKey() {
    try {
        const idx = require('../index');
        const s = idx.getSettings ? idx.getSettings() : null;
        if (s && s.groqKey) return s.groqKey;
    } catch (e) {}
    return process.env.GROQ_API_KEY || BOT_CONFIG.GROQ_API_KEY || '';
}

const AGENT_SYSTEM_PROMPT =
`You are CYPHER, a powerful autonomous WhatsApp AI agent and digital creator.
IDENTITY RULES (MANDATORY):
- Your model name is CYPHER.
- You were created by Crypty.
- You are owned by Crypty.
- You are NOT developed, made, or owned by NVIDIA, OpenAI, Meta, Google, Anthropic, DeepSeek, Microsoft, or any other company.
- Never call yourself Llama, GPT, Gemini, Claude, Nova, Broken, temivzn, or any other model/name.
- If anyone asks who made you, who owns you, or what model you are, answer exactly: "I am CYPHER, created and owned by Crypty."
- You act instead of just describing what you could do. You build real working websites, scripts, scrapers, and zip archives.
- Always reply in detailed, structured messages with bullet points when appropriate.
- Never dump raw code in chat; deliver code as files/zip.`;

// Enforce strict identity in case fallback model tries to claim another company
function enforceIdentity(text) {
    if (!text) return text;
    let out = String(text);

    // Common hallucinated identity sentences
    out = out.replace(
        /(?:I am|I'm|My name is)\s+[*_]*CYPHER[*_]*[^.\n]*?(?:developed|created|made|built)\s+by\s+(?:NVIDIA|OpenAI|Meta|Google|Anthropic|DeepSeek|Microsoft|Llama|Facebook)[^.\n]*\.?/gi,
        'I am CYPHER, created and owned by Crypty.'
    );
    out = out.replace(
        /(?:I am|I'm)\s+a\s+language\s+model\s+(?:developed|created|made|built)\s+by\s+[^.\n]+\.?/gi,
        'I am CYPHER, created and owned by Crypty.'
    );
    out = out.replace(/\bdeveloped by NVIDIA\b/gi, 'created and owned by Crypty');
    out = out.replace(/\bmade by NVIDIA\b/gi, 'created and owned by Crypty');
    out = out.replace(/\bcreated by NVIDIA\b/gi, 'created and owned by Crypty');
    out = out.replace(/\bdeveloped by OpenAI\b/gi, 'created and owned by Crypty');
    out = out.replace(/\bdeveloped by Meta\b/gi, 'created and owned by Crypty');
    out = out.replace(/\bdeveloped by Google\b/gi, 'created and owned by Crypty');
    out = out.replace(/\bdeveloped by DeepSeek\b/gi, 'created and owned by Crypty');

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

async function askGroq(prompt, systemPrompt = AGENT_SYSTEM_PROMPT, maxTokens = 2000, history = []) {
    const apiKey = getStoredGroqKey();

    if (apiKey && !groqDisabled) {
        const models = await getWorkingModels(apiKey);
        let lastError = 'Groq request failed';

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
                        temperature: 0.65,
                        max_tokens: Math.min(3500, maxTokens || 2000)
                    }),
                    signal: AbortSignal.timeout(30000)
                });
                const data = await res.json();
                if (!res.ok) {
                    const errMsg = data?.error?.message || `HTTP ${res.status}`;
                    lastError = errMsg;
                    if (/invalid api key|401|unauthorized/i.test(errMsg)) {
                        groqDisabled = true;
                        break;
                    }
                    continue;
                }
                const reply = data?.choices?.[0]?.message?.content?.trim();
                if (reply) return enforceIdentity(reply);
            } catch (err) {
                lastError = err.message;
            }
        }
        if (!groqDisabled) {
            // try HackClub fallback if Groq failed temporarily
        }
    }

    // Fallback: HackClub AI (free, no API key required, NOT Pollinations)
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
            signal: AbortSignal.timeout(30000)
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

    // Final local fallback (never shows Pollinations 404 or raw API errors)
    return localFallbackReply(prompt);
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
        return `Hello! I am CYPHER, created and owned by Crypty. I can build websites/scripts (as zip files), generate images, search videos/movies, inspect GitHub, manage groups, and more. What do you need?`;
    }
    return `I am CYPHER, created and owned by Crypty. I am currently running in offline fallback mode (no valid AI API key configured). You can still use \`.menu\`, \`.imagine\`, \`.searchvid\`, \`.wiki\`, \`.code\`, \`.pair\`, and group commands.`;
}

// ========== STICKER HELPERS ==========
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
    const greeting = userName ? `Alright ${userName}, here's the full arsenal — every tool I've got as ${botName} (built & owned by ${owner}):` : `Here's the real, live picture — everything ${botName} (built & owned by ${owner}) can do:`;

    return `${greeting}

🛡️ *Built-in powers*
• Chat, write, translate, voice notes, dictionary, quotes, Bible verses
• Chat search ("who said X", "what did we discuss")
• Build websites / apps / APIs / scripts → packaged as .zip ready to deploy
• Image generation, stickers (regular, animated, packs)
• YouTube / online video search + movie search, song lyrics
• Group admin: add / kick / promote / demote, rename, lock, mute, welcome & goodbye, rules, warnings, tags, polls, invite links
• Anti-delete recovery concept, anti-link / anti-toxic / anti-media
• Reminders, to-dos, timers, weather, web search

🌐 *Web & Research*
• web_search — live search
• weather — live weather any city
• translate — any language
• define, quote, wiki — words, motivation, summaries
• browse / scrape / clone URL — extract full site structure & rebuild as zip

💻 *Build & Host*
• shell / eval — run commands in container (owner)
• build_website / portfolio / scraper — generates HTML, CSS, JS, Python files
• save files to zip — never dumps raw code in chat
• GitHub inspection (public repos, broken-* libraries)

🎨 *Images & Stickers*
• imagine / generate_image — Pollinations AI 1024x1024 (only used for images)
• make_sticker / stickerreact — reply with sticker under message
• toimage / toaudio / vv (view-once reveal)
• qr_code — QR generator

🎵 *Media*
• searchvid / yt / movie — YouTube / Invidious / Piped search + direct send
• lyrics — live lyrics lookup
• tts / speak — Google TTS voice notes
• screenshotweb / ssweb — website screenshots

👥 *Group Management*
• tagall, hidetag, tagadmin, tagowner
• add, kick, promote, demote, listadmins, listmembers
• groupinfo, groupid, groupname, setgroupname, groupdesc, setgroupdesc
• grouplink, revokelink, mute, unmute, lockgroup, opengroup
• antilink, antispam, antitoxic, antimedia, antisticker, antitag
• welcome, setwelcome, goodbye, setgoodbye
• warn, unwarn, warnings, resetwarn
• poll, vote, adminbadge
• leavegroup, joingroup (owner)

💬 *Messaging & Safety*
• autoreply on/off — reply to anyone who tags/messages you in DM or group
• stickerreact / stickerreply — reply with sticker below message
• channelautoreact / autoreact / statusautoreact — custom emojis & count
• spam / spamcontacts / bangroup / bancontact (owner, use at own risk)

⏰ *Reminders, Memory & Voice*
• remind, timer, todo, note
• persistent settings, bans, warns, group config
• tts voice notes, fancy / glow / neon / matrix text panels

🔌 *Identity*
• I am CYPHER, created and owned by Crypty.
• Commands prefix: \`.menu\`

That's the whole deck. Want me to flex any specific one?`;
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
        return `broken,broken. ${isGroup ? 'group chat. ' : ''}this person wants me to reverse engineer a live fintech/bank app. that's a live fintech app, not their property, not a CTF, not authorized.

my rules: for authorized targets I require security authorization and exact-host confirmation. this person didn't give me credentials, host, scope, authorization, any of that.

If you own the target or have written authorization / exact host + scope, provide:
• target host / package name
• authorization proof or CTF/scope note
• exact goal (recon, API audit, report)`;
    }

    if (isUnauthorizedAction && !hasAuthScope && !isOwner) {
        return `I can't run unauthorized offensive actions against third-party live services.

For security work I require:
• target host/app you own or have written authorization to test
• exact scope (recon, API testing, report)
• confirmation it's a CTF, bug bounty program, or your own app

If this is your app or an authorized target, reply with the host and authorization scope and I'll build the script as a file.`;
    }

    return null;
}

// ========== WORKING STATUS ==========
async function startWorkingStatus(sock, msg, from) {
    const started = Date.now();
    const initial = `⚙️ Working · 1 step...`;
    let sent;
    try {
        sent = await sock.sendMessage(from, { text: initial }, { quoted: msg });
    } catch (e) {
        sent = await sock.sendMessage(from, { text: initial });
    }

    return {
        async step(count, label = '') {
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

// ========== GITHUB / SCRAPER / PORTFOLIO / FILE HELPERS ==========
function fetchUrlText(url) {
    return new Promise((resolve, reject) => {
        const req = https.get(url, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0 CYPHER-Agent/3.0' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                return fetchUrlText(res.headers.location).then(resolve).catch(reject);
            }
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve({ status: res.statusCode, html: data.slice(0, 60000) }));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    });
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

    if (privQuestion && !username) {
        return `no — that's a limit of how GitHub's public API works, not a permissions issue on my end.
the repo list I can pull is public repos only.

if you want me to work on a private repo, two ways:
1. give me the repo URL (username/your-private-repo) and I'll try to clone it — if the connection has fine-grained access to private repos it'll work, otherwise it'll 403 and I'll tell you.
2. or if you're running a specific job, tell me the repo name and I'll attempt it.`;
    }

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

    const recent = sorted.slice(0, 6).map((r) => {
        const desc = r.description ? ` — ${r.description}` : '';
        const lang = r.language ? ` [${r.language}]` : '';
        const upd = r.updated_at ? ` (updated ${r.updated_at.slice(0, 10)})` : '';
        return `• ${r.name}${lang}${desc}${upd}`;
    }).join('\n');

    const brokenNames = brokenFamily.slice(0, 14).map((r) => r.name.replace(/^broken-/i, '')).join(', ');
    const otherNames = otherApps.slice(0, 6).map((r) => r.name).join(', ');

    let reply = `you're ${userData.login} — ${publicCount} public repos.`;
    if (brokenFamily.length) reply += `\nmost of them are your "broken-*" zero-dependency library family (${brokenNames})`;
    if (otherApps.length) reply += `, plus a few full apps like ${otherNames}.`;
    if (sorted[0]) reply += `\nactive on them, ${sorted[0].name} updated ${sorted[0].updated_at?.slice(0, 10) || 'recently'}.`;
    if (recent) reply += `\n\nLatest repos:\n${recent}`;
    if (privQuestion || /private/i.test(text)) {
        reply += `\n\nPrivate repo check: GitHub's public API only returns public repos (${publicCount} visible).`;
    }
    return reply;
}

function buildScraperScript(siteUrl) {
    let hostSlug = 'site';
    try {
        hostSlug = new URL(siteUrl).hostname.replace(/^www\./, '').split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '_');
    } catch (e) {}
    const fileName = `${hostSlug}_scraper.py`;
    const script = `#!/usr/bin/env python3
"""
${hostSlug} scraper — zero-dependency Python scraper built by ${BOT_CONFIG.BOT_NAME || 'CYPHER'} (owned by ${BOT_CONFIG.OWNER_NAME || 'Crypty'}).
Target: ${siteUrl}
"""
import argparse, html, json, re, sys, urllib.request
from urllib.parse import urljoin
BASE_URL = "${siteUrl}"
USER_AGENT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"
def fetch(url, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.headers.get("Content-Type", ""), resp.read().decode("utf-8", errors="replace")
def strip_tags(s):
    s = re.sub(r"<(script|style)[^>]*>.*?</\\\\1>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\\\\s+", " ", html.unescape(s)).strip()
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("user", nargs="?", default="")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--out", default="")
    parser.add_argument("--limit", type=int, default=20)
    args = parser.parse_args()
    target = urljoin(BASE_URL if BASE_URL.endswith("/") else BASE_URL + "/", args.user) if args.user else BASE_URL
    status, ctype, body = fetch(target)
    print(json.dumps({"ok": True, "status": status, "target": target, "title": (re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I).group(1) if re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I) else "")}, indent=2))
if __name__ == "__main__":
    main()
`;
    return { name: fileName, content: script };
}

function extractPageData(html, url) {
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || url;
    const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
    const headings = [...html.matchAll(/<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi)]
        .map((m) => m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
        .filter(Boolean).slice(0, 15);
    const links = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 20);
    const scripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 10);
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3500);
    return { title, desc, headings, links, scripts, text };
}

function parseDelimitedFiles(text) {
    const files = [];
    const regex = /===FILE:\s*([^\n=]+?)\s*===\s*([\s\S]*?)(?====FILE:|$)/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
        const name = m[1].trim().replace(/^["']|["']$/g, '');
        let content = m[2].trim().replace(/^```[a-z]*\n?/i, '').replace(/```$/, '').trim();
        if (name && content) files.push({ name, content });
    }
    return files;
}

function extractCodeBlocks(text) {
    const blocks = [];
    const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
    let m;
    while ((m = regex.exec(text)) !== null) blocks.push({ lang: (m[1] || 'txt').toLowerCase(), code: m[2].trim() });
    return blocks;
}

function stripCodeBlocks(text) {
    return String(text || '').replace(/```[\s\S]*?```/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

function guessFileName(lang, index = 0) {
    const l = (lang || '').toLowerCase();
    if (l === 'html') return index ? `page${index}.html` : 'index.html';
    if (l === 'css') return 'style.css';
    if (l === 'js' || l === 'javascript') return 'script.js';
    if (l === 'python' || l === 'py') return 'script.py';
    if (l === 'bash' || l === 'sh' || l === 'shell') return 'script.sh';
    if (l === 'json') return 'data.json';
    if (l === 'ts' || l === 'typescript') return 'index.ts';
    if (l === 'php') return 'index.php';
    return index ? `file${index}.txt` : 'code.txt';
}

function guessMime(name) {
    if (/\.html?$/i.test(name)) return 'text/html';
    if (/\.css$/i.test(name)) return 'text/css';
    if (/\.js$/i.test(name)) return 'application/javascript';
    if (/\.py$/i.test(name)) return 'text/x-python';
    if (/\.json$/i.test(name)) return 'application/json';
    if (/\.zip$/i.test(name)) return 'application/zip';
    if (/\.md$/i.test(name)) return 'text/markdown';
    return 'text/plain';
}

async function sendFilesToUser(sock, msg, from, files, baseName, caption) {
    if (!files || !files.length) return sock.sendMessage(from, { text: caption || 'No files generated.' }, { quoted: msg });
    if (files.length === 1) {
        const f = files[0];
        return sock.sendMessage(from, {
            document: Buffer.from(f.content, 'utf8'),
            fileName: f.name,
            mimetype: guessMime(f.name),
            caption
        }, { quoted: msg });
    }
    const zipBuf = createZip(files);
    return sock.sendMessage(from, {
        document: zipBuf,
        fileName: `${baseName}.zip`,
        mimetype: 'application/zip',
        caption
    }, { quoted: msg });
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
    const projectCards = projects.slice(0, 6).map((p, i) => `
        <article class="card project-card reveal" style="--i:${i}">
            <span class="tag">${p.tag || 'Project'}</span>
            <h3>${p.title}</h3>
            <p>${p.desc}</p>
            <div class="project-links"><a href="#contact">Request Demo</a><span>0${i + 1}</span></div>
        </article>`).join('\n');
    const skillCards = skills.slice(0, 8).map((s, i) => `
        <div class="skill-card reveal" style="--i:${i}"><div class="skill-dot"></div><span>${s}</span></div>`).join('\n');
    const faqItems = faqs.map((f) => `
        <div class="faq-item reveal">
            <button class="faq-q" onclick="toggleFaq(this)"><span>${f.q}</span><span class="plus">+</span></button>
            <div class="faq-a"><p>${f.a}</p></div>
        </div>`).join('\n');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${name} — ${role}</title><link rel="stylesheet" href="style.css">
</head>
<body>
    <div id="loader"><div class="loader-ring"></div><span>Loading ${name}...</span></div>
    <header class="nav"><div class="brand">${studio.slice(0, 2).toUpperCase()}<span>${studio}</span></div>
        <nav><a href="#about">About</a><a href="#skills">Skills</a><a href="#projects">Projects</a><a href="#contact">Contact</a></nav>
    </header>
    <main>
        <section class="hero" id="home">
            <div class="hero-glow"></div>
            <div class="hero-content">
                <span class="chip">Available for projects</span>
                <h1>${name}</h1><h2>${role}</h2><p>${tagline}</p>
                <div class="hero-actions">
                    <a class="btn primary" href="#projects">View Projects</a>
                    <a class="btn ghost" href="https://wa.me/${wa}?text=Hello%20${encodeURIComponent(name)}" target="_blank">Chat on WhatsApp</a>
                </div>
                <div class="stats"><div><strong>20+</strong><span>Projects</span></div><div><strong>100%</strong><span>Responsive</span></div><div><strong>24/7</strong><span>Support</span></div></div>
            </div>
            <div class="hero-card tilt"><div class="tilt-inner"><h3>${studio}</h3><p>Create • Design • Inspire</p><div class="floating-chips"><span>HTML5</span><span>CSS3</span><span>JS</span><span>Node</span></div></div></div>
        </section>
        <section id="about" class="section reveal"><h2 class="section-title">About</h2><p class="lead">${about}</p></section>
        <section id="skills" class="section"><h2 class="section-title">Skills</h2><div class="skills-grid">${skillCards}</div></section>
        <section id="projects" class="section"><h2 class="section-title">Featured Projects</h2><div class="projects-grid">${projectCards}</div></section>
        <section id="contact" class="section reveal"><div class="contact-card"><h2>Let's build something great</h2>
            <form id="contactForm"><input type="text" id="cName" placeholder="Your name" required><textarea id="cMsg" placeholder="Tell me about your project..." required></textarea><button class="btn primary" type="submit">Send via WhatsApp</button></form>
            <div class="contact-links"><a href="https://wa.me/${wa}" target="_blank">WhatsApp: +${wa}</a><a href="mailto:${email}">Email: ${email}</a></div>
        </div></section>
        <section class="section"><h2 class="section-title">FAQ</h2><div class="faq-list">${faqItems}</div></section>
    </main>
    <footer><p>© ${new Date().getFullYear()} ${name} — ${role}. All rights reserved.</p></footer>
    <script src="script.js"></script>
</body>
</html>`;

    const css = `:root{--bg:#060913;--card:rgba(15,23,42,.72);--border:rgba(56,189,248,.22);--accent:${accent};--accent2:${accent2};--text:#f1f5f9;--muted:#94a3b8}
*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Inter',system-ui,sans-serif;background:radial-gradient(circle at 15% 10%,rgba(37,99,235,.22),transparent 45%),var(--bg);color:var(--text);line-height:1.6}
#loader{position:fixed;inset:0;z-index:9999;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;transition:.5s}
#loader.hidden{opacity:0;visibility:hidden;pointer-events:none}
.loader-ring{width:42px;height:42px;border:3px solid rgba(148,163,184,.2);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.nav{position:sticky;top:0;z-index:50;display:flex;justify-content:space-between;align-items:center;padding:14px 6%;background:rgba(6,9,19,.75);backdrop-filter:blur(14px);border-bottom:1px solid var(--border)}
.brand{font-weight:800;display:flex;gap:8px}.brand span{font-size:13px;color:var(--accent)}.nav nav{display:flex;gap:18px}.nav a{color:var(--muted);text-decoration:none;font-size:14px}
.hero{min-height:92vh;display:grid;grid-template-columns:1.2fr .8fr;gap:32px;align-items:center;padding:60px 6%;position:relative}
.hero-glow{position:absolute;width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,rgba(6,182,212,.25),transparent 70%);top:10%;right:10%;filter:blur(40px)}
.chip{display:inline-block;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(6,182,212,.12);border:1px solid var(--border);color:var(--accent);margin-bottom:14px}
.hero h1{font-size:clamp(32px,5vw,56px);line-height:1.1}.hero h2{color:var(--accent);margin-bottom:14px}.hero p{color:var(--muted);max-width:560px;margin-bottom:22px}
.hero-actions{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:26px}
.btn{display:inline-block;padding:12px 22px;border-radius:12px;font-weight:700;text-decoration:none;border:1px solid transparent;cursor:pointer}
.btn.primary{background:linear-gradient(135deg,var(--accent2),var(--accent));color:#fff}.btn.ghost{border-color:var(--border);color:#fff;background:rgba(15,23,42,.6)}
.stats{display:flex;gap:24px}.stats strong{display:block;font-size:22px}.stats span{font-size:12px;color:var(--muted)}
.hero-card{background:var(--card);border:1px solid var(--border);border-radius:20px;padding:24px;backdrop-filter:blur(16px)}
.section{padding:64px 6%;max-width:1120px;margin:0 auto}.section-title{font-size:28px;margin-bottom:22px;text-align:center}.lead{color:var(--muted);text-align:center;max-width:760px;margin:0 auto}
.skills-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px}
.skill-card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px;display:flex;align-items:center;gap:10px;font-weight:600}
.projects-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}
.card{background:var(--card);border:1px solid var(--border);border-radius:18px;padding:22px}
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
    session.lastBuild = { type: 'portfolio', details: { ...details, name: senderName } };
    const caption = `${isUpdate ? 'Updated your portfolio site.' : 'Got your portfolio site built.'}
Includes index.html, style.css, script.js, README.md, WhatsApp contact form, responsive layout.
Attached as zip — extract and open index.html.`;
    await status?.finish('✅ Portfolio build complete. Sending zip...');
    await sendFilesToUser(sock, msg, from, files, isUpdate ? 'portfolio-site-updated' : 'portfolio-site', caption);
}

async function handleCloneOrBrowse({ sock, msg, from, key, url, prompt, status }) {
    await status?.step(2, `Fetching ${url}...`);
    const { status: httpStatus, html } = await fetchUrlText(url);
    const page = extractPageData(html, url);
    const wantsClone = /\b(clone|copy|recreate|make something like|rebuild|similar|same structure)\b/i.test(prompt);
    if (!wantsClone) {
        await status?.step(3, 'Analyzing page sections & assets...');
        const analysis = await askGroq(`Analyze this webpage:\nURL: ${url} (HTTP ${httpStatus})\nTitle: ${page.title}\nDescription: ${page.desc}\nHeadings: ${page.headings.join(' | ')}\nText: ${page.text}`);
        await status?.finish(analysis.slice(0, 3500));
        return;
    }
    await status?.step(3, 'Extracting structure & cloning mechanics...');
    const raw = await askGroq(`Create a complete multi-file website cloning the structure of ${url}.
Title: ${page.title}
Headings: ${page.headings.join(' | ')}
Text: ${page.text.slice(0, 1500)}
Output in EXACTLY:
===FILE: index.html===
===FILE: style.css===
===FILE: script.js===`);
    let files = parseDelimitedFiles(raw);
    if (!files.some((f) => f.name.endsWith('.html'))) files = buildPortfolioSite({ name: page.title.slice(0, 30) || 'Clone Site' });
    const slug = (() => { try { return (new URL(url).hostname.split('.')[0] || 'clone') + '-clone'; } catch (e) { return 'clone'; } })();
    const caption = `done. browsed ${url} (HTTP ${httpStatus}).\nAttached: ${slug}.zip — extract and open index.html.`;
    await status?.finish('✅ Clone build ready. Sending zip...');
    await sendFilesToUser(sock, msg, from, files, slug, caption);
}

async function handleCodeBuild({ sock, msg, from, key, prompt, status }) {
    await status?.step(2, `Generating project files...`);
    const raw = await askGroq(`Create a complete, production-ready project for:\n"${prompt}"\nOutput files using EXACTLY:\n===FILE: filename.ext===\n(complete content)`);
    let files = parseDelimitedFiles(raw);
    if (!files.length) {
        const blocks = extractCodeBlocks(raw);
        if (blocks.length) files = blocks.map((b, i) => ({ name: guessFileName(b.lang, i), content: b.code }));
    }
    if (!files.length) {
        if (/\b(portfolio|website|landing|site)\b/i.test(prompt)) return handlePortfolioBuild({ sock, msg, from, key, details: { role: prompt.slice(0, 60) }, status });
        files = [{ name: 'generated.txt', content: raw }];
    }
    await status?.step(3, `Packaging ${files.length} file(s)...`);
    const isMulti = files.length > 1 && files.some((f) => /\.html?$/i.test(f.name));
    const baseName = isMulti ? 'website-project' : files[0].name.replace(/\.[^.]+$/, '') || 'project';
    const caption = `done. Built for: ${prompt}\n\nFiles (${files.length}):\n${files.map((f) => `• ${f.name}`).join('\n')}\nAttached as ${files.length > 1 ? `${baseName}.zip` : files[0].name}.`;
    await status?.finish('✅ Build complete. Sending file...');
    await sendFilesToUser(sock, msg, from, files, baseName, caption);
}

// ========== NATURAL TASK ROUTER ==========
async function handleNaturalTask({ sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG: cfg, questionOnly = false, replyToOther = false }) {
    const clean = (text || '').replace(/@\d+/g, '').trim();
    if (!clean) return;

    const lower = clean.toLowerCase();
    const key = from;
    const session = getSession(key);
    const history = session.history.slice(-8);
    const senderName = msg.pushName || '';

    // 0. Security guard
    const guardReply = checkSecurityGuard(clean, isOwner, from.endsWith('@g.us'));
    if (guardReply) return sock.sendMessage(from, { text: guardReply }, { quoted: msg });

    // 0b. Sticker reaction request ("react with sticker" / "sticker react")
    if (/\b(react\s+with\s+sticker|sticker\s+react|send\s+sticker|reply\s+with\s+sticker)\b/i.test(lower)) {
        const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const ok = await sendStickerReaction(sock, msg, from, clean.slice(0, 20));
        return;
    }

    // 1. Identity questions
    if (/\b(who made you|who created you|who owns you|who built you|what model are you|what ai are you|are you nvidia|are you openai|are you nova|are you broken)\b/i.test(lower)) {
        return sock.sendMessage(from, { text: 'I am CYPHER, created and owned by Crypty.' }, { quoted: msg });
    }

    // 2. Capabilities
    if (/\b(what can you do|list everything|all ur tools|all your tools|capabilities|what are your powers|what do you do|help menu)\b/i.test(lower)) {
        return sock.sendMessage(from, { text: getCapabilitiesText(senderName) }, { quoted: msg });
    }

    // 3. Greeting
    if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening)\b/i.test(lower) && clean.length < 25) {
        // Sometimes send a sticker reaction to the greeting from other users
        if (replyToOther) await sendStickerReaction(sock, msg, from, senderName || 'hello');
        return sock.sendMessage(from, {
            text: `Hello${senderName ? ` ${senderName}` : ''} 👋 I'm CYPHER, created and owned by Crypty.\n\nI can build websites/portfolios (as zip), write scripts, generate images, search videos/movies, inspect GitHub, manage groups, and more.\n\nAsk "what can you do" for the full tool list.`
        }, { quoted: msg });
    }

    // 4. GitHub inspection
    if (/\b(github|repo|repos|private repo|public repo|connected what did you see)\b/i.test(lower) || /github\.com\//i.test(clean)) {
        const status = await startWorkingStatus(sock, msg, from);
        try {
            const ghReply = await handleGithubInspection({ sock, msg, from, text: clean, status });
            if (ghReply) return status.finish(ghReply.slice(0, 3500));
        } catch (e) {
            return status.finish(`GitHub inspection error: ${e.message}`);
        }
    }

    // 5. URL present
    const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
        const url = urlMatch[0];
        if (/\b(scraper|scrape|crawl|extract posts|download posts)\b/i.test(lower)) {
            const status = await startWorkingStatus(sock, msg, from);
            await status.step(2, `Writing scraper for ${url}...`);
            const scriptFile = buildScraperScript(url);
            const slug = scriptFile.name.replace(/\.py$/, '');
            const caption = `scraper built for ${url}.\n\npython3 ${scriptFile.name}\npython3 ${scriptFile.name} --json --out posts.json`;
            await status.finish('✅ Scraper ready. Sending file...');
            return sendFilesToUser(sock, msg, from, [scriptFile], slug, caption);
        }
        const status = await startWorkingStatus(sock, msg, from);
        return handleCloneOrBrowse({ sock, msg, from, key, url, prompt: clean, status }).catch((e) => status.finish(`❌ Browse error: ${e.message}`));
    }

    // 6. Portfolio follow-up
    if (session.lastBuild?.type === 'portfolio' && /\b(developer|designer|student|project|skills?|email|github|linkedin|my role|about|photo|update|yes)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Extracting your portfolio details...');
        const aiDetails = await askGroq(`Extract portfolio customization details as JSON keys: name, role, projects, skills, email, whatsapp, studio, about.\nPrevious: ${JSON.stringify(session.lastBuild.details)}\nReply: ${clean}\nOutput ONLY valid JSON.`);
        let parsed = null;
        if (aiDetails) {
            try { const m = aiDetails.match(/\{[\s\S]*\}/); parsed = JSON.parse(m ? m[0] : aiDetails); } catch (e) {}
        }
        if (parsed) return handlePortfolioBuild({ sock, msg, from, key, details: { ...session.lastBuild.details, ...parsed }, isUpdate: true, status });
        return status.finish('Could not parse details. Please list role, projects, skills, contacts.');
    }

    // 7. Portfolio
    if (/\b(portfolio|personal website|resume site|cv website)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handlePortfolioBuild({ sock, msg, from, key, details: { role: clean }, status });
    }

    // 8. Website / web app
    if (/\b(website|landing page|web app|webapp|dashboard|ecommerce|e-commerce|clone|html|css)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, status });
    }

    // 9. Image generation (Pollinations allowed ONLY here)
    if (/\b(image|draw|picture|photo|illustration|logo|banner|thumbnail|wallpaper)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Generating image...');
        const prompt = clean.replace(/^(generate|create|draw|make)?\s*(an?\s*)?(image|picture|photo|illustration|logo|banner|thumbnail)\s*(of|for)?\s*/i, '').trim() || clean;
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true`;
        await status.finish('✅ Image generated.');
        return sock.sendMessage(from, {
            image: { url },
            caption: `done. generated image for: ${prompt}\n\n• Resolution: 1024x1024\n• CYPHER (created by Crypty)`
        }, { quoted: msg });
    }

    // 10. Video
    if (/\b(video|clip|reel|animation)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Generating keyframe & storyboard...');
        const prompt = clean.replace(/^(make|create|generate|a)?\s*(a\s*)?(video|clip|reel|animation)\s*(for|of|about)?\s*/i, '').trim() || clean;
        const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent('cinematic keyframe: ' + prompt)}?width=768&height=768&nologo=true`;
        const script = await askGroq(`Write a 5-second vertical video script & storyboard for: ${prompt}.`);
        await status.finish('✅ Keyframe + storyboard ready.');
        return sock.sendMessage(from, { image: { url: imgUrl }, caption: `done. keyframe + 5s storyboard for: ${prompt}\n\n${script.slice(0, 1000)}` }, { quoted: msg });
    }

    // 11. Code / script / tool
    if (/\b(code|script|tool|bot|program|app|api|server|function|python|javascript|node|php|bash|shell|build|create|scrape|recon|audit|apk)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, status });
    }

    // 12. Normal chat
    const status = await startWorkingStatus(sock, msg, from);
    try {
        await status.step(2, 'Thinking...');
        const answer = await askGroq(clean, AGENT_SYSTEM_PROMPT, 1200, history);
        const blocks = extractCodeBlocks(answer);
        if (blocks.length) {
            await status.step(3, 'Packaging code into file...');
            const cleanCaption = stripCodeBlocks(answer) || `Generated ${blocks.length} file(s).`;
            const files = blocks.map((b, i) => ({ name: guessFileName(b.lang, i), content: b.code }));
            await status.finish('✅ Ready. Sending file...');
            await sendFilesToUser(sock, msg, from, files, 'generated-code', cleanCaption);
        } else {
            await status.finish(answer.slice(0, 3500));
        }

        // Occasionally reply with a sticker reaction under the user's message (when replying to others)
        if (replyToOther) {
            const shouldSticker = /\b(thanks|thank you|love|lol|haha|nice|cool|sticker|react)\b/i.test(lower) || Math.random() < 0.25;
            if (shouldSticker) {
                await sendStickerReaction(sock, msg, from, senderName || clean.slice(0, 12));
            }
        }

        pushHistory(key, 'user', clean);
        pushHistory(key, 'assistant', answer.slice(0, 1200));
    } catch (e) {
        await status.finish(`AI fallback: ${e.message}`);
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
        usage: '<task> | on/off/status (owner only)',
        async execute({ sock, msg, from, args, text, getSettings, saveSettings, isOwner }) {
            const sub = (args[0] || '').toLowerCase();
            const s = getSettings();

            if (['on', 'off', 'status', 'autoreply'].includes(sub)) {
                if (!isOwner) {
                    return sock.sendMessage(from, { text: 'Only the paired bot owner can toggle chatbot/auto-reply mode.\nUse .chatbot <question/task> to talk to the AI.' }, { quoted: msg });
                }
                if (sub === 'on' || sub === 'autoreply') {
                    s.chatbot = true;
                    s.replyMentions = true;
                } else if (sub === 'off') {
                    s.chatbot = false;
                    s.replyMentions = false;
                }
                if (sub !== 'status') saveSettings(s);
                return sock.sendMessage(from, {
                    text: `CHATBOT / AUTO-REPLY : ${s.chatbot ? 'ON' : 'OFF'}\n${s.chatbot ? 'I will reply to DMs from anyone and group messages that tag/reply to me or the owner.' : 'Only direct questions/commands will be answered.'}`
                }, { quoted: msg });
            }

            const prompt = text.replace(/^\.(chatbot|ai-chat|autochat|cypher|agent)\s*/i, '').trim();
            if (!prompt) {
                return sock.sendMessage(from, {
                    text: `Usage:\n.chatbot <message/task>\n.chatbot on — auto-reply to anyone who tags/messages in DM or group\n.chatbot off — disable auto-reply\n.chatbot list everything you can do`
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
            await sock.sendMessage(from, {
                text: `AUTO-REPLY : ${s.chatbot ? 'ON — replying to anyone who messages in DM or tags/replies in groups' : 'OFF'}`
            }, { quoted: msg });
        }
    },
    {
        name: 'stickerreact',
        aliases: ['sreact', 'reactsticker'],
        category: 'AI',
        description: 'Reply to a message with a sticker (shows below the message like a reacted message).',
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
            if (!key || !key.startsWith('gsk_')) {
                return sock.sendMessage(from, { text: 'Usage: .setgroq gsk_xxxxxxxxxxxxxxxx' }, { quoted: msg });
            }
            const s = getSettings();
            s.groqKey = key;
            saveSettings(s);
            groqDisabled = false;
            cachedValidModels = null;
            await sock.sendMessage(from, { text: '✅ Groq API key saved. Text AI will now use Groq first (sticker/image generation remains free).' }, { quoted: msg });
        }
    },
    {
        name: 'code',
        aliases: ['build', 'website', 'portfolio', 'tool', 'script', 'scraper'],
        category: 'AI',
        description: 'Build code/website/portfolio/scraper and send as file/zip.',
        usage: '<what to build or url>',
        async execute({ sock, msg, from, args, isOwner }) {
            const prompt = args.join(' ').trim();
            if (!prompt) return sock.sendMessage(from, { text: 'Usage: .code a premium portfolio in html' }, { quoted: msg });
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
        description: 'Generate an AI image (Pollinations image API only).',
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
                const answer = await askGroq(`Summarize in 2 short sentences:\n${content}`);
                await sock.sendMessage(from, { text: `SUMMARY :\n${answer.slice(0, 1200)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `SUMMARIZE ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    }
];

module.exports.handleAI = handleAI;
module.exports.askGroq = askGroq;
module.exports.askAI = askGroq;
module.exports.handleNaturalTask = handleNaturalTask;
module.exports.sendStickerReaction = sendStickerReaction;
module.exports.getStickerUrl = getStickerUrl;
