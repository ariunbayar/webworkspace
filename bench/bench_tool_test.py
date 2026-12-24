#!/usr/bin/env python3
"""A tool's card gets one live run, however many presses ask at once; a sent
card's terminal is found from the sender's pid.

Starts a bench_server and a pty_server of its own on free ports, with a state
folder of its own, and takes them down again. Stdlib only.

Run:  python3 bench_tool_test.py
"""
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

ok = fail = 0


def check(name, cond, detail=""):
    global ok, fail
    if cond:
        ok += 1
        print("  ok   %s" % name)
    else:
        fail += 1
        print("  FAIL %s  %s" % (name, detail))


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def api(base, method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, method=method)
    try:
        with urllib.request.urlopen(req, timeout=8) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def old_pty_case():
    """A pty_server that does not report tool_done: the guard stands aside."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import bench_server as bs
    sent = []
    fake = type("H", (), {"_send": lambda self, body, code=200: sent.append((code, json.loads(body)))})()
    bs._links[:] = [{"id": "c1", "tool": "serve", "run": "5"}]
    bs._save_links = lambda: None

    def pty(path, method="GET", body=None, timeout=1):
        if path == "/sessions" and method == "GET":
            return {"sessions": [{"id": "5", "alive": True}]}      # no tool_done key
        return {"id": "6"}
    bs.pty = pty
    bs.Handler._start_tool(fake, "c1", {})
    check("an old pty_server (no tool_done) starts a new run as before", sent and sent[0][0] == 201 and sent[0][1]["id"] == "6", str(sent))


def main():
    old_pty_case()
    here = os.path.dirname(os.path.abspath(__file__))
    tmp = tempfile.mkdtemp(prefix="bench-tool-test-")
    env = dict(os.environ, XDG_STATE_HOME=os.path.join(tmp, "state"))
    proj = os.path.join(tmp, "proj")
    os.makedirs(os.path.join(proj, "tmp"))
    with open(os.path.join(proj, "tmp", ".bench-tools.yml"), "w") as f:
        f.write("- name: serve\n  run: sleep 300\n- name: quick\n  run: 'true'\n")
    pport, bport = free_port(), free_port()
    procs = []
    try:
        for argv in ([here + "/pty_server.py", "--port", str(pport)],
                     [here + "/bench_server.py", "--port", str(bport), "--pty-port", str(pport)]):
            procs.append(subprocess.Popen([sys.executable] + argv, env=env, stdout=subprocess.DEVNULL,
                                          stderr=subprocess.DEVNULL, start_new_session=True))
        base = "http://localhost:%d" % bport
        for _ in range(60):
            try:
                api(base, "GET", "/api/windows")
                break
            except OSError:
                time.sleep(0.1)
        _, tools = api(base, "GET", "/api/tools?dir=" + proj)
        argv = {t["name"]: t["argv"] for t in tools["tools"]}

        def card(name):
            code, l = api(base, "POST", "/api/links", {"tool": name, "dir": proj})
            return l["id"]

        print("1. two presses at once")
        cid = card("serve")
        out = []
        go = threading.Barrier(2)

        def press():
            go.wait()
            out.append(api(base, "POST", "/api/terminals", {"argv": argv["serve"], "cwd": proj, "card": cid}))
        ts = [threading.Thread(target=press) for _ in range(2)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        ids = {r[1].get("id") for r in out}
        check("both answers name the same terminal", len(ids) == 1, str(out))
        check("one was created, one reused", sorted(r[1].get("reused", False) for r in out) == [False, True], str(out))
        _, lst = api(base, "GET", "/api/windows")
        run = next(l for l in lst["links"] if l["id"] == cid).get("run")
        check("the card records that run", run in ids, str(run))

        print("2. restart: the old one is closed first")
        api(base, "DELETE", "/api/terminals/" + run)
        code, new = api(base, "POST", "/api/terminals", {"argv": argv["serve"], "cwd": proj, "card": cid})
        check("a new run starts", code == 201 and new.get("id") != run and not new.get("reused"), str((code, new)))
        api(base, "DELETE", "/api/terminals/" + new["id"])

        print("3. a finished run (only its shell is left) does not block a new press")
        cid2 = card("quick")
        _, a = api(base, "POST", "/api/terminals", {"argv": argv["quick"], "cwd": proj, "card": cid2})
        for _ in range(30):
            _, s = api(base, "GET", "/api/terminals/%s/scrollback" % a["id"])
            if "bench-tool-done" in json.dumps(s):
                break
            time.sleep(0.2)
        _, b = api(base, "POST", "/api/terminals", {"argv": argv["quick"], "cwd": proj, "card": cid2})
        check("a second terminal is started", b.get("id") not in (None, a["id"]) and not b.get("reused"), str(b))
        for x in (a, b):
            api(base, "DELETE", "/api/terminals/" + x["id"])

        print("4. signal through the bench")
        _, a = api(base, "POST", "/api/terminals", {"argv": ["bash", "-c", "trap : INT; sleep 300; echo STOPPED-$?; sleep 300"], "cwd": proj})
        time.sleep(0.5)
        code, r = api(base, "POST", "/api/terminals/%s/signal" % a["id"], {"sig": "INT"})
        check("INT is sent", code == 200 and r.get("sent") is True, str((code, r)))
        code, r = api(base, "POST", "/api/terminals/%s/signal" % a["id"], {"sig": "KILL"})
        check("KILL is refused", code == 400, str((code, r)))
        api(base, "DELETE", "/api/terminals/" + a["id"])

        print("5. a sent card's terminal comes from the sender's pid")

        def sent(n, **more):
            _, l = api(base, "POST", "/api/links",
                       dict({"url": "http://example.invalid/%d" % n, "title": "c%d" % n, "term": "999"}, **more))
            return l.get("term")

        # the sender is a python under a bash under the session's own bash: it posts its own pid
        post = ("import json,os,urllib.request; urllib.request.urlopen('%s/api/links', json.dumps("
                "{'url': 'http://example.invalid/in', 'title': 'in', 'term': '999', 'pid': os.getpid()}"
                ").encode())") % base
        _, a = api(base, "POST", "/api/terminals",
                   {"argv": ["bash", "-c", 'bash -c \'"$0" -c "$1"; true\' "$0" "$1"; sleep 300', sys.executable, post],
                    "cwd": proj})
        got = None
        for _ in range(50):
            _, lst = api(base, "GET", "/api/windows")
            got = next((l for l in lst["links"] if l["title"] == "in"), None)
            if got:
                break
            time.sleep(0.1)
        check("a process inside the terminal: its terminal wins", got and got.get("term") == a["id"], str((a, got)))
        _, s = api(base, "GET", "/api/windows")
        shell = next(w["pid"] for w in s["windows"] if w["id"] == "web:" + a["id"])
        check("the terminal's own pid too", sent(1, pid=shell) == a["id"])
        check("a pid that is no process keeps term", sent(2, pid=2 ** 30) == "999")
        check("a pid under no terminal keeps term", sent(3, pid=os.getpid()) == "999")
        check("a pid that is no int keeps term", sent(4, pid=str(shell)) == "999" and sent(5, pid=True) == "999")
        check("no pid keeps term", sent(6) == "999")
        api(base, "DELETE", "/api/terminals/" + a["id"])
    finally:
        for p in procs:
            try:
                os.killpg(os.getpgid(p.pid), signal.SIGTERM)
                p.wait(timeout=5)
            except (OSError, subprocess.TimeoutExpired):
                pass
        shutil.rmtree(tmp, ignore_errors=True)
    print("\n%d ok, %d failed" % (ok, fail))
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main())
