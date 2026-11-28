# SPDX-License-Identifier: AGPL-3.0-only
"""Create an isolated, real Worker fixture for the Chromium typography test."""
import base64
import json
import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi.testclient import TestClient

from wb.api import create_app


def create_fixture(selection=False):
    os.environ['WORKBENCH_SECURE_COOKIE'] = '0'
    source = """from matplotlib import pyplot as plt
fig, ax = plt.subplots()
ax.plot([1, 2], label='Control')
ax.plot([2, 4], label='Treatment')
ax.legend(fontsize=9)
ax.set_title('Worker typography 中文', fontfamily='DejaVu Sans', fontsize=12)
ax.set_xlabel('Worker axis', fontfamily='DejaVu Serif', fontsize=10)
ax.set_ylabel('Worker result', fontfamily='DejaVu Serif', fontsize=10)
""".encode()
    if selection:
        source = (Path(__file__).parent / 'fixtures' / 'matplotlib_groups.py').read_bytes()
    with TemporaryDirectory() as state, TestClient(create_app(db_path=Path(state) / 'state.sqlite', standalone_token='test')) as client:
        client.post('/api/v1/standalone', json={'token': 'test'}).raise_for_status()
        asset = client.post('/api/v1/assets', headers={'X-Filename': 'typeface.py'}, content=source).raise_for_status().json()
        created = client.post('/api/v1/figures/import', json={
            'source': {'kind': 'script', 'language': 'python', 'entrypoint_ref': asset['asset_ref']},
            'options': {'parse_mode': 'editable'},
        }).raise_for_status().json()
        url = '/api/v1/figures/' + created['figure_id']
        shell = client.get('/workbench/').raise_for_status()
        if b'id="tavotto-editor"' not in shell.content:
            raise RuntimeError('Build the Tavotto frontend first')
        return {
            'shell': base64.b64encode(shell.content).decode(),
            'headers': {'Content-Security-Policy': shell.headers['Content-Security-Policy']},
            'doc': client.get(url).raise_for_status().json(),
            'objects': client.get(url + '/objects').raise_for_status().json(),
            'preview': base64.b64encode(client.get(url + '/preview').raise_for_status().content).decode(),
        }


if __name__ == '__main__':
    Path(sys.argv[1]).write_text(json.dumps(create_fixture('--selection' in sys.argv[2:])), encoding='utf-8')
