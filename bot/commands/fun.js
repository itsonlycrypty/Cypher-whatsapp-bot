const os = require('os');

module.exports = [
    {
        name: 'ping',
        aliases: ['speed'],
        description: 'Check bot response speed',
        async execute({ sock, msg, from, START_TIME }) {
            const uptime = Math.floor((Date.now() - START_TIME) / 1000);
            const reply = `🏓 Pong!\n⏱ Uptime: ${uptime}s`;
            await sock.sendMessage(from, { text: reply }, { quoted: msg });
        }
    },
    {
        name: 'alive',
        aliases: ['status'],
        description: 'Check if bot is alive',
        async execute({ sock, msg, from, BOT_NAME, VERSION, OWNER_NAME, DEVELOPER, START_TIME }) {
            const uptime = Math.floor((Date.now() - START_TIME) / 1000);
            const text = `✅ *${BOT_NAME}* v${VERSION} is online!\n\n👤 Owner: ${OWNER_NAME}\n🛠 Dev: ${DEVELOPER}\n⏱ Uptime: ${uptime}s`;
            await sock.sendMessage(from, { text }, { quoted: msg });
        }
    },
    {
        name: 'menu',
        aliases: ['help'],
        description: 'Show bot commands',
        async execute({ sock, msg, from, PREFIX, BOT_NAME, OWNER_NAME }) {
            const menu = `╭───「 *${BOT_NAME}* 」───
│
│ ${PREFIX}ping - Check speed
│ ${PREFIX}alive - Bot status
│ ${PREFIX}menu - Show this menu
│ ${PREFIX}ai <text> - Ask AI
│ ${PREFIX}joke - Random joke
│
╰───「 *${OWNER_NAME}* 」───`;
            await sock.sendMessage(from, { text: menu }, { quoted: msg });
        }
    },
    {
        name: 'joke',
        aliases: [],
        description: 'Random joke',
        async execute({ sock, msg, from }) {
            const jokes = [
                "Why don't skeletons fight each other? They don't have the guts.",
                "I told my computer I needed a break, and it said 'No problem, I'll go to sleep.'",
                "Why did the developer go broke? Because he used up all his cache."
            ];
            const joke = jokes[Math.floor(Math.random() * jokes.length)];
            await sock.sendMessage(from, { text: `😂 ${joke}` }, { quoted: msg });
        }
    }
];
