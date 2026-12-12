const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const marker = '.deskpet-portable.json';

function portableFiles(directory) {
  return fs.readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(item => item.name !== marker || item.parentPath !== directory)
    .map(item => {
      if (!item.isFile() && !item.isDirectory()) throw new Error('便携目录含有链接或特殊文件。');
      return path.relative(directory, path.join(item.parentPath, item.name)).split(path.sep).join('/');
    }).sort();
}

async function uninstallDeskPet() {
  const { app, dialog, shell } = require('electron');
  if (!app.isPackaged) throw new Error('卸载入口适用于打包后的 DeskPet。');
  const binaryDir = path.dirname(process.execPath);
  let target;
  let installer;
  if (process.platform === 'darwin') {
    target = path.resolve(binaryDir, '..', '..');
    if (path.extname(target) !== '.app') throw new Error('无法识别 DeskPet 应用包。');
  } else if (process.platform === 'win32') {
    const exe = path.join(binaryDir, 'Uninstall DeskPet.exe');
    if (fs.existsSync(exe)) installer = exe;
    else {
      let expected;
      try { expected = JSON.parse(fs.readFileSync(path.join(binaryDir, marker), 'utf8')); } catch {}
      if (!Array.isArray(expected)) throw new Error('这是旧版便携目录，请退出后移除旧版文件。');
      if (JSON.stringify(portableFiles(binaryDir)) !== JSON.stringify(expected)) {
        throw new Error('便携目录里有其他文件或目录。请先将它们移走，再卸载。');
      }
      target = binaryDir;
    }
  } else throw new Error('此平台不支持内置卸载。');

  const { response } = await dialog.showMessageBox({
    type: 'warning', title: '卸载 DeskPet', message: '确认卸载 DeskPet？',
    detail: installer || ('将移至废纸篓或回收站：\n' + target),
    buttons: ['取消', '卸载'], defaultId: 0, cancelId: 0
  });
  if (response !== 1) return;
  if (installer) {
    const error = await shell.openPath(installer);
    if (error) throw new Error(error);
  } else if (process.platform === 'darwin') {
    await shell.trashItem(target);
  } else {
    // Windows cannot recycle an executable while it is running.
    const script = `
try {
  Wait-Process -Id ([int]$env:DESKPET_EXIT_PID) -Timeout 25 -ErrorAction SilentlyContinue
  $root = $env:DESKPET_RECYCLE_DIR
  $manifest = Get-Content -LiteralPath (Join-Path $root '.deskpet-portable.json') -Raw | ConvertFrom-Json
  $items = @(Get-ChildItem -LiteralPath $root -Force -Recurse -ErrorAction Stop)
  if ($items | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw '目录中有链接。' }
  $actual = @($items | ForEach-Object { $_.FullName.Substring($root.Length + 1).Replace([char]92, [char]47) } | Where-Object { $_ -ne '.deskpet-portable.json' })
  if (Compare-Object -ReferenceObject @($manifest) -DifferenceObject $actual) { throw '目录内容已经改变。' }
  Add-Type -AssemblyName Microsoft.VisualBasic
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($root, 'OnlyErrorDialogs', 'SendToRecycleBin')
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'DeskPet')
}`;
    const system = process.env.SystemRoot || 'C:\\Windows';
    const powershell = path.join(system, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand',
      Buffer.from(script, 'utf16le').toString('base64')], {
      detached: true, stdio: 'ignore', windowsHide: true,
      env: { ...process.env, DESKPET_EXIT_PID: String(process.pid), DESKPET_RECYCLE_DIR: target }
    });
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
    child.unref();
  }
  app.quit();
}

module.exports = { uninstallDeskPet, portableFiles, marker };
