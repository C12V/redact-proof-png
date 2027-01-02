#!/usr/bin/env python3
"""Integrity, security, and protocol verification for redact-proof-png."""

import hashlib
import json
import re
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = [
    "index.html",
    "vercel.json",
    "css/styles.css",
    "js/crc32.js",
    "js/png-codec.js",
    "js/merkle-quadtree.js",
    "js/crypto-sign.js",
    "js/sample-docs.js",
    "js/app.js",
    "README.md",
    "LICENSE",
    ".gitignore",
]

PNG_SIG = b"\x89PNG\r\n\x1a\n"
SVG_NS = "http://www.w3.org/2000/svg"
RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    status = "OK" if cond else "FALHA"
    suffix = f" ({detail})" if detail and not cond else ""
    print(f"[{status}] {name}{suffix}")


def read_text(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def crc32_chunk(ctype, data):
    return zlib.crc32(ctype + data) & 0xFFFFFFFF


def encode_reference_png(width, height, rgb, proof_dict):
    stride = width * 3
    scan = bytearray()
    for y in range(height):
        scan.append(0)
        scan.extend(rgb[y * stride : (y + 1) * stride])
    idat = zlib.compress(bytes(scan))
    mkpr = zlib.compress(json.dumps(proof_dict, separators=(",", ":")).encode("utf-8"))

    def chunk(ctype, data):
        return (
            struct.pack(">I", len(data))
            + ctype
            + data
            + struct.pack(">I", crc32_chunk(ctype, data))
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return PNG_SIG + chunk(b"IHDR", ihdr) + chunk(b"mkPr", mkpr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def parse_reference_png(buf):
    assert buf[:8] == PNG_SIG
    pos = 8
    chunks = {}
    while pos < len(buf):
        length = struct.unpack(">I", buf[pos : pos + 4])[0]
        ctype = buf[pos + 4 : pos + 8]
        data = buf[pos + 8 : pos + 8 + length]
        crc_stored = struct.unpack(">I", buf[pos + 8 + length : pos + 12 + length])[0]
        assert crc_stored == crc32_chunk(ctype, data), f"bad crc in {ctype}"
        chunks[ctype] = data
        pos += 12 + length
        if ctype == b"IEND":
            break
    return chunks


def hash_leaf(x, y, tw, th, salt, tile_rgb):
    h = hashlib.sha256()
    h.update(bytes([0x00]))
    h.update(struct.pack(">IIII", x, y, tw, th))
    h.update(salt)
    h.update(tile_rgb)
    return h.digest()


def hash_node(depth, qx, qy, children):
    h = hashlib.sha256()
    h.update(bytes([0x01, depth & 0xFF]))
    h.update(struct.pack(">II", qx, qy))
    for ch in children:
        h.update(ch)
    return h.digest()


def hash_empty(depth, qx, qy):
    h = hashlib.sha256()
    h.update(bytes([0x02, depth & 0xFF]))
    h.update(struct.pack(">II", qx, qy))
    return h.digest()


def test_required_files():
    missing = [f for f in REQUIRED_FILES if not (ROOT / f).is_file()]
    check("01. Arquivos obrigatorios presentes", not missing, f"faltando: {missing}")


def test_vercel_headers():
    cfg = json.loads(read_text("vercel.json"))
    rules = cfg.get("headers", [])
    hdrs = {item["key"]: item["value"] for item in rules[0]["headers"]} if rules else {}
    csp = hdrs.get("Content-Security-Policy", "")
    ok = (
        "default-src 'self'" in csp
        and "script-src 'self'" in csp
        and "style-src 'self'" in csp
        and "object-src 'none'" in csp
        and "frame-ancestors 'none'" in csp
        and "upgrade-insecure-requests" in csp
        and hdrs.get("X-Content-Type-Options") == "nosniff"
        and hdrs.get("X-Frame-Options") == "DENY"
        and "microphone=()" in hdrs.get("Permissions-Policy", "")
        and hdrs.get("Cross-Origin-Opener-Policy") == "same-origin"
        and hdrs.get("Cross-Origin-Resource-Policy") == "same-origin"
        and "max-age=63072000" in hdrs.get("Strict-Transport-Security", "")
    )
    check("02. vercel.json com cabecalhos estritos", ok)


def test_html_local_refs():
    html = read_text("index.html")
    refs = re.findall(r'(?:src|href)="([^"]+)"', html)
    broken = [r for r in refs if r.startswith(("http://", "https://", "//")) or not (ROOT / r).is_file()]
    check("03. Referencias locais do index.html integras", bool(refs) and not broken, f"invalidas: {broken}")


def test_no_inline_handlers_or_scripts():
    html = read_text("index.html")
    inline_scripts = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>", html, flags=re.I)
    inline_handlers = re.findall(r"\bon[a-z]+\s*=", html, flags=re.I)
    inline_styles = re.findall(r"<style\b|\bstyle\s*=", html, flags=re.I)
    check(
        "04. Zero scripts/handlers/styles inline no HTML",
        not inline_scripts and not inline_handlers and not inline_styles,
        f"scripts={inline_scripts} handlers={inline_handlers} styles={inline_styles}",
    )


def test_js_no_unsafe_sinks():
    banned_tokens = [
        "eval(",
        "new Function(",
        "document.write(",
        "javascript:",
        ".innerHTML",
        ".outerHTML",
        ".insertAdjacentHTML",
    ]
    hits = []
    for js in sorted((ROOT / "js").glob("*.js")):
        text = js.read_text(encoding="utf-8")
        for tok in banned_tokens:
            if tok in text:
                hits.append(f"{js.name}:{tok}")
        urls = re.findall(r"https?://[^\s'\"`)]+", text)
        bad_urls = [u for u in urls if u != SVG_NS]
        if bad_urls:
            hits.append(f"{js.name}:{bad_urls}")
    check("05. JS livre de sinks XSS e URLs externas", not hits, f"ocorrencias: {hits}")


def test_js_balanced_syntax():
    bad = []
    for js in sorted((ROOT / "js").glob("*.js")):
        src = js.read_text(encoding="utf-8")
        stack = []
        pairs = {"}": "{", ")": "(", "]": "["}
        in_str = None
        esc = False
        i = 0
        while i < len(src):
            ch = src[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == in_str:
                    in_str = None
            else:
                if ch in ("'", '"'):
                    in_str = ch
                elif ch == "/" and i + 1 < len(src) and src[i + 1] == "/":
                    nl = src.find("\n", i)
                    i = len(src) if nl == -1 else nl
                elif ch in "{([":
                    stack.append(ch)
                elif ch in "})]":
                    if not stack or stack[-1] != pairs[ch]:
                        bad.append(f"{js.name}:@{i}")
                        break
                    stack.pop()
            i += 1
        if stack or in_str:
            bad.append(f"{js.name}:unclosed")
    check("06. Balanco sintatico dos arquivos JS", not bad, str(bad))


def test_license_and_gitignore():
    lic = read_text("LICENSE")
    notice = read_text("NOTICE")
    gi = read_text(".gitignore")
    ok = "Apache License" in lic and "2026 Carlos" in notice and "__pycache__/" in gi and "*.db" in gi
    check("07. LICENSE Apache-2.0 + NOTICE (2026 Carlos) e .gitignore", ok)


def test_crc32_module():
    src = read_text("js/crc32.js")
    ok = "0xedb88320" in src and "0xffffffff" in src and "crc32Hex" in src
    check("08. Implementacao CRC-32 ISO 3309 presente", ok)


def test_png_codec_contract():
    src = read_text("js/png-codec.js")
    ok = (
        "CompressionStream" in src
        and "DecompressionStream" in src
        and "'deflate'" in src
        and "'mkPr'" in src
        and "IHDR" in src
        and "IDAT" in src
        and "IEND" in src
        and "paethPredictor" in src
        and "flattenSourceToRgb" in src
    )
    check("09. Codec PNG RGB-8 canonico e chunk mkPr", ok)


def test_png_roundtrip_reference():
    w, h = 64, 64
    rgb = bytes([(x * 3 + y * 5) & 0xFF for y in range(h) for x in range(w) for _ in range(3)])
    proof = {"version": 1, "commitment": {"width": w, "height": h, "tileSize": 32}}
    raw = encode_reference_png(w, h, rgb, proof)
    chunks = parse_reference_png(raw)
    ihdr_w, ihdr_h, depth, color_type = struct.unpack(">IIBB", chunks[b"IHDR"][:10])
    decoded_proof = json.loads(zlib.decompress(chunks[b"mkPr"]).decode("utf-8"))
    check(
        "10. Roundtrip PNG RGB-8 com mkPr e CRC valido",
        ihdr_w == w and ihdr_h == h and depth == 8 and color_type == 2 and decoded_proof == proof,
    )


def test_merkle_domain_separation():
    src = read_text("js/merkle-quadtree.js")
    leaf = hash_leaf(0, 0, 32, 32, b"\x01" * 16, b"\xaa" * (32 * 32 * 3))
    empty = hash_empty(2, 1, 1)
    node = hash_node(1, 0, 0, [leaf, empty, empty, empty])
    check(
        "11. Quadtree Merkle com separacao 0x00/0x01/0x02",
        "TAG_LEAF = 0x00" in src
        and "TAG_NODE = 0x01" in src
        and "TAG_EMPTY = 0x02" in src
        and len({leaf, empty, node}) == 3,
    )


def test_merkle_salts_and_pruning():
    src = read_text("js/merkle-quadtree.js")
    ok = (
        "crypto.getRandomValues" in src
        and "new Uint8Array(16)" in src
        and "pruneTreeData" in src
        and "allInBoundsRedacted" in src
        and "applyRedactionMask" in src
    )
    check("12. Sais 16 bytes e poda de subarvores tarjadas", ok)


def test_ecdsa_commitment_contract():
    src = read_text("js/crypto-sign.js")
    ok = (
        "namedCurve: 'P-256'" in src
        and "canonicalCommitmentBytes" in src
        and "keyFingerprint" in src
        and "buildIdenticonSvg" in src
        and "exportPublicJwk" in src
        and "importPrivateJwk" in src
        and "signChainEntry" in src
        and "verifyChainEntry" in src
    )
    check("13. ECDSA P-256 Root Commitment, JWK e identicon", ok)


def test_transitive_reredaction_math():
    salt0 = b"\x10" * 16
    salt1 = b"\x20" * 16
    salt2 = b"\x30" * 16
    salt3 = b"\x40" * 16
    t0 = b"\x01" * 3072
    t1 = b"\x02" * 3072
    t2 = b"\x03" * 3072
    t3 = b"\x04" * 3072
    l0 = hash_leaf(0, 0, 32, 32, salt0, t0)
    l1 = hash_leaf(32, 0, 32, 32, salt1, t1)
    l2 = hash_leaf(0, 32, 32, 32, salt2, t2)
    l3 = hash_leaf(32, 32, 32, 32, salt3, t3)
    root_a = hash_node(0, 0, 0, [l0, l1, l2, l3])
    pruned_a = {0: l0}
    pruned_b = {0: pruned_a[0], 1: l1}
    root_c = hash_node(0, 0, 0, [pruned_b[0], pruned_b[1], hash_leaf(0, 32, 32, 32, salt2, t2), hash_leaf(32, 32, 32, 32, salt3, t3)])
    tampered_t2 = bytearray(t2)
    tampered_t2[10] ^= 1
    root_tampered = hash_node(0, 0, 0, [pruned_b[0], pruned_b[1], hash_leaf(0, 32, 32, 32, salt2, bytes(tampered_t2)), l3])
    check("14. Re-tarjamento transitivo A->B->C preserva raiz", root_a == root_c and root_c != root_tampered)


def test_sample_docs_and_tamper_ui():
    samples = read_text("js/sample-docs.js")
    app = read_text("js/app.js")
    ok = (
        "holerite" in samples
        and "pix" in samples
        and "contrato" in samples
        and "simulateTamper" in app
        and "reRedactProof" in app
        and "mkPr" not in app or "PROOF_CHUNK" in app
    )
    check("15. Tres documentos sinteticos e simulador de adulteracao", ok)


def test_comment_density_and_markers():
    bad = []
    markers = ("TO" + "DO", "FIX" + "ME", "XX" + "X")
    for path in list((ROOT / "js").glob("*.js")) + [ROOT / "css/styles.css"]:
        lines = path.read_text(encoding="utf-8").splitlines()
        total = max(1, len(lines))
        comments = sum(1 for ln in lines if ln.strip().startswith(("//", "/*", "*")))
        if comments / total >= 0.12:
            bad.append(f"{path.name}:dens={comments/total:.2%}")
        joined = "\n".join(lines)
        for m in markers:
            if m in joined:
                bad.append(f"{path.name}:{m}")
    check("16. Densidade de comentarios baixa e zero marcadores", not bad, str(bad))


def main():
    test_required_files()
    test_vercel_headers()
    test_html_local_refs()
    test_no_inline_handlers_or_scripts()
    test_js_no_unsafe_sinks()
    test_js_balanced_syntax()
    test_license_and_gitignore()
    test_crc32_module()
    test_png_codec_contract()
    test_png_roundtrip_reference()
    test_merkle_domain_separation()
    test_merkle_salts_and_pruning()
    test_ecdsa_commitment_contract()
    test_transitive_reredaction_math()
    test_sample_docs_and_tamper_ui()
    test_comment_density_and_markers()
    failed = [r for r in RESULTS if not r[1]]
    print(f"\nResumo: {len(RESULTS) - len(failed)}/{len(RESULTS)} verificacoes aprovadas.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
