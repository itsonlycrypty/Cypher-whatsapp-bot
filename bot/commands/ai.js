let BOT_CONFIG = {
    GROQ_API_KEY: process.env.GROQ_API_KEY || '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',
    GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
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

async function askGroq(prompt, systemPrompt = 'You are CYPHER v2, a helpful, witty WhatsApp assistant created by Crypty. Keep replies concise.', maxTokens = 700) {
    const apiKey = process.env.GROQ_API_KEY || BOT_CONFIG.GROQ_API_KEY;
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
                        { role: 'user', content: prompt }
                    ],
                    temperature: 0.7,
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

function stripHtml(html) {
    return String(html || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function fetchUrlText(url) {
    return new Promise((resolve, reject) => {
        const https = require('https');
        const req = https.get(url, { timeout: 8000, headers: { 'User-Agent': 'CYPHER-Bot/2.0' } }, (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve(data.slice(0, 10000)));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    });
}

async function generateCodeAndAsk(sock, msg, from, pendingChoices, requestText) {
    await sock.sendMessage(from, { text: '⏳ Generating code...' }, { quoted: msg });
    try {
        const answer = await askGroq(
            `Create complete, working code for: ${requestText}. Output only the code block, clean and ready to run.`,
            'You are an expert full-stack developer. Always output clean, complete runnable code.',
            1200
        );

        let code = answer;
        const m = answer.match(/```(?:\w+)?\n([\s\S]*?)```/);
        if (m) code = m[1].trim();

        const lower = requestText.toLowerCase();
        let fileName = 'code.txt';
        let mimetype = 'text/plain';
        if (lower.includes('html') || lower.includes('website') || lower.includes('portfolio') || lower.includes('landing')) {
            fileName = 'index.html';
            mimetype = 'text/html';
        } else if (lower.includes('javascript') || lower.includes('node') || lower.includes('.js')) {
            fileName = 'script.js';
            mimetype = 'application/javascript';
        } else if (lower.includes('python') || lower.includes('.py')) {
            fileName = 'script.py';
            mimetype = 'text/x-python';
        } else if (lower.includes('css')) {
            fileName = 'style.css';
            mimetype = 'text/css';
        }

        pendingChoices.set(from, { code, fileName, mimetype });

        const preview = code.slice(0, 220) + (code.length > 220 ? '...' : '');
        await sock.sendMessage(from, {
            text:
`✅ *Code Ready* (${fileName})

Preview:
${preview}

How should I send it?
*1* — Code in chat
*2* — As a file (.${fileName.split('.').pop()})

Reply *1* or *2*.`
        }, { quoted: msg });
    } catch (e) {
        await sock.sendMessage(from, { text: `❌ Code Error: ${e.message}` }, { quoted: msg });
    }
}

async function handleNaturalTask({ sock, msg, text, from, isOwner, pendingChoices, BOT_CONFIG: cfg, questionOnly = false }) {
    const clean = (text || '').trim();
    if (!clean) return;

    const lower = clean.toLowerCase();

    // 1. Code / website / tool / portfolio / script generation
    if (/\b(code|website|portfolio|landing page|html|javascript|python|script|tool|app|build me|create a)\b/i.test(lower)) {
        if (!(questionOnly && !/\b(code|website|portfolio|html|script|tool)\b/i.test(lower))) {
            return generateCodeAndAsk(sock, msg, from, pendingChoices, clean);
        }
    }

    // 2. Image generation
    if (/\b(image|draw|picture|photo|illustration|generate.*image|imagine)\b/i.test(lower)) {
        const prompt = clean.replace(/^(generate|create|draw|make)?\s*(an?\s*)?(image|picture|photo|illustration)\s*(of|for)?\s*/i, '').trim() || clean;
        const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true`;
        await sock.sendMessage(from, { image: { url }, caption: `AI IMAGE : ${prompt}` }, { quoted: msg });
        return;
    }

    // 3. Web URL / website access & intel
    const urlMatch = clean.match(/https?:\/\/[^\s]+/i);
    if (urlMatch || /\b(check|access|open|visit|summarize|scrape)\b.*\b(website|site|url|page|link)\b/i.test(lower)) {
        const url = urlMatch ? urlMatch[0] : null;
        if (!url) return sock.sendMessage(from, { text: 'Send a valid URL, e.g. https://example.com' }, { quoted: msg });
        try {
            const html = await fetchUrlText(url);
            const plain = stripHtml(html).slice(0, 3000);
            const summary = await askGroq(`Summarize this webpage and list its main sections/intel:\nURL: ${url}\nContent: ${plain}`, 'You analyze webpages and report key intel.', 400);
            await sock.sendMessage(from, { text: `🌐 *Website Intel* (${url})\n\n${summary}` }, { quoted: msg });
        } catch (e) {
            await sock.sendMessage(from, { text: `❌ Could not access website: ${e.message}` }, { quoted: msg });
        }
        return;
    }

    // 4. Normal AI answer
    try {
        const answer = await askGroq(clean);
        await sock.sendMessage(from, { text: `${answer.slice(0, 1800)}` }, { quoted: msg });
    } catch (e) {
        console.error('AI error:', e.message);
        await sock.sendMessage(from, { text: `AI Error: ${e.message}` }, { quoted: msg });
    }
}

async function handleAI(sock, msg, text, from) {
    const clean = (text || '').trim();
    if (!clean) return;
    try {
        const answer = await askGroq(clean);
        await sock.sendMessage(from, { text: `AI : ${answer.slice(0, 1800)}` }, { quoted: msg });
    } catch (e) {
        console.error('Auto-AI error:', e.message);
    }
}

module.exports = [
    {
        name: 'ai',
        aliases: ['ask', 'chat', 'gpt'],
        category: 'AI',
        description: 'Ask AI powered by Groq.',
        usage: '<question>',
        async execute({ sock, msg, from, text }) {
            const q = text.replace(/^\.(ai|ask|chat|gpt)\s*/i, '').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .ai explain quantum computing' }, { quoted: msg });
            try {
                const answer = await askGroq(q);
                await sock.sendMessage(from, { text: `AI : ${answer.slice(0, 1800)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `AI ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'chatbot',
        aliases: ['ai-chat', 'autochat', 'agent'],
        category: 'AI',
        description: 'Chat with AI or tell it to perform a task. Anyone can use .chatbot <task>.',
        usage: '<message/task> | on/off (owner only)',
        async execute({ sock, msg, from, args, text, getSettings, saveSettings, isOwner, pendingChoices, BOT_CONFIG: cfg }) {
            const sub = (args[0] || '').toLowerCase();
            const s = getSettings();

            // Owner mode toggles
            if (sub === 'on' || sub === 'off' || sub === 'status') {
                if (!isOwner) {
                    return sock.sendMessage(from, {
                        text: 'Only the paired bot owner can toggle global chatbot mode.\nUse .chatbot <your question/task> to talk to the AI.'
                    }, { quoted: msg });
                }
                if (sub === 'on') s.chatbot = true;
                else if (sub === 'off') s.chatbot = false;
                if (sub !== 'status') saveSettings(s);
                return sock.sendMessage(from, {
                    text: `CHATBOT MODE : ${s.chatbot ? 'ON (auto-replies naturally in DMs)' : 'OFF (use .chatbot <task> or direct questions)'}`
                }, { quoted: msg });
            }

            // Otherwise treat everything after .chatbot as a task/prompt
            const prompt = text.replace(/^\.(chatbot|ai-chat|autochat|agent)\s*/i, '').trim();
            if (!prompt) {
                return sock.sendMessage(from, {
                    text:
`Usage:
.chatbot <message/task>
Examples:
.chatbot hey
.chatbot code a portfolio website in html
.chatbot generate an image of a cyber city
.chatbot summarize https://example.com`
                }, { quoted: msg });
            }

            await handleNaturalTask({ sock, msg, text: prompt, from, isOwner, pendingChoices, BOT_CONFIG: cfg });
        }
    },
    {
        name: 'code',
        aliases: ['build', 'website', 'portfolio', 'tool', 'script'],
        category: 'AI',
        description: 'Generate code/website/tool and choose code in chat or file.',
        usage: '<what to build>',
        async execute({ sock, msg, from, args, pendingChoices }) {
            const prompt = args.join(' ').trim();
            if (!prompt) return sock.sendMessage(from, { text: 'Usage: .code a premium portfolio in html' }, { quoted: msg });
            await generateCodeAndAsk(sock, msg, from, pendingChoices, prompt);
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
            const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true`;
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
                    const html = await fetchUrlText(urlMatch[0]);
                    content = stripHtml(html).slice(0, 3000);
                }
                const answer = await askGroq(`Summarize in 2 short sentences:\n${content}`);
                await sock.sendMessage(from, { text: `SUMMARY :\n${answer.slice(0, 1200)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `SUMMARIZE ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'webintel',
        aliases: ['siteprofile', 'scrape'],
        category: 'AI',
        description: 'Access a website and summarize its intel.',
        usage: '<url>',
        async execute({ sock, msg, from, args }) {
            const url = args[0];
            if (!url || !/^https?:\/\//i.test(url)) return sock.sendMessage(from, { text: 'Usage: .webintel https://example.com' }, { quoted: msg });
            try {
                const html = await fetchUrlText(url);
                const plain = stripHtml(html).slice(0, 3000);
                const summary = await askGroq(`Summarize this webpage and list main intel:\n${plain}`, 'You analyze webpages.', 400);
                await sock.sendMessage(from, { text: `🌐 *INTEL: ${url}*\n\n${summary}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `❌ ${e.message}` }, { quoted: msg });
            }
        }
    }
];

module.exports.handleAI = handleAI;
module.exports.askGroq = askGroq;
module.exports.handleNaturalTask = handleNaturalTask;
module.exports.generateCodeAndAsk = generateCodeAndAsk;
