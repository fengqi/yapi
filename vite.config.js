import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import esbuild from 'esbuild';
import path from 'path';
import fs from 'fs';
import { exts } from './common/config.js';

const r = p => path.resolve(__dirname, p);
const pkg = JSON.parse(fs.readFileSync(r('package.json'), 'utf8'));
// config.json 是环境配置不进 git（CI/新 clone 没有），与 make-dist.js 同策略回退到模板
const configPath = fs.existsSync(r('config.json')) ? 'config.json' : 'config_example.json';
const config = fs.existsSync(r(configPath)) ? JSON.parse(fs.readFileSync(r(configPath), 'utf8')) : {};

/**
 * 生成 client/plugin-module.js（替代原 ykit.config.js 的 initPlugins）
 * 收集 config.json 声明的插件与 common/config.js 中的内置 exts 插件，
 * 以 ESM 形式输出，供 client/plugin.js 引入。
 */
function generatePluginModule() {
  const configPlugins = Array.isArray(config.plugins) ? config.plugins : [];
  const imports = [];
  const entries = [];
  let i = 0;
  const add = (name, importPath, options) => {
    const varName = `_plugin_${i++}`;
    imports.push(`import ${varName} from '${importPath}';`);
    entries.push(`  '${name}': { module: ${varName}, options: ${options} }`);
  };
  for (const p of configPlugins) {
    const clientPath = `yapi-plugin-${p.name}/client.js`;
    if (fs.existsSync(r(`node_modules/${clientPath}`))) {
      add(p.name, clientPath, p.options ? JSON.stringify(p.options) : 'undefined');
    }
  }
  for (const p of exts) {
    const localPath = `exts/yapi-plugin-${p.name}/client.js`;
    if (fs.existsSync(r(localPath))) {
      add(p.name, localPath, p.options ? JSON.stringify(p.options) : 'undefined');
    }
  }
  const code = `${imports.join('\n')}\n\nexport default {\n${entries.join(',\n')}\n};\n`;
  fs.writeFileSync(r('client/plugin-module.js'), code);
}
generatePluginModule();

// client/exts 客户端代码在 dev 时依赖的 CJS 共享模块，必须预打包成 ESM
// （服务端仍 require 这些 CJS 源文件，预打包只影响 dev 的浏览器侧）
const commonDeps = [
  'common/utils.js',
  'common/postmanLib.js',
  'common/mock-extra.js',
  'common/HandleImportData',
  'common/createContext',
  'common/variable.js',
  'common/schema-transformTo-table.js',
  'common/diff-view.js',
  'common/power-string.js',
  'common/tui-editor/dist/tui-editor-Editor-all.min.js',
  // 插件入口 index.js/run.js 也是 CJS，被插件 client 组件 ESM 导入（如 httpCodes），dev 同样需要预打包
  'exts/yapi-plugin-advanced-mock/index.js',
  'exts/yapi-plugin-import-swagger/run.js'
];

export default defineConfig({
  root: r('client'),
  publicDir: false,
  plugins: [
    // 老依赖（recharts/sockjs-client 等）在浏览器代码里引用 events/buffer/process 等 Node 内置模块，统一注入 polyfill
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true }
    }),
    react({
      // JSX 写在 .js 文件里，必须显式包含；React 16 无 jsx-runtime，用经典编译模式
      include: /\.(js|jsx)$/,
      jsxRuntime: 'classic',
      babel: {
        plugins: [
          ['@babel/plugin-proposal-decorators', { legacy: true }],
          // plugin-react classic 模式依赖 esbuild 转 JSX，但 esbuild 不处理 .js，
          // 因此 JSX 转换必须显式交给 babel
          ['@babel/plugin-transform-react-jsx', { runtime: 'classic' }]
        ]
      }
    }),
    {
      // json-schema-editor-visual 等 npm 包源码内含未转译的 JSX，build 阶段用 esbuild 现场转换
      // （dev 阶段由 optimizeDeps 预打包覆盖）
      name: 'yapi-jsx-dep',
      enforce: 'pre',
      transform(code, id) {
        if (id.replace(/\\/g, '/').includes('/node_modules/json-schema-editor-visual/') && id.endsWith('.js')) {
          return esbuild.transform(code, { loader: 'jsx', sourcemap: false }).then(res => ({
            code: res.code,
            map: null
          }));
        }
      }
    },
  ],
  resolve: {
    alias: {
      client: r('client'),
      common: r('common'),
      exts: r('exts'),
      // 该包 main 指向未转译的源码（含 JSX），改用其自带 UMD 产物
      'json-schema-editor-visual': r('node_modules/json-schema-editor-visual/dist/main.js'),
      // antd 3 的 es 产物用命名空间访问 moment，新版 moment 的 jsnext ESM 入口
      // 只有 default 导出，强制走 CJS 入口由 commonjs 插件包装
      moment: r('node_modules/moment/moment.js')
    }
  },
  define: {
    'process.env.version': JSON.stringify(pkg.version),
    'process.env.versionNotify': JSON.stringify(
      config.versionNotify === undefined ? true : config.versionNotify
    )
  },
  optimizeDeps: {
    include: [...commonDeps, 'json-schema-editor-visual'],
    esbuildOptions: {
      // 预打包时允许依赖里的 .js 携带 JSX
      loader: { '.js': 'jsx' }
    }
  },
  css: {
    preprocessorOptions: {
      scss: {
        // 老代码用的 @import 与 / 除法在 Dart Sass 3.0 才移除，先静默这两类弃用告警（纯噪音）
        silenceDeprecations: ['import', 'slash-div']
      },
      less: {
        // antd 3 的 less 里内嵌 JS 表达式（bezierEasing 等），必须开启
        javascriptEnabled: true
      }
    }
  },
  server: {
    // dev 入口占 3000（与生产 npm start 保持一致），后端经 PORT=3001 挪位（见 nodemon.json）
    port: 3000,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true, ws: true },
      '/mock': { target: 'http://127.0.0.1:3001', changeOrigin: true },
      // 字体/静态资源在 static/ 下（如 antd 图标字体 /iconfont/iconfont.woff），由后端 koa-static 托管
      '/iconfont': { target: 'http://127.0.0.1:3001', changeOrigin: true },
      '/image': { target: 'http://127.0.0.1:3001', changeOrigin: true },
      '/attachment': { target: 'http://127.0.0.1:3001', changeOrigin: true }
    }
  },
  build: {
    // 直接输出到 static/：index.html 落在 static 根（后端静态服务入口），
    // JS/CSS 产物落 static/prd/（与旧 webpack 产物路径兼容）
    outDir: r('static'),
    emptyOutDir: false,
    commonjsOptions: {
      // Vite 默认只对 node_modules 做 CJS→ESM 包装，
      // common/ 与 exts/（插件入口 index.js/server.js）也是仓库内 CJS，必须显式纳入；
      // transformMixedEsModules：部分依赖（如 antd lib）的 CJS 产物混有动态 require，默认跳过会泄漏裸 require 到浏览器
      transformMixedEsModules: true,
      include: [/\/node_modules\//, /\/common\//, /\/exts\//]
    },
    rollupOptions: {
      output: {
        // 保持与旧 webpack 产物一致的路径与命名风格：static/prd/[name]@[hash].js
        entryFileNames: 'prd/[name]@[hash].js',
        chunkFileNames: 'prd/[name]@[hash].js',
        assetFileNames: 'prd/[name]@[hash][extname]'
      }
    }
  }
});
