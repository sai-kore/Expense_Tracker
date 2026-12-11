"""Run the local ML service and Node API as one deployable web service."""
from __future__ import annotations

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
children: list[subprocess.Popen] = []
stopping = False


def stop_children() -> None:
    for child in reversed(children):
        if child.poll() is None:
            child.terminate()
    deadline = time.monotonic() + 20
    for child in reversed(children):
        if child.poll() is None:
            try:
                child.wait(timeout=max(0.1, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def request_shutdown(_signum: int, _frame: object) -> None:
    global stopping
    stopping = True


def wait_for_ml_ready(process: subprocess.Popen, timeout_seconds: int = 60) -> None:
    deadline = time.monotonic() + timeout_seconds
    url = 'http://127.0.0.1:8001/readyz'
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f'ML process exited during startup with code {process.returncode}')
        try:
            with urlopen(url, timeout=1) as response:
                payload = json.loads(response.read())
                if response.status == 200 and payload.get('status') == 'ready':
                    print('ML service is ready', flush=True)
                    return
        except (OSError, URLError, ValueError):
            pass
        time.sleep(0.5)
    raise TimeoutError('ML service did not become ready within 60 seconds')


def main() -> int:
    signal.signal(signal.SIGTERM, request_shutdown)
    signal.signal(signal.SIGINT, request_shutdown)
    env = os.environ.copy()
    start_ml = env.get('START_ML_SERVICE', 'true').lower() == 'true'

    if start_ml:
        ml = subprocess.Popen(
            ['python', '-m', 'uvicorn', 'ml.service:app', '--host', '127.0.0.1', '--port', '8001', '--workers', '1'],
            cwd=ROOT,
            env=env,
        )
        children.append(ml)
        try:
            wait_for_ml_ready(ml)
        except Exception as exc:
            print(f'ML service failed to start: {exc}', file=sys.stderr, flush=True)
            stop_children()
            return 1
    else:
        print('START_ML_SERVICE=false; API will use its Node fallbacks', flush=True)

    api = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env=env)
    children.append(api)
    try:
        while not stopping:
            api_status = api.poll()
            if api_status is not None:
                return api_status
            if start_ml and ml.poll() is not None:
                print(f'ML process exited with code {ml.returncode}; stopping API for restart', file=sys.stderr, flush=True)
                return 1
            time.sleep(0.5)
        return 0
    finally:
        stop_children()


if __name__ == '__main__':
    raise SystemExit(main())
