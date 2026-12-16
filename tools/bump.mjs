#!/usr/bin/env node
// Advances the source build number and prints the name the zip should carry.
// The same file is served to the app, so what you unpacked and what the iPad
// reports are the same number - which is the whole point of having one.
//
//   node tools/bump.mjs            # bump the build, print the zip name
//   node tools/bump.mjs --minor    # 0.2.0 -> 0.3.0, build back to 1
//   node tools/bump.mjs --name     # print the zip name, change nothing

import { readFileSync, writeFileSync } from 'node:fs';

const PATH = new URL('../public/version.json', import.meta.url);
const args = new Set(process.argv.slice(2));
const meta = JSON.parse(readFileSync(PATH, 'utf8'));

if (!args.has('--name')) {
  if (args.has('--minor')) {
    const [major, minor] = meta.version.split('.').map(Number);
    meta.version = `${major}.${minor + 1}.0`;
    meta.build = 1;
  } else {
    meta.build += 1;
  }
  writeFileSync(PATH, `${JSON.stringify(meta, null, 2)}\n`);
}

process.stdout.write(`notaWrite-${meta.version}-build${meta.build}.zip\n`);
