// 常量数据源在 common/variable.js（CJS，供 server 运行时 require）；
// 本文件是客户端 ESM 转发层，所有 client 内部对 variable 的引用保持原路径不变
import variable from 'common/variable.js';

export default variable;
export const MOCK_SOURCE = variable.MOCK_SOURCE;
