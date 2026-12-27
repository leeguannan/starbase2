#!/usr/bin/env python3
"""Minimal DEX header/class/string extractor."""
import struct
import sys
import json
from collections import Counter, defaultdict


def uleb128(d, off):
    result = 0
    shift = 0
    while True:
        b = d[off]
        off += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            break
        shift += 7
    return result, off


class Dex:
    def __init__(self, path):
        self.path = path
        self.d = open(path, 'rb').read()
        d = self.d
        assert d[:4] == b'dex\n', "not a dex"
        self.string_ids_size = struct.unpack_from('<I', d, 56)[0]
        self.string_ids_off = struct.unpack_from('<I', d, 60)[0]
        self.type_ids_size = struct.unpack_from('<I', d, 64)[0]
        self.type_ids_off = struct.unpack_from('<I', d, 68)[0]
        self.proto_ids_size = struct.unpack_from('<I', d, 72)[0]
        self.proto_ids_off = struct.unpack_from('<I', d, 76)[0]
        self.field_ids_size = struct.unpack_from('<I', d, 80)[0]
        self.field_ids_off = struct.unpack_from('<I', d, 84)[0]
        self.method_ids_size = struct.unpack_from('<I', d, 88)[0]
        self.method_ids_off = struct.unpack_from('<I', d, 92)[0]
        self.class_defs_size = struct.unpack_from('<I', d, 96)[0]
        self.class_defs_off = struct.unpack_from('<I', d, 100)[0]
        self.data_off = struct.unpack_from('<I', d, 104)[0]
        self.map_off = struct.unpack_from('<I', d, 52)[0]
        self._strings = None
        self._types = None

    def strings(self):
        if self._strings is not None:
            return self._strings
        d = self.d
        out = []
        for i in range(self.string_ids_size):
            off = struct.unpack_from('<I', d, self.string_ids_off + 4 * i)[0]
            n, p = uleb128(d, off)
            # MUTF-8, mostly ASCII
            end = d.index(b'\x00', p)
            out.append(d[p:end].decode('utf-8', 'replace'))
        self._strings = out
        return out

    def types(self):
        if self._types is not None:
            return self._types
        st = self.strings()
        d = self.d
        out = []
        for i in range(self.type_ids_size):
            idx = struct.unpack_from('<I', d, self.type_ids_off + 4 * i)[0]
            out.append(st[idx])
        self._types = out
        return out

    def classes(self):
        """Return list of (class_def_index, class_name, superclass, source_file)."""
        d = self.d
        ty = self.types()
        st = self.strings()
        out = []
        for i in range(self.class_defs_size):
            base = self.class_defs_off + 32 * i
            class_idx = struct.unpack_from('<I', d, base)[0]
            superclass_idx = struct.unpack_from('<I', d, base + 8)[0]
            src_idx = struct.unpack_from('<I', d, base + 16)[0]
            src = st[src_idx] if src_idx != 0xFFFFFFFF else None
            out.append((i, ty[class_idx], ty[superclass_idx] if superclass_idx != 0xFFFFFFFF else None, src))
        return out

    def methods(self):
        d = self.d
        ty = self.types()
        st = self.strings()
        out = []
        for i in range(self.method_ids_size):
            base = self.method_ids_off + 8 * i
            cls_idx = struct.unpack_from('<H', d, base)[0]
            name_idx = struct.unpack_from('<I', d, base + 4)[0]
            out.append((ty[cls_idx], st[name_idx]))
        return out


def pkg_of(name):
    """Extract java package-ish prefix from a class name (keep 3-5 segments)."""
    if not name:
        return ''
    parts = name.split('/')
    if len(parts) < 2:
        return name
    pkg = '/'.join(parts[:-1])
    return pkg


def main():
    files = sys.argv[1:]
    allclasses = []
    allstrings = []
    for f in files:
        try:
            dx = Dex(f)
        except Exception as e:
            print("skip %s: %s" % (f, e))
            continue
        cs = dx.classes()
        allclasses += [(f, c[1]) for c in cs]
        allstrings += dx.strings()
    pkgs = Counter()
    for f, c in allclasses:
        pkgs[pkg_of(c)] += 1
    print("== top-level packages (2 seg) ==")
    two = Counter()
    for f, c in allclasses:
        p = pkg_of(c).split('/')
        two['/'.join(p[:2])] += 1
    for k, v in two.most_common(400):
        print("%6d  %s" % (v, k))
    print()
    print("== all class names matching vendor prefixes ==")
    for f, c in sorted(set(allclasses)):
        print(c)


if __name__ == '__main__':
    main()
