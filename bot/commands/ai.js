async function handleAI(sock, msg, text, from) {
    const lower = text.toLowerCase().trim();
    if (['hi', 'hello', 'hey'].includes(lower)) {
        await sock.sendMessage(from, { text: 'Hello. Type *.menu* to see all commands.' }, { quoted: msg });
        return;
    }
    if (lower.startsWith('ai ')) {
        const prompt = text.slice(3).trim();
        await sock.sendMessage(from, { text: `AI: ${prompt}` }, { quoted: msg });
    }
}

module.exports = [
    {
        name: 'ai',
        aliases: ['ask', 'chat'],
        category: 'AI',
        description: 'Ask AI a question.',
        usage: '<question>',
        async execute({ sock, msg, from, text }) {
            const q = text.replace(/^\.(ai|ask|chat)\s*/i, '').trim();
            if (!q) return sock.sendMessage(from, { text: 'Usage: .ai <question>' }, { quoted: msg });
            await handleAI(sock, msg, `ai ${q}`, from);
        }
    },
    {
        name: 'imagine',
        aliases: ['imgai'],
        category: 'AI',
        description: 'Generate AI image prompt.',
        usage: '<prompt>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `AI IMAGE PROMPT: ${args.join(' ')}` }, { quoted: msg });
        }
    },
    {
        name: 'summarize',
        aliases: ['summary'],
        category: 'AI',
        description: 'Summarize text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `SUMMARY: ${args.join(' ').slice(0, 120)}` }, { quoted: msg });
        }
    }
];

module.exports.handleAI = handleAI;
