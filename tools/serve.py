# Servidor local sin caché para desarrollo
import http.server, functools
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
http.server.ThreadingHTTPServer(('0.0.0.0', 8080), functools.partial(H, directory='.')).serve_forever()
