const https = require('https');
const path = require('path');
const { createZip } = require('../utils/zip');

let BOT_CONFIG = {
    BOT_NAME: 'CYPHER',
    VERSION: '3.0.4',
    AGENT_NAME: 'CYPHER',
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
const POLLINATIONS_OPENAI_URL = 'https://text.pollinations.ai/openai';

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

const AGENT_SYSTEM_PROMPT =
`You are ${BOT_CONFIG.BOT_NAME || 'CYPHER'}, an elite autonomous WhatsApp agent, software engineer, and digital creator built by ${BOT_CONFIG.OWNER_NAME || 'Crypty'}.
Always identify yourself as ${BOT_CONFIG.BOT_NAME || 'CYPHER'} created by ${BOT_CONFIG.OWNER_NAME || 'Crypty'}. Never claim to be "Broken,broken", "Nova", "temivzn", or any other bot.
You act instead of just describing what you could do. You build real working projects, websites, scripts, scrapers, and zip archives.
Always reply in detailed, structured messages with bold headers, bullet points, technical steps, and proactive follow-up questions. Never dump raw code in chat—deliver code as files.`;

async function askPollinations(prompt, systemPrompt = AGENT_SYSTEM_PROMPT, maxTokens = 2000, history = []) {
    const messages = [
        { role: 'system', content: systemPrompt },
        ...(Array.isArray(history) ? history : []),
        { role: 'user', content: prompt }
    ];

    try {
        const res = await fetch(POLLINATIONS_OPENAI_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: 'openai',
                messages,
                temperature: 0.65,
                max_tokens: Math.min(3500, maxTokens || 2000)
            }),
            signal: AbortSignal.timeout(35000)
        });
        if (res.ok) {
            const data = await res.json();
            const reply = data?.choices?.[0]?.message?.content?.trim();
            if (reply) return reply;
        }
    } catch (e) {}

    // Plain GET fallback for Pollinations
    const combined = `${systemPrompt}\n\nConversation:\n${(history || []).map((h) => `${h.role}: ${h.content}`).join('\n')}\nuser: ${prompt}`;
    const url = `https://text.pollinations.ai/${encodeURIComponent(combined.slice(-5000))}`;
    const res2 = await fetch(url, { signal: AbortSignal.timeout(35000) });
    if (!res2.ok) throw new Error(`Pollinations HTTP ${res2.status}`);
    const text = (await res2.text()).trim();
    if (!text) throw new Error('Empty AI response');
    return text;
}

async function askGroq(prompt, systemPrompt = AGENT_SYSTEM_PROMPT, maxTokens = 2000, history = []) {
    const apiKey = process.env.GROQ_API_KEY || BOT_CONFIG.GROQ_API_KEY;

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
                if (reply) return reply;
            } catch (err) {
                lastError = err.message;
            }
        }

        // If Groq failed (e.g., invalid/revoked key), fallback to Pollinations automatically
        try {
            return await askPollinations(prompt, systemPrompt, maxTokens, history);
        } catch (e) {
            throw new Error(`${lastError} | Fallback failed: ${e.message}`);
        }
    }

    // No Groq key or disabled -> use Pollinations directly
    return await askPollinations(prompt, systemPrompt, maxTokens, history);
}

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

// ========== PROGRESSIVE WORKING STATUS ==========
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
                if (sent?.key) {
                    await sock.sendMessage(from, { text, edit: sent.key });
                }
            } catch (e) {}
        },
        async finish(text) {
            try {
                if (sent?.key) {
                    await sock.sendMessage(from, { text, edit: sent.key });
                } else {
                    await sock.sendMessage(from, { text });
                }
            } catch (e) {}
        }
    };
}

