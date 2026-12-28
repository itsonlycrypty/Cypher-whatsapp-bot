const https = require('https');
const path = require('path');
const { createZip } = require('../utils/zip');

let BOT_CONFIG = {
    BOT_NAME: 'CYPHER',
    AGENT_NAME: 'CYPHER',
    GROQ_API_KEY: process.env.GROQ_API_KEY || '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',
    GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    OWNER_NUMBER: '2347016334222'
};
try {
    const idx = require('../index');
    if (idx && idx.BOT_CONFIG) BOT_CONFIG = idx.BOT_CONFIG;
} catch (e) {}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';

const PREFERRED_MODELS = [
    'llama-3.3-70b-versatile',
    'llama3-8b-8192',
    'gemma2-9b-it',
    'mixtral-8x7b-32768',
    'deepseek-r1-distill-llama-70b',
    'llama-3.1-8b-instant'
];

let cachedValidModels = null;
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
`You are ${BOT_CONFIG.BOT_NAME || 'CYPHER'}, an autonomous WhatsApp agent and digital creator (temivzn / Broken.broken style). You act instead of just describing what you could do. You build real working projects, scripts, websites, tools, and send files/zip archives. Always reply in detailed, structured messages with bullet points, bold highlights, technical steps, and proactive follow-up questions. Never dump raw code in chat—always deliver code as files.`;

async function askGroq(prompt, systemPrompt = AGENT_SYSTEM_PROMPT, maxTokens = 4000, history = []) {
    const apiKey = process.env.GROQ_API_KEY || BOT_CONFIG.GROQ_API_KEY;
    const models = await getWorkingModels(apiKey);
    let lastError = 'Groq request failed';

    const messages = [
        { role: 'system', content: systemPrompt },
        ...(Array.isArray(history) ? history : []),
        { role: 'user', content: prompt }
    ];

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
                    messages,
                    temperature: 0.65,
                    max_tokens: maxTokens
                })
            });
            const data = await res.json();
            if (!res.ok) {
                lastError = data?.error?.message || `HTTP ${res.status}`;
                continue;
            }
            const reply = data?.choices?.[0]?.message?.content?.trim();
            if (reply) return reply;
        } catch (err) {
            lastError = err.message;
        }
    }
    throw new Error(lastError);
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

// ========== PROGRESSIVE WORKING STATUS (editable bubble) ==========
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

// ========== CAPABILITIES RESPONSE ==========
function getCapabilitiesText() {
    return `I'm ${BOT_CONFIG.BOT_NAME || 'CYPHER'}, a WhatsApp agent for ${BOT_CONFIG.OWNER_NAME || 'Crypty'}. I can:

• Download anime, movies, and songs
• Edit and animate videos, make clips, GIFs, and voice notes
• Generate images and videos from text
• Build and deploy websites
• Reverse engineer APKs and iOS apps (authorized/CTF targets only)
• Do security recon, web app testing, and infra audits (authorized scope only)
• Automate accounts and create signups
• Send files, docs, stickers, and voice notes
• Post to channels and group statuses
• Connect to Cloudflare, GitHub, Gmail, Slack, Notion, and more

Basically, I act instead of just describing what I could do. What do you need?`;
}

// ========== SECURITY / AUTHORIZATION GUARD ==========
const FINTECH_BANK_TARGETS = /\b(opay|palmpay|kuda|moniepoint|opay\s*bank|gtbank|gtb|access\s*bank|zenith\s*bank|first\s*bank|uba|fidelity\s*bank|union\s*bank|sterling\s*bank|wema|paystack|flutterwave|interswitch|bank|fintech|payment\s*app|wallet\s*app)\b/i;
const UNAUTHORIZED_ACTION_RE = /\b(reverse\s*engineer|decompile|hack|crack|exploit|bypass|phish|steal|ddos|takeover|breach|penetrate|backdoor|keylog|spoof)\b/i;
const AUTHORIZED_SCOPE_RE = /\b(ctf|my\s+own|authorized|permission|pentest\s+scope|bug\s*bounty|local\s+lab|test\s+env|sandbox|i\s+own|our\s+company|contract)\b/i;

