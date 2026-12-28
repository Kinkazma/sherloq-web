"""Bind a limited set of finalized online UI URLs to their precise bytes."""
from hashlib import sha256
import json
from pathlib import Path
import re

START = '/*@online-ui:start*/'
END = '/*@online-ui:end*/'
VERSION = r'(?:\d+\.\d+\.\d+-[a-f0-9]{8}-[a-z0-9-]{1,40}|\d+(?:\.\d+){1,2}(?:-[a-f0-9]{8,64})?|[a-f0-9]{20})'
URL = re.compile(r'[a-z0-9][a-z0-9-]*\.(?:m?js|css)(?:\?v=' + VERSION + r')?')
IMPORT = re.compile(r'''(?:\bfrom\s*|^import\s*|@import\s*(?:url\()?)['"](?:\./)?([^/'"]+?\.(?:m?js|css)[^/'"]*)['"]''', re.M)
BOOT = ('demarrage.mjs', 'phone-entry.js', 'workspace-entry.js', 'dependency-bootstrap.js')
PANELS = ('workspace.js', 'phone-workspace.js', 'phone.js', 'app.js', 'phone-panel.js',
          'workspace-engine-pool.js', 'batch-scope-editor.js', 'original-source-regions-controller.js')
EXCLUDE = re.compile(r'(?:(?:dependency|offline|bootstrap|runtime-context|session-log|startup|demarrage|presentation)(?:-|\.)|(?:workspace|phone)-entry\.)')


def _json(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'))


def inventory(read, tag, exclude=()):
    """Select exact post-handshake URLs. The graph only narrows the public set."""
    if not re.fullmatch(VERSION, tag):
        raise ValueError('Invalid UI release')
    def closure(roots, extra=()):
        pending = [name + '?v=' + tag for name in roots] + list(extra)
        result = {}
        while pending:
            url = pending.pop()
            if url in result or not URL.fullmatch(url):
                continue
            name = url.partition('?')[0]
            if name.startswith('private') or name == 'profiles.js':
                continue
            data = read(name)
            result[url] = [len(data), sha256(data).hexdigest()]
            pending.extend(IMPORT.findall(data.decode('utf-8')))
        return result

    early = {url.partition('?')[0] for url in closure(BOOT)}.union(exclude)
    graph = closure(PANELS, ('app.css', 'tool-workspace.css', 'panel.css'))
    table = {key: pin for key, pin in graph.items()
             if key.partition('?')[0] not in early and not EXCLUDE.match(key)
             and 0 < pin[0] <= 512 * 1024}
    payload = _json(table).encode()
    if not table or len(payload) > 65536:
        raise ValueError('Unexpected online UI inventory')
    return {'table': table, 'token': sha256(b'sherloq.online-ui/1\n' + payload).hexdigest()}


def _reader(assets):
    if callable(assets):
        return assets
    assets = Path(assets)
    def read(name):
        path = assets / name
        if not path.is_file() or path.is_symlink():
            raise ValueError('Missing or indirect online asset: ' + name)
        return path.read_bytes()
    return read


def bind(assets, worker, tag, *, exclude=()):
    """Bind the final public URLs, except names replaced by a later overlay."""
    read = _reader(assets)
    if (worker.count(START) != 1 or worker.count(END) != 1 or
            'uiIdentity:config.uiIdentity' not in read('dependency-bootstrap.js').decode()):
        raise ValueError('Online UI worker and bootstrap must be built together')
    before, _, remaining = worker.partition(START)
    _, marker, after = remaining.partition(END)
    if not marker:
        raise ValueError('Online UI marker order differs')
    pins = inventory(read, tag, exclude)
    return before + START + _json(pins) + END + after, pins['token']


def verify(assets, identity, release):
    """Check selected files after any later overlays, without traversing those overlays."""
    read = _reader(assets)
    config = json.loads(read('dependency-config.json'))
    shell = json.loads(read('offline-shell.json'))
    worker = read('dependency-sw.js').decode()
    if (config.get('uiIdentity') != identity or not release or config.get('workerVersion') != release
            or config['manifest'] != shell['manifest'] or worker.count(START) != 1 or worker.count(END) != 1):
        raise ValueError('Final online UI inventory differs')
    pins = json.loads(worker.partition(START)[2].partition(END)[0])
    table = pins['table']
    if (pins['token'] != identity or
            sha256(b'sherloq.online-ui/1\n' + _json(table).encode()).hexdigest() != identity):
        raise ValueError('Final online UI worker identity differs')
    names = {url.partition('?')[0] for url in table}
    for name in names | {'dependency-bootstrap.js', 'dependency-config.json', 'dependency-sw.js'}:
        data = read(name)
        if shell['files'].get(name) != {'size': len(data), 'sha256': sha256(data).hexdigest()}:
            raise ValueError('Final online and offline UI identities differ: ' + name)
    for url, pin in table.items():
        record = shell['files'][url.partition('?')[0]]
        if [record['size'], record['sha256']] != pin:
            raise ValueError('Final online UI pin differs: ' + url)
