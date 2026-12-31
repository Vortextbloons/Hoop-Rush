import { rebuildPlayersIndex } from './packages/importer/src/manifest/index.ts';

const dataDir = process.argv[2];
if (!dataDir) throw new Error('usage: bun gen-face.ts <dataDir>');
const rebuilt = rebuildPlayersIndex(dataDir);
console.log(JSON.stringify(rebuilt));
