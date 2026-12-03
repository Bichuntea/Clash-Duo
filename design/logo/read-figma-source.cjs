const fs = require('node:fs');
const path = require('node:path');
const source = process.argv.slice(2).map(file => fs.readFileSync(path.resolve(file), 'utf8')).join('\n');
process.stdout.write(source.replace(/[^\x00-\x7f]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0')));
