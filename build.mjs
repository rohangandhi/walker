import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('./src/remote.template.html');
const output = source.replace(/@@([a-z0-9.-]+)@@/g, (_, name) => read('./src/' + name));
writeFileSync(new URL('./Walking-Pad-Remote.html', import.meta.url), output);
mkdirSync(new URL('./docs/', import.meta.url), {recursive: true});
writeFileSync(new URL('./docs/index.html', import.meta.url), output);
