"""Length-bounded messages inside TLS 1.3. The WebSocket only carries TLS records."""
import hashlib
import hmac
import json
import re
import ssl
import struct
import time

NAME="lab.invalid"
PATH="/v1"
MAX_WIRE=65536
CONTROL=49152


class Refused(Exception):
    """Opaque to the public runner, including on malformed input."""


def require(condition):
    if not condition:
        raise Refused()


def unique(items):
    obj=dict(items)
    require(len(items)==len(obj))
    return obj


def pack(data):
    return json.dumps(data,sort_keys=True,allow_nan=False,ensure_ascii=False,
                      separators=(",",":")).encode()


def unpack(data):
    def invalid(_):
        raise Refused()
    doc=json.loads(data.decode(),object_pairs_hook=unique,parse_constant=invalid)
    require(type(doc) is dict and pack(doc)==data)
    return doc


def pinned(cert,fingerprint):
    require(type(cert) is bytes and 100<=len(cert)<=3072)
    require(re.fullmatch("[a-f0-9]{64}",fingerprint) and
            hmac.compare_digest(hashlib.sha256(cert).hexdigest(),fingerprint))
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.minimum_version=ssl.TLSVersion.TLSv1_3
    ctx.load_verify_locations(cadata=cert)
    return ctx


class Channel:
    """The OS TLS library handles handshake, confidentiality, integrity and record ordering."""
    def __init__(self,websocket,context,server=False):
        self.ws=websocket
        self.incoming=ssl.MemoryBIO()
        self.outgoing=ssl.MemoryBIO()
        self.tls=context.wrap_bio(self.incoming,self.outgoing,server_side=server,
                                  server_hostname=None if server else NAME)
        self.until=time.monotonic()+40  # Only unauthenticated handshakes, never computation.
        self.io(self.tls.do_handshake)
        require(self.tls.version()=="TLSv1.3")

    def exchange(self):
        while self.outgoing.pending:
            self.ws.send(self.outgoing.read(MAX_WIRE))

    def io(self,func):
        while True:
            try:
                value=func()
            except ssl.SSLWantReadError:
                self.exchange()
                wait=None if self.until is None else self.until-time.monotonic()
                require(wait is None or wait>0)
                data=self.ws.recv(timeout=wait)
                require(type(data) is bytes and 0<len(data)<=MAX_WIRE)
                self.incoming.write(data)
            else:
                self.exchange()
                return value

    def send(self,data,limit=CONTROL):
        require(type(data) is bytes and 0<len(data)<=limit)
        for part in (struct.pack(">I",len(data)),data):
            view=memoryview(part)
            while view:
                chunk=view[:32768]
                size=self.io(lambda:self.tls.write(chunk))
                require(0<size<=len(chunk))
                view=view[size:]

    def exact(self,n):
        buf=bytearray()
        while len(buf)<n:
            part=self.io(lambda:self.tls.read(min(32768,n-len(buf))))
            require(part)
            buf.extend(part)
        return bytes(buf)

    def recv(self,limit=CONTROL):
        n=struct.unpack(">I",self.exact(4))[0]
        require(0<n<=limit)
        return self.exact(n)

    def post(self,value):
        self.send(pack(value))

    def read(self):
        return unpack(self.recv())
