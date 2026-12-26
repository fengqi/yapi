const yapi = require('../yapi')

const crypto = require('crypto');

/*
  Node 22+ 移除了 crypto.createCipher/createDecipher，这里用 createCipheriv 复刻其行为：
  createCipher('aes192', password) 内部是 OpenSSL EVP_BytesToKey(MD5, salt=null, 1 轮)
  派生出 24 字节 key + 16 字节 iv，再 aes-192-cbc 加密（PKCS7 填充）。
  按同样方式派生后，历史上由 createCipher 生成的 token 仍可正常解密，无需失效。
*/
const deriveKeyIv = function(password, keyLen, ivLen) {
  const pass = Buffer.from(password, 'utf8');
  const chunks = [];
  let prev = Buffer.alloc(0);
  let total = 0;
  while (total < keyLen + ivLen) {
    const hash = crypto.createHash('md5');
    hash.update(Buffer.concat([prev, pass]));
    prev = hash.digest();
    chunks.push(prev);
    total += prev.length;
  }
  const material = Buffer.concat(chunks);
  return {
    key: material.subarray(0, keyLen),
    iv: material.subarray(keyLen, keyLen + ivLen)
  };
};

// 创建加密算法
const aseEncode = function(data, password) {
  const { key, iv } = deriveKeyIv(password, 24, 16);
  const cipher = crypto.createCipheriv('aes192', key, iv);

  let crypted = cipher.update(data, 'utf-8', 'hex');

  crypted += cipher.final('hex');

  return crypted;
};

// 创建解密算法
const aseDecode = function(data, password) {
  const { key, iv } = deriveKeyIv(password, 24, 16);
  const decipher = crypto.createDecipheriv('aes192', key, iv);

  let decrypted = decipher.update(data, 'hex', 'utf-8');

  decrypted += decipher.final('utf-8');
  return decrypted;
};

const defaultSalt = 'abcde';

exports.getToken = function getToken(token, uid){
  if(!token)throw new Error('token 不能为空')
  yapi.WEBCONFIG.passsalt = yapi.WEBCONFIG.passsalt || defaultSalt;
  return aseEncode(uid + '|' + token, yapi.WEBCONFIG.passsalt)
}

exports.parseToken = function parseToken(token){
  if(!token)throw new Error('token 不能为空')
  yapi.WEBCONFIG.passsalt = yapi.WEBCONFIG.passsalt || defaultSalt;
  let tokens;
  try{
    tokens = aseDecode(token, yapi.WEBCONFIG.passsalt)
  }catch(e){}
  if(tokens && typeof tokens === 'string' && tokens.indexOf('|') > 0){
    tokens = tokens.split('|')
    return {
      uid: tokens[0],
      projectToken: tokens[1]
    }
  }
  return false;

}
