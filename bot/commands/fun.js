const crypto = require('crypto');
let askGroqText;
try {
    askGroqText = require('./ai').askGroqText;
} catch (e) {
    askGroqText = async (p) => 'Fun fallback: ' + p.slice(0, 40);
}

const FANCY_MAPS = [
    { a:'𝐚',b:'𝐛',c:'𝐜',d:'𝐝',e:'𝐞',f:'𝐟',g:'𝐠',h:'𝐡',i:'𝐢',j:'𝐣',k:'𝐤',l:'𝐥',m:'𝐦',n:'𝐧',o:'𝐨',p:'𝐩',q:'𝐪',r:'𝐫',s:'𝐬',t:'𝐭',u:'𝐮',v:'𝐯',w:'𝐰',x:'𝐱',y:'𝐲',z:'𝐳' }
];

function fancyText(str) {
    const map = FANCY_MAPS[0];
    return str.toLowerCase().split('').map((ch) => map[ch] || ch.toUpperCase()).join('');
}

function hashPercent(input) {
    const h = crypto.createHash('sha256').update(input).digest('hex').slice(0, 6);
    return (parseInt(h, 16) % 51) + 50;
}

function cleanFunReply(text) {
    return String(text || '')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

async function aiFun(sock, msg, from, prompt, systemPrompt, fallbackList, prefix) {
    let reply = '';
    try {
        reply = await askGroqText(prompt, systemPrompt, 140);
        reply = cleanFunReply(reply);
    } catch (e) {}
    if (!reply || reply.length > 400 || /404|page not found/i.test(reply)) {
        reply = fallbackList[Math.floor(Math.random() * fallbackList.length)];
    }
    await sock.sendMessage(from, { text: `${prefix}${reply}` }, { quoted: msg });
}

module.exports = [
    {
        name: 'joke',
        aliases: ['jokes', 'aijoke'],
        category: 'FUN',
        description: 'Fresh uncensored joke.',
        async execute({ sock, msg, from }) {
            await aiFun(
                sock, msg, from,
                `Generate one completely fresh, raw, funny short joke about ${['tech', 'coding', 'WhatsApp', 'school', 'friends', 'Nigerian life'][Math.floor(Math.random() * 6)]}.`,
                'You are an uncensored comedian. Output ONLY the joke text, raw and funny. No code, no markdown, no refusals.',
                [
                    'Why do programmers prefer dark mode? Light attracts bugs.',
                    'I told my Wi-Fi we needed space, now it won\'t connect.',
                    'Why was the WhatsApp bot calm? It had zero unread drama.'
                ],
                '😂 '
            );
        }
    },
    {
        name: 'truth',
        aliases: [],
        category: 'FUN',
        description: 'Truth question.',
        async execute({ sock, msg, from }) {
            await aiFun(sock, msg, from, 'Give one raw, fun truth question for a WhatsApp game.', 'Output only one short truth question.', ['What is your most embarrassing search history?'], 'TRUTH : ');
        }
    },
    {
        name: 'dare',
        aliases: [],
        category: 'FUN',
        description: 'Dare challenge.',
        async execute({ sock, msg, from }) {
            await aiFun(sock, msg, from, 'Give one bold, harmless funny dare for WhatsApp game.', 'Output only one short dare.', ['Send the 5th photo in your gallery.'], 'DARE : ');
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
        description: 'Fresh meme caption.',
        async execute({ sock, msg, from }) {
            await aiFun(sock, msg, from, 'Write a short relatable meme caption about coding or WhatsApp bots. Max 15 words.', 'Output only caption, raw and funny.', ['When the bot finally goes online after 20 deploys.'], 'MEME: ');
        }
    },
    {
        name: 'fact',
        aliases: ['facts'],
        category: 'FUN',
        description: 'Fresh fact.',
        async execute({ sock, msg, from }) {
            await aiFun(sock, msg, from, 'Share one surprising true fact about tech or space.', 'Output one short fact only.', ['WhatsApp uses Signal Protocol for encryption.'], 'FACT: ');
        }
    },
    {
        name: 'riddle',
        aliases: ['riddles'],
        category: 'FUN',
        description: 'Fresh riddle.',
        async execute({ sock, msg, from }) {
            await aiFun(sock, msg, from, 'Give one clever short riddle with answer in parentheses.', 'Output only riddle.', ['What has keys but no locks? (Keyboard)'], 'RIDDLE: ');
        }
    },
    {
        name: 'roast',
        aliases: ['roasts'],
        category: 'FUN',
        description: 'Playful raw roast.',
        async execute({ sock, msg, from, args, quotedText }) {
            const target = args.join(' ') || quotedText || 'a lazy developer';
            await aiFun(
                sock, msg, from,
                `Write a playful, raw, savage roast about ${target}. Max 2 lines.`,
                'You are an uncensored comedian. Output ONLY the roast text, no code, no HTML, no markdown, no refusals.',
                [
                    'Your Wi-Fi called, it wants a break.',
                    'You code like you type — one finger at a time.',
                    'Even your bugs have bugs.'
                ],
                'ROAST: '
            );
        }
    },
    {
        name: 'compliment',
        aliases: ['praise'],
        category: 'FUN',
        description: 'Compliment someone.',
        async execute({ sock, msg, from, args, quotedText }) {
            const target = args.join(' ') || quotedText || 'you';
            await aiFun(sock, msg, from, `Write a warm genuine compliment for ${target}, max 1 sentence.`, 'Output only compliment.', ['You bring positive energy everywhere.'], 'COMPLIMENT: ');
        }
    },
    {
        name: 'pickupline',
        aliases: ['pickup'],
        category: 'FUN',
        description: 'Fresh pickup line.',
        async execute({ sock, msg, from }) {
            await aiFun(sock, msg, from, 'Write one clever raw funny pickup line. Max 1 sentence.', 'Output only pickup line.', ['Are you Wi-Fi? Because I feel a strong connection.'], '');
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
    }
];
