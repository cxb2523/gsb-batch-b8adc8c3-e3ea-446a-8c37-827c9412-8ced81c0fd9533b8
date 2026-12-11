"""Start (and stop) the local dev stack: match server on :8081 plus the Vite app."""
import os
import re
import signal
import subprocess
import time
import urllib.request

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
VITE_URL = re.compile(r"Local:\s+(http://\S+?)/?\s")
SERVER_READY = "listening on :8081"


class LocalStack:
    """Runs `npm run dev` and reports the app URL once both halves are up."""

    def __init__(self, log_path):
        self.log_path = log_path
        self.proc = None

    def start(self, timeout=90):
        log = open(self.log_path, "w")
        self.proc = subprocess.Popen(
            ["npm", "run", "dev"], cwd=REPO_ROOT, stdout=log, stderr=subprocess.STDOUT,
            start_new_session=True,
        )
        deadline = time.time() + timeout
        while time.time() < deadline:
            text = open(self.log_path).read()
            match = VITE_URL.search(text + " ")
            if match and SERVER_READY in text:
                return match.group(1)
            if self.proc.poll() is not None:
                raise RuntimeError(f"npm run dev exited early; see {self.log_path}")
            time.sleep(0.5)
        raise RuntimeError(f"dev stack not ready after {timeout}s; see {self.log_path}")

    def stop(self):
        if self.proc and self.proc.poll() is None:
            os.killpg(self.proc.pid, signal.SIGTERM)
            self.proc.wait(timeout=20)


def wait_for_url(url, timeout=30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            urllib.request.urlopen(url, timeout=3)
            return
        except OSError:
            time.sleep(1)
    raise RuntimeError(f"{url} is not reachable")
