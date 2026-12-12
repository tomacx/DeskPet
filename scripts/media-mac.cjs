const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');

if (process.platform !== 'darwin') throw new Error('此脚本需要在 macOS 上运行');
const version = 'v0.9.1';
const checksum = 'f8f5e10fe179740d33fe5f70742e8fd042a2879241877e750be6c74c13a0e385';
const output = path.resolve(__dirname, '../native/mac');
if (fs.existsSync(path.join(output, version)) && fs.existsSync(path.join(output, 'MediaRemoteAdapter.framework'))) process.exit(0);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'deskpet-media-'));
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });
try {
  const archive = path.join(temp, 'source.tar.gz');
  run('/usr/bin/curl', ['-fL', '--retry', '2', '--max-time', '45',
    'https://codeload.github.com/ungive/mediaremote-adapter/tar.gz/refs/tags/' + version, '-o', archive]);
  if (createHash('sha256').update(fs.readFileSync(archive)).digest('hex') !== checksum) {
    throw new Error('macOS 播放适配器源码校验失败');
  }
  run('/usr/bin/tar', ['-xzf', archive, '-C', temp, '--strip-components=1']);
  const build = path.join(temp, 'build');
  const cmake = process.env.DESKPET_CMAKE || 'cmake';
  run(cmake, ['-S', temp, '-B', build, '-DCMAKE_BUILD_TYPE=Release', '-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0']);
  run(cmake, ['--build', build, '--target', 'MediaRemoteAdapter', '--parallel', '4']);
  fs.mkdirSync(output, { recursive: true });
  const framework = path.join(output, 'MediaRemoteAdapter.framework');
  fs.rmSync(framework, { recursive: true, force: true });
  fs.cpSync(path.join(build, 'MediaRemoteAdapter.framework'), framework, { recursive: true, verbatimSymlinks: true });
  fs.copyFileSync(path.join(temp, 'bin/mediaremote-adapter.pl'), path.join(output, 'mediaremote-adapter.pl'));
  fs.copyFileSync(path.join(temp, 'LICENSE'), path.join(output, 'LICENSE'));
  fs.writeFileSync(path.join(output, version), '');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
