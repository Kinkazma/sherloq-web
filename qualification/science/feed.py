"""Framed panel source for a local recording driver or a caller-owned pipe."""
from __future__ import annotations

import argparse
from hashlib import sha256
import os
from pathlib import Path
import signal
import subprocess
import sys

from lab.codec import Invalid, encode, need
from port.panels import PAIRS_HASH, REQUEST, SCIENCE_HASH, annotations


def send(root, index, line, sink):
    """Emit one verified encoded input. Never accept a path over the control channel."""
    need(len(line)<=160 and line.startswith(REQUEST) and line.endswith(b"\n"),"Unexpected request")
    entry=index.get(line[len(REQUEST):-1].decode("ascii"))
    need(entry and 0<entry["bytes"]<=700_000,"Unregistered sample")
    file=root/(entry["id"]+"."+entry["format"])
    need(file.resolve()==file and file.is_file() and file.stat().st_size==entry["bytes"],"Invalid source")
    data=bytearray(entry["bytes"])
    try:
        with file.open("rb") as stream:
            need(stream.readinto(data)==len(data) and not stream.read(1) and
                 sha256(data).hexdigest()==entry["sha256"],"Changed source")
        need(sink.write(data)==len(data),"Incomplete transfer")
        sink.flush()
        return len(data)
    finally:
        data[:]=bytes(len(data))


def pump(root, requests, sink, errors=None, *, pairs=False):
    index=annotations(PAIRS_HASH if pairs else SCIENCE_HASH)
    total=count=0
    while line:=requests.readline(161):
        if errors is not None and not line.startswith(REQUEST):
            errors.write(line)
            errors.flush()
            continue
        total+=send(root,index,line,sink)
        count+=1
    return count,total


def selected_files(suite,edition=None):
    """A transfer list for explicit registered inputs, without reading any image."""
    from lab.suite import read_suite
    from port.program import compile_program
    from contextlib import nullcontext
    from capture.edition import registered
    from .supply import Supply
    with registered(edition) if edition else nullcontext():
        _,plans=compile_program(read_suite(suite))
    supply=Supply()
    supply.add(plans.values())
    need(supply.photos,"No science input selected")
    return supply.files()


def relay(command,root,*,pairs=False):
    """Only this child is owned. Close its pipe on failure so a pending read sees EOF."""
    env=dict(os.environ,SHERLOQ_PANEL_PIPE="1")
    env.pop("SHERLOQ_PANEL_ROOT",None)
    def interrupt(*_):
        raise KeyboardInterrupt
    with subprocess.Popen(command,stdin=subprocess.PIPE,stderr=subprocess.PIPE,env=env) as child:
        previous=signal.signal(signal.SIGTERM,interrupt)
        try:
            count,size=pump(root,child.stderr,child.stdin,sys.stderr.buffer,pairs=pairs)
            print(f"panel requests={count} encodedBytes={size}",file=sys.stderr)
            child.stdin.close()
            return child.wait()
        except BaseException:
            if child.poll() is None:
                child.terminate()
            child.stdin.close()
            # The capture process owns browser shutdown. Drain its finite error stream
            # rather than block its cleanup behind a pipe that nobody reads.
            while child.stderr.read(64*1024):
                pass
            raise
        finally:
            signal.signal(signal.SIGTERM,previous)


def main():
    parser=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    choice=parser.add_mutually_exclusive_group(required=True)
    choice.add_argument("--root",type=Path,help="Directory of registered images, opened read-only")
    choice.add_argument("--list",metavar="SUITE",help="Required panel files, without reading the originals")
    parser.add_argument("--edition",help="Registered manifest for --list")
    parser.add_argument("--pairs",action="store_true",help="Serve only the private paired inputs for ephemeral tests")
    parser.add_argument("command",nargs=argparse.REMAINDER,help="Optional -- followed by the local capture command")
    args=parser.parse_args()
    if args.list:
        need(not args.command and not args.pairs,"Unexpected command")
        print(encode(selected_files(args.list,args.edition)).decode())
        return 0
    need(not args.edition,"Edition is only needed to list inputs")
    root=args.root.resolve(strict=True)
    need(root.is_dir(),"Missing panel directory")
    command=args.command
    if not command:
        need(not args.pairs or not sys.stdin.isatty() and not sys.stdout.isatty(),
             "Private panel requires a binary pipe")
        pump(root,sys.stdin.buffer,sys.stdout.buffer,pairs=args.pairs)
        return 0
    need(command[0]=="--" and len(command)>1,"Pass a command after --")
    return relay(command[1:],root,pairs=args.pairs)


if __name__=="__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except (Invalid,OSError,UnicodeError):
        sys.exit("Panel transport failed. Check source, pinned manifest and receiver.")
