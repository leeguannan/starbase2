#!/usr/bin/env python3
"""Extract static final constants from DEX classes (version strings etc.)."""
import struct
import sys
import glob
import json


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
        self.d = d = open(path, 'rb').read()
        self.string_ids_size = struct.unpack_from('<I', d, 56)[0]
        self.string_ids_off = struct.unpack_from('<I', d, 60)[0]
        self.type_ids_size = struct.unpack_from('<I', d, 64)[0]
        self.type_ids_off = struct.unpack_from('<I', d, 68)[0]
        self.field_ids_size = struct.unpack_from('<I', d, 80)[0]
        self.field_ids_off = struct.unpack_from('<I', d, 84)[0]
        self.class_defs_size = struct.unpack_from('<I', d, 96)[0]
        self.class_defs_off = struct.unpack_from('<I', d, 100)[0]
        self._s = None
        self._t = None
        self._f = None

    def strings(self):
        if self._s is None:
            d = self.d
            out = []
            for i in range(self.string_ids_size):
                off = struct.unpack_from('<I', d, self.string_ids_off + 4 * i)[0]
                n, p = uleb128(d, off)
                end = d.index(b'\x00', p)
                out.append(d[p:end].decode('utf-8', 'replace'))
            self._s = out
        return self._s

    def types(self):
        if self._t is None:
            st = self.strings()
            out = []
            for i in range(self.type_ids_size):
                idx = struct.unpack_from('<I', self.d, self.type_ids_off + 4 * i)[0]
                out.append(st[idx])
            self._t = out
        return self._t

    def fields(self):
        if self._f is None:
            st = self.strings()
            ty = self.types()
            out = []
            for i in range(self.field_ids_size):
                b = self.field_ids_off + 8 * i
                cls = struct.unpack_from('<H', self.d, b)[0]
                typ = struct.unpack_from('<H', self.d, b + 2)[0]
                name = struct.unpack_from('<I', self.d, b + 4)[0]
                out.append((ty[cls], ty[typ], st[name]))
            self._f = out
        return self._f

    def class_def(self, idx):
        b = self.class_defs_off + 32 * idx
        d = self.d
        return {
            'class_idx': struct.unpack_from('<I', d, b)[0],
            'class_data_off': struct.unpack_from('<I', d, b + 24)[0],
            'static_values_off': struct.unpack_from('<I', d, b + 28)[0],
        }

    def static_values(self, idx):
        """Return list of encoded values for the class's static fields."""
        d = self.d
        cd = self.class_def(idx)
        if cd['static_values_off'] == 0:
            return []
        flds = self.fields()
        off = cd['class_data_off']
        s_size, off = uleb128(d, off)
        i_size, off = uleb128(d, off)
        m_size, off = uleb128(d, off)
        vm_size, off = uleb128(d, off)
        names = []
        fidx = 0
        for _ in range(s_size):
            diff, off = uleb128(d, off)
            acc, off = uleb128(d, off)
            fidx += diff
            names.append(flds[fidx])
        for _ in range(i_size):
            _, off = uleb128(d, off)
            _, off = uleb128(d, off)
        for _ in range(m_size + vm_size):
            _, off = uleb128(d, off)
            _, off = uleb128(d, off)
            _, off = uleb128(d, off)
        vals = []
        soff = cd['static_values_off']
        n, soff = uleb128(d, soff)
        for i in range(n):
            v, soff = self.read_value(d, soff)
            vals.append(v)
        return list(zip(names, vals))

    def read_value(self, d, off):
        b = d[off]
        off += 1
        vtype = b & 0x1F
        arg = b >> 5
        if vtype == 0x17:      # string
            idx, off = uleb128(d, off)
            return self.strings()[idx], off
        if vtype == 0x1b:      # array
            n, off = uleb128(d, off)
            arr = []
            for _ in range(n):
                v, off = self.read_value(d, off)
                arr.append(v)
            return arr, off
        if vtype == 0x1c:      # annotation
            tidx, off = uleb128(d, off)
            n, off = uleb128(d, off)
            for _ in range(n):
                _, off = uleb128(d, off)
                _, off = self.read_value(d, off)
            return ('annotation', tidx), off
        if vtype == 0x1d:
            return None, off
        if vtype == 0x1e:
            return bool(arg), off
        sizes = {0x00: 1, 0x02: arg + 1, 0x03: arg + 1, 0x04: arg + 1, 0x06: arg + 1,
                 0x10: 4, 0x11: 8, 0x15: 0, 0x16: 0, 0x18: 0, 0x19: 0, 0x1a: 0, 0x1c: 0}
        sz = sizes.get(vtype, 0)
        if vtype in (0x15, 0x16, 0x18, 0x19, 0x1a):
            idx, off = uleb128(d, off)
            return ('ref', idx), off
        raw = d[off:off + sz]
        off += sz
        return raw, off


def main():
    targets = sys.argv[1:]
    out = {}
    for f in sorted(glob.glob('main/classes*.dex')):
        dx = Dex(f)
        ty = dx.types()
        for i in range(dx.class_defs_size):
            cd = dx.class_def(i)
            cname = ty[cd['class_idx']]
            if targets and not any(t in cname for t in targets):
                continue
            try:
                vals = dx.static_values(i)
            except Exception:
                continue
            keep = []
            for (cls, typ, fname), v in vals:
                if isinstance(v, str) and len(v) < 120:
                    keep.append((fname, v))
                elif isinstance(v, (int, bool)) or (isinstance(v, bytes) and len(v) <= 8):
                    keep.append((fname, v.hex() if isinstance(v, bytes) else v))
            if keep:
                out.setdefault(cname, []).extend(keep)
    for c in sorted(out):
        print('###', c)
        for k, v in out[c]:
            print('   %s = %s' % (k, v))


if __name__ == '__main__':
    main()
