const commands = new Map();

function loadCommands() {
    commands.clear();

    const fun = require('./fun');
    const ai = require('./ai');

    const modules = [fun, ai];

    for (const mod of modules) {
        if (Array.isArray(mod)) {
            for (const cmd of mod) {
                if (cmd.name) commands.set(cmd.name, cmd);
                if (Array.isArray(cmd.aliases)) {
                    for (const alias of cmd.aliases) {
                        commands.set(alias, cmd);
                    }
                }
            }
        }
    }

    return commands;
}

module.exports = { commands, loadCommands };
