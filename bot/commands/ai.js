// Simple AI handler (can connect to an API or fallback)
async function handleAI(sock, msg, text, from) {
    const lower = text.toLowerCase().trim();

    if (lower === 'hi' || lower === 'hello' || lower === 'hey') {
        await sock.sendMessage(from, { text: '👋 Hello! I am CYPHER v1. Type .menu for commands.' }, { quoted: msg });
        return;
    }

    // Optional: you can add OpenAI/Pollinations/Groq API key here later
    if (text.startsWith('ai ')) {
        const prompt = text.slice(3).trim();
        await sock.sendMessage(from, { text: `🤖 AI response for: "${prompt}"\n\n(Connect an AI API in bot/commands/ai.js to enable full answers.)` }, { quoted: msg });
    }
}

module.exports = [
    {
        name: 'ai',
        aliases: ['ask', 'chat'],
        description: 'Ask AI a question',
        async execute({ sock, msg, from, text }) {
            const query = text.replace(/^\.(ai|ask|chat)\s*/i, '').trim();
            if (!query) {
                return sock.sendMessage(from, { text: 'Usage: .ai <your question>' }, { quoted: msg });
            }
            await handleAI(sock, msg, `ai ${query}`, from);
        }
    }
];

module.exports.handleAI = handleAI;
