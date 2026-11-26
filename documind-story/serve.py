"""Serve a step explainer on this computer with caching off (edits show on a normal reload).

    python serve.py <explainer-folder> [--port 8770] [--open]

Binds to 127.0.0.1 only. Ctrl+C stops it. Standard library only.
"""
import argparse
import functools
import http.server
import os
import sys
import webbrowser


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *a):
        pass


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder")
    ap.add_argument("--port", type=int, default=8770)
    ap.add_argument("--open", action="store_true", help="open the browser")
    args = ap.parse_args()
    folder = os.path.abspath(args.folder)
    if not os.path.isfile(os.path.join(folder, "index.html")):
        sys.exit(f"No index.html in {folder}")
    try:
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), functools.partial(NoCache, directory=folder))
    except OSError as e:
        sys.exit(f"Port {args.port} is busy ({e}). Try --port {args.port + 1}")
    url = f"http://127.0.0.1:{args.port}/"
    print(f"Explainer: {url}   layout check: {url}?audit   (Ctrl+C stops it)")
    if args.open:
        webbrowser.open(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
