const crypto = require('crypto');
const { askGroq } = require('./ai');

const FANCY_MAPS = [
    { a:'𝐚',b:'𝐛',c:'𝐜',d:'𝐝',e:'𝐞',f:'𝐟',g:'𝐠',h:'𝐡',i:'𝐢',j:'𝐣',k:'𝐤',l:'𝐥',m:'𝐦',n:'𝐧',o:'𝐨',p:'𝐩',q:'𝐪',r:'𝐫',s:'𝐬',t:'𝐭',u:'𝐮',v:'𝐯',w:'𝐰',x:'𝐱',y:'𝐲',z:'𝐳' },
    { a:'𝕒',b:'𝕓',c:'𝕔',d:'𝕕',e:'𝕖',f:'𝕗',g:'𝕘',h:'𝕙',i:'𝕚',j:'𝕛',k:'𝕜',l:'𝕝',m:'𝕞',n:'𝕟',o:'𝕠',p:'𝕡',q:'𝕢',r:'𝕣',s:'𝕤',t:'𝕥',u:'𝕦',v:'𝕧',w:'𝕨',x:'𝕩',y:'𝕪',z:'𝕫' }
];

function fancyText(str) {
    const map = FANCY_MAPS[0];
    return str.toLowerCase().split('').map((ch) => map[ch] || ch.toUpperCase()).join('');
}

function hashPercent(input) {
    const h = crypto.createHash('sha256').update(input).digest('hex').slice(0, 6);
    return (parseInt(h, 16) % 51) + 50;
}

async function aiFun(sock, msg, from, prompt, systemPrompt, fallbackList, prefix) {
    try {
        const reply = await askGroq(prompt, systemPrompt, 120);
        await sock.sendMessage(from, { text: `${prefix}${reply}` }, { quoted: msg });
    } catch (e) {
        const pick = fallbackList[Math.floor(Math.random() * fallbackList.length)];
        await sock.sendMessage(from, { text: `${prefix}${pick}` }, { quoted: msg });
    }
}