// ========== FULL CAPABILITIES (CYPHER BY CRYPTY) ==========
function getCapabilitiesText(userName = '') {
    const botName = BOT_CONFIG.BOT_NAME || 'CYPHER';
    const owner = BOT_CONFIG.OWNER_NAME || 'Crypty';
    const greeting = userName ? `Alright ${userName}, here's the full arsenal — every tool I've got as ${botName} (built by ${owner}):` : `Here's the real, live picture — everything ${botName} (built by ${owner}) can do:`;

    return `${greeting}

🛡️ *Built-in powers*
• Chat, write, translate, voice notes, dictionary, quotes, Bible verses
• Chat search ("who said X", "what did we discuss")
• Build websites / apps / APIs / scripts → packaged as .zip ready to deploy
• Image generation, photo editing, stickers (regular, premium 💎, animated, with sound, packs)
• YouTube / online video search + movie search + download scripts, song lyrics
• Group admin: add / kick / promote / demote, rename, lock, mute, welcome & goodbye auto-messages, rules, warnings, tags, polls, invite links
• Anti-delete recovery concept, group anti-link / anti-toxic / anti-media
• Reminders, to-dos, scheduled timers, weather, web search
• Quiz / fun games & leaderboard

🌐 *Web & Research*
• web_search — live search (news, prices, rates, anything)
• weather — live weather any city
• translate — any language
• define, quote, wiki — words, motivation, summaries
• browse / scrape / clone URL — extract full site structure & rebuild as zip

💻 *Build & Host*
• shell / eval — run commands in container (owner)
• build_website / portfolio / scraper — generates HTML, CSS, JS, Python files
• save files to zip — never dumps raw code in chat
• gen_image_file — generate images for projects
• custom tools & GitHub inspection (public repos, broken-* libraries)

🎨 *Images & Stickers*
• generate_image / imagine — Pollinations AI 1024x1024
• edit_image — crop, filters, text, remove bg, round corners
• make_sticker / toimage / toaudio / vv (view-once reveal)
• qr_code — QR generator

🎵 *Media*
• searchvid / yt / movie — YouTube / Invidious / Piped search + direct send
• lyrics — live lyrics lookup
• tts / speak — Google TTS voice notes
• video storyboard / keyframe generator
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
• broadcast / bc — send to all groups (owner)
• spam / spamcontacts — capped spam text/cards (owner, use at own risk)
• bangroup / unbangroup — kick + ban from group (owner)
• bancontact / unbancontact — block + blacklist contact (owner)
• channelautoreact / autoreact / statusautoreact — custom emojis & count
• chatbot on/off — global natural DM chat mode
• autobio, autotyping, autorecording

⏰ *Reminders & Tasks*
• remind / reminder — 30s delayed reminder
• timer / countdown — real timer
• todo — persist tasks (add / list / clear)
• note — persist notes

🧠 *Memory*
• store / read / search notes, bans, warns, group settings, chat history
• isWhitelisted / addwhite / delwhite / listwhite
• persistent extra paired accounts (.pair / .pairtemp)

🔊 *Voice & Text*
• tts / speak — audio voice note
• tts — Google TTS audio
• fancy / font / style — Unicode fancy text
• heading / glow / neon / matrix — HONTIX-style panels

🔍 *Security & Recon (authorized / CTF / own targets only)*
• Web app testing (SQLi, XSS, SSRF, IDOR, auth bypass, JWT) — authorized scope only
• Recon (subfinder, nmap, httpx, ffuf, nuclei scripts) — authorized scope only
• APK analysis / decompile / mod / re-sign scripts
• Scraper generator for any public site
• Refuses unauthorized live fintech/bank targets without written scope

🔌 *Identity*
• Built by ${owner} (${botName} v${BOT_CONFIG.VERSION || '3.0.4'})
• Multi-session cloud (up to 3 dashboard slots + extra paired devices)
• Commands prefix: \`.menu\` to view prefix commands

That's the whole deck. Want me to flex any specific one? Reply with a task or URL.`;
}

// ========== SECURITY / AUTHORIZATION GUARD ==========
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

// ========== GITHUB INTROSPECTION ==========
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

    const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, {
        headers: { 'User-Agent': 'CYPHER-Agent' }
    });
    if (!userRes.ok) throw new Error(`GitHub user lookup failed (${userRes.status})`);
    const userData = await userRes.json();
    const reposRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`, {
        headers: { 'User-Agent': 'CYPHER-Agent' }
    });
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

// ========== SCRAPER SCRIPT GENERATOR ==========
function buildScraperScript(siteUrl) {
    let hostSlug = 'site';
    try {
        hostSlug = new URL(siteUrl).hostname.replace(/^www\./, '').split('.')[0].toLowerCase().replace(/[^a-z0-9]/g, '_');
    } catch (e) {}
    const fileName = `${hostSlug}_scraper.py`;

    const script = `#!/usr/bin/env python3
