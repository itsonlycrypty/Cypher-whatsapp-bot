const crypto = require('crypto');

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
    return (parseInt(h, 16) % 51) + 50; // 50–100
}

module.exports = [
    { name: 'joke', aliases: ['jokes'], category: 'FUN', description: 'Random joke.', async execute({ sock, msg, from }) { const jokes = ["Why don't skeletons fight each other? They don't have the guts.", "I told my computer I needed a break, it said 'No problem, I'll sleep.'", "Why did the developer go broke? Because he used up all his cache."]; await sock.sendMessage(from, { text: `😂 ${jokes[Math.floor(Math.random() * jokes.length)]}` }, { quoted: msg }); } },
    { name: 'truth', aliases: [], category: 'FUN', description: 'Truth question.', async execute({ sock, msg, from }) { const list = ['What is your biggest secret?', 'Who do you text the most?', 'What is your worst habit?']; await sock.sendMessage(from, { text: `TRUTH: ${list[Math.floor(Math.random() * list.length)]}` }, { quoted: msg }); } },
    { name: 'dare', aliases: [], category: 'FUN', description: 'Dare challenge.', async execute({ sock, msg, from }) { const list = ['Send a selfie right now.', 'Type the next 5 messages in caps.', 'Tell a funny secret.' ]; await sock.sendMessage(from, { text: `DARE: ${list[Math.floor(Math.random() * list.length)]}` }, { quoted: msg }); } },
    { name: 'ship', aliases: ['love'], category: 'FUN', description: 'Real deterministic ship score.', usage: '<name1> <name2>', async execute({ sock, msg, from, args }) { const t = args.join(' '); if (!t) return sock.sendMessage(from, { text: 'Usage: .ship John Jane' }, { quoted: msg }); await sock.sendMessage(from, { text: `SHIP : ${t} = ${hashPercent(t)}% ❤` }, { quoted: msg }); } },
    { name: 'sim', aliases: ['simp'], category: 'FUN', description: 'Real deterministic simp score.', usage: '<name>', async execute({ sock, msg, from, args }) { const n = args[0] || 'User'; await sock.sendMessage(from, { text: `SIMP METER (${n}) : ${hashPercent(n)}%` }, { quoted: msg }); } },
    { name: 'rate', aliases: ['score'], category: 'FUN', description: 'Real deterministic rate.', usage: '<text>', async execute({ sock, msg, from, args }) { const t = args.join(' '); await sock.sendMessage(from, { text: `RATING : ${t} = ${hashPercent(t)}/100` }, { quoted: msg }); } },
    { name: '8ball', aliases: ['magic8'], category: 'FUN', description: 'Magic 8 ball.', usage: '<question>', async execute({ sock, msg, from, args }) { const ans = ['Yes, definitely.', 'No way.', 'Ask again later.', 'Very likely.', 'Do not count on it.']; await sock.sendMessage(from, { text: `🎱 ${args.join(' ')} -> ${ans[Math.floor(Math.random() * ans.length)]}` }, { quoted: msg }); } },
    { name: 'meme', aliases: [], category: 'FUN', description: 'Random tech meme.', async execute({ sock, msg, from }) { const m = ['When the code finally builds after 50 errors.', 'Me checking logs at 3am.', 'Free hosting sleeping again.']; await sock.sendMessage(from, { text: `MEME: ${m[Math.floor(Math.random() * m.length)]}` }, { quoted: msg }); } },
    { name: 'fact', aliases: ['facts'], category: 'FUN', description: 'Random fact.', async execute({ sock, msg, from }) { const f = ['WhatsApp uses Signal Protocol for encryption.', 'Baileys is a multi-device WebSocket library.', 'HTTP 515 means restartRequired after linking.']; await sock.sendMessage(from, { text: `FACT: ${f[Math.floor(Math.random() * f.length)]}` }, { quoted: msg }); } },
    { name: 'riddle', aliases: ['riddles'], category: 'FUN', description: 'Random riddle.', async execute({ sock, msg, from }) { const r = ['What has keys but no locks? (A keyboard)', 'What gets wetter as it dries? (A towel)']; await sock.sendMessage(from, { text: `RIDDLE: ${r[Math.floor(Math.random() * r.length)]}` }, { quoted: msg }); } },
    { name: 'roast', aliases: ['roasts'], category: 'FUN', description: 'Playful roast.', async execute({ sock, msg, from }) { const r = ['Your Wi-Fi called, it wants a break.', 'You code like you type—one key at a time.']; await sock.sendMessage(from, { text: `ROAST: ${r[Math.floor(Math.random() * r.length)]}` }, { quoted: msg }); } },
    { name: 'compliment', aliases: ['praise'], category: 'FUN', description: 'Compliment someone.', async execute({ sock, msg, from }) { const c = ['You bring positive energy everywhere.', 'Your debugging skills are elite.']; await sock.sendMessage(from, { text: `COMPLIMENT: ${c[Math.floor(Math.random() * c.length)]}` }, { quoted: msg }); } },
    { name: 'pickupline', aliases: ['pickup'], category: 'FUN', description: 'Random pickup line.', async execute({ sock, msg, from }) { const p = ['Are you Wi-Fi? Because I feel a strong connection.', 'Are you my phone battery? Because I cannot live without you.']; await sock.sendMessage(from, { text: p[Math.floor(Math.random() * p.length)] }, { quoted: msg }); } },
    { name: 'emojify', aliases: ['emoji'], category: 'FUN', description: 'Space out emojis.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: args.join(' ').split('').join(' ') }, { quoted: msg }); } },
    { name: 'reverse', aliases: ['rev'], category: 'FUN', description: 'Reverse text.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: args.join(' ').split('').reverse().join('') }, { quoted: msg }); } },
    { name: 'upper', aliases: ['uppercase'], category: 'FUN', description: 'Uppercase text.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: args.join(' ').toUpperCase() }, { quoted: msg }); } },
    { name: 'lower', aliases: ['lowercase'], category: 'FUN', description: 'Lowercase text.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: args.join(' ').toLowerCase() }, { quoted: msg }); } },
    { name: 'fancy', aliases: ['font', 'style'], category: 'TEXTMAKER', description: 'Real Unicode fancy text.', usage: '<text>', async execute({ sock, msg, from, args }) { const t = args.join(' '); if (!t) return sock.sendMessage(from, { text: 'Usage: .fancy hello' }, { quoted: msg }); await sock.sendMessage(from, { text: fancyText(t) }, { quoted: msg }); } },
    { name: 'heading', aliases: ['header'], category: 'TEXTMAKER', description: 'Generate HONTIX-style heading.', usage: '<text>', async execute({ sock, msg, from, args }) { const t = (args.join(' ') || 'CYPHER').toUpperCase(); await sock.sendMessage(from, { text: `╭──────〔 ${t} 〕───────•○\n├✦ STATUS : 🟢 ONLINE\n├✦ MODE : MULTI-SESSION\n├✦ PLATFORM : WHATSAPP\n╰─────────────────────────•○` }, { quoted: msg }); } },
    { name: 'glow', aliases: [], category: 'TEXTMAKER', description: 'Glow text style.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `✦•┈๑⋅⋯ ${args.join(' ')} ⋯⋅๑┈•✦` }, { quoted: msg }); } },
    { name: 'neon', aliases: [], category: 'TEXTMAKER', description: 'Neon style text.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `【 ${args.join(' ')} 】` }, { quoted: msg }); } },
    { name: 'matrix', aliases: [], category: 'TEXTMAKER', description: 'Matrix style text.', usage: '<text>', async execute({ sock, msg, from, args }) { await sock.sendMessage(from, { text: `[ ${args.join(' ')} ]` }, { quoted: msg }); } }
];
