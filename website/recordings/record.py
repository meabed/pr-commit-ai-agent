"""Records the published ggpr in a throwaway container: real commands, a real model and a real pull request.

Needs Docker and an OpenAI-compatible key:
  export OPENAI_API_KEY=... OPENAI_BASE_URL=https://api.z.ai/api/coding/paas/v4 MODEL=glm-5.4 GH_TOKEN=$(gh auth token)
  python3 record.py owner/throwaway-repository

It resets that repository to the start of project/, then writes one recording per scene to public/demos/.
Waiting for the model is cut to two seconds. Nothing else is changed.
"""

import json
import os
import pty
import re
import select
import struct
import subprocess
import sys
import termios
import time
from fcntl import ioctl
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE.parent / 'public/demos'
REPO = sys.argv[1]
ONLY = sys.argv[2:]
assert REPO.endswith('-demo'), 'This overwrites main and deletes the other branches, so the name must end with -demo.'
COLUMNS, ROWS = 104, 30
LONGEST_WAIT = 2.0
NAME = 'ggpr-demo'
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\x1b[()][A-Z0-9]')


def sh(command, **options):
    return subprocess.run(command, check=True, text=True, **options)


def in_container(script):
    sh(['docker', 'exec', '-w', '/root/coffee-cart', NAME, 'bash', '-c', script])


def start_container():
    subprocess.run(['docker', 'rm', '-f', NAME], capture_output=True)
    # The names without values: Docker reads the keys from this environment, and no command line shows them.
    keys = ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'MODEL', 'GH_TOKEN']
    version = subprocess.check_output(['npm', 'view', 'pr-commit-ai-agent', 'version'], text=True).strip()
    print(f'pr-commit-ai-agent {version}', flush=True)
    sh(['docker', 'build', '-q', '--build-arg', f'VERSION={version}', '-t', NAME, str(HERE)], stdout=subprocess.DEVNULL)
    sh(['docker', 'run', '-d', '--name', NAME, *[arg for key in keys for arg in ('-e', key)],
        '-v', f'{HERE / "project"}:/project:ro', NAME, 'sleep', '3600'], stdout=subprocess.DEVNULL)
    sh(['docker', 'exec', NAME, 'bash', '-c', f'''set -e
gh auth setup-git
for branch in $(gh api "repos/{REPO}/branches" --jq '.[].name' | grep -v '^main$' || true); do
  gh api -X DELETE "repos/{REPO}/git/refs/heads/$branch" >/dev/null
done
git config --global init.defaultBranch main
git config --global user.name "Mohamed Meabed"
git config --global user.email mo@meabed.com
git config --global advice.detachedHead false
git config --global core.pager cat
mkdir ~/coffee-cart && cd ~/coffee-cart && git init -q
cp -R /project/0-start/. . && git add . && git commit -qm "feat: add the cart"
git remote add origin https://github.com/{REPO}.git
git push -q -f -u origin main
cat > ~/.bashrc <<'RC'
PS1='\\[\\e[38;5;79m\\]coffee-cart $\\[\\e[0m\\] '
RC
'''])


