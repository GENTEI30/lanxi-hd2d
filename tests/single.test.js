/**
 * 单文件发行版（dist/lanxi-hd2d.html）构建产物检查：
 * 纯 Node 校验语法、内联完整性与「零外链」，真实浏览器 file:// 验证见 tools/e2e/verify-single.mjs。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist', 'lanxi-hd2d.html');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'manifest.json'), 'utf8'));

function ensureBuilt() {
  execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build_single.mjs')], { cwd: ROOT, stdio: 'pipe' });
  return fs.readFileSync(OUT, 'utf8');
}

test('单文件构建：可重复执行，产物存在且体积合理', () => {
  const first = ensureBuilt();
  const size1 = Buffer.byteLength(first);
  const second = ensureBuilt();
  assert.equal(Buffer.byteLength(second), size1, '两次构建产物大小应一致（确定性输出）');
  assert.ok(size1 > 400 * 1024 && size1 < 3 * 1024 * 1024, `单文件体积应在 0.4~3 MB（实际 ${(size1 / 1024).toFixed(0)} KB）`);
  assert.ok(first.startsWith('<!DOCTYPE html>'), '应为完整 HTML 文档');
});

test('单文件是自包含的：无模块入口、无外链样式/脚本，全部图片为内联 data URL', () => {
  const html = ensureBuilt();
  assert.ok(!/<script[^>]+type=["']module["']/.test(html), '不应残留 type="module" 脚本（file:// 下会被 CORS 拦截）');
  assert.ok(!/<script[^>]+\bsrc=/.test(html), '不应有外部脚本引用');
  assert.ok(!/<link[^>]+rel=["']stylesheet["']/.test(html), '样式应已内联，不应残留 stylesheet 链接');
  assert.ok(!/https?:\/\//.test(html.replace(/https?:\/\/www\.w3\.org\/[^"'\s]*/g, '')), '除 SVG 命名空间外不应出现 http(s) 地址');
  const n = (html.match(/data:image\/png;base64,/g) || []).length;
  const expected = ['spritesheets', 'textures', 'signs', 'art'].reduce((a, k) => a + Object.keys(manifest[k] || {}).length, 0);
  assert.ok(n >= expected, `应内联至少 ${expected} 张 PNG（实际 ${n}）`);
  assert.ok(html.includes('window.__ASSET_BUNDLE__='), '应内嵌资产包');
});

test('单文件脚本语法有效，且每个模块的 import/export 已被转换', () => {
  const html = ensureBuilt();
  const parts = html.split('<script>');
  assert.ok(parts.length >= 3, '应包含「资产包」与「游戏脚本」两个 classic script');
  const js = parts[parts.length - 1].split('</script>')[0];
  assert.doesNotThrow(() => new Function(js), '打包后的脚本应能通过语法解析');
  assert.ok(js.includes("__require(\"src/main.js\")"), '应以 src/main.js 为入口');
  assert.ok(!/^\s*(import|export)\s/m.test(js.replace(/^\s*\/\/.*$/gm, '')), '不应残留顶层 import/export 语句');
  const mods = (js.match(/^__defs\["/gm) || []).length;
  assert.ok(mods >= 25, `应打包全部源码模块（实际 ${mods} 个）`);
});
