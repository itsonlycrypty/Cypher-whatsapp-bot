const commands = new Map();

function registerModule(mod) {
    if (!mod) return;
    const list = Array.isArray(mod) ? mod : (mod.commands || []);
    for (const cmd of list) {
        if (!cmd || !cmd.name) continue;
        commands.set(cmd.name.toLowerCase(), cmd);
        if (Array.isArray(cmd.aliases)) {
            for (const alias of cmd.aliases) {
                if (alias) commands.set(String(alias).toLowerCase(), cmd);
            }
        }
    }
}

function loadCommands() {
    commands.clear();
    registerModule(require('./owner'));
    registerModule(require('./group'));
    registerModule(require('./tools'));
    registerModule(require('./fun'));
    registerModule(require('./ai'));
    return commands;
}

module.exports = { commands, loadCommands };