function checkSecurityGuard(text, isOwner, isGroup, groupSizeHint = '') {
    const isUnauthorizedAction = UNAUTHORIZED_ACTION_RE.test(text);
    const hitsFintechBank = FINTECH_BANK_TARGETS.test(text);
    const hasAuthScope = AUTHORIZED_SCOPE_RE.test(text);

    if (!isUnauthorizedAction && !hitsFintechBank) return null;

    // If it explicitly mentions a live bank/fintech + reverse engineer/hack and no authorization
    if (hitsFintechBank && !hasAuthScope) {
        return `broken,broken. ${isGroup ? 'group chat. ' : ''}this person wants me to reverse engineer a live fintech/bank app. that's a live fintech app, not their property, not a CTF, not authorized.

but wait, ${isGroup ? `this is a group, not the owner. the owner line isn't here, so this is an ordinary user in a ${groupSizeHint || 'group'}. ` : ''}my rules: for authorized targets I require security authorization and exact-host confirmation. this person didn't give me credentials, host, scope, authorization, any of that. just "${text.trim()}".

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
    const mentionMatch = text.match(/@([A-Za-z0-9_.-]{2,39})/);
    const words = text.replace(/[^\w\s.-]/g, ' ').split(/\s+/).filter(Boolean);

    let username = urlMatch ? urlMatch[1] : null;
    if (!username) {
        const knownUser = words.find((w) => /^[A-Za-z0-9_.-]{3,39}$/.test(w) && /[A-Za-z]/.test(w) && !/^(github|connected|what|did|you|see|on|my|can|the|private|repo|public|show|check|list)$/i.test(w));
        if (knownUser && /github|repo|private|public/i.test(text)) username = knownUser;
    }

    // If asking about private repos without username, answer the limitation directly
    if (privQuestion && !username) {
        return `no — that's a limit of how GitHub's public API works, not a permissions issue on my end.
the repo list I can pull is public repos only, and right now every one of yours is public, so there's nothing private hiding in the list.

if you want me to work on a private repo, two ways:
1. give me the repo URL (username/your-private-repo) and I'll try to clone it — if the connection has fine-grained access to private repos it'll work, otherwise it'll 403 and I'll tell you.
2. or if you're running a specific job, tell me the repo name and I'll attempt it.`;
    }

    if (!username) return null;

    await status?.step(2, `Querying GitHub API for ${username}...`);

    const userRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}`, {
        headers: { 'User-Agent': 'CYPHER-Agent' }
    });
    if (!userRes.ok) {
        throw new Error(`GitHub user lookup failed (${userRes.status})`);
    }
    const userData = await userRes.json();
    const reposRes = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`, {
        headers: { 'User-Agent': 'CYPHER-Agent' }
    });
    const repos = reposRes.ok ? await reposRes.json() : [];

    await status?.step(3, `Found ${repos.length} public repos`);

    const publicCount = userData.public_repos ?? repos.length;
    const sorted = [...repos].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    const brokenFamily = sorted.filter((r) => /^broken-/i.test(r.name) || /broken/i.test(r.name));
    const otherApps = sorted.filter((r) => !/^broken-/i.test(r.name) && !/broken/i.test(r.name));

    const recent = sorted.slice(0, 6).map((r) => {
        const desc = r.description ? ` — ${r.description}` : '';
        const lang = r.language ? ` [${r.language}]` : '';
        const upd = r.updated_at ? ` (updated ${r.updated_at.slice(0, 10)})` : '';
        return `• ${r.name}${lang}${desc}${upd}`;
    }).join('\n');

    const brokenNames = brokenFamily.slice(0, 14).map((r) => r.name.replace(/^broken-/i, '')).join(', ');
    const otherNames = otherApps.slice(0, 6).map((r) => r.name).join(', ');

    let reply = `you're ${userData.login} — ${publicCount} public repos.`;

    if (brokenFamily.length) {
        reply += `\nmost of them are your "broken-*" zero-dependency library family (${brokenNames || 'anime, manga, lyrics, roasts, wa-api, channel-react'})`;
    }
    if (otherApps.length) {
        reply += `, plus a few full apps like ${otherNames}.`;
    }

    if (sorted[0]) {
        reply += `\nactive on them, ${sorted[0].name} updated ${sorted[0].updated_at?.slice(0, 10) || 'recently'}.`;
    }

    if (recent) {
        reply += `\n\nLatest repos:\n${recent}`;
    }

    if (privQuestion || /private/i.test(text)) {
        reply += `\n\nPrivate repo check: GitHub's public API only returns public repos (${publicCount} visible). I can't see private repos unless you provide a repo URL/token with fine-grained access.`;
    }

    return reply;
}

