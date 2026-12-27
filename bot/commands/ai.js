async function askPollinations(prompt) {
    const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, { method: 'GET' });
    if (!res.ok) throw new Error('AI API failed');
    return (await res.text()).trim();
}

async function handleAI(sock, msg, text, from) {
    const lower = text.toLowerCase().trim();
    if (['hi', 'hello', 'hey'].includes(lower)) {
        await sock.sendMessage(from, { text: 'Hello. Type *.menu* to see all commands.' }, { quoted: msg });
        return;
    }
    if (lower.startsWith('ai ')) {
        const prompt = text.slice(3).trim();
        try {
            const answer = await askPollinations(prompt);
            await sock.sendMessage(from, { text: `AI : ${answer.slice(0, 1800)}` }, { quoted: msg });
        } catch (e) {
            await sock.sendMessage(from, { text: `AI ERROR : ${e.message}` }, { quoted: msg });
        }
    }
}

module.exports = [
    {
        name: 'ai',
        aliases: ['ask', 'chat'],
        category: 'AI',
        description: 'Ask real AI (Pollinations).',
        usage: '<question>',
        async execute({ sock, msg, from, text }) {
            const q = text.replace(/^\.(ai|ask|chat)\s*/i, '').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .ai explain quantum computing' }, { quoted: msg });
            try {
                const answer = await askPollinations(q);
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
        description: 'Generate real AI image.',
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
        description: 'Real AI summary.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ').trim();
            if (!t) return sock.sendMessage(from, { text: 'Usage: .summarize long text...' }, { quoted: msg });
            try {
                const answer = await askPollinations(`Summarize this in 2 short sentences: ${t}`);
                await sock.sendMessage(from, { text: `SUMMARY :\n${answer.slice(0, 1200)}` }, { quoted: msg });
            } catch (e) {
                await sock.sendMessage(from, { text: `SUMMARIZE ERROR : ${e.message}` }, { quoted: msg });
            }
        }
    }
];

module.exports.handleAI = handleAI;
