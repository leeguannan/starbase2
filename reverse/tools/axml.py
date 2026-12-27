#!/usr/bin/env python3
"""Minimal Android binary XML (AXML) decoder.

Supports: RES_XML_TYPE root, RES_STRING_POOL_TYPE (UTF-8 / UTF-16),
RES_XML_RESOURCE_MAP_TYPE, START/END_NAMESPACE, START/END_TAG, CDATA.
Outputs pretty-printed XML with resolved attribute values, plus a structured
component/permission dump.
"""
import struct
import sys
import json
from collections import OrderedDict

# --- chunk types -----------------------------------------------------------
RES_NULL_TYPE = 0x0000
RES_STRING_POOL_TYPE = 0x0001
RES_TABLE_TYPE = 0x0002
RES_XML_TYPE = 0x0003
RES_XML_START_NAMESPACE_TYPE = 0x0100
RES_XML_END_NAMESPACE_TYPE = 0x0101
RES_XML_START_TAG_TYPE = 0x0102
RES_XML_END_TAG_TYPE = 0x0103
RES_XML_CDATA_TYPE = 0x0104
RES_XML_RESOURCE_MAP_TYPE = 0x0180

# --- value types -----------------------------------------------------------
TYPE_NULL = 0x00
TYPE_REFERENCE = 0x01
TYPE_ATTRIBUTE = 0x02
TYPE_STRING = 0x03
TYPE_FLOAT = 0x04
TYPE_DIMENSION = 0x05
TYPE_FRACTION = 0x06
TYPE_INT_DEC = 0x10
TYPE_INT_HEX = 0x11
TYPE_INT_BOOLEAN = 0x12
TYPE_INT_COLOR_ARGB8 = 0x1C
TYPE_INT_COLOR_RGB8 = 0x1D
TYPE_INT_COLOR_ARGB4 = 0x1E
TYPE_INT_COLOR_RGB4 = 0x1F


def dim_str(v):
    return "%g%s" % (v / 16384.0, ['dp', 'dip', 'sp', 'px', 'pt', 'in', 'mm'][0])


def typed_value_str(data_type, data, raw_value, strings, resmap):
    if data_type == TYPE_STRING:
        if raw_value is not None and raw_value != 0xFFFFFFFF:
            return strings[raw_value]
        return strings[data] if data < len(strings) else "?"
    if data_type == TYPE_INT_BOOLEAN:
        return "true" if data != 0 else "false"
    if data_type == TYPE_INT_HEX:
        return "0x%08X" % data
    if data_type == TYPE_INT_DEC:
        return str(data)
    if data_type == TYPE_REFERENCE:
        return "@0x%08X" % data
    if data_type == TYPE_ATTRIBUTE:
        return "?0x%08X" % data
    if data_type == TYPE_NULL:
        return ""
    return "0x%08X" % data


class AxmlParser:
    def __init__(self, data):
        self.data = data
        self.strings = []
        self.resmap = []
        self.ns_prefixes = []      # uri -> prefix
        self.events = []

    def u16(self, off):
        return struct.unpack_from('<H', self.data, off)[0]

    def u32(self, off):
        return struct.unpack_from('<I', self.data, off)[0]

    def parse(self):
        d = self.data
        if self.u16(0) != RES_XML_TYPE:
            raise ValueError("not an AXML file (type=0x%04X)" % self.u16(0))
        file_size = self.u32(4)
        off = self.u16(0 + 2)  # header size
        off = 8
        end = min(file_size, len(d))
        while off + 8 <= end:
            ctype = self.u16(off)
            hdr = self.u16(off + 2)
            size = self.u32(off + 4)
            if size < 8:
                break
            if ctype == RES_STRING_POOL_TYPE:
                self.parse_string_pool(off)
            elif ctype == RES_XML_RESOURCE_MAP_TYPE:
                n = (size - hdr) // 4
                self.resmap = [self.u32(off + hdr + 4 * i) for i in range(n)]
            elif ctype == RES_XML_START_NAMESPACE_TYPE:
                self.parse_namespace(off, start=True)
            elif ctype == RES_XML_END_NAMESPACE_TYPE:
                self.parse_namespace(off, start=False)
            elif ctype == RES_XML_START_TAG_TYPE:
                self.parse_start_tag(off)
            elif ctype == RES_XML_END_TAG_TYPE:
                self.parse_end_tag(off)
            elif ctype == RES_XML_CDATA_TYPE:
                pass
            off += size
        return self.events

    def parse_string_pool(self, off):
        d = self.data
        hdr = self.u16(off + 2)
        size = self.u32(off + 4)
        string_count = self.u32(off + 8)
        style_count = self.u32(off + 12)
        flags = self.u32(off + 16)
        strings_start = self.u32(off + 20)
        utf8 = bool(flags & (1 << 8))
        offsets = [self.u32(off + hdr + 4 * i) for i in range(string_count)]
        base = off + strings_start
        out = []
        for o in offsets:
            p = base + o
            try:
                if utf8:
                    # utf16 length (1 or 2 bytes), utf8 length (1 or 2 bytes)
                    n1 = d[p]
                    p += 1
                    if n1 & 0x80:
                        n1 = ((n1 & 0x7F) << 8) | d[p]
                        p += 1
                    n2 = d[p]
                    p += 1
                    if n2 & 0x80:
                        n2 = ((n2 & 0x7F) << 8) | d[p]
                        p += 1
                    s = d[p:p + n2].decode('utf-8', 'replace')
                else:
                    n = self.u16(p)
                    p += 2
                    if n & 0x8000:
                        n = ((n & 0x7FFF) << 16) | self.u16(p)
                        p += 2
                    s = d[p:p + n * 2].decode('utf-16-le', 'replace')
            except Exception:
                s = ""
            out.append(s)
        self.strings = out

    def s(self, idx):
        if idx is None or idx == 0xFFFFFFFF:
            return None
        if 0 <= idx < len(self.strings):
            return self.strings[idx]
        return "?"

    def parse_namespace(self, off, start):
        line = self.u32(off + 8)
        comment = self.u32(off + 12)
        prefix = self.u32(off + 16)
        uri = self.u32(off + 20)
        p = self.s(prefix)
        u = self.s(uri)
        if start:
            self.ns_prefixes.append(u)
            self.events.append(('ns', line, p, u))
        else:
            self.events.append(('/ns', line, p, u))

    def parse_start_tag(self, off):
        line = self.u32(off + 8)
        comment = self.u32(off + 12)
        ns = self.u32(off + 16)
        name = self.u32(off + 20)
        attr_start = self.u16(off + 24)   # relative to attr ext start
        attr_size = self.u16(off + 26)
        attr_count = self.u16(off + 28)
        attrs = []
        abase = off + 36
        for i in range(attr_count):
            ao = abase + i * 20
            a_ns = self.u32(ao)
            a_name = self.u32(ao + 4)
            a_raw = self.u32(ao + 8)
            a_type = self.data[ao + 15]
            a_data = self.u32(ao + 16)
            attrs.append((a_ns, a_name, a_raw, a_type, a_data))
        self.events.append(('start', line, self.s(ns), self.s(name), attrs))

    def parse_end_tag(self, off):
        line = self.u32(off + 8)
        ns = self.u32(off + 16)
        name = self.u32(off + 20)
        self.events.append(('end', line, self.s(ns), self.s(name)))


