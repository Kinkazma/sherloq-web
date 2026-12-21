#!/usr/bin/env python3
"""Compare model descriptors and consumer pins with the offline dependency inventory.

Only small JSON descriptors and JS declarations are read. Weight and graph
digests are compared as declarations, without loading the models. The runtime
loader remains responsible for checking the bytes it actually executes.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import posixpath
import re
import sys

ASSETS = 'web/wordpress/sherloq-browser/assets'
HEX = re.compile('[0-9a-f]{64}')
MAX_METADATA = 512 * 1024
SEGMENTS = ('individual-assets/catnet-segments', 'individual-assets/rita-native',
            'individual-assets/trufor-mini', 'individual-assets/trufor-neuron333',
            'individual-assets/trufor-split-value', 'unified-assets/aliked-segments',
            'unified-assets/forgeryscope')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), 'Duplicate JSON member')
    return result


def read_small(path):
    with path.open('rb') as stream:
        raw = stream.read(MAX_METADATA + 1)
    require(len(raw) <= MAX_METADATA, f'Oversized metadata file {path.name}')
    return raw


class Inventory:
    def __init__(self, repository, manifest):
        self.root = Path(repository)
        self.files = manifest['files']
        self.groups = Counter()
        self.paths = set()

    def metadata(self, name):
        # A source checkout can have only the content-addressed JSON chunk.
        # A materialized tree may also contain source and delivery mirrors.
        require(name.endswith(('.json', '.js', '.mjs')) and not name.startswith('/')
                and '\\' not in name and '..' not in name.split('/'), 'Invalid metadata path')
        item = self.files[name]
        digest = item['sha256']
        require(HEX.fullmatch(digest) and item['chunks'] == [digest], f'Invalid metadata chunk for {name}')
        locations = (self.root / 'web-assets/chunks' / (digest + '.bin'),
                     self.root / 'web/runtime-sources' / name,
                     self.root / 'web/wordpress/feature-inputs' / name,
                     self.root / ASSETS / name)
        data = None
        for path in locations:
            if path.is_file():
                data = read_small(path)
                require(len(data) == item['size'] and hashlib.sha256(data).hexdigest() == digest,
                        f'Metadata differs from inventory for {name} in {path.relative_to(self.root)}')
        require(data is not None, f'Missing metadata for {name}')
        return data.decode('utf-8')

    def descriptor(self, name):
        return json.loads(self.metadata(name), object_pairs_hook=unique)

    def shell(self, name):
        return read_small(self.root / ASSETS / name).decode('utf-8')

    def record(self, group, path, spec, *, size=True):
        name = posixpath.normpath(path)
        item = self.files[name]
        require(HEX.fullmatch(spec['sha256']) and spec['sha256'] == item['sha256'],
                f'{group} digest mismatch for {name}')
        if size:
            require(type(spec['bytes']) is int and spec['bytes'] > 0 and spec['bytes'] == item['size'],
                    f'{group} byte count mismatch for {name}')
        self.groups[group] += 1
        self.paths.add(name)


def segments(index):
    for folder in SEGMENTS:
        data = index.descriptor(folder + '/manifest.json')
        require(data['assets'], f'Empty model directory {folder}')
        for spec in data['assets'].values():
            index.record(folder, folder + '/' + spec['file'], spec)
        if folder == 'individual-assets/trufor-mini':
            code = index.metadata('unified-engine/src/trufor-mini-analyzer.js')
            scores = re.findall(r"^const SCORE_KIND\s*=\s*'([^']+)';", code, re.M)
            require(scores == [data['score']] and HEX.fullmatch(data['stateSha256']),
                    'TruFor Mini scientific identity mismatch')

    config = index.metadata('trufor-mini2p/noiseprint-configuration.mjs')
    for folder in ('individual-assets/trufor-npp', 'trufor-mini2p/noiseprint'):
        noise = index.descriptor(folder + '/native-manifest.json')
        for key, pin in (('weights', 'ORIGINAL_NOISEPRINT_SHA256'), ('program', 'ORIGINAL_PROGRAM_SHA256')):
            spec = noise[key]
            index.record(folder, folder + '/' + spec['file'], spec)
            if folder == 'individual-assets/trufor-npp':
                pins = re.findall(r"^const " + pin + r"\s*=\s*'([a-f0-9]{64})';", config, re.M)
                require(pins == [spec['sha256']], f'Original Noiseprint {key} mismatch')

    cfa = index.descriptor('individual-assets/cfa-m2/program-manifest.json')['models']
    require(cfa, 'Missing CFA models')
    for model in cfa:
        for key in ('weights', 'program'):
            spec = model[key]
            index.record('CFA', 'individual-assets/cfa-m2/' + spec['file'], spec)


def detectors(index):
    extensions = index.descriptor('extension-engine/models/manifest.json')
    require(extensions['assets'], 'Missing extension assets')
    for spec in extensions['assets'].values():
        index.record('extensions', 'extension-engine/' + spec['url'], spec)
    root = 'unified-assets/ai-detectors/'
    models = index.descriptor(root + 'model-manifest.json')['models']
    require(models, 'Missing detector models')
    for key, spec in models.items():
        name = root + spec['manifestUrl']
        index.record('detector descriptors', name, spec, size=False)
        model = index.descriptor(name)
        require(key == model['method'] and model['stages'], f'Wrong detector descriptor for {key}')
        for stage in model['stages']:
            index.record(key, posixpath.join(posixpath.dirname(name), stage['file']), stage)


def check_pin(label, code, spec):
    # The current declarations put these two properties on the model object
    # before any nested resources. Preserve the CPU/GPU distinction.
    digest = re.search(r"""\bsha256["']?\s*:\s*["']([a-f0-9]{64})["']""", code)
    size = re.search(r"""\bbytes["']?\s*:\s*([0-9]+)\b""", code)
    require(digest and size and digest[1] == spec['sha256'] and int(size[1]) == spec['bytes'],
            f'Engine pin differs for {label}')


