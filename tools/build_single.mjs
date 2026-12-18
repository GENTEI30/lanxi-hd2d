#!/usr/bin/env node
/**
 * 单文件发行版构建器
 * ---------------------------------------------------------------------------
 * 把整个工程压成一个可直接双击（file://）打开的 HTML：
 *   1. src/ 下全部 ES Modules 按依赖图打包为一段经典脚本（自写极简 module 运行时，
 *      不做压缩/混淆，保留原始行号与注释，便于线上排查）；
 *   2. src/style.css 内联为 <style>；
 *   3. public/assets/ 的清单与全部图片以 data URL 内联到 window.__ASSET_BUNDLE__，
 *      Assets.load() 检测到该对象时不再 fetch（file:// 下 fetch 会被 CORS 拦截）。
 *
 * 用法：
 *   node tools/build_single.mjs                 # 产出 dist/lanxi-hd2d.html
 *   node tools/build_single.mjs --out=xxx.html  # 指定输出路径
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argOut = process.argv.find((a) => a.startsWith('--out='));
const OUT = path.resolve(ROOT, argOut ? argOut.slice(6) : 'dist/lanxi-hd2d.html');
const ENTRY = 'src/main.js';

// ---------------------------------------------------------------------------
// 1. 模块打包
// ---------------------------------------------------------------------------
function listModules(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name).replace(/\\/g, '/');
    if (e.isDirectory()) out.push(...listModules(p));
    else if (p.endsWith('.js')) out.push(path.relative(ROOT, p).replace(/\\/g, '/'));
  }
  return out.sort();
}

function resolveId(fromId, spec) {
  if (!spec.startsWith('.')) throw new Error(`${fromId}: 只支持相对路径导入，遇到 "${spec}"`);
  const id = path.posix.normalize(path.posix.join(path.posix.dirname(fromId), spec));
  if (!id.startsWith('src/')) throw new Error(`${fromId}: 导入越出 src/ —— ${spec}`);
  return id;
}

function transformModule(id, code) {
  const exportsOut = [];
  let out = code.replace(/\r\n/g, '\n');

  // import * as NS from '...'
  out = out.replace(/^import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
    (m, ns, spec) => `const ${ns} = __require(${JSON.stringify(resolveId(id, spec))});`);

  // import { a, b as c } from '...'（支持跨行与尾逗号）
  out = out.replace(/^import\s+\{([\s\S]*?)\}\s*from\s+['"]([^'"]+)['"];?[ \t]*$/gm, (m, inner, spec) => {
    const binds = inner.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
      const mm = s.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      return mm ? `${mm[1]}: ${mm[2]}` : s;
    }).join(', ');
    return `const { ${binds} } = __require(${JSON.stringify(resolveId(id, spec))});`;
  });

  // import 默认值 from '...'
  out = out.replace(/^import\s+([A-Za-z_$][\w$]*)\s+from\s+['"]([^'"]+)['"];?[ \t]*$/gm,
    (m, name, spec) => `const ${name} = __require(${JSON.stringify(resolveId(id, spec))}).default;`);

  // import '...'（副作用）
  out = out.replace(/^import\s+['"]([^'"]+)['"];?[ \t]*$/gm,
    (m, spec) => `__require(${JSON.stringify(resolveId(id, spec))});`);

  // export { a, b as c };
  out = out.replace(/^export\s+\{([^}]*)\};?[ \t]*$/gm, (m, inner) => {
    for (const part of inner.split(',').map((s) => s.trim()).filter(Boolean)) {
      const mm = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      exportsOut.push(mm ? `${mm[2]}: ${mm[1]}` : part);
    }
    return '';
  });

  // export default <ident>;
  out = out.replace(/^export\s+default\s+([A-Za-z_$][\w$]*)\s*;?[ \t]*$/gm, (m, name) => {
    exportsOut.push(`default: ${name}`);
    return '';
  });

  // export [async] function / class / const / let / var
  out = out.replace(/^export\s+(async\s+function|function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm, (m, kind, name) => {
    exportsOut.push(name);
    return `${kind} ${name}`;
  });

  // 兜底：仍有漏网的 import/export 说明模块里用了不支持的写法，直接报错指出位置
  const leftover = out.match(/^\s*(import|export)\b.*$/m);
  if (leftover) throw new Error(`${id}: 无法转换的模块语句 -> ${leftover[0].trim().slice(0, 80)}`);

  const assigns = [...new Set(exportsOut)].map((e) => {
    const mm = e.match(/^([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)$/);
    return mm ? `__exports.${mm[1]} = ${mm[2]};` : `__exports.${e} = ${e};`;
  });
  out = `${out.trimEnd()}\n${assigns.join('\n')}\n`;
  return out;
}

function bundle(entry) {
  const ids = listModules(path.join(ROOT, 'src'));
  const parts = [];
  for (const id of ids) {
    const code = fs.readFileSync(path.join(ROOT, id), 'utf8');
    const body = transformModule(id, code);
    parts.push(`// ===== ${id} =====\n__defs[${JSON.stringify(id)}] = function (__exports, __require) {\n'use strict';\n${body}\n};`);
  }
  const runtime = `(function () {
'use strict';
const __defs = {};
const __cache = {};
function __require(id) {
  const hit = __cache[id];
  if (hit) return hit;
  const fn = __defs[id];
  if (!fn) throw new Error('模块不存在：' + id);
  const exports = {};
  __cache[id] = exports;
  fn(exports, __require);
  return exports;
}
${parts.join('\n\n')}
__require(${JSON.stringify(entry)});
})();`;
  return { code: runtime, count: ids.length };
}

// ---------------------------------------------------------------------------
// 2. 资产内联（data URL）
// ---------------------------------------------------------------------------
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.json': 'application/json' };

function inlineAssets() {
  const assetRoot = path.join(ROOT, 'public', 'assets');
  const manifest = JSON.parse(fs.readFileSync(path.join(assetRoot, 'manifest.json'), 'utf8'));
  const files = {};
  const missing = [];
  let bytes = 0, count = 0;
  for (const cat of ['spritesheets', 'textures', 'signs', 'art']) {
    for (const v of Object.values(manifest[cat] || {})) {
      if (!v || !v.src || files[v.src]) continue;
      const f = path.join(assetRoot, v.src);
      if (!fs.existsSync(f)) { missing.push(v.src); continue; }
      const buf = fs.readFileSync(f);
      const mime = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
      files[v.src] = `data:${mime};base64,${buf.toString('base64')}`;
      bytes += buf.length; count++;
    }
  }
  if (missing.length) throw new Error(`资产清单引用了不存在的文件：${missing.join(', ')}`);
  return { manifest, files, bytes, count };
}

// ---------------------------------------------------------------------------
// 3. 组装 HTML
// ---------------------------------------------------------------------------
function build() {
  const t0 = Date.now();
  const { code, count: modCount } = bundle(ENTRY);
  const { manifest, files, bytes, count: imgCount } = inlineAssets();
  const css = fs.readFileSync(path.join(ROOT, 'src', 'style.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  // JSON 里的 "<" 转义，避免出现 </script> 提前闭合
  const safeJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const bundleScript = `<script>window.__ASSET_BUNDLE__=${safeJson({ manifest, files })};</script>\n<script>\n${code}</script>`;

  let out = html;
  const cssTag = /<link\s+rel="stylesheet"\s+href="\.\/src\/style\.css"\s*\/?>/;
  const jsTag = /<script\s+type="module"\s+src="\.\/src\/main\.js"\s*><\/script>/;
  if (!cssTag.test(out)) throw new Error('index.html 中未找到样式表链接');
  if (!jsTag.test(out)) throw new Error('index.html 中未找到模块入口脚本');
  out = out.replace(cssTag, `<style>\n${css}\n</style>`);
  // 用函数替换，避免代码里的 $& 等被当作替换模式
  out = out.replace(jsTag, () => bundleScript);
  out = out.replace('<title>歧路旅人：岚溪纪行 · HD-2D</title>', '<title>歧路旅人：岚溪纪行 · HD-2D（单文件版）</title>');
  out = out.replace('</head>', '  <!-- 单文件发行版：由 tools/build_single.mjs 生成，全部脚本、样式与图片均已内联，可离线双击打开 -->\n</head>');
  out = out.replace('<meta charset="utf-8" />', '<meta charset="utf-8" />\n  <meta name="generator" content="lanxi build_single" />');

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, out, 'utf8');

  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(`[single] 输出：${path.relative(ROOT, OUT)}`);
  console.log(`[single] 模块 ${modCount} 个 · 脚本 ${kb(Buffer.byteLength(code))} · 样式 ${kb(Buffer.byteLength(css))}`);
  console.log(`[single] 内联图片 ${imgCount} 张（原始 ${kb(bytes)} → base64 后约 ${kb(out.length - Buffer.byteLength(code) - Buffer.byteLength(css))}）`);
  console.log(`[single] 总体积 ${kb(fs.statSync(OUT).size)}，用时 ${Date.now() - t0} ms`);
}

build();
