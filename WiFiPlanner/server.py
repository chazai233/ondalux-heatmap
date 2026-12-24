from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import json,engine,io,os,sys,webbrowser,tempfile,subprocess,threading
root=Path(__file__).resolve().parent
startup=next((Path(a).resolve() for a in sys.argv[1:] if Path(a).suffix.lower() in ('.json','.lux','.hcraft')),None)

port=int(os.environ.get('PLANNER_PORT',8741))
url=f'http://127.0.0.1:{port}'
lock=threading.Lock()
def convert(data,kind):
    if kind.startswith('pdf/'):
        import pypdfium2 as pdf
        from contextlib import closing
        with closing(pdf.PdfDocument(data)) as doc:
            page=doc[int(kind.split('/')[1])-1]
            img=page.render(scale=min(4,3000/max(page.get_size()))).to_pil()
            buf=io.BytesIO()
            img.save(buf,'PNG')
            return buf.getvalue()
    if kind not in ('dwg','dxf'): raise ValueError()
    from ezdxf import recover
    from ezdxf.addons.drawing import matplotlib as draw
    import matplotlib
    matplotlib.use('Agg')
    matplotlib.rcParams['font.sans-serif']=['Microsoft YaHei','DejaVu Sans']
    with tempfile.TemporaryDirectory() as d:
        path=Path(d)/('floor.'+kind)
        path.write_bytes(data)
        if kind=='dwg':
            subprocess.run([os.getenv('DWG2DXF',r'D:\tools\libredwg\dwg2dxf.exe' if Path(r'D:\tools\libredwg\dwg2dxf.exe').exists() else 'dwg2dxf'),'floor.dwg'],cwd=d,timeout=90,check=True)
        doc,_=recover.readfile(path.with_suffix('.dxf'))
        dest=Path(d)/'plan.png'
        draw.qsave(doc.modelspace(),str(dest),bg='#ffffff',fg='#202530',dpi=180)
        return dest.read_bytes()
class LocalServer(ThreadingHTTPServer):
    # Fonts, the scene module and plan layers load in one burst in Chromium.
    request_queue_size = 64


class App(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Revalidate local assets together after an in-place upgrade.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()
    def list_directory(self,path): self.send_error(403)
    def do_GET(self):
        if self.headers.get('Host')!=url[7:]:return self.send_error(403)
        if self.path!='/models':return super().do_GET()
        data=(root.parent/'crates/ondalux-core/catalog/ap-models.json').read_bytes()
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(data)
    def do_POST(self):
        if self.headers.get('Origin')!=url or self.headers.get('X-Plan')!='1': return self.send_error(403)
        n=int(self.headers.get('Content-Length',0))
        if not 0<n<=50000000:return self.send_error(413)
        try:
            data=self.rfile.read(n)
            kind=self.path[1:]
            mime='image/png'
            with lock:
                if kind=='startup' and startup and startup.stat().st_size<=50000000:
                    result=startup.read_bytes()
                    mime='application/octet-stream'
                elif kind in ('dwg','dxf') or kind.startswith('pdf/'):
                    result=convert(data,kind)
                else:
                    result=engine.dispatch(data,kind)
                    mime='application/octet-stream'
                    if not isinstance(result,bytes):
                        result=json.dumps(result).encode()
                        mime='application/json'
        except Exception as e:
            print(repr(e))
            return self.send_error(422)
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.end_headers()
        self.wfile.write(result)
if __name__=='__main__':
    os.chdir(root/'public')
    try: server=LocalServer(('127.0.0.1',port),App)
    except OSError:
        if '--open' in sys.argv: webbrowser.open(url)
        sys.exit(1)
    print(url,flush=True)
    if '--open' in sys.argv:webbrowser.open(url+('#open'+startup.suffix if startup else ''))
    server.serve_forever()
