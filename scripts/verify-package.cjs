const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { portableFiles, marker } = require('../app/uninstall.cjs');

module.exports = async ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName === 'win32') {
    fs.writeFileSync(path.join(appOutDir, marker), JSON.stringify(portableFiles(appOutDir)));
  }
  if (electronPlatformName === 'darwin') {
    const bundle = path.join(appOutDir, packager.appInfo.productFilename + '.app');
    const dir = path.join(bundle, 'Contents', 'Resources', 'mac');
    const script = path.join(dir, 'mediaremote-adapter.pl');
    const framework = path.join(dir, 'MediaRemoteAdapter.framework');
    if (!fs.existsSync(script) || !fs.existsSync(path.join(framework, 'MediaRemoteAdapter'))) {
      throw new Error('macOS 播放组件未打包。请先运行 npm run prepare:mac。');
    }
    const output = execFileSync('/usr/bin/perl',
      [script, framework, 'get', '--now', '--micros', '--no-artwork'],
      { encoding: 'utf8', timeout: 6000 });
    JSON.parse(output);
  }
};
