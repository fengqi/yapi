/**
 * 开发模式并行启动器：前端（vite 热更新，3000）+ 后端（nodemon 自动重启，PORT=3001）
 * 替代 package.json 里堆砌 concurrently 长命令，用法：npm run dev
 */
const { spawn } = require('child_process');
const path = require('path');

// 直接 node 运行时没有 npm scripts 的 PATH 注入，手动补上 node_modules/.bin
const binDir = path.join(__dirname, '..', 'node_modules', '.bin');
const env = {
  ...process.env,
  PATH: binDir + (process.platform === 'win32' ? ';' : ':') + process.env.PATH
};

const children = [
  spawn('vite', { shell: true, stdio: 'inherit', env }),
  spawn('nodemon', ['server/app.js', '-L'], { shell: true, stdio: 'inherit', env })
];

// 任一子进程异常退出（如 3000 端口被占导致 vite strictPort 失败），终止全部并透传退出码
children.forEach(child => {
  child.on('exit', code => {
    if (code !== 0 && code !== null) {
      children.forEach(c => c !== child && c.kill());
      process.exit(code);
    }
  });
});

process.on('SIGINT', () => {
  children.forEach(c => c.kill());
  process.exit(0);
});
