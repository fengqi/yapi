/**
 * 打包可运行产物到 dist/：后端源码 + 前端构建产物 + 生产依赖
 * 用法：npm run dist（内部会先执行前端构建）
 * dist/ 即为交付物：目标机器解压后 node server/app.js 即可运行（需 node 24 + mongo 4.x）
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

// 运行时必需的目录与文件
const COPY_DIRS = ['server', 'common', 'exts', 'static'];
const COPY_FILES = ['package.json', 'package-lock.json', 'config.json', 'README.md'];

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

for (const d of COPY_DIRS) {
  fs.cpSync(path.join(ROOT, d), path.join(DIST, d), { recursive: true });
}
// config.json 是环境相关配置（不进 git）；新 clone 的仓库没有它时用模板兜底
for (const f of COPY_FILES) {
  const src = path.join(ROOT, f);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(DIST, f));
  } else if (f === 'config.json' && fs.existsSync(path.join(ROOT, 'config_example.json'))) {
    fs.copyFileSync(path.join(ROOT, 'config_example.json'), path.join(DIST, f));
    console.log('提示：根目录没有 config.json，已在 dist 中使用 config_example.json 模板，部署前请修改数据库地址');
  }
}

// 只装生产依赖，vite/babel 等开发工具不进 dist
// 依赖全为纯 JS，node_modules 直接随包带走，目标机器无需 npm install
// --ignore-scripts：跳过 install 脚本（server/install.js 需连接 MongoDB 初始化，装依赖时不应触发）
const res = spawnSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--legacy-peer-deps', '--loglevel=error'], {
  cwd: DIST,
  stdio: 'inherit',
  shell: true
});
if (res.status !== 0) {
  console.error('dist 依赖安装失败');
  process.exit(res.status || 1);
}

console.log('dist/ 打包完成：拷贝或压缩 dist/ 到目标机器，配置好 config.json 后 node server/app.js 即可运行');
