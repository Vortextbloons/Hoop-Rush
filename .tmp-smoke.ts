import { generatePlayerAppearance, generateUniquePlayerAppearance } from './packages/engine/src/prospect-gen/appearance.ts';
import { faceToSvgString } from 'facesjs';

let none = 0;
const hairs = new Set<string>();
const heritages = ['african', 'european', 'east-asian', 'latino', 'north-american', 'pacific-islander', 'mediterranean'] as const;
for (let i = 0; i < 300; i++) {
  const a = generatePlayerAppearance({
    seed: `test-${i}`,
    age: 18 + (i % 20),
    heritageBucket: heritages[i % 7],
    heightInches: 72 + (i % 18),
  });
  if (a.facialHair.id === 'none') none++;
  hairs.add(a.hair.id);
  const s = faceToSvgString(a);
  if (!s.includes('<svg')) throw new Error('bad svg');
}
console.log('generated 300 ok, hair styles', hairs.size, 'facial none count', none);
const a = generatePlayerAppearance({ seed: 'same', age: 22 });
const b = generatePlayerAppearance({ seed: 'same', age: 22 });
console.log('deterministic', JSON.stringify(a) === JSON.stringify(b));
const u = generateUniquePlayerAppearance({ seed: 'same', age: 22, existingGroups: [{ appearances: [a], threshold: 0.85 }] });
console.log('reroll attempts', u.attempts, 'changed', JSON.stringify(u.appearance) !== JSON.stringify(a));
const young = generatePlayerAppearance({ seed: 'young', age: 18, heritageBucket: 'african' });
console.log('sample', JSON.stringify(young));
