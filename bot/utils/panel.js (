function topHeader(title = 'CYPHER') {
    return `╭──────〔 ${title} 〕───────•○`;
}

function bottomBox() {
    return `╰─────────────────────────•○`;
}

function field(label, value = '') {
    return `├✦ ${label} : ${value}`;
}

function section(title, lines = []) {
    return [
        `╭─〈 ${title} 〉─→`,
        ...lines.map((l) => `┃ ${l}`),
        `╰─────────────•○`
    ].join('\n');
}

function commandCard({
    botName = 'CYPHER',
    cmd,
    category = 'GENERAL',
    description = '',
    aliases = [],
    usage = '',
    theme = 'CYBER',
    extra = []
}) {
    const aliasText = aliases.length ? aliases.map((a) => `🌹 ${a}`).join(', ') : 'None';
    return [
        topHeader(botName),
        field('NEW COMMAND', ''),
        field('COMMAND', `🌹 ${cmd}`),
        field('CATEGORY', category),
        field('THEME', theme),
        bottomBox(),
        '',
        section('DESCRIPTION', [`❄ ━◇ ${description}`]),
        '',
        section('ALIAS', [`❄ ━◇ ${aliasText}`]),
        '',
        section('USAGE', [`✦ COMMAND : .${cmd}${usage ? ' ' + usage : ''}`]),
        ...(extra.length ? ['', section('INFO', extra)] : []),
        '',
        `«✦ POWERED BY ${botName} »`
    ].join('\n');
}

function updatePanel({
    botName = 'CYPHER',
    command,
    status = 'UPDATED ✅',
    type = 'SYSTEM',
    dev = 'Crypty',
    message = '',
    usage = '',
    footer = 'POWERED BY CYPHER'
}) {
    return [
        topHeader(`${botName} UPDATE`),
        field('COMMAND', command),
        field('STATUS', status),
        field('TYPE', type),
        field('DEV', dev),
        bottomBox(),
        '',
        '〔 ⚡ COMMAND UPDATE 〕',
        '',
        `┃ «${message}»`,
        '',
        '〔 📌 USAGE 〕',
        '',
        `┃ «✦ COMMAND : ${usage}»`,
        '',
        '〔 🔗 INFO 〕',
        '',
        `┃ «${footer}»`,
        '',
        '┃ «THANK YOU FOR YOUR SUPPORT ♡»',
        '',
        `© ${botName}`
    ].join('\n');
}

module.exports = {
    topHeader,
    bottomBox,
    field,
    section,
    commandCard,
    updatePanel
};