class Scene:
    def __init__(self, name):
        self.name = name
        self.events, self.text = [], ''
        self.clock = 0.0
        pid, self.fd = pty.fork()
        if pid == 0:
            os.execvp('docker', ['docker', 'exec', '-it', '-e', 'TERM=xterm-256color', '-e', 'COLORTERM=truecolor',
                                 '-w', '/root/coffee-cart', NAME, 'bash'])
        ioctl(self.fd, termios.TIOCSWINSZ, struct.pack('HHHH', ROWS, COLUMNS, 0, 0))
        self.wait_for(r'coffee-cart \$ $')
        self.events, self.clock = [(0.0, '\x1b[H\x1b[2J\x1b[38;5;79mcoffee-cart $\x1b[0m ')], 0.0

    def read(self, seconds):
        """Reads for this long, and keeps the output with its time. A long silence becomes a short one."""
        end = time.time() + seconds
        while (left := end - time.time()) > 0:
            began = time.time()
            if not select.select([self.fd], [], [], left)[0]:
                self.silence += time.time() - began
                continue
            data = os.read(self.fd, 65536).decode(errors='replace')
            self.silence += time.time() - began
            self.clock += min(self.silence, LONGEST_WAIT)
            self.waited += max(self.silence - LONGEST_WAIT, 0)
            self.silence = 0.0
            self.events.append((self.clock, data))
            self.text += ANSI.sub('', data)

    silence = waited = 0.0

    def wait_for(self, pattern, timeout=240):
        began = time.time()
        while not re.search(pattern, self.text):
            if time.time() - began > timeout:
                raise TimeoutError(f'{self.name}: no {pattern!r} in:\n{self.text[-1500:]}')
            self.read(0.1)

    def run(self, command):
        for char in command:
            os.write(self.fd, char.encode())
            self.read(0.035)
        self.read(0.5)
        self.text = ''
        os.write(self.fd, b'\r')

    def finish(self, command, answers=(), hold=1.2):
        """Runs a command, presses Enter on each question, and waits for the prompt."""
        self.run(command)
        for question, pause in answers:
            self.wait_for(re.escape(question))
            self.read(pause)
            self.text = ''
            os.write(self.fd, b'\r')
        self.wait_for(r'coffee-cart \$ $')
        self.read(hold)

    def save(self):
        self.read(0.3)
        self.events.append((self.clock + 3.0, ''))
        OUT.mkdir(parents=True, exist_ok=True)
        cast = OUT / f'{self.name}.cast'
        text = ''.join(data for _, data in self.events)
        for key in ('OPENAI_API_KEY', 'GH_TOKEN'):
            assert os.environ[key] not in text, f'{key} is on the screen'
        header = {'version': 2, 'width': COLUMNS, 'height': ROWS}
        events = (json.dumps([round(at, 3), 'o', data]) for at, data in self.events)
        cast.write_text('\n'.join([json.dumps(header), *events]) + '\n')
        print(f'{cast.name}: {self.clock:.0f} s, waited {self.waited:.0f} s for the model')


QUICK = 0.5
START = [('Are you ready to create an AI PR?', QUICK), ('determining the target branch?', QUICK),
         ('as the target branch?', QUICK)]
COMMIT = [('commit your uncommitted changes?', QUICK), ('Analyze changes with AI', QUICK),
          ('Send changes to AI', QUICK), ('Proceed with this commit?', 3.5)]


def commit():
    in_container('cp -R /project/1-discounts/. .')
    scene = Scene('commit')
    scene.finish('git status --short')
    scene.finish('ggpr', [*START, *COMMIT, ('optimize your commit messages?', QUICK)])
    scene.finish('clear; git log -1 --stat', hold=3)
    scene.save()
    in_container('git push -q')


def improve():
    in_container('cp -R /project/2-rounding/. . && git add . && git commit -qm "fix stuff"')
    scene = Scene('improve')
    scene.finish('git log -1 --oneline')
    scene.finish('ggpr', [*START, ('optimize your commit messages?', QUICK),
                          ('Continue with commit message optimization?', QUICK), ('with the improved message?', 3.5)])
    scene.finish('clear; git log -1', hold=3)
    scene.save()
    in_container('git push -q')


def pull_request():
    in_container('cp -R /project/3-shipping/. .')
    scene = Scene('pull-request')
    scene.finish('git status --short')
    scene.finish('ggpr --pr --yes', hold=3)
    scene.finish('clear; gh pr view --json url,title,headRefName,baseRefName', hold=3)
    scene.save()


def update():
    in_container('cp -R /project/4-shipping-by-country/. . && git branch -q --set-upstream-to=origin/main')
    scene = Scene('update')
    scene.finish('git status --short')
    scene.finish('ggpr --pr --yes', hold=3)
    scene.save()


start_container()
try:
    for record in (commit, improve, pull_request, update):
        if not ONLY or record.__name__ in ONLY:
            record()
finally:
    subprocess.run(['docker', 'rm', '-f', NAME], capture_output=True)
