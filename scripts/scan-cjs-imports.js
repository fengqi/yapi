/**
 * 扫描浏览器可达 import 链上的 CJS/ESM 混引问题（Vite dev 原生 ESM 下具名/默认导入 CJS 会崩）
 * 用法：node scripts/scan-cjs-imports.js
 * 输出：每条 [导入方] -> [被导入方(CJS)] 及其导入形式（default/具名）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const alias = { client: 'client', common: 'common', exts: 'exts' };

const isCjs = file => {
  const code = fs.readFileSync(file, 'utf8');
  return /\bmodule\.exports\b|\bexports\.\w+\s*=|\bexports\[['"]/.test(code) && !/^\s*export\s/m.test(code);
};

// 解析 import 语句（含多行、解构、default、裸 import 'x'）
const importsOf = code => {
  const out = [];
  const re = /import\s+(?:([\w$]+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    const spec = m[3] || m[4];
    const hasDefault = !!m[1] || (!m[2] && !m[3]);
    const named = m[2] ? m[2].split(',').map(s => s.trim()).filter(Boolean) : [];
    out.push({ spec, hasDefault, named, sideEffectOnly: !m[3] && !m[1] && !m[2] });
  }
  return out;
};

const resolveSpec = (spec, importer) => {
  if (spec.startsWith('.')) return path.resolve(path.dirname(importer), spec);
  for (const [key, dir] of Object.entries(alias)) {
    if (spec === key || spec.startsWith(key + '/')) {
      return path.join(ROOT, dir, spec.slice(key.length + 1));
    }
  }
  return null; // 裸包名，走 node_modules，prod/dev 均由插件处理
};

const withExt = p => {
  for (const e of ['', '.js', '.jsx', '/index.js']) {
    const f = p + e;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
};

// 从客户端入口广度优先遍历，只走浏览器可达链
const entries = [
  path.join(ROOT, 'client', 'index.js'),
  path.join(ROOT, 'client', 'plugin.js'),
  ...fs.readdirSync(path.join(ROOT, 'exts')).flatMap(d => [
    path.join(ROOT, 'exts', d, 'client.js'),
    path.join(ROOT, 'exts', d, 'index.js') // index.js 可能被 client 链引入
  ])
].filter(f => fs.existsSync(f));

const seen = new Set();
const problems = [];
const queue = [...entries];
while (queue.length) {
  const file = queue.shift();
  if (seen.has(file)) continue;
  seen.add(file);
  const code = fs.readFileSync(file, 'utf8');
  for (const imp of importsOf(code)) {
    const resolved = resolveSpec(imp.spec, file);
    if (!resolved) continue;
    const target = withExt(resolved);
    if (!target) continue;
    if (isCjs(target)) {
      problems.push({
        importer: path.relative(ROOT, file),
        target: path.relative(ROOT, target),
        spec: imp.spec,
        default: imp.hasDefault,
        named: imp.named.join(', ') || '-'
      });
    }
    queue.push(target);
  }
}

if (!problems.length) {
  console.log('浏览器可达链上未发现 CJS 被具名/默认导入的问题');
} else {
  problems.forEach(p => console.log(`[${p.importer}] -> [${p.target}]  spec:'${p.spec}'  default:${p.default}  named:${p.named}`));
  console.log(`共 ${problems.length} 处`);
  console.log('\n注意：dev 下 CJS 依赖 optimizeDeps 预打包转 ESM，改写要求 specifier 与 include 键精确匹配；');
  console.log('相对路径或无扩展名的 alias 导入不会被改写，需改成与 vite.config commonDeps 一致的 alias+扩展名形式。');
}
