#!/usr/bin/env python3
"""Install the opt-in KFive bridge reconciler for this local user profile."""
import argparse
from pathlib import Path
import os
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--apply', action='store_true')
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
assert os.getuid() == 1000, 'The local kind profile requires UID 1000'
assert root == Path.home() / 'Projects/KFive-AI', 'Unit paths require ~/Projects/KFive-AI'
target = Path.home() / '.config/systemd/user'
names = ['kfive-kind-ollama-reconcile.service', 'kfive-kind-ollama-reconcile.timer']
for name in names:
    destination = target / name
    if destination.exists() or destination.is_symlink():
        assert not destination.is_symlink(), 'Refusing symlink unit'
        assert destination.read_text().startswith('# KFive managed bridge reconciliation unit\n'), 'Refusing foreign unit'
subprocess.run(['systemd-analyze', '--user', 'verify', *[str(root / 'infra/systemd' / n) for n in names]], check=True)
if not args.apply:
    print('Validated units; use --apply to install and enable recovery while the user manager runs.')
else:
    target.mkdir(parents=True, exist_ok=True)
    for name in names:
        destination = target / name
        destination.write_text((root / 'infra/systemd' / name).read_text())
        destination.chmod(0o644)
    subprocess.run(['systemctl', '--user', 'daemon-reload'], check=True)
    subprocess.run(['systemctl', '--user', 'enable', '--now', names[1]], check=True)
    subprocess.run(['systemctl', '--user', 'start', names[0]], check=True)
    subprocess.run(['systemctl', '--user', 'show', names[0], '-p', 'Result', '-p', 'ExecMainStatus'], check=True)
