/**
 * 字型子集化：掃 src/ 的 UI 字串（去註解，避免中文註解灌進字型），
 * 收集實際用到的字元 + 台羅聲調符碼位，用 pyftsubset 產生自架 woff2。
 * 保留 GPOS（mark/mkmk/ccmp）讓組合符（如 o̍ = o+U+030D）正確疊放。
 *
 * 來源 TTF 預期在 /tmp（由開發者先下載），輸出到 public/fonts/。
 * 執行：node scripts/build-fonts.mjs
 */

import { readFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

const PYFTSUBSET =
  [join(homedir(), 'Library/Python/3.9/bin/pyftsubset'), '/opt/homebrew/bin/pyftsubset'].find(
    existsSync,
  ) || 'pyftsubset';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'src');
const OUT = join(ROOT, 'public', 'fonts');
const TMP = '/tmp';

// 一定要納入的字元：ASCII 可印 + 台羅大小寫帶調 + 聲調組合符
const ALWAYS =
  ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~' +
  // 台羅常用母音帶調（含 precomposed）與品牌字
  'àáâāǎèéêēěìíîīǐòóôōǒùúûūǔ' +
  'tàu-kan-lo̍k鬥干樂' +
  '°→…';
// 台羅聲調組合符（明確指定 codepoint，pyftsubset 才不會丟）
const TONE_MARKS = [0x0300, 0x0301, 0x0302, 0x0304, 0x030c, 0x030d, 0x0358];

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '') // 區塊註解
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1'); // 行註解（避開 URL 的 //）
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (/\.(ts|css|html)$/.test(name) && !name.endsWith('.test.ts')) files.push(p);
  }
  return files;
}

const chars = new Set(ALWAYS);
for (const f of [...walk(SRC), join(ROOT, 'index.html'), join(ROOT, 'lab.html')]) {
  const text = stripComments(readFileSync(f, 'utf8'));
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    // 收 CJK 與一般標點（runtime 字串才會混 CJK；ASCII 已全包）
    if (cp > 0x2000) chars.add(ch);
  }
}

const text = [...chars].join('');
const unicodes = TONE_MARKS.map((c) => 'U+' + c.toString(16)).join(',');

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

const JOBS = [
  { src: 'NotoSansTC.ttf', out: 'noto-sans-tc.woff2' }, // CJK 標題與內文
  { src: 'Outfit.ttf', out: 'outfit.woff2' }, // Latin 顯示字
  { src: 'Inter.ttf', out: 'inter.woff2' }, // Latin UI 內文
  // 台羅羅馬字：Noto/Outfit/Inter 都沒有 U+030D（lo̍），改用含聲調符的 Gentium Plus
  { src: 'GentiumPlus.ttf', out: 'gentium.woff2' },
];

for (const job of JOBS) {
  const srcPath = join(TMP, job.src);
  if (!existsSync(srcPath)) {
    console.error(`缺少來源字型 ${srcPath} —— 請先下載到 /tmp`);
    process.exit(1);
  }
  const outPath = join(OUT, job.out);
  execFileSync(
    PYFTSUBSET,
    [
      srcPath,
      `--text=${text}`,
      `--unicodes=${unicodes}`,
      '--layout-features=*', // 保留 mark/mkmk/ccmp/kern/liga：組合符疊放
      '--flavor=woff2',
      `--output-file=${outPath}`,
    ],
    { stdio: 'inherit' },
  );
  const kb = (statSync(outPath).size / 1024).toFixed(1);
  console.log(`${job.out}: ${kb} KB`);
}
console.log(`字元數：${chars.size}`);
