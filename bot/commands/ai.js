const { BOT_CONFIG } = require('../index');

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

async function askGroq(prompt, systemPrompt = 'You are CYPHER v2, a helpful, witty WhatsApp assistant created by Crypty. Keep replies clear, concise, and under 150 words unless asked for more.', maxTokens = 350) {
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
                    temperature: 0.85,
                    max_tokens: maxTokens
                })
            });
            const data = await res.json();
            if (!res.ok) {
                const errMsg = data?.error?.message || `HTTP ${res.status}`;
                lastError = errMsg;
                if (/does not exist|decommissioned|not have access|model_not_found/i.test(errMsg)) continue;
                continue;
            }
            const reply = data?.choices?.[0]?.message?.content?.trim();
            if (reply) return reply;
            lastError = 'Empty AI response';
        } catch (err) {
            lastError = err.message;
        }
    }
    throw new Error(lastError);
}

async function handleAI(sock, msg, text, from) {
    const clean = (text || '').trim();
    if (!clean) return;
    const prompt = clean.startsWith('ai ') ? clean.slice(3).trim() : clean;
    try {
        const answer = await askGroq(prompt);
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
        aliases: ['ai-chat', 'autochat'],
        category: 'AI',
        description: 'Turn AI auto-reply chat bot mode ON/OFF.',
        usage: 'on | off',
        async execute({ sock, msg, from, args, getSettings, saveSettings, isOwner }) {
            if (!isOwner) {
                return sock.sendMessage(from, { text: 'Only the bot owner can toggle chatbot mode.' }, { quoted: msg });
            }
            const sub = (args[0] || '').toLowerCase();
            const s = getSettings();
            if (sub === 'on') s.chatbot = true;
            else if (sub === 'off') s.chatbot = false;
            else s.chatbot = !s.chatbot;
            saveSettings(s);
            await sock.sendMessage(from, { text: `CHATBOT MODE : ${s.chatbot ? 'ON (replies to all DMs)' : 'OFF (only answers direct questions)'}` }, { quoted: msg });
        }
    },
    {
        name: 'imagine',
        aliases: ['imgai'],
        category: 'AI',
        description: 'Generate an enhanced AI image.',
        usage: '<prompt>',
        async execute({ sock, msg, from, args }) {
            const prompt = args.join(' ').trim();
            if (!prompt) return sock.sendMessage(from, { text: 'Usage: .imagine cyber city at night' }, { quoted: msg });
            let enhanced = prompt;
            try {
                enhanced = await askGroq(`Rewrite this into a vivid, detailed image generation prompt (max 30 words). Reply with only the prompt: ${prompt}`, 'You write concise, visually rich image prompts.', 60);
            } catch (e) {}
            const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(enhanced)}?width=768&height=768&nologo=true`;
            await sock.sendMessage(from, { image: { url }, caption: `AI IMAGE : ${enhanced}` }, { quoted: msg });
        }
    },
    {
        name: 'summarize',
        aliases: ['summary'],
        category: 'AI',
        description: 'Summarize long text with Groq AI.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ').trim();
            if (!t) return sock.sendMessage(from, { text: 'Usage: .summarize long text...' }, { quoted: msg });
            try {
                const answer = await askGroq(`Summarize this in 2 short sentences:\n${t}`, 'You summarize text accurately and concisely.');
                await sock.sendMessage(from, { text: `SUMMARY :\n${answer.slice(0, 1200)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `SUMMARIZE ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'code',
        aliases: ['program'],
        category: 'AI',
        description: 'Write code with AI.',
        usage: '<task>',
        async execute({ sock, msg, from, args }) {
            const q = args.join(' ').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .code discord bot in js' }, { quoted: msg });
            try {
                const answer = await askGroq(`Write clean code for: ${q}. Reply with code and brief explanation.`, 'You are an expert programmer.', 500);
                await sock.sendMessage(from, { text: answer.slice(0, 1800) }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `CODE ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    },
    {
        name: 'explain',
        aliases: ['elaborate'],
        category: 'AI',
        description: 'Explain a topic simply.',
        usage: '<topic>',
        async execute({ sock, msg, from, args }) {
            const q = args.join(' ').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .explain black hole' }, { quoted: msg });
            try {
                const answer = await askGroq(`Explain simply in 3 bullet points: ${q}`, 'You explain things simply.');
                await sock.sendMessage(from, { text: answer.slice(0, 1500) }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `EXPLAIN ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    }
];

module.exports.handleAI = handleAI;
module.exports.askGroq = askGroq;
