const path = require('path');
const fs = require('fs-extra');
const nodemailer = require('nodemailer');

const WEBROOT = path.resolve(__dirname, '..'); //路径
const WEBROOT_SERVER = __dirname;
// 源码目录运行：运行时目录（日志、init.lock 等）固定在仓库根，config.json 也按仓库根解析
const WEBROOT_RUNTIME = WEBROOT;
const WEBROOT_LOG = path.join(WEBROOT_RUNTIME, 'log');
const config = require(path.join(WEBROOT, 'config.json'));
// PORT 环境变量优先于 config.json（nodemon.json 里 dev 模式用它把后端挪到 3001，给 vite dev server 让出 3000）
if (process.env.PORT) {
  config.port = Number(process.env.PORT);
}
const WEBCONFIG = config;

let insts = new Map();
let mail;

fs.ensureDirSync(WEBROOT_LOG);

if (WEBCONFIG.mail && WEBCONFIG.mail.enable) {
  mail = nodemailer.createTransport(WEBCONFIG.mail);
}

/**
 * 获取一个model实例，如果不存在则创建一个新的返回
 * @param {*} m class
 * @example
 * yapi.getInst(groupModel, arg1, arg2)
 */
function getInst(m, ...args) {
  if (!insts.get(m)) {
    insts.set(m, new m(args));
  }
  return insts.get(m);
}

function delInst(m) {
  try {
    insts.delete(m);
  } catch (err) {
    console.error(err); // eslint-disable-line
  }
}


let r = {
  fs: fs,
  path: path,
  WEBROOT: WEBROOT,
  WEBROOT_SERVER: WEBROOT_SERVER,
  WEBROOT_RUNTIME: WEBROOT_RUNTIME,
  WEBROOT_LOG: WEBROOT_LOG,
  WEBCONFIG: WEBCONFIG,
  getInst: getInst,
  delInst: delInst,
  getInsts: insts
};
if (mail) r.mail = mail;
module.exports = r;