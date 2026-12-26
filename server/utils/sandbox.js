const vm = require('vm');

/**
 * 沙箱执行用户脚本（替代已废弃的 safeify）
 *
 * - context 作为沙箱全局对象，脚本内可直接读写其属性（如 mockJson、resHeader）
 * - 脚本包装成 async 函数执行，兼容用户脚本中使用 await 的场景
 * - this 绑定到沙箱上下文，最后返回 this 以保持与原 safeify 的返回契约一致
 * - timeout 只约束同步执行部分；脚本内的异步操作无法被强制中断
 */
module.exports = async function sandboxFn(context, script) {
    context = context || {};

    // 将 context 变为可被 vm 访问的上下文对象，属性变更直接透传回原对象
    const sandboxContext = vm.createContext(context);

    const wrapper = `(function(){ return (async function(){ ${script}; return this; }) })()`;
    const asyncFn = vm.runInContext(wrapper, sandboxContext, {
        timeout: 3000,
        displayErrors: true
    });

    // this 绑定到沙箱上下文，脚本里 this.xxx 与裸全局变量访问等价
    const result = await asyncFn.call(sandboxContext);
    return result;
};