module.exports = [
    {
        name: 'joke',
        aliases: ['jokes', 'aijoke'],
        category: 'FUN',
        description: 'Fresh AI-generated joke via Groq.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                `Generate one completely fresh, funny joke about ${['tech', 'coding', 'WhatsApp', 'Nigerian life', 'school', 'friends'][Math.floor(Math.random() * 6)]}. Make it short (1-2 lines) and avoid cliché openings.`,
                'You are a stand-up comedian. Output only the joke text.',
                [
                    "Why do programmers prefer dark mode? Because light attracts bugs.",
                    "I told my Wi-Fi we needed space, now it won't connect.",
                    "Why was the WhatsApp bot calm? It had zero unread drama."
                ],
                '😂 '
            );
        }
    },
    {
        name: 'truth',
        aliases: [],
        category: 'FUN',
        description: 'Fresh AI truth question.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                'Give one interesting, fun truth question for a WhatsApp group game.',
                'Output only one short truth question.',
                ['What is your most embarrassing search history?', 'Who do you text the most?'],
                'TRUTH : '
            );
        }
    },
    {
        name: 'dare',
        aliases: [],
        category: 'FUN',
        description: 'Fresh AI dare challenge.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                'Give one harmless, funny dare challenge for a WhatsApp group game.',
                'Output only one short dare.',
                ['Send the 5th photo in your gallery.', 'Type your next 3 messages in CAPS.'],
                'DARE : '
            );
        }
    },
    {
        name: 'ship',
        aliases: ['love'],
        category: 'FUN',
        description: 'Deterministic ship score.',
        usage: '<name1> <name2>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ');
            if (!t) return sock.sendMessage(from, { text: 'Usage: .ship John Jane' }, { quoted: msg });
            await sock.sendMessage(from, { text: `SHIP : ${t} = ${hashPercent(t)}% ❤` }, { quoted: msg });
        }
    },
    {
        name: 'sim',
        aliases: ['simp'],
        category: 'FUN',
        description: 'Deterministic simp score.',
        usage: '<name>',
        async execute({ sock, msg, from, args }) {
            const n = args[0] || 'User';
            await sock.sendMessage(from, { text: `SIMP METER (${n}) : ${hashPercent(n)}%` }, { quoted: msg });
        }
    },
    {
        name: 'rate',
        aliases: ['score'],
        category: 'FUN',
        description: 'Deterministic rate.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ');
            await sock.sendMessage(from, { text: `RATING : ${t} = ${hashPercent(t)}/100` }, { quoted: msg });
        }
    },
    {
        name: '8ball',
        aliases: ['magic8'],
        category: 'FUN',
        description: 'Magic 8 ball.',
        usage: '<question>',
        async execute({ sock, msg, from, args }) {
            const ans = ['Yes, definitely.', 'No way.', 'Ask again later.', 'Very likely.', 'Do not count on it.'];
            await sock.sendMessage(from, { text: `🎱 ${args.join(' ')} -> ${ans[Math.floor(Math.random() * ans.length)]}` }, { quoted: msg });
        }
    },
    {
        name: 'meme',
        aliases: [],
        category: 'FUN',
        description: 'Fresh AI meme caption.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                'Write a short, relatable meme caption about coding or WhatsApp bots. Max 15 words.',
                'Output only the caption.',
                ['When the bot finally goes online after 20 deploys.', 'Me checking console logs at 3 AM.'],
                'MEME: '
            );
        }
    },
    {
        name: 'fact',
        aliases: ['facts'],
        category: 'FUN',
        description: 'Fresh AI fact.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                `Share one surprising, true fact about ${['space', 'technology', 'animals', 'history'][Math.floor(Math.random() * 4)]}.`,
                'Output one short surprising fact only.',
                ['WhatsApp uses Signal Protocol for end-to-end encryption.', 'Honey never spoils.'],
                'FACT: '
            );
        }
    },
    {
        name: 'riddle',
        aliases: ['riddles'],
        category: 'FUN',
        description: 'Fresh AI riddle.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                'Give one clever short riddle with the answer in parentheses.',
                'Output only the riddle.',
                ['What has keys but no locks? (A keyboard)', 'What gets wetter as it dries? (A towel)'],
                'RIDDLE: '
            );
        }
    },
    {
        name: 'roast',
        aliases: ['roasts'],
        category: 'FUN',
        description: 'Fresh playful AI roast.',
        async execute({ sock, msg, from, args }) {
            const target = args.join(' ') || 'a lazy developer';
            await aiFun(
                sock, msg, from,
                `Write a playful, lighthearted roast about ${target}. Keep it funny and friendly, max 2 lines.`,
                'You write lighthearted jokes, never hateful or offensive.',
                ['Your Wi-Fi called, it wants a break.', 'You code like you type—one finger at a time.'],
                'ROAST: '
            );
        }
    },
    {
        name: 'compliment',
        aliases: ['praise'],
        category: 'FUN',
        description: 'Fresh AI compliment.',
        async execute({ sock, msg, from, args }) {
            const target = args.join(' ') || 'you';
            await aiFun(
                sock, msg, from,
                `Write a warm, genuine compliment for ${target}, max 1 sentence.`,
                'Output only the compliment.',
                ['You bring positive energy everywhere.', 'Your debugging skills are elite.'],
                'COMPLIMENT: '
            );
        }
    },
    {
        name: 'pickupline',
        aliases: ['pickup'],
        category: 'FUN',
        description: 'Fresh AI pickup line.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                'Write one clever, clean, funny pickup line. Max 1 sentence.',
                'Output only the pickup line.',
                ['Are you Wi-Fi? Because I feel a strong connection.'],
                ''
            );
        }
    },
    {
        name: 'emojify',
        aliases: ['emoji'],
        category: 'FUN',
        description: 'Space out emojis.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: args.join(' ').split('').join(' ') }, { quoted: msg });
        }
    },
    {
        name: 'reverse',
        aliases: ['rev'],
        category: 'FUN',
        description: 'Reverse text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: args.join(' ').split('').reverse().join('') }, { quoted: msg });
        }
    },
    {
        name: 'upper',
        aliases: ['uppercase'],
        category: 'FUN',
        description: 'Uppercase text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: args.join(' ').toUpperCase() }, { quoted: msg });
        }
    },
    {
        name: 'lower',
        aliases: ['lowercase'],
        category: 'FUN',
        description: 'Lowercase text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: args.join(' ').toLowerCase() }, { quoted: msg });
        }
    },
    {
        name: 'fancy',
        aliases: ['font', 'style'],
        category: 'TEXTMAKER',
        description: 'Unicode fancy text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const t = args.join(' ');
            if (!t) return sock.sendMessage(from, { text: 'Usage: .fancy hello' }, { quoted: msg });
            await sock.sendMessage(from, { text: fancyText(t) }, { quoted: msg });
        }
    },
    {
        name: 'heading',
        aliases: ['header'],
        category: 'TEXTMAKER',
        description: 'Generate HONTIX-style heading.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            const t = (args.join(' ') || 'CYPHER').toUpperCase();
            await sock.sendMessage(from, { text: `╭──〔 ${t} 〕──•○\n├✦ STATUS : 🟢 ONLINE\n├✦ MODE : MULTI-SESSION\n├✦ PLATFORM : WHATSAPP\n╰────────────────•○` }, { quoted: msg });
        }
    },
    {
        name: 'glow',
        aliases: [],
        category: 'TEXTMAKER',
        description: 'Glow text style.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `✦•┈๑⋅⋯ ${args.join(' ')} ⋯⋅๑┈•✦` }, { quoted: msg });
        }
    },
    {
        name: 'neon',
        aliases: [],
        category: 'TEXTMAKER',
        description: 'Neon style text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `【 ${args.join(' ')} 】` }, { quoted: msg });
        }
    },
    {
        name: 'matrix',
        aliases: [],
        category: 'TEXTMAKER',
        description: 'Matrix style text.',
        usage: '<text>',
        async execute({ sock, msg, from, args }) {
            await sock.sendMessage(from, { text: `[ ${args.join(' ')} ]` }, { quoted: msg });
        }
    }
];
