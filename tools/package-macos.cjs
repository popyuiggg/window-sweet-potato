'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { name, version } = require('../package.json');
const runtimeFiles = require('./runtime-files.json');

const product = '窗边番薯';
const identifier = 'io.github.popyuiggg.window-sweet-potato';
const nodeVersion = 'v24.19.0';
// https://nodejs.org/dist/v24.19.0/SHASUMS256.txt
const nodeChecksums = {
  arm64: '8294b7aa9b03997481c06babf1e8b270c859358f27da57a11509afe537ac381d',
  x64: 'd1b5e999db158c62fe8f7267a4476b035d8bd93b1a605bac24a3f0dd166e3316',
};
const root = path.resolve(__dirname, '..');
const templates = path.join(__dirname, 'macos-package');
const work = path.join(root, 'work');
const dist = path.join(root, 'dist');

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit' });
}

function output(command, args) {
  return execFileSync(command, args, { encoding: 'utf8' }).trim();
}

function sha256(filename) {
  return output('/usr/bin/shasum', ['-a', '256', filename]).split(/\s+/, 1)[0];
}

function installNode(stage, runtime, arch) {
  const folder = `node-${nodeVersion}-darwin-${arch}`;
  const filename = `${folder}.tar.gz`;
  const cached = path.join(work, filename);
  fs.mkdirSync(runtime, { recursive: true });

  // Replace the shared cache only after the download has been verified.
  if (!fs.existsSync(cached) || sha256(cached) !== nodeChecksums[arch]) {
    const download = path.join(stage, filename);
    run('/usr/bin/curl', ['-fsSL', '--retry', '2', '--max-time', '120', '-o', download, `https://nodejs.org/dist/${nodeVersion}/${filename}`]);
    if (sha256(download) !== nodeChecksums[arch]) throw new Error(`Node.js 校验失败。${filename}`);
    fs.renameSync(download, cached);
  }
  run('/usr/bin/tar', ['-xf', cached, '-C', stage, `${folder}/bin/node`, `${folder}/LICENSE`]);
  fs.copyFileSync(path.join(stage, folder, 'bin', 'node'), path.join(runtime, 'node'));
  fs.copyFileSync(path.join(stage, folder, 'LICENSE'), path.join(runtime, 'LICENSE.txt'));
}

function setPlist(plist, fields) {
  for (const [key, value] of Object.entries(fields)) {
    run('/usr/bin/plutil', ['-replace', key, '-string', value, plist]);
  }
}

function buildApplication(stage, bundle, arch) {
  const executable = require('electron');
  const electron = path.resolve(executable, '../../..');
  const target = arch === 'arm64' ? 'arm64' : 'x86_64';
  if (output('/usr/bin/lipo', ['-archs', executable]) !== target) {
    throw new Error(`Electron 架构与当前 Node.js 不匹配。需要 ${target} 版本。`);
  }
  run('/usr/bin/ditto', [electron, bundle]);
  const contents = path.join(bundle, 'Contents');
  const resources = path.join(contents, 'Resources');
  const app = path.join(resources, 'app');
  const game = path.join(app, 'game');
  const licenses = path.join(resources, 'licenses');
  fs.mkdirSync(licenses);
  fs.copyFileSync(path.join(electron, '..', 'LICENSE'), path.join(licenses, 'Electron-LICENSE.txt'));
  fs.copyFileSync(path.join(electron, '..', 'LICENSES.chromium.html'), path.join(licenses, 'LICENSES.chromium.html'));

  const originalIcon = path.join(stage, 'sweet-potato.png');
  run('/usr/bin/sips', ['-s', 'format', 'png', path.join(root, 'game/service-tray.ico'), '--out', originalIcon]);
  run('/usr/bin/sips', ['-s', 'format', 'icns', originalIcon, '--out', path.join(resources, 'sweet-potato.icns')]);
  setPlist(path.join(contents, 'Info.plist'), {
    CFBundleDisplayName: product, CFBundleName: product, CFBundleIdentifier: identifier,
    CFBundleVersion: version, CFBundleShortVersionString: version, CFBundleIconFile: 'sweet-potato.icns',
  });
  fs.rmSync(path.join(resources, 'default_app.asar'));

  fs.mkdirSync(game, { recursive: true });
  for (const entry of runtimeFiles) {
    fs.cpSync(path.join(root, 'game', entry), path.join(game, entry), { recursive: true });
  }
  fs.cpSync(path.join(root, 'docs'), path.join(app, 'docs'), { recursive: true });
  fs.copyFileSync(path.join(root, 'README.md'), path.join(app, 'README.md'));
  fs.copyFileSync(path.join(templates, 'main.cjs'), path.join(app, 'main.cjs'));
  fs.copyFileSync(path.join(templates, 'mcp'), path.join(app, 'mcp'));
  fs.chmodSync(path.join(app, 'mcp'), 0o755);
  fs.writeFileSync(path.join(app, 'package.json'), `${JSON.stringify({ name, productName: product, version, main: 'main.cjs' }, null, 2)}\n`);

  installNode(stage, path.join(resources, 'runtime'), arch);
  const minimum = output('/usr/libexec/PlistBuddy', ['-c', 'Print :LSMinimumSystemVersion', path.join(contents, 'Info.plist')]);
  run('/usr/bin/swiftc', ['-O', '-target', `${target}-apple-macosx${minimum}`, path.join(templates, 'service-tray.swift'), '-o', path.join(game, 'sweet-potato-service-tray')]);

  const frameworks = path.join(contents, 'Frameworks');
  for (const helper of fs.readdirSync(frameworks).filter(entry => entry.endsWith('.app'))) {
    const suffix = helper.match(/\((\w+)\)/)?.[1].toLowerCase();
    const helperPath = path.join(frameworks, helper);
    setPlist(path.join(helperPath, 'Contents/Info.plist'), {
      CFBundleIdentifier: [identifier, 'helper', suffix].filter(Boolean).join('.'),
    });
  }
  run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', bundle]);
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
}

function main() {
  const arch = process.arch;
  if (process.platform !== 'darwin' || !nodeChecksums[arch]) {
    throw new Error('请在 Apple 芯片或 Intel 的 Mac 上构建 macOS 试玩包。');
  }
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(dist, { recursive: true });
  const stage = fs.mkdtempSync(path.join(work, 'macos-package-'));
  const archiveName = `${name}-${version}-macos-${arch}.zip`;

  try {
    const packageDir = path.join(stage, 'WindowSweetPotato');
    fs.mkdirSync(packageDir);
    buildApplication(stage, path.join(packageDir, `${product}.app`), arch);
    fs.copyFileSync(path.join(templates, 'quick-start.txt'), path.join(packageDir, '快速开始.txt'));
    fs.copyFileSync(path.join(templates, 'mcp-config.example.json'), path.join(packageDir, 'mcp-config.example.json'));
    const service = path.join(packageDir, '启动种植服务.command');
    fs.copyFileSync(path.join(templates, 'start-service.command'), service);
    fs.chmodSync(service, 0o755);

    const archive = path.join(stage, archiveName);
    run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', packageDir, archive]);
    const checksum = `${archive}.sha256`;
    fs.writeFileSync(checksum, `${sha256(archive)}  ${archiveName}\n`);
    for (const file of [archive, checksum]) {
      const destination = path.join(dist, path.basename(file));
      fs.renameSync(file, destination);
      console.log(destination);
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