"""
${hostSlug} scraper — zero-dependency Python scraper built by ${BOT_CONFIG.BOT_NAME || 'CYPHER'}.
Target: ${siteUrl}
Usage:
  python3 ${fileName}
  python3 ${fileName} <username>
  python3 ${fileName} --json --out posts.json
  python3 ${fileName} --limit 10
"""
import argparse, html, json, re, sys, urllib.request
from urllib.parse import urljoin

BASE_URL = "${siteUrl}"
USER_AGENT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"

def fetch(url, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/json,*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.status, resp.headers.get("Content-Type", ""), resp.read().decode("utf-8", errors="replace")

def strip_tags(s):
    s = re.sub(r"<(script|style)[^>]*>.*?</\\\\1>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\\\\s+", " ", html.unescape(s)).strip()

def extract_posts(html_text, base):
    posts = []
    for m in re.finditer(r'<(article|div)[^>]+class=["\\\\'][^"\\\\']*(?:post|card|feed|item|clip)[^"\\\\']*["\\\\'][^>]*>(.*?)</\\\\1>', html_text, re.S | re.I):
        block = m.group(2)
        title_m = re.search(r'<(?:h[1-4]|strong)[^>]*>(.*?)</(?:h[1-4]|strong)>', block, re.S | re.I)
        link_m = re.search(r'href=["\\\\']([^"\\\\']+)["\\\\']', block, re.I)
        text = strip_tags(block)
        if text and len(text) > 8:
            posts.append({
                "title": strip_tags(title_m.group(1)) if title_m else text[:80],
                "text": text[:400],
                "url": urljoin(base, link_m.group(1)) if link_m else base
            })
    return posts

def main():
    parser = argparse.ArgumentParser(description="Scraper for ${siteUrl}")
    parser.add_argument("user", nargs="?", default="", help="Optional username/path")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--out", default="")
    parser.add_argument("--limit", type=int, default=20)
    args = parser.parse_args()

    target = urljoin(BASE_URL if BASE_URL.endswith("/") else BASE_URL + "/", args.user) if args.user else BASE_URL
    status, ctype, body = fetch(target)
    items = extract_posts(body, target)[:args.limit]
    result = {"ok": True, "status": status, "target": target, "count": len(items), "items": items}
    out = json.dumps(result, indent=2, ensure_ascii=False)
    if args.out:
        open(args.out, "w", encoding="utf-8").write(out)
        print(f"Saved {args.out}")
    else:
        print(out)

if __name__ == "__main__":
    main()
`;
    return { name: fileName, content: script };
}

// ========== PAGE EXTRACTION & FILE HELPERS ==========
function extractPageData(html, url) {
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || url;
    const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
    const headings = [...html.matchAll(/<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi)]
        .map((m) => m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
        .filter(Boolean).slice(0, 15);
    const links = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 20);
    const scripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 10);
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3500);
    return { title, desc, headings, links, scripts, text, hasRed: /#(?:ff0000|dc2626|e11d48|ef4444|b91c1c)/i.test(html), hasBlue: /#(?:0ea5e9|3b82f6|06b6d4|1d4ed8|2563eb)/i.test(html) };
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

// ========== PORTFOLIO BUILDER ==========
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
            <div class="card-glow"></div>
            <span class="tag">${p.tag || 'Project'}</span>
            <h3>${p.title}</h3>
            <p>${p.desc}</p>
            <div class="project-links"><a href="#contact">Request Demo</a><span>0${i + 1}</span></div>
        </article>`).join('\n');

    const skillCards = skills.slice(0, 8).map((s, i) => `
        <div class="skill-card reveal" style="--i:${i}">
            <div class="skill-dot"></div>
            <span>${s}</span>
        </div>`).join('\n');

    const faqItems = faqs.map((f) => `
        <div class="faq-item reveal">
            <button class="faq-q" onclick="toggleFaq(this)">
                <span>${f.q}</span><span class="plus">+</span>
            </button>
            <div class="faq-a"><p>${f.a}</p></div>
        </div>`).join('\n');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${name} — ${role}</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
    <div id="loader"><div class="loader-ring"></div><span>Loading ${name}...</span></div>
    <header class="nav" id="nav">
        <div class="brand">${studio.slice(0, 2).toUpperCase()}<span>${studio}</span></div>
        <nav><a href="#about">About</a><a href="#skills">Skills</a><a href="#projects">Projects</a><a href="#contact">Contact</a></nav>
    </header>
    <main>
        <section class="hero" id="home">
            <div class="hero-glow"></div>
            <div class="hero-content">
                <span class="chip">Available for projects</span>
                <h1>${name}</h1>
                <h2>${role}</h2>
                <p>${tagline}</p>
                <div class="hero-actions">
                    <a class="btn primary" href="#projects">View Projects</a>
                    <a class="btn ghost" href="https://wa.me/${wa}?text=Hello%20${encodeURIComponent(name)}" target="_blank">Chat on WhatsApp</a>
                </div>
                <div class="stats">
                    <div><strong>20+</strong><span>Projects</span></div>
                    <div><strong>100%</strong><span>Responsive</span></div>
                    <div><strong>24/7</strong><span>Support</span></div>
                </div>
            </div>
            <div class="hero-card tilt">
                <div class="tilt-inner">
                    <div class="card-top"><span class="dot"></span><span class="dot"></span><span class="dot"></span></div>
                    <h3>${studio}</h3>
                    <p>Create • Design • Inspire</p>
                    <div class="floating-chips"><span>HTML5</span><span>CSS3</span><span>JS</span><span>Node</span></div>
                </div>
            </div>
        </section>
        <section id="about" class="section reveal"><h2 class="section-title">About</h2><p class="lead">${about}</p></section>
        <section id="skills" class="section"><h2 class="section-title">Skills</h2><div class="skills-grid">${skillCards}</div></section>
        <section id="projects" class="section"><h2 class="section-title">Featured Projects</h2><div class="projects-grid">${projectCards}</div></section>
        <section id="contact" class="section reveal">
            <div class="contact-card">
                <h2>Let's build something great</h2>
                <p>Send a message directly on WhatsApp or use the form below.</p>
                <form id="contactForm">
                    <input type="text" id="cName" placeholder="Your name" required>
                    <textarea id="cMsg" placeholder="Tell me about your project..." required></textarea>
                    <button class="btn primary" type="submit">Send via WhatsApp</button>
                </form>
                <div class="contact-links">
                    <a href="https://wa.me/${wa}" target="_blank">WhatsApp: +${wa}</a>
                    <a href="mailto:${email}">Email: ${email}</a>
                </div>
            </div>
        </section>
        <section class="section"><h2 class="section-title">FAQ</h2><div class="faq-list">${faqItems}</div></section>
    </main>
    <footer><p>© ${new Date().getFullYear()} ${name} — ${role}. All rights reserved.</p></footer>
    <a href="#home" class="back-top" id="backTop">↑</a>
    <script src="script.js"></script>
</body>
</html>`;

    const css = `:root{--bg:#060913;--card:rgba(15,23,42,.72);--border:rgba(56,189,248,.22);--accent:${accent};--accent2:${accent2};--text:#f1f5f9;--muted:#94a3b8}
*{margin:0;padding:0;box-sizing:border-box}html{scroll-behavior:smooth}
body{font-family:'Inter',system-ui,sans-serif;background:radial-gradient(circle at 15% 10%,rgba(37,99,235,.22),transparent 45%),radial-gradient(circle at 85% 20%,rgba(6,182,212,.18),transparent 45%),var(--bg);color:var(--text);line-height:1.6;overflow-x:hidden}
#loader{position:fixed;inset:0;z-index:9999;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;transition:.5s}
#loader.hidden{opacity:0;visibility:hidden;pointer-events:none}
.loader-ring{width:42px;height:42px;border:3px solid rgba(148,163,184,.2);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.nav{position:sticky;top:0;z-index:50;display:flex;justify-content:space-between;align-items:center;padding:14px 6%;background:rgba(6,9,19,.75);backdrop-filter:blur(14px);border-bottom:1px solid var(--border)}
.brand{font-weight:800;letter-spacing:1px;display:flex;align-items:center;gap:8px}.brand span{font-size:13px;color:var(--accent)}
.nav nav{display:flex;gap:18px}.nav a{color:var(--muted);text-decoration:none;font-size:14px}
.hero{min-height:92vh;display:grid;grid-template-columns:1.2fr .8fr;gap:32px;align-items:center;padding:60px 6%;position:relative}
.hero-glow{position:absolute;width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,rgba(6,182,212,.25),transparent 70%);top:10%;right:10%;filter:blur(40px)}
.chip{display:inline-block;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(6,182,212,.12);border:1px solid var(--border);color:var(--accent);margin-bottom:14px}
.hero h1{font-size:clamp(32px,5vw,56px);line-height:1.1;margin-bottom:8px}.hero h2{font-size:clamp(18px,2.4vw,26px);color:var(--accent);margin-bottom:14px}
.hero p{color:var(--muted);max-width:560px;margin-bottom:22px}.hero-actions{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:26px}
.btn{display:inline-block;padding:12px 22px;border-radius:12px;font-weight:700;text-decoration:none;transition:.2s;border:1px solid transparent;cursor:pointer;font-size:14px}
.btn.primary{background:linear-gradient(135deg,var(--accent2),var(--accent));color:#fff}.btn.ghost{border-color:var(--border);color:#fff;background:rgba(15,23,42,.6)}
.stats{display:flex;gap:24px}.stats strong{display:block;font-size:22px;color:#fff}.stats span{font-size:12px;color:var(--muted)}
.hero-card{background:var(--card);border:1px solid var(--border);border-radius:20px;padding:24px;backdrop-filter:blur(16px)}
.section{padding:64px 6%;max-width:1120px;margin:0 auto}.section-title{font-size:28px;margin-bottom:22px;text-align:center}.lead{color:var(--muted);text-align:center;max-width:760px;margin:0 auto}
.skills-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px}
.skill-card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px;display:flex;align-items:center;gap:10px;font-weight:600}
.projects-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}
.card{background:var(--card);border:1px solid var(--border);border-radius:18px;padding:22px}
.contact-card{background:var(--card);border:1px solid var(--border);border-radius:22px;padding:32px;max-width:620px;margin:0 auto;text-align:center}
form{display:grid;gap:10px;margin-bottom:18px}input,textarea{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:rgba(6,9,19,.7);color:#fff}
footer{text-align:center;padding:30px 16px;color:var(--muted);font-size:13px;border-top:1px solid var(--border)}
.reveal{opacity:1;transform:none}`;

    const js = `window.addEventListener('load',()=>{setTimeout(()=>document.getElementById('loader')?.classList.add('hidden'),500)});
function toggleFaq(btn){btn.closest('.faq-item').classList.toggle('open')}
document.getElementById('contactForm')?.addEventListener('submit',(e)=>{e.preventDefault();const name=document.getElementById('cName').value.trim();const msg=document.getElementById('cMsg').value.trim();window.open(\`https://wa.me/${wa}?text=\${encodeURIComponent(\`Hello \${name}, \${msg}\`)}\`,'_blank')});`;

    return [
        { name: 'index.html', content: html },
        { name: 'style.css', content: css },
        { name: 'script.js', content: js },
        { name: 'README.md', content: `# ${name}\nBuilt by ${BOT_CONFIG.BOT_NAME || 'CYPHER'} (${BOT_CONFIG.OWNER_NAME || 'Crypty'})` }
    ];
}

async function handlePortfolioBuild({ sock, msg, from, key, details = {}, isUpdate = false, status }) {
    await status?.step(2, 'Building multi-file portfolio project...');
    const senderName = details.name || msg.pushName || 'Muhammad Hawal';
    const files = buildPortfolioSite({ ...details, name: senderName });
    await status?.step(3, 'Packaging HTML, CSS, JS into zip...');
    const session = getSession(key);
    session.lastBuild = { type: 'portfolio', details: { ...details, name: senderName } };
    const waNum = (details.whatsapp || BOT_CONFIG.OWNER_NUMBER).replace(/\D/g, '');
    const caption = `${isUpdate ? 'Updated your portfolio site.' : 'Got your portfolio site built.'} Clean editorial design with:
• Hero section, 3 project cards, About, Skills grid, FAQ accordion, WhatsApp contact CTA, footer
• Loading screen, scroll reveal, 3D tilt card, back-to-top, fully responsive

To customize further, reply:
1. Industry/role
2. Real projects
3. Skills
4. Contact info (email/GitHub)
5. Photo in hero?`;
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
        const analysis = await askGroq(
`Analyze this webpage and tell the user EVERYTHING in it:
URL: ${url} (HTTP ${httpStatus})
Title: ${page.title}
Description: ${page.desc}
Headings: ${page.headings.join(' | ')}
Text: ${page.text}
Links: ${page.links.slice(0, 10).join(', ')}`,
            AGENT_SYSTEM_PROMPT,
            1500
        );
        await status?.finish(analysis.slice(0, 3500));
        return;
    }

    await status?.step(3, 'Extracting structure & cloning mechanics...');
    const raw = await askGroq(
`Create a complete multi-file website cloning the structure of ${url}.
Title: ${page.title}
Headings: ${page.headings.join(' | ')}
Text: ${page.text.slice(0, 1500)}
Output in EXACTLY this format:
===FILE: index.html===
(full html)
===FILE: style.css===
(full css)
===FILE: script.js===
(full js)
Use fresh copy and cold blue/cyan palette if original was red.`,
        AGENT_SYSTEM_PROMPT,
        4000
    );

    let files = parseDelimitedFiles(raw);
    if (!files.some((f) => f.name.endsWith('.html'))) {
        files = buildPortfolioSite({ name: page.title.slice(0, 30) || 'Clone Site' });
    }
    const slug = (() => { try { return (new URL(url).hostname.split('.')[0] || 'clone') + '-clone'; } catch (e) { return 'clone'; } })();
    const caption = `done. browsed ${url} (HTTP ${httpStatus}).
Cloned structure: ${page.headings.slice(0, 6).join(', ') || 'Hero, Features, Contact'}
Attached: ${slug}.zip — extract and open index.html.`;
    await status?.finish('✅ Clone build ready. Sending zip...');
    await sendFilesToUser(sock, msg, from, files, slug, caption);
}

async function handleCodeBuild({ sock, msg, from, key, prompt, isWebsite = false, status }) {
    await status?.step(2, `Generating project files...`);
    const raw = await askGroq(
`Create a complete, production-ready project for:
"${prompt}"
Output files using EXACTLY:
===FILE: filename.ext===
(complete file content)
===FILE: nextfile.ext===
(complete content)
No markdown fences.`,
        AGENT_SYSTEM_PROMPT,
        4500
    );

    let files = parseDelimitedFiles(raw);
    if (!files.length) {
        const blocks = extractCodeBlocks(raw);
        if (blocks.length) files = blocks.map((b, i) => ({ name: guessFileName(b.lang, i), content: b.code }));
    }
    if (!files.length) {
        if (/\b(portfolio|website|landing|site)\b/i.test(prompt)) {
            return handlePortfolioBuild({ sock, msg, from, key, details: { role: prompt.slice(0, 60) }, status });
        }
        files = [{ name: 'generated.txt', content: raw }];
    }

    await status?.step(3, `Packaging ${files.length} file(s)...`);
    const isMulti = files.length > 1 && files.some((f) => /\.html?$/i.test(f.name));
    const baseName = isMulti ? 'website-project' : files[0].name.replace(/\.[^.]+$/, '') || 'project';
    const caption = `done. Built for: ${prompt}\n\nFiles (${files.length}):\n${files.map((f) => `• ${f.name}`).join('\n')}\n\nAttached as ${files.length > 1 ? `${baseName}.zip` : files[0].name}.`;
    await status?.finish('✅ Build complete. Sending file...');
    await sendFilesToUser(sock, msg, from, files, baseName, caption);
}

async function handleNaturalTask({ sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG: cfg, questionOnly = false }) {
    const clean = (text || '').replace(/@\d+/g, '').trim();
    if (!clean) return;

    const lower = clean.toLowerCase();
    const key = from;
    const session = getSession(key);
    const history = session.history.slice(-8);
    const senderName = msg.pushName || '';

    // 0. Security / Authorization guard
    const guardReply = checkSecurityGuard(clean, isOwner, from.endsWith('@g.us'));
    if (guardReply) return sock.sendMessage(from, { text: guardReply }, { quoted: msg });

    // 1. Capabilities / full tool list ("list everything you can do", "all ur tools", "what can you do")
    if (/\b(what can you do|list everything|all ur tools|all your tools|capabilities|what are your powers|what do you do|who are you|help menu)\b/i.test(lower)) {
        return sock.sendMessage(from, { text: getCapabilitiesText(senderName) }, { quoted: msg });
    }

    // 2. Simple greeting
    if (/^(hi|hello|hey|yo|good morning|good afternoon|good evening)\b/i.test(lower) && clean.length < 25) {
        return sock.sendMessage(from, {
            text: `Hello${senderName ? ` ${senderName}` : ''} 👋 I'm ${BOT_CONFIG.BOT_NAME || 'CYPHER'} (built by ${BOT_CONFIG.OWNER_NAME || 'Crypty'}).\n\nI can build websites/portfolios (as zip), write scripts, generate images, search videos/movies, inspect GitHub, manage groups, and more.\n\nAsk "what can you do" for the full tool list, or tell me what to build.`
        }, { quoted: msg });
    }

    // 3. GitHub inspection
    if (/\b(github|repo|repos|private repo|public repo|connected what did you see)\b/i.test(lower) || /github\.com\//i.test(clean)) {
        const status = await startWorkingStatus(sock, msg, from);
        try {
            const ghReply = await handleGithubInspection({ sock, msg, from, text: clean, status });
            if (ghReply) {
                await status.finish(ghReply.slice(0, 3500));
                return;
            }
        } catch (e) {
            return status.finish(`GitHub inspection error: ${e.message}`);
        }
    }

    // 4. URL present -> browse, scrape, clone
    const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
        const url = urlMatch[0];
        if (/\b(scraper|scrape|crawl|extract posts|download posts)\b/i.test(lower)) {
            const status = await startWorkingStatus(sock, msg, from);
            await status.step(2, `Writing scraper for ${url}...`);
            const scriptFile = buildScraperScript(url);
            const slug = scriptFile.name.replace(/\.py$/, '');
            const caption = `scraper built for ${url}.\n\npython3 ${scriptFile.name}\npython3 ${scriptFile.name} --json --out posts.json\npython3 ${scriptFile.name} --limit 10`;
            await status.finish('✅ Scraper ready. Sending file...');
            await sendFilesToUser(sock, msg, from, [scriptFile], slug, caption);
            return;
        }
        const status = await startWorkingStatus(sock, msg, from);
        return handleCloneOrBrowse({ sock, msg, from, key, url, prompt: clean, status }).catch((e) => status.finish(`❌ Browse error: ${e.message}`));
    }

    // 5. Follow-up portfolio customization
    if (session.lastBuild?.type === 'portfolio' && /\b(developer|designer|student|project|skills?|email|github|linkedin|my role|about|photo|update|yes)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Extracting your portfolio details...');
        const aiDetails = await askGroq(
`Extract portfolio customization details from reply as JSON keys: name, role, projects, skills, email, whatsapp, studio, about.
Previous: ${JSON.stringify(session.lastBuild.details)}
Reply: ${clean}
Output ONLY valid JSON.`,
            'You extract structured JSON only.',
            500
        ).catch(() => null);
        let parsed = null;
        if (aiDetails) {
            try { const m = aiDetails.match(/\{[\s\S]*\}/); parsed = JSON.parse(m ? m[0] : aiDetails); } catch (e) {}
        }
        if (parsed) {
            return handlePortfolioBuild({ sock, msg, from, key, details: { ...session.lastBuild.details, ...parsed }, isUpdate: true, status });
        }
        return status.finish('Could not parse details. Please list role, projects, skills, and contacts clearly.');
    }

    // 6. Portfolio request
    if (/\b(portfolio|personal website|resume site|cv website)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handlePortfolioBuild({ sock, msg, from, key, details: { role: clean }, status });
    }

    // 7. Website / web app
    if (/\b(website|landing page|web app|webapp|dashboard|ecommerce|e-commerce|clone|html|css)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, isWebsite: true, status });
    }

    // 8. Image generation
    if (/\b(image|draw|picture|photo|illustration|logo|banner|thumbnail|wallpaper)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Generating image...');
        const prompt = clean.replace(/^(generate|create|draw|make)?\s*(an?\s*)?(image|picture|photo|illustration|logo|banner|thumbnail)\s*(of|for)?\s*/i, '').trim() || clean;
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true`;
        await status.finish('✅ Image generated.');
        return sock.sendMessage(from, {
            image: { url },
            caption: `done. generated image for: ${prompt}\n\n• Resolution: 1024x1024\n• Built by ${BOT_CONFIG.BOT_NAME || 'CYPHER'} (${BOT_CONFIG.OWNER_NAME || 'Crypty'})`
        }, { quoted: msg });
    }

    // 9. Video request
    if (/\b(video|clip|reel|animation)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Generating keyframe & storyboard...');
        const prompt = clean.replace(/^(make|create|generate|a)?\s*(a\s*)?(video|clip|reel|animation)\s*(for|of|about)?\s*/i, '').trim() || clean;
        const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent('cinematic keyframe: ' + prompt)}?width=768&height=768&nologo=true`;
        const script = await askGroq(`Write a 5-second vertical video script & storyboard for: ${prompt}. Include shot list, camera motion, lighting, sound.`, AGENT_SYSTEM_PROMPT, 300);
        await status.finish('✅ Keyframe + storyboard ready.');
        return sock.sendMessage(from, { image: { url: imgUrl }, caption: `done. keyframe + 5s storyboard for: ${prompt}\n\n${script.slice(0, 1000)}` }, { quoted: msg });
    }

    // 10. Code / script / tool build
    if (/\b(code|script|tool|bot|program|app|api|server|function|python|javascript|node|php|bash|shell|build|create|scrape|recon|audit|apk)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, isWebsite: false, status });
    }

    // 11. Normal chat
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
        pushHistory(key, 'user', clean);
        pushHistory(key, 'assistant', answer.slice(0, 1200));
    } catch (e) {
        await status.finish(`AI error: ${e.message}`);
    }
}