def escape(s):
    if s is None:
        return ""
    return (s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
             .replace('"', '&quot;'))


def to_xml(events, parser, indent_map=None):
    lines = []
    depth = 0
    uri_to_prefix = {}
    ns_decls = []
    for ev in events:
        if ev[0] == 'ns':
            _, line, prefix, uri = ev
            uri_to_prefix[uri] = prefix
            ns_decls.append((prefix, uri))
        elif ev[0] == '/ns':
            continue
        elif ev[0] == 'start':
            _, line, ns, name, attrs = ev
            parts = []
            for a_ns, a_name, a_raw, a_type, a_data in attrs:
                val = typed_value_str(a_type, a_data, a_raw, parser.strings, parser.resmap)
                key = parser.s(a_name)
                ns_uri = parser.s(a_ns)
                if ns_uri and ns_uri != "http://schemas.android.com/apk/res/android":
                    p = uri_to_prefix.get(ns_uri)
                    key = "%s:%s" % (p, key) if p else key
                parts.append('%s="%s"' % (key, escape(val)))
            if depth == 0 and ns_decls:
                for prefix, uri in ns_decls:
                    parts.append('xmlns:%s="%s"' % (prefix, escape(uri)))
                ns_decls = []
            head = name + ("".join(" " + p for p in parts))
            lines.append("%s<%s" % (" " * depth * 2, head))
            lines[-1] += ">"
            depth += 1
        elif ev[0] == 'end':
            _, line, ns, name = ev
            depth -= 1
            lines.append("%s</%s>" % (" " * depth * 2, name))
    return "\n".join(lines)


def analyze(events, parser):
    """Walk the event stream and extract structured info."""
    manifest = {}
    permissions = []
    uses_features = []
    app = {}
    components = []
    ANDROID_NS = "http://schemas.android.com/apk/res/android"
    for ev in events:
        if ev[0] != 'start':
            continue
        _, line, ns, name, attrs = ev
        a = {}
        for a_ns, a_name, a_raw, a_type, a_data in attrs:
            key = parser.s(a_name)
            if parser.s(a_ns) == ANDROID_NS:
                key = "android:" + key
            a[key] = typed_value_str(a_type, a_data, a_raw, parser.strings, parser.resmap)
        if name == 'manifest':
            manifest = dict(a)
        elif name == 'uses-permission' or name == 'uses-permission-sdk-23':
            permissions.append(('sdk23' if name.endswith('sdk-23') else 'normal',
                                a.get('android:name'), a.get('android:maxSdkVersion'),
                                a.get('android:usesPermissionFlags')))
        elif name == 'permission':
            components.append(('permission-decl', a.get('android:name'), a))
        elif name == 'uses-feature':
            uses_features.append((a.get('android:name'), a.get('android:required'), a.get('android:glEsVersion')))
        elif name == 'application':
            app = dict(a)
        elif name in ('activity', 'activity-alias', 'service', 'receiver', 'provider'):
            comp = dict(a)
            comp['_type'] = name
            components.append(('component', comp.get('android:name'), comp))
        elif name == 'uses-library':
            components.append(('uses-library', a.get('android:name'), a))
    return manifest, app, permissions, uses_features, components


def main():
    path = sys.argv[1]
    out_xml = sys.argv[2] if len(sys.argv) > 2 else None
    out_json = sys.argv[3] if len(sys.argv) > 3 else None
    data = open(path, 'rb').read()
    p = AxmlParser(data)
    events = p.parse()
    xml = to_xml(events, p)
    header = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Decoded from binary AndroidManifest.xml (AXML) by tools/axml.py -->\n'
    xml = header + xml + "\n"
    if out_xml:
        open(out_xml, 'w').write(xml)
        print("wrote", out_xml)
    manifest, app, perms, feats, comps = analyze(events, p)
    if out_json:
        json.dump({'manifest': manifest, 'application': app,
                   'permissions': perms, 'features': feats,
                   'components': comps}, open(out_json, 'w'), indent=2, ensure_ascii=False)
        print("wrote", out_json)
    if not out_xml:
        print(xml)


if __name__ == '__main__':
    main()
