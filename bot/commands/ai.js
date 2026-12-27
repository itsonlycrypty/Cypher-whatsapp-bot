const { BOT_CONFIG } = require('../index');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

async function askGroq(prompt, systemPrompt = 'You are CYPHER v2, a helpful, witty WhatsApp assistant created by Crypty. Keep replies clear, concise, and under 150 words unless asked for more.', maxTokens = 350) {
    const apiKey = process.env.GROQ_API_KEY || BOT_CONFIG.GROQ_API_KEY;
    const models = [
        process.env.GROQ_MODEL || BOT_CONFIG.GROQ_MODEL || 'llama-3.3-70b-versatile',
        BOT_CONFIG.GROQ_FALLBACK_MODEL || 'llama-3.1-8b-instant'
    ];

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
                lastError = data?.error?.message || `HTTP ${res.status}`;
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

    // Optional media prompt support: if someone sends image/video with caption
    const prompt = clean.startsWith('ai ') ? clean.slice(3).trim() : clean;

    try {
        const answer = await askGroq(prompt);
        await sock.sendMessage(from, { text: `AI : ${answer.slice(0, 1800)}` }, { quoted: msg });
    } catch (e) {
        await sock.sendMessage(from, { text: `AI ERROR : ${e.message}` }, { quoted: msg });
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
                enhanced = await askGroq(
                    `Rewrite this into a vivid, detailed image generation prompt (max 30 words). Reply with only the prompt: ${prompt}`,
                    'You write concise, visually rich image prompts.',
                    60
                );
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
    }
];

module.exports.handleAI = handleAI;
module.exports.askGroq = askGroq;
