'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Exercise the real shell flow in a temporary tree. Only privileged kernel and
// systemd operations are simulated; this is not live node restart acceptance.
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kfive-socket-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const dir of ['run', 'usr/local/lib', 'etc/systemd/system']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 });
  stub('id', 'echo 0');
  stub('mount', 'exit 0');
  stub('findmnt', `case "$*" in *SOURCE*) echo kfive-repository-importer;; *FSTYPE*) echo tmpfs;; *OPTIONS*) echo rw,noexec,nosuid,nodev,size=1024k;; esac`);
  stub('stat', `case "$*" in *'/run/kfive-repository-importer') echo 10001:10002:770;; *) case "$2" in '%u') echo 0;; '%a') /usr/bin/stat -c '%a' "$3";; '%u:%g:%a') mode=$(/usr/bin/stat -c '%a' "$3"); echo "0:0:$mode";; *) exit 1;; esac;; esac`);
  stub('systemctl', `echo "$*" >> '${root}/systemctl.log'`);
  const source = fs.readFileSync('scripts/kind-repository-socket.sh', 'utf8')
    .replace(/\/usr(?=[/\s"])/g, `${root}/usr`)
    .replace(/\/etc(?=[/\s"])/g, `${root}/etc`)
    .replace(/\/run(?=[/\s])/g, `${root}/run`);
  const run = (install = true) => spawnSync('sh', ['-c', source, 'test', ...(install ? ['--install'] : [])], {
    input: source, encoding: 'utf8', timeout: 10000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  return { root, run, source };
}

test('socket provisioning persists a boot service and recreates volatile storage without reinstalling', (t) => {
  const { root, run, source } = fixture(t);
  let result = run();
  assert.equal(result.status, 0, result.stderr);
  const installed = `${root}/usr/local/lib/kfive-repository-socket/prepare.sh`;
  const unit = `${root}/etc/systemd/system/kfive-repository-socket.service`;
  assert.equal(fs.readFileSync(installed, 'utf8'), source);
  assert.match(fs.readFileSync(unit, 'utf8'), /Before=kubelet.service/);
  assert.match(fs.readFileSync(unit, 'utf8'), /WantedBy=multi-user.target/);
  assert.match(fs.readFileSync(`${root}/systemctl.log`, 'utf8'), /enable kfive-repository-socket.service/);
  result = run();
  assert.equal(result.status, 0, result.stderr);
  fs.rmdirSync(`${root}/run/kfive-repository-importer`);
  result = run(false);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(fs.statSync(`${root}/run/kfive-repository-importer`).isDirectory());
  assert.equal(fs.readFileSync(installed, 'utf8'), source);
});

test('foreign service files are preserved and never enabled', (t) => {
  const { root, run } = fixture(t);
  const unit = `${root}/etc/systemd/system/kfive-repository-socket.service`;
  fs.writeFileSync(unit, 'foreign service', { mode: 0o600 });
  const result = run();
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(unit, 'utf8'), 'foreign service');
  assert.equal(fs.existsSync(`${root}/systemctl.log`), false);
});

test('symlink socket and installer paths fail closed', (t) => {
  const { root, run } = fixture(t);
  const socket = `${root}/run/kfive-repository-importer`;
  fs.symlinkSync(`${root}/run`, socket);
  assert.notEqual(run().status, 0);
  fs.unlinkSync(socket);
  fs.symlinkSync(`${root}/run`, `${root}/usr/local/lib/kfive-repository-socket`);
  assert.notEqual(run().status, 0);
  assert.equal(fs.existsSync(`${root}/systemctl.log`), false);
});