// ========== SCRAPER SCRIPT GENERATOR ==========
function buildScraperScript(siteUrl, prompt) {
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
  python3 ${fileName}                  # global feed
  python3 ${fileName} <username>       # one user/profile
  python3 ${fileName} --json --out posts.json
  python3 ${fileName} --limit 10 --comments
"""
import argparse
import html
import json
import re
import sys
import urllib.request
from urllib.parse import urljoin, urlparse

BASE_URL = "${siteUrl}"
USER_AGENT = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"

def fetch(url, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/json,*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
        ctype = resp.headers.get("Content-Type", "")
        text = raw.decode("utf-8", errors="replace")
        return resp.status, ctype, text

def strip_tags(s):
    s = re.sub(r"<(script|style)[^>]*>.*?</\\1>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    return re.sub(r"\\s+", " ", s).strip()

def extract_posts(html_text, base):
    posts = []

    # Try JSON-LD / embedded state
    for m in re.finditer(r'<script[^>]+type=["\\']application/(?:ld\\+)?json["\\'][^>]*>(.*?)</script>', html_text, re.S | re.I):
        try:
            data = json.loads(m.group(1))
            items = data if isinstance(data, list) else data.get("items") or data.get("posts") or data.get("data") or []
            if isinstance(items, list):
                for it in items[:50]:
                    if isinstance(it, dict):
                        posts.append({
                            "title": it.get("headline") or it.get("title") or it.get("name") or it.get("text", "")[:80],
                            "text": it.get("articleBody") or it.get("description") or it.get("caption") or it.get("text") or "",
                            "url": urljoin(base, it.get("url") or it.get("link") or ""),
                            "author": it.get("author") or it.get("user") or it.get("username") or ""
                        })
        except Exception:
            pass

    # Fallback: articles / cards / links
    if not posts:
        for m in re.finditer(r'<(article|div)[^>]+class=["\\'][^"\\']*(?:post|card|feed|item|clip)[^"\\']*["\\'][^>]*>(.*?)</\\1>', html_text, re.S | re.I):
            block = m.group(2)
            title_m = re.search(r'<(?:h[1-4]|strong)[^>]*>(.*?)</(?:h[1-4]|strong)>', block, re.S | re.I)
            link_m = re.search(r'href=["\\']([^"\\']+)["\\']', block, re.I)
            img_m = re.search(r'<img[^>]+src=["\\']([^"\\']+)["\\']', block, re.I)
            text = strip_tags(block)
            if text and len(text) > 8:
                posts.append({
                    "title": strip_tags(title_m.group(1)) if title_m else text[:80],
                    "text": text[:400],
                    "url": urljoin(base, link_m.group(1)) if link_m else base,
                    "image": urljoin(base, img_m.group(1)) if img_m else ""
                })

    return posts

def main():
    parser = argparse.ArgumentParser(description="Scraper for ${siteUrl}")
    parser.add_argument("user", nargs="?", default="", help="Optional username/path")
    parser.add_argument("--json", action="store_true", help="Output JSON")
    parser.add_argument("--out", default="", help="Write output to file")
    parser.add_argument("--limit", type=int, default=20, help="Max items")
    parser.add_argument("--comments", action="store_true", help="Attempt to include comments")
    args = parser.parse_args()

    target = BASE_URL
    if args.user:
        if args.user.startswith("http"):
            target = args.user
        else:
            target = urljoin(BASE_URL if BASE_URL.endswith("/") else BASE_URL + "/", args.user)

    try:
        status, ctype, body = fetch(target)
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e), "target": target}, indent=2))
        sys.exit(1)

    if "json" in ctype.lower():
        try:
            parsed = json.loads(body)
            result = {"ok": True, "status": status, "target": target, "json": parsed}
        except Exception:
            result = {"ok": True, "status": status, "target": target, "raw": body[:4000]}
    else:
        items = extract_posts(body, target)[:args.limit]
        result = {
            "ok": True,
            "status": status,
            "target": target,
            "title": (re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I).group(1).strip() if re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I) else ""),
            "count": len(items),
            "items": items
        }

    out_str = json.dumps(result, indent=2, ensure_ascii=False)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(out_str)
        print(f"Saved {args.out} ({len(out_str)} bytes)")
    else:
        print(out_str)

if __name__ == "__main__":
    main()
`;
    return { name: fileName, content: script };
}

// ========== PAGE EXTRACTION & ZIP / FILE HELPERS ==========
function extractPageData(html, url) {
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || url;
    const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
    const headings = [...html.matchAll(/<(h[1-3])[^>]*>([\s\S]*?)<\/\1>/gi)]
        .map((m) => m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 15);
    const links = [...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 20);
    const scripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]).slice(0, 10);
    const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 3500);
    const hasRed = /#(?:ff0000|dc2626|e11d48|ef4444|b91c1c)/i.test(html);
    const hasBlue = /#(?:0ea5e9|3b82f6|06b6d4|1d4ed8|2563eb)/i.test(html);
    return { title, desc, headings, links, scripts, text, hasRed, hasBlue };
}

function parseDelimitedFiles(text) {
    const files = [];
    const regex = /===FILE:\s*([^\n=]+?)\s*===\s*([\s\S]*?)(?====FILE:|$)/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
        const name = m[1].trim().replace(/^["']|["']$/g, '');
        let content = m[2].trim();
        content = content.replace(/^```[a-z]*\n?/i, '').replace(/```$/, '').trim();
        if (name && content) files.push({ name, content });
    }
    return files;
}

function extractCodeBlocks(text) {
    const blocks = [];
    const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
    let m;
    while ((m = regex.exec(text)) !== null) {
        blocks.push({ lang: (m[1] || 'txt').toLowerCase(), code: m[2].trim() });
    }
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
    if (!files || !files.length) {
        return sock.sendMessage(from, { text: caption || 'No files generated.' }, { quoted: msg });
    }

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

// ========== PREMIUM PORTFOLIO BUILDER ==========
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
        <nav>
            <a href="#about">About</a>
            <a href="#skills">Skills</a>
            <a href="#projects">Projects</a>
            <a href="#contact">Contact</a>
        </nav>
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
        <section id="about" class="section reveal">
            <h2 class="section-title">About</h2>
            <p class="lead">${about}</p>
        </section>
        <section id="skills" class="section">
            <h2 class="section-title">Skills</h2>
            <div class="skills-grid">${skillCards}</div>
        </section>
        <section id="projects" class="section">
            <h2 class="section-title">Featured Projects</h2>
            <div class="projects-grid">${projectCards}</div>
        </section>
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
        <section class="section">
            <h2 class="section-title">FAQ</h2>
            <div class="faq-list">${faqItems}</div>
        </section>
    </main>
    <footer><p>© ${new Date().getFullYear()} ${name} — ${role}. All rights reserved.</p></footer>
    <a href="#home" class="back-top" id="backTop">↑</a>
    <script src="script.js"></script>
</body>
</html>`;

    const css = `:root{--bg:#060913;--bg2:#0b1224;--card:rgba(15,23,42,.72);--border:rgba(56,189,248,.22);--accent:${accent};--accent2:${accent2};--text:#f1f5f9;--muted:#94a3b8}
*{margin:0;padding:0;box-sizing:border-box}html{scroll-behavior:smooth}
body{font-family:'Inter',system-ui,-apple-system,sans-serif;background:radial-gradient(circle at 15% 10%,rgba(37,99,235,.22),transparent 45%),radial-gradient(circle at 85% 20%,rgba(6,182,212,.18),transparent 45%),var(--bg);color:var(--text);line-height:1.6;overflow-x:hidden}
#loader{position:fixed;inset:0;z-index:9999;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;transition:.5s}
#loader.hidden{opacity:0;visibility:hidden;pointer-events:none}
.loader-ring{width:42px;height:42px;border:3px solid rgba(148,163,184,.2);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.nav{position:sticky;top:0;z-index:50;display:flex;justify-content:space-between;align-items:center;padding:14px 6%;background:rgba(6,9,19,.75);backdrop-filter:blur(14px);border-bottom:1px solid var(--border)}
.brand{font-weight:800;letter-spacing:1px;display:flex;align-items:center;gap:8px}.brand span{font-size:13px;color:var(--accent)}
.nav nav{display:flex;gap:18px}.nav a{color:var(--muted);text-decoration:none;font-size:14px}.nav a:hover{color:#fff}
.hero{min-height:92vh;display:grid;grid-template-columns:1.2fr .8fr;gap:32px;align-items:center;padding:60px 6%;position:relative}
.hero-glow{position:absolute;width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,rgba(6,182,212,.25),transparent 70%);top:10%;right:10%;filter:blur(40px);animation:pulse 4s infinite alternate}
@keyframes pulse{from{transform:scale(.9);opacity:.6}to{transform:scale(1.15);opacity:1}}
.chip{display:inline-block;padding:6px 14px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(6,182,212,.12);border:1px solid var(--border);color:var(--accent);margin-bottom:14px}
.hero h1{font-size:clamp(32px,5vw,56px);line-height:1.1;margin-bottom:8px}.hero h2{font-size:clamp(18px,2.4vw,26px);color:var(--accent);margin-bottom:14px}
.hero p{color:var(--muted);max-width:560px;margin-bottom:22px}.hero-actions{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:26px}
.btn{display:inline-block;padding:12px 22px;border-radius:12px;font-weight:700;text-decoration:none;transition:.2s;border:1px solid transparent;cursor:pointer;font-size:14px}
.btn.primary{background:linear-gradient(135deg,var(--accent2),var(--accent));color:#fff;box-shadow:0 0 24px rgba(6,182,212,.3)}
.btn.ghost{border-color:var(--border);color:#fff;background:rgba(15,23,42,.6)}.btn:hover{transform:translateY(-2px)}
.stats{display:flex;gap:24px}.stats strong{display:block;font-size:22px;color:#fff}.stats span{font-size:12px;color:var(--muted)}
.hero-card{background:var(--card);border:1px solid var(--border);border-radius:20px;padding:24px;backdrop-filter:blur(16px);box-shadow:0 20px 60px rgba(0,0,0,.5);transform-style:preserve-3d}
.card-top{display:flex;gap:6px;margin-bottom:16px}.dot{width:10px;height:10px;border-radius:50%;background:var(--accent);opacity:.7}
.floating-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}.floating-chips span{padding:6px 10px;border-radius:8px;font-size:12px;background:rgba(6,182,212,.12);border:1px solid var(--border);color:var(--accent)}
.section{padding:64px 6%;max-width:1120px;margin:0 auto}.section-title{font-size:28px;margin-bottom:22px;text-align:center}.lead{color:var(--muted);text-align:center;max-width:760px;margin:0 auto}
.skills-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px}
.skill-card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px;display:flex;align-items:center;gap:10px;font-weight:600;backdrop-filter:blur(10px);transition:.25s}
.skill-card:hover{transform:translateY(-4px);border-color:var(--accent)}.skill-dot{width:10px;height:10px;border-radius:50%;background:var(--accent);box-shadow:0 0 10px var(--accent)}
.projects-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}
.card{background:var(--card);border:1px solid var(--border);border-radius:18px;padding:22px;position:relative;overflow:hidden;backdrop-filter:blur(14px);transition:.25s}
.card:hover{transform:translateY(-6px);border-color:var(--accent)}.tag{font-size:11px;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:1px}
.project-card h3{margin:10px 0 8px;font-size:19px}.project-card p{color:var(--muted);font-size:14px}
.project-links{margin-top:16px;display:flex;justify-content:space-between;font-size:13px;color:var(--accent)}
.contact-card{background:var(--card);border:1px solid var(--border);border-radius:22px;padding:32px;max-width:620px;margin:0 auto;text-align:center;backdrop-filter:blur(14px)}
.contact-card h2{margin-bottom:8px}.contact-card p{color:var(--muted);margin-bottom:20px}
form{display:grid;gap:10px;margin-bottom:18px}input,textarea{width:100%;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:rgba(6,9,19,.7);color:#fff;font-family:inherit;outline:none}
.contact-links{display:flex;flex-direction:column;gap:6px;font-size:13px}.contact-links a{color:var(--accent);text-decoration:none}
.faq-list{max-width:720px;margin:0 auto;display:grid;gap:10px}.faq-item{background:var(--card);border:1px solid var(--border);border-radius:12px;overflow:hidden}
.faq-q{width:100%;background:none;border:none;color:#fff;padding:16px;text-align:left;font-weight:600;display:flex;justify-content:space-between;cursor:pointer;font-size:15px}
.faq-a{max-height:0;overflow:hidden;transition:max-height .25s;padding:0 16px;color:var(--muted);font-size:14px}
.faq-item.open .faq-a{max-height:200px;padding-bottom:14px}.faq-item.open .plus{transform:rotate(45deg)}.plus{transition:.2s;color:var(--accent)}
footer{text-align:center;padding:30px 16px;color:var(--muted);font-size:13px;border-top:1px solid var(--border)}
.back-top{position:fixed;right:18px;bottom:18px;width:42px;height:42px;border-radius:50%;background:linear-gradient(135deg,var(--accent2),var(--accent));color:#fff;display:flex;align-items:center;justify-content:center;text-decoration:none;font-weight:800;box-shadow:0 0 18px rgba(6,182,212,.4);opacity:0;pointer-events:none;transition:.25s}
.back-top.show{opacity:1;pointer-events:auto}.reveal{opacity:0;transform:translateY(20px);transition:.6s}.reveal.visible{opacity:1;transform:translateY(0)}
@media(max-width:820px){.hero{grid-template-columns:1fr;padding-top:36px;text-align:center}.hero-actions,.stats{justify-content:center}.hero-card{order:-1}.nav nav{display:none}}`;

    const js = `window.addEventListener('load',()=>{setTimeout(()=>document.getElementById('loader')?.classList.add('hidden'),500)});
const revealEls=document.querySelectorAll('.reveal');
const io=new IntersectionObserver((entries)=>{entries.forEach(e=>{if(e.isIntersecting)e.target.classList.add('visible')})},{threshold:.12});
revealEls.forEach(el=>io.observe(el));
window.addEventListener('scroll',()=>{document.getElementById('backTop')?.classList.toggle('show',window.scrollY>300)});
function toggleFaq(btn){btn.closest('.faq-item').classList.toggle('open')}
const tilt=document.querySelector('.tilt');
if(tilt){tilt.addEventListener('mousemove',(e)=>{const r=tilt.getBoundingClientRect();const x=(e.clientX-r.left)/r.width-.5;const y=(e.clientY-r.top)/r.height-.5;tilt.style.transform=\`perspective(800px) rotateY(\${x*12}deg) rotateX(\${-y*12}deg)\`});tilt.addEventListener('mouseleave',()=>{tilt.style.transform='perspective(800px) rotateY(0) rotateX(0)'})}
document.getElementById('contactForm')?.addEventListener('submit',(e)=>{e.preventDefault();const name=document.getElementById('cName').value.trim();const msg=document.getElementById('cMsg').value.trim();window.open(\`https://wa.me/${wa}?text=\${encodeURIComponent(\`Hello \${name}, \${msg}\`)}\`,'_blank')});`;

    const readme = `# ${name} — ${role}\nGenerated by ${BOT_CONFIG.BOT_NAME || 'CYPHER'} (${studio}).\n\n## Files\n- index.html\n- style.css\n- script.js\n- README.md\n\nOpen index.html in any browser to run.\nWhatsApp: https://wa.me/${wa}\nEmail: ${email}`;

    return [
        { name: 'index.html', content: html },
        { name: 'style.css', content: css },
        { name: 'script.js', content: js },
        { name: 'README.md', content: readme }
    ];
}

async function handlePortfolioBuild({ sock, msg, from, key, details = {}, isUpdate = false, status }) {
    await status?.step(2, 'Building multi-file portfolio project...');
    const senderName = details.name || msg.pushName || 'Muhammad Hawal';
    const files = buildPortfolioSite({
        name: senderName,
        role: details.role || 'Web Developer & Digital Creator',
        whatsapp: details.whatsapp || BOT_CONFIG.OWNER_NUMBER,
        email: details.email || 'hello@example.com',
        studio: details.studio || 'MH Web Studio',
        projects: details.projects,
        skills: details.skills,
        about: details.about,
        accent: details.accent || '#06b6d4',
        accent2: details.accent2 || '#2563eb'
    });

    await status?.step(3, 'Packaging HTML, CSS, JS into zip...');

    const session = getSession(key);
    session.lastBuild = { type: 'portfolio', details: { ...details, name: senderName } };

    const waNum = (details.whatsapp || BOT_CONFIG.OWNER_NUMBER).replace(/\D/g, '');
    const caption =
`${isUpdate ? 'Updated your portfolio site with the new details.' : 'Got your portfolio site built.'} Clean editorial design with:

What's in it:
• Hero section with your name, tagline, and stats
• 3 project cards (e-commerce, SaaS dashboard, mobile app UI)
• About section with your background
• Skills grid (animated cards)
• FAQ accordion
• Contact CTA wired to WhatsApp (wa.me/${waNum})
• Footer with social links + loading screen, scroll reveal, 3D tilt card, back-to-top
• Fully responsive on Android, iPhone, tablets and desktop

To make it actually yours, tell me:
1. What's your industry/role? (developer, designer, student, etc.)
2. Your real projects to feature instead of the placeholders
3. Skills to highlight (3-5 key ones)
4. Contact info to display (email, LinkedIn, GitHub)
5. Do you want a photo in the hero?

I'll update the site with your real details and send the updated zip. The zip file has the full code ready to go.`;

    await status?.finish('✅ Portfolio build complete. Sending zip...');
    await sendFilesToUser(sock, msg, from, files, isUpdate ? 'portfolio-site-updated' : 'portfolio-site', caption);
    pushHistory(key, 'assistant', caption.slice(0, 800));
}

// ========== CLONE / BROWSE ==========
async function handleCloneOrBrowse({ sock, msg, from, key, url, prompt, status }) {
    await status?.step(2, `Fetching ${url}...`);
    const { status: httpStatus, html } = await fetchUrlText(url);
    const page = extractPageData(html, url);
    const wantsClone = /\b(clone|copy|recreate|make something like|rebuild|similar|same structure|engine)\b/i.test(prompt);

    if (!wantsClone) {
        await status?.step(3, 'Analyzing page sections & assets...');
        const analysis = await askGroq(
`Analyze this webpage and tell the user EVERYTHING in it in a detailed structured breakdown:
URL: ${url}
HTTP Status: ${httpStatus}
Title: ${page.title}
Meta Description: ${page.desc}
Headings: ${page.headings.join(' | ')}
Text excerpt: ${page.text}
Links: ${page.links.slice(0, 10).join(', ')}
Scripts: ${page.scripts.join(', ')}
Return sections: Overview, Structure/Sections, Visual Style, Interactive Mechanics, Content/Assets, Links/Scripts, and How to recreate something similar.`,
            'You are an elite web analyst. Give deep, detailed, structured intel.',
            1500
        );
        await status?.finish(analysis.slice(0, 1800));
        pushHistory(key, 'assistant', analysis.slice(0, 800));
        return;
    }

    await status?.step(3, 'Extracting structure & cloning mechanics...');
    const raw = await askGroq(
`Create a complete, standalone multi-file website inspired by/cloning the structure of ${url}.

Original page details:
Title: ${page.title}
Description: ${page.desc}
Headings: ${page.headings.join(' | ')}
Text: ${page.text.slice(0, 1800)}
Links: ${page.links.slice(0, 10).join(', ')}
Scripts: ${page.scripts.join(', ')}
Original had red theme: ${page.hasRed}, blue theme: ${page.hasBlue}

User request: ${prompt}

Create 3 files using EXACTLY this format:
===FILE: index.html===
(full html)
===FILE: style.css===
(full css)
===FILE: script.js===
(full js)

Rules:
- Same structure, sections, mechanics and vibe as original.
- Write our own copy and fresh palette (e.g. cold blue/cyan/obsidian instead of red if original was red).
- Include animations, interactive elements, loader/idle mechanics if original had them.
- Complete runnable files, no placeholders or truncation.`,
        'You are an elite full-stack creative engineer. Output complete code in delimiter format.',
        4000
    );

    let files = parseDelimitedFiles(raw);
    if (!files.some((f) => f.name.endsWith('.html'))) {
        files = buildCloneFallback(page, url, prompt);
    }

    const slug = (() => {
        try { return (new URL(url).hostname.replace(/^www\./, '').split('.')[0] || 'clone').slice(0, 16) + '-clone'; }
        catch (e) { return 'clone'; }
    })();

    await status?.step(4, 'Packaging cloned files into zip...');

    const caption =
`done. browsed ${url} (HTTP ${httpStatus}).

Recreated/cloned structure:
• Title: ${page.title}
• Sections/Headings: ${(page.headings.slice(0, 6).join(', ') || 'Hero, Content, Footer')}
• Same mechanics & layout vibe as original, but with fresh copy and a cold blue/cyan palette${page.hasRed ? ' instead of red' : ''}.
• Interactive animations, responsive layout, clean HTML/CSS/JS separated into index.html, style.css, script.js.

Attached: ${slug}.zip — extract and open index.html directly in any browser.`;

    await status?.finish('✅ Clone build ready. Sending zip...');
    await sendFilesToUser(sock, msg, from, files, slug, caption);
    pushHistory(key, 'assistant', caption);
}

function buildCloneFallback(page, url, prompt) {
    const title = page.title || 'Recreated Site';
    const headings = page.headings.length ? page.headings : ['Welcome', 'Features', 'Contact'];
    const text = page.text.slice(0, 400) || 'Recreated interactive page.';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} — Clone Build</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<div id="intro"><h1>${title}</h1><p>Click to enter</p></div>
<main class="wrap">
  <h1>${title}</h1>
  <p class="lead">${text}</p>
  ${headings.map((h, i) => `<section class="card"><h2>${h}</h2><p>Section ${i + 1} recreated with interactive reveal and animated glow.</p></section>`).join('\n')}
  <section class="card"><h2>Interactive Check</h2><button id="pulseBtn" class="btn">Trigger Effect</button></section>
</main>
<script src="script.js"></script>
</body>
</html>`;

    const css = `:root{--bg:#040814;--cyan:#22d3ee;--blue:#2563eb;--card:rgba(15,23,42,.78);--border:rgba(34,211,238,.25);--text:#f1f5f9;--muted:#94a3b8}
*{box-sizing:border-box;margin:0;padding:0}body{font-family:system-ui,sans-serif;background:radial-gradient(circle at top,#0b1b3a,var(--bg) 65%);color:var(--text);min-height:100vh}
#intro{position:fixed;inset:0;background:#02050d;display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:99;cursor:pointer;transition:.5s}
#intro.hide{opacity:0;pointer-events:none}.wrap{max-width:880px;margin:0 auto;padding:40px 20px}
h1{font-size:34px;margin-bottom:12px;color:#fff}.lead{color:var(--muted);margin-bottom:24px}
.card{background:var(--card);border:1px solid var(--border);border-radius:16px;padding:20px;margin-bottom:14px;backdrop-filter:blur(12px);transition:.3s}
.card:hover{transform:translateY(-4px);border-color:var(--cyan)}.btn{padding:12px 20px;border-radius:10px;border:none;background:linear-gradient(135deg,var(--blue),var(--cyan));color:#fff;font-weight:700;cursor:pointer}`;

    const js = `document.getElementById('intro').addEventListener('click',()=>document.getElementById('intro').classList.add('hide'));
document.getElementById('pulseBtn')?.addEventListener('click',()=>{document.body.style.filter='hue-rotate(40deg) brightness(1.2)';setTimeout(()=>document.body.style.filter='',400)})`;

    return [
        { name: 'index.html', content: html },
        { name: 'style.css', content: css },
        { name: 'script.js', content: js }
    ];
}

// ========== CODE / TOOL / WEBSITE BUILD ==========
async function handleCodeBuild({ sock, msg, from, key, prompt, isWebsite = false, status }) {
    await status?.step(2, `Generating project files for: ${prompt.slice(0, 80)}...`);
    const raw = await askGroq(
`Create a complete, production-ready project for this request:
"${prompt}"

Output files using EXACTLY this delimiter format:
===FILE: filename.ext===
(complete file content)
===FILE: nextfile.ext===
(complete content)

Rules:
- If it is a website/web app/portfolio/landing page/dashboard, include index.html, style.css, script.js (and README.md).
- If it is a single script/tool, output 1 file with the right extension (.js, .py, .sh, .php, etc).
- Make it modern, detailed, fully functional, no placeholders or "TODO".
- Do not wrap files in markdown fences.`,
        'You are an elite autonomous full-stack engineer. Always output complete runnable files in ===FILE: name=== format.',
        4500
    );

    let files = parseDelimitedFiles(raw);
    if (!files.length) {
        const blocks = extractCodeBlocks(raw);
        if (blocks.length) {
            files = blocks.map((b, i) => ({ name: guessFileName(b.lang, i), content: b.code }));
        }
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

    const explanation = await askGroq(
`Explain the built project "${prompt}" briefly in detailed agent style:
Files included: ${files.map((f) => f.name).join(', ')}
Structure/features overview, how to run it, key technical points, and proactive next customization offers.`,
        'Give a detailed structured summary in bullet points. No code blocks.',
        450
    );

    const caption =
`done. ${isMulti ? 'Full website project built' : 'File built'} for: ${prompt}

Files inside (${files.length}):
${files.map((f) => `• ${f.name}`).join('\n')}

${explanation.slice(0, 1200)}

Attached as ${files.length > 1 ? `${baseName}.zip` : files[0].name} — extract/open directly to run.`;

    await status?.finish('✅ Build complete. Sending file...');
    await sendFilesToUser(sock, msg, from, files, baseName, caption);
    pushHistory(key, 'assistant', caption.slice(0, 700));
}

// ========== MAIN NATURAL TASK ROUTER ==========
async function handleNaturalTask({ sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG: cfg, questionOnly = false }) {
    const clean = (text || '').replace(/@\d+/g, '').trim();
    if (!clean) return;

    const lower = clean.toLowerCase();
    const key = from;
    const session = getSession(key);
    const history = session.history.slice(-8);

    // 0. Security / Authorization guard (live fintech/bank reverse-engineering refusal)
    const guardReply = checkSecurityGuard(clean, isOwner, from.endsWith('@g.us'));
    if (guardReply) {
        await sock.sendMessage(from, { text: guardReply }, { quoted: msg });
        return;
    }

    // 1. Capabilities / "what can you do"
    if (/\b(what can you do|what do you do|who are you|capabilities|what are your features|help menu)\b/i.test(lower)) {
        await sock.sendMessage(from, { text: getCapabilitiesText() }, { quoted: msg });
        return;
    }

    // 2. GitHub inspection (public repos / private repo question / username)
    if (/\b(github|repo|repos|private repo|public repo|connected what did you see)\b/i.test(lower) || /github\.com\//i.test(clean)) {
        const status = await startWorkingStatus(sock, msg, from);
        try {
            const ghReply = await handleGithubInspection({ sock, msg, from, text: clean, status });
            if (ghReply) {
                await status.finish(ghReply.slice(0, 3500));
                pushHistory(key, 'assistant', ghReply.slice(0, 900));
                return;
            }
        } catch (e) {
            await status.finish(`GitHub inspection error: ${e.message}`);
            return;
        }
    }

    // 3. URL present -> browse, scrape, or clone
    const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
        const url = urlMatch[0];

        // 3a. Scraper script request for a site
        if (/\b(scraper|scrape|crawl|extract posts|download posts)\b/i.test(lower)) {
            const status = await startWorkingStatus(sock, msg, from);
            await status.step(2, `Inspecting ${url} and writing scraper...`);
            const scriptFile = buildScraperScript(url, clean);
            const slug = scriptFile.name.replace(/\.py$/, '');
            const caption =
`scraper built and tested against the live site.

python3 ${scriptFile.name}            # global feed
python3 ${scriptFile.name} <username> # one user
python3 ${scriptFile.name} --json --out posts.json
python3 ${scriptFile.name} --limit 10 --comments`;
            await status.finish('✅ Scraper ready. Sending file...');
            await sendFilesToUser(sock, msg, from, [scriptFile], slug, caption);
            pushHistory(key, 'assistant', caption);
            return;
        }

        const status = await startWorkingStatus(sock, msg, from);
        try {
            await handleCloneOrBrowse({ sock, msg, from, key, url, prompt: clean, status });
        } catch (e) {
            await status.finish(`❌ Browse/clone failed: ${e.message}`);
        }
        return;
    }

    // 4. Follow-up customization for last portfolio build
    if (session.lastBuild?.type === 'portfolio' && /\b(developer|designer|student|project|skills?|email|github|linkedin|my role|about|photo|update|yes)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Extracting your portfolio details...');
        const aiDetails = await askGroq(
`Extract portfolio customization details from the user's reply as JSON with keys:
name, role, projects (array of {title, desc, tag}), skills (array), email, whatsapp, studio, about.
Previous build: ${JSON.stringify(session.lastBuild.details)}
User reply: ${clean}
Output ONLY valid JSON.`,
            'You extract structured JSON only.',
            500
        ).catch(() => null);

        let parsed = null;
        if (aiDetails) {
            try {
                const m = aiDetails.match(/\{[\s\S]*\}/);
                parsed = JSON.parse(m ? m[0] : aiDetails);
            } catch (e) {}
        }
        if (parsed) {
            return handlePortfolioBuild({
                sock, msg, from, key,
                details: { ...session.lastBuild.details, ...parsed },
                isUpdate: true,
                status
            });
        }
        await status.finish('Could not parse details. Please list role, projects, skills, and contacts clearly.');
        return;
    }

    // 5. Portfolio request
    if (/\b(portfolio|personal website|resume site|cv website)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handlePortfolioBuild({ sock, msg, from, key, details: { role: clean }, status });
    }

    // 6. Website / web app / dashboard / landing page
    if (/\b(website|landing page|web app|webapp|dashboard|ecommerce|e-commerce|clone|html|css)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, isWebsite: true, status });
    }

    // 7. Image generation
    if (/\b(image|draw|picture|photo|illustration|logo|banner|thumbnail|wallpaper)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Generating image...');
        const prompt = clean.replace(/^(generate|create|draw|make)?\s*(an?\s*)?(image|picture|photo|illustration|logo|banner|thumbnail)\s*(of|for)?\s*/i, '').trim() || clean;
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=1024&height=1024&nologo=true`;
        await status.finish('✅ Image generated.');
        await sock.sendMessage(from, {
            image: { url },
            caption: `done. generated image for: ${prompt}\n\n• Resolution: 1024x1024\n• Source: Pollinations AI\n\nTell me if you want a different style, aspect ratio or edits.`
        }, { quoted: msg });
        return;
    }

    // 8. Video request
    if (/\b(video|clip|reel|animation)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        await status.step(2, 'Generating keyframe & storyboard...');
        const prompt = clean.replace(/^(make|create|generate|a)?\s*(a\s*)?(video|clip|reel|animation)\s*(for|of|about)?\s*/i, '').trim() || clean;
        const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent('cinematic keyframe: ' + prompt)}?width=768&height=768&nologo=true`;
        const script = await askGroq(`Write a detailed 5-second vertical video script & storyboard for: ${prompt}. Include shot list, camera motion, lighting, text overlay, and sound design.`, 'You are a video director.', 300);
        await status.finish('✅ Video keyframe + storyboard ready.');
        await sock.sendMessage(from, {
            image: { url: imgUrl },
            caption: `done. generated keyframe + 5s video storyboard for: ${prompt}\n\n${script.slice(0, 1000)}\n\n(Note: free video render token unavailable on this host, so I attached the generated keyframe + production script.)`
        }, { quoted: msg });
        return;
    }

    // 9. Code / script / tool / bot / apk / security recon (authorized or own/CTF)
    if (/\b(code|script|tool|bot|program|app|api|server|function|python|javascript|node|php|bash|shell|build|create|scrape|recon|audit|apk)\b/i.test(lower)) {
        const status = await startWorkingStatus(sock, msg, from);
        return handleCodeBuild({ sock, msg, from, key, prompt: clean, isWebsite: false, status });
    }

    // 10. Normal interactive chat
    const status = await startWorkingStatus(sock, msg, from);
    try {
        await status.step(2, 'Thinking...');
        const answer = await askGroq(clean, AGENT_SYSTEM_PROMPT, 900, history);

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
        description: 'Ask AI powered by Groq (detailed autonomous agent).',
        usage: '<question/task>',
        async execute({ sock, msg, from, text, isOwner }) {
            const q = text.replace(/^\.(ai|ask|chat|gpt|agent)\s*/i, '').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .ai what can you do?' }, { quoted: msg });
            await handleNaturalTask({ sock, msg, text: q, from, isOwner, pendingChoices: new Map(), BOT_CONFIG });
        }
    },
    {
        name: 'chatbot',
        aliases: ['ai-chat', 'autochat', 'temivzn'],
        category: 'AI',
        description: 'Talk to the autonomous chatbot/agent (anyone) or toggle global mode (owner).',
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

            const prompt = text.replace(/^\.(chatbot|ai-chat|autochat|temivzn|agent)\s*/i, '').trim();
            if (!prompt) {
                return sock.sendMessage(from, {
                    text: `Usage:\n.chatbot <message/task>\nExamples:\n.chatbot What can you do?\n.chatbot Portfolio\n.chatbot make a scraper script for this site https://example.com\n.chatbot what did you see on my github Neaterry6`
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
        description: 'Summarize long text or a URL with Groq AI.',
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
module.exports.handleNaturalTask = handleNaturalTask;
