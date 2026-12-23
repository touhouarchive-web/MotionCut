// Collects the licence texts of what ships in the app: node scripts/make-licences.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r/g, '').trim();
const fromPackage = (name) => {
  const dir = path.join('node_modules', name);
  const file = fs.readdirSync(path.join(root, dir)).find((f) => /^licen[cs]e/i.test(f));
  if (file) return read(path.join(dir, file));
  // Published without its licence file; copied from its repository.
  const own = `scripts/licences/${name}.txt`;
  return fs.existsSync(path.join(root, own)) ? read(own) : null;
};

const packages = [
  ['React Native', 'MIT', 'react-native'],
  ['React', 'MIT', 'react'],
  ['Expo', 'MIT', 'expo'],
  ['React Native Skia', 'MIT', '@shopify/react-native-skia'],
  ['React Native Skia Video (Azzapp)', 'MIT', '@azzapp/react-native-skia-video'],
  ['React Native Audio API', 'MIT', 'react-native-audio-api'],
  ['Reanimated', 'MIT', 'react-native-reanimated'],
  ['Worklets', 'MIT', 'react-native-worklets'],
  ['Gesture Handler', 'MIT', 'react-native-gesture-handler'],
  ['Safe Area Context', 'MIT', 'react-native-safe-area-context'],
  ['Zustand', 'MIT', 'zustand'],
  ['Immer', 'MIT', 'immer'],
  ['zundo', 'MIT', 'zundo'],
];
const list = [];
for (const [name, licence, id] of packages) {
  const text = fromPackage(id);
  if (!text) console.warn(`no licence file in ${id}`);
  list.push({ name, licence, text: text ?? `${licence} licence. See https://www.npmjs.com/package/${id}` });
}
list.push({
  name: 'Skia graphics library',
  licence: 'BSD-3-Clause',
  text: read('scripts/licences/skia.txt'),
});
list.push({ name: 'Lucide icons', licence: 'ISC', text: read('assets/icons/LUCIDE-LICENSE.txt') });

// The fonts under the Open Font License share one text below their own copyright lines.
const OFL = 'This Font Software is licensed under the SIL Open Font License';
const owners = [];
let ofl = '';
for (const file of fs.readdirSync(path.join(root, 'assets/fonts/licenses')).sort()) {
  const text = read(`assets/fonts/licenses/${file}`);
  const at = text.indexOf(OFL);
  if (at >= 0) {
    owners.push(text.slice(0, at).trim());
    ofl = text.slice(at);
  } else {
    const name = file.replace('.txt', '').replace(/(^|-)(\w)/g, (_, dash, c) => (dash ? ' ' : '') + c.toUpperCase());
    list.push({ name: `${name} font`, licence: 'Apache-2.0', text });
  }
}
list.push({ name: 'Material Design Icons font', licence: 'Apache-2.0', text: list.find((l) => l.licence === 'Apache-2.0').text });
list.push({ name: `${owners.length} bundled font families`, licence: 'OFL-1.1', text: `${owners.join('\n\n')}\n\n${ofl}` });

const out = path.join(root, 'src/app/home/licenceTexts.json');
fs.writeFileSync(out, `${JSON.stringify(list, null, 1)}\n`);
console.log(`${list.length} licences, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
