"""Ask the RUNNING game server which DC hash it expects, and compare it with the code pack players download.

Why this exists: on 2026-12-03 a new code pack went out while the server was still running the old code (on the new server the
game's code lives inside the image, not in a folder you can edit). Every player was locked out ("Your installed files appear to be
invalid", Astron error 125). The old file-comparison check said "ok" because it compared the pack with a folder the server never
reads. This check cannot be fooled that way: it connects like a player does, sends a CLIENT_HELLO with a wrong hash, and reads the
hash the server answers with in its error message ("... client=0x..., server=0x...").

    python probe_server_dc_hash.py https://toontown.puffsco.com            # the server's hash, and the pack's if panda3d is installed
    python probe_server_dc_hash.py http://127.0.0.1:7380                   # on the server itself (plain http)
    python probe_server_dc_hash.py https://toontown.puffsco.com --pack     # also fetch /_packs/_code.zip and compare

Exit code 0: they match. 1: they differ (do NOT publish the pack). 2: could not ask the server.
The pack's hash needs the `panda3d` package (pip install panda3d==1.10.16, the same Panda the server uses); without it the tool
prints only the server's hash and you compare it with the number the players' game reports.
"""
import base64
import io
import os
import socket
import ssl
import struct
import sys
import tempfile
import urllib.parse
import urllib.request
import zipfile

VERSION = b"sv1.0.47.38"          # the Astron "version" in astron/config/astrond.yml


def ws_probe(base):
    u = urllib.parse.urlparse(base)
    tls = u.scheme == "https"
    port = u.port or (443 if tls else 80)
    sock = socket.create_connection((u.hostname, port), timeout=10)
    if tls:
        sock = ssl.create_default_context().wrap_socket(sock, server_hostname=u.hostname)
    key = base64.b64encode(os.urandom(16)).decode()
    sock.sendall(("GET /ws HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: %s\r\n"
                  "Sec-WebSocket-Version: 13\r\n\r\n" % (u.netloc, key)).encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            raise RuntimeError("the server closed the connection before the WebSocket handshake finished")
        buf += chunk
    head, _, rest = buf.partition(b"\r\n\r\n")
    if b" 101 " not in head.split(b"\r\n")[0] + b" ":
        raise RuntimeError("WebSocket handshake refused: " + head.split(b"\r\n")[0].decode(errors="replace"))
    # CLIENT_HELLO: msgtype 1, dc hash (wrong on purpose), version string; framed with a 2-byte length like the game does
    payload = struct.pack("<HIH", 1, 0xDEADBEEF, len(VERSION)) + VERSION
    msg = struct.pack("<H", len(payload)) + payload
    mask = os.urandom(4)
    frame = bytes([0x82]) + (bytes([0x80 | len(msg)]) if len(msg) < 126 else b"") + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(msg))
    sock.sendall(frame)
    data, wsbuf = b"", rest
    sock.settimeout(8)
    try:
        while True:
            while len(wsbuf) < 2:
                chunk = sock.recv(4096)
                if not chunk:
                    raise EOFError
                wsbuf += chunk
            op, ln = wsbuf[0] & 0x0F, wsbuf[1] & 0x7F
            off = 2
            if ln == 126:
                while len(wsbuf) < 4:
                    wsbuf += sock.recv(4096)
                ln, off = struct.unpack(">H", wsbuf[2:4])[0], 4
            elif ln == 127:
                while len(wsbuf) < 10:
                    wsbuf += sock.recv(4096)
                ln, off = struct.unpack(">Q", wsbuf[2:10])[0], 10
            while len(wsbuf) < off + ln:
                chunk = sock.recv(4096)
                if not chunk:
                    raise EOFError
                wsbuf += chunk
            body, wsbuf = wsbuf[off:off + ln], wsbuf[off + ln:]
            if op == 8:
                break
            if op in (1, 2):
                data += body
                if b"server=0x" in data:
                    break
    except (EOFError, socket.timeout):
        pass
    finally:
        sock.close()
    text = data.decode("latin-1")
    marker = "server=0x"
    if marker not in text:
        raise RuntimeError("the server did not answer with a hash (got %r)" % text[:120])
    return int(text.split(marker, 1)[1][:8].strip(" ,)\x00\r\n"), 16)


def pack_hash(base):
    from panda3d.core import Filename
    from panda3d.direct import DCFile
    req = urllib.request.Request(base.rstrip("/") + "/_packs/_code.zip", headers={"User-Agent": "Mozilla/5.0 (probe_server_dc_hash)"})   # Cloudflare refuses Python's own
    z = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(req, timeout=60).read()))
    with tempfile.TemporaryDirectory() as d:
        dc = DCFile()
        for name in ("otp.dc", "toon.dc"):          # the order Astron reads them in (astron/config/astrond.yml)
            path = os.path.join(d, name)
            open(path, "wb").write(z.read("_code/etc/" + name).replace(b"\r", b""))
            if not dc.read(Filename.fromOsSpecific(path)):
                raise RuntimeError("could not read " + name)
        return dc.getHash()


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    site = args[0].rstrip("/")
    try:
        server = ws_probe(site)
    except Exception as e:
        print("COULD NOT ASK THE SERVER:", e)
        sys.exit(2)
    print("server expects DC hash %#x" % server)
    try:
        pack = pack_hash(site)
    except ImportError:
        print("(panda3d is not installed: compare %#x with the hash the players' game reports, e.g. in client.log)" % server)
        sys.exit(0)
    print("code pack has DC hash   %#x" % pack)
    if pack == server:
        print("OK: they match")
        sys.exit(0)
    print("MISMATCH: do not publish this pack until the server runs the matching code")
    sys.exit(1)