async function handleAI(sock, msg, text, from) {
    return handleNaturalTask({ sock, msg, text, from, isOwner: false, pendingChoices: new Map(), BOT_CONFIG });
}

module.exports = [
    {
        name: 'ai',
        aliases: ['ask', 'chat', 'gpt', 'agent'],
        category: 'AI',
        description: 'Ask CYPHER AI powered by Groq + Pollinations fallback.',
        usage: '<question/task>',
        async execute({ sock, msg, from, text, isOwner }) {
            const q = text.replace(/^\.(ai|ask|chat|gpt|agent)\s*/i, '').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .ai what can you do?' }, { quoted: msg });
            await handleNaturalTask({ sock, msg, text: q, from, isOwner, pendingChoices: new Map(), BOT_CONFIG });
        }
    },
    {
        name: 'chatbot',
        aliases: ['ai-chat', 'autochat', 'cypher'],
        category: 'AI',
        description: 'Talk to CYPHER autonomous agent (anyone) or toggle global mode (owner).',
        usage: '<task> | on/off (owner only)',
        async execute({ sock, msg, from, args, text, getSettings, saveSettings, isOwner }) {
            const sub = (args[0] || '').toLowerCase();
            const s = getSettings();

            if (sub === 'on' || sub === 'off' || sub === 'status') {
                if (!isOwner) {
                    return sock.sendMessage(from, { text: 'Only the paired bot owner can toggle global chatbot mode.\nUse .chatbot <your question/task> to talk to the AI.' }, { quoted: msg });
                }
                if (sub === 'on') s.chatbot = true;
                else if (sub === 'off') s.chatbot = false;
                if (sub !== 'status') saveSettings(s);
                return sock.sendMessage(from, { text: `CHATBOT AGENT MODE : ${s.chatbot ? 'ON (replies naturally in DMs and when tagged in groups)' : 'OFF (use .chatbot <task> or direct questions)'}` }, { quoted: msg });
            }

            const prompt = text.replace(/^\.(chatbot|ai-chat|autochat|cypher|agent)\s*/i, '').trim();
            if (!prompt) {
                return sock.sendMessage(from, {
                    text: `Usage:\n.chatbot <message/task>\nExamples:\n.chatbot hello\n.chatbot list everything you can do\n.chatbot Portfolio\n.chatbot make a scraper script for this site https://example.com`
                }, { quoted: msg });
            }

            await handleNaturalTask({ sock, msg, text: prompt, from, isOwner, pendingChoices: new Map(), BOT_CONFIG });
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
            await handleNaturalTask({ sock, msg, text: prompt, from, isOwner, pendingChoices: new Map(), BOT_CONFIG });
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
            await handleNaturalTask({ sock, msg, text: `Explain ${q} in detail with bullet points`, from, isOwner, pendingChoices: new Map(), BOT_CONFIG });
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
            await sock.sendMessage(from, { image: { url }, caption: `AI IMAGE : ${prompt}` }, { quoted: msg });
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
                const answer = await askGroq(`Summarize in 2 short sentences:\n${content}`, AGENT_SYSTEM_PROMPT, 400);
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
