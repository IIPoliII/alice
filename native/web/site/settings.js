'use strict';

// VorpalFix is built into the site and applies to every 2011 installation,
// including one that never installed it. The site's copy replaces the player's.
async function withVorpalFix(blobs) {
    const packs = ['pak6_VorpalFix.pk3', 'pak7_VorpalFix_menu.pk3',
        'loc/INT/base_e_VorpalFix.pk3', 'loc/DEU/base_g_VorpalFix.pk3',
        'loc/FRA/base_f_VorpalFix.pk3', 'loc/ESN/base_s_VorpalFix.pk3'];
    const shipped = await Promise.all(packs.map(async path => {
        const response = await fetch('vorpalfix/' + path);
        if (!response.ok) throw Error('This copy of the player is missing VorpalFix.');
        return {name: 'base/' + path, data: await response.blob()};
    }));
    const replaced = new Set(shipped.map(pack => pack.name.toLowerCase()));
    return [...blobs.filter(blob => !replaced.has(blob.name.toLowerCase())), ...shipped];
}

// Language and model choice are needed before the engine mounts its files, so
// read them from the config the game saved in the browser.
const languages = ['en', 'de', 'fr', 'es'];
const savedValue = (config, name) => config.match(new RegExp('^seta ' + name + ' "([^"]*)"', 'm'))?.[1];
const savedLanguage = config => languages[savedValue(config, 'ui_language')] || 'en';

// VorpalFix adds menus for every language, but the voices come with the game.
function hasLanguage(language, names) {
    const pack = {de: ['g', 'DEU'], fr: ['f', 'FRA'], es: ['s', 'ESN']}[language];
    return !pack || names.some(name => name === 'base/loc/base_' + pack[0] + '.pk3' ||
        (name.startsWith('base/loc/' + pack[1] + '/') && !name.includes('VorpalFix')));
}

function startupArguments(FS, profiles, year, blobs, chosen, size) {
    const path = profiles + '/' + year + '/base/config.cfg';
    const config = FS.analyzePath(path).exists ? FS.readFile(path, {encoding: 'utf8'}) : '';
    let language = chosen || savedLanguage(config);
    if (!hasLanguage(language, blobs.map(blob => blob.name))) language = 'en';

    // One config file for every language, so settings follow the player.
    const args = ['--language', language, '--size', size.width + 'x' + size.height, '+set', 'config', 'config.cfg'];
    if (savedValue(config, 'fs_remasteredModels') === '0') args.push('+set', 'fs_remasteredModels', '0');
    return args;
}