def ocr(index):
    data = index.descriptor('ocr-assets/manifest.json')
    body = index.shell('ocr-assets.js').partition('export const OCR_ASSETS=')[2].strip().rstrip(';')
    require(json.loads(body, object_pairs_hook=unique) == {key: data[key] for key in ('ppocr', 'languages')},
            'OCR UI descriptor differs')
    for spec in data['languages'].values():
        index.record('OCR', 'ocr-assets/' + spec['file'], spec)
    source = index.metadata('unified-engine/src/ppocr-recognition.js')
    pins = source.partition('export const PPOCR_MEDIUM=Object.freeze(')[2].partition(');')[0]
    for key, field in (('det', 'detector'), ('rec', 'recognizer'), ('ori', 'orientation'), ('dictionary', 'dictionary')):
        spec = data['ppocr']['dictionary'] if key == 'dictionary' else data['ppocr']['assets'][key]
        index.record('OCR', 'ocr-assets/' + spec['file'], spec)
        check_pin(field, pins.partition(field + ':{')[2].partition('}')[0], spec)


def individual(index):
    data = index.descriptor('individual-assets/individual-models.json')
    for key, spec in data['m3'].items():
        graphs = spec.get('graphs', {'standalone': spec})
        require(graphs, f'Missing graphs for {key}')
        for graph in graphs.values():
            index.record('M3', 'individual-assets/' + graph['url'], graph)
    asset = index.metadata('unified-engine/src/efficient-loftr-assets.js')
    check_pin('EfficientLoFTR', asset.partition('export const EFFICIENT_LOFTR_ASSET=Object.freeze(')[2],
              data['m3']['eloftr'])

    batch = index.shell('batch-catalog.js').partition('const neuralReceiptPins={')[2].partition('};')[0]
    models = index.metadata('unified-engine/experiments/segmentation/models.js')
    rows = re.split(r"^  '([^']+)':\s*Object.freeze\(\{", models, flags=re.M)
    entries = unique(list(zip(rows[1::2], rows[2::2])))
    require(entries and set(entries) == set(data['segmentation']), 'Segmentation variant list differs')
    for name, spec in data['segmentation'].items():
        cpu, gpu = re.split(r"""\bGPU["']?\s*:\s*Object\.freeze\(\{""", entries[name], maxsplit=1, flags=re.I)
        check_pin(name + ' CPU', cpu, spec)
        check_pin(name + ' GPU', gpu, spec.get('gpu', spec))
        variants = [spec, spec['gpu']] if 'gpu' in spec else [spec]
        expected = list(dict.fromkeys(item['sha256'] for item in variants))
        pins = re.findall(r"^ '?" + re.escape(name) + r"'?:\{models:\[([^\]]+)\]", batch, re.M)
        require(len(pins) == 1 and re.findall(r"'([a-f0-9]{64})'", pins[0]) == expected,
                f'Batch model receipt differs for {name}')
        for variant in variants:
            index.record('segmentation', 'individual-assets/' + variant['url'], variant)


def verify(repository, manifest):
    """Raise ValueError on a mismatch. A graph may have more than one reference."""
    try:
        index = Inventory(repository, manifest)
        for check in (segments, detectors, ocr, individual):
            check(index)
        return {'references': sum(index.groups.values()), 'paths': len(index.paths),
                'groups': dict(sorted(index.groups.items()))}
    except (OSError, KeyError, TypeError, AttributeError) as error:
        raise ValueError(f'Incomplete model descriptor inventory: {error}') from error


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--repository', type=Path, default=Path(__file__).absolute().parents[2])
    cli.add_argument('--manifest', type=Path, help='Defaults to web-assets/manifest-template.json under the repository')
    args = cli.parse_args()
    try:
        path = args.manifest or args.repository / 'web-assets/manifest-template.json'
        print(json.dumps(verify(args.repository, json.loads(path.read_bytes(), object_pairs_hook=unique)), indent=2))
    except (OSError, ValueError) as error:
        sys.exit(f'Model descriptor check failed: {error}')
