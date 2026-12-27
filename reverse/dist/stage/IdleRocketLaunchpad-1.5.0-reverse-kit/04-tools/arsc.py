#!/usr/bin/env python3
"""Minimal ARSC (resources.arsc) reader: dumps string resources by name."""
import struct
import sys

RES_TABLE_TYPE = 0x0002
RES_TABLE_PACKAGE_TYPE = 0x0200
RES_TABLE_TYPE_TYPE = 0x0201
TYPE_STRING = 0x03


def u16(d, o):
    return struct.unpack_from('<H', d, o)[0]


def u32(d, o):
    return struct.unpack_from('<I', d, o)[0]


def read_pool(d, off):
    hdr = u16(d, off + 2)
    size = u32(d, off + 4)
    count = u32(d, off + 8)
    flags = u32(d, off + 16)
    strings_start = u32(d, off + 20)
    utf8 = bool(flags & (1 << 8))
    offsets = [u32(d, off + hdr + 4 * i) for i in range(count)]
    base = off + strings_start
    out = []
    for o in offsets:
        p = base + o
        if utf8:
            n1 = d[p]; p += 1
            if n1 & 0x80:
                n1 = ((n1 & 0x7F) << 8) | d[p]; p += 1
            n2 = d[p]; p += 1
            if n2 & 0x80:
                n2 = ((n2 & 0x7F) << 8) | d[p]; p += 1
            out.append(d[p:p + n2].decode('utf-8', 'replace'))
        else:
            n = u16(d, p); p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | u16(d, p); p += 2
            out.append(d[p:p + n * 2].decode('utf-16-le', 'replace'))
    return out, size


def parse(path):
    d = open(path, 'rb').read()
    assert u16(d, 0) == RES_TABLE_TYPE, 'not arsc'
    table_hdr = u16(d, 2)
    gstrings, gsize = read_pool(d, table_hdr)
    off = table_hdr + gsize
    end = u32(d, 4)
    out = {}
    pkg_names = []
    while off + 8 <= end:
        ctype = u16(d, off)
        size = u32(d, off + 4)
        if size < 8:
            break
        if ctype == RES_TABLE_PACKAGE_TYPE:
            pkgid = u32(d, off + 8)
            pkgname = d[off + 12:off + 12 + 256].decode('utf-16-le', 'replace').split('\x00')[0]
            pkg_names.append(pkgname)
            type_strings_off = u32(d, off + 268)
            key_strings_off = u32(d, off + 276)
            tstrings, tsize = read_pool(d, off + type_strings_off)
            kstrings, ksize = read_pool(d, off + key_strings_off)
            pbase = off
            toff = off + type_strings_off + tsize
            tend = off + size
            while toff + 8 <= tend:
                ttype = u16(d, toff)
                thdr = u16(d, toff + 2)
                tsize2 = u32(d, toff + 4)
                if tsize2 < 8:
                    break
                if ttype == RES_TABLE_TYPE_TYPE:
                    type_id = d[toff + 8]
                    entry_count = u32(d, toff + 12)
                    entries_start = u32(d, toff + 16)
                    # ResTable_config: size(u32) at +20, language(u16) at +24, country(u16) at +26
                    cfg_size = u32(d, toff + 20)
                    lang = chr(d[toff + 24]) if d[toff + 24] else ''
                    country = chr(d[toff + 25]) if d[toff + 25] else ''
                    cfgk = (lang + '-' + country).strip('-') or 'default'
                    ebase = toff + entries_start
                    limit = min(entry_count, max(0, (toff + tsize2 - ebase) // 16))
                    for i in range(limit):
                        eo = ebase + i * 16
                        key_idx = u32(d, eo + 4)
                        vtype = d[eo + 11]
                        vdata = u32(d, eo + 12)
                        if vtype == TYPE_STRING and vdata < len(gstrings):
                            key = kstrings[key_idx] if key_idx < len(kstrings) else '?%d' % key_idx
                            out.setdefault(key, []).append((cfgk, gstrings[vdata]))
                toff += tsize2
        off += size
    return out, pkg_names


if __name__ == '__main__':
    res, pkgs = parse(sys.argv[1])
    print('# packages:', pkgs)
    pat = sys.argv[2] if len(sys.argv) > 2 else None
    for k in sorted(res):
        if pat and pat.lower() not in k.lower():
            continue
        for cfg, v in res[k]:
            print("%s[%s] = %s" % (k, cfg, v[:400]))
