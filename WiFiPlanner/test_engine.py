import io
import json
import unittest
import zipfile

import engine
from server import convert


class SyntheticPlans(unittest.TestCase):
    def test_vector_and_scan(self):
        import fitz  # optional test dependency
        with fitz.open() as doc:
            page = doc.new_page(width=300, height=200)
            page.draw_line((20, 30), (120, 30), width=4)
            page.draw_line((150, 30), (280, 30), width=4)
            page.draw_line((30, 80), (100, 150), width=4)
            page.draw_circle((200, 120), 40, width=3)
            page.insert_text((50, 60), 'Room')
            doc.new_page()
            data = doc.tobytes()
        self.assertEqual(engine.dispatch(data, 'pages'), 2)
        for page, source in [(1, data), (0, convert(data, 'pdf/1'))]:
            result = engine.detect(source, page, 55)
            self.assertEqual(result['vector'], bool(page))
            lines = result['walls']
            self.assertTrue(any(abs(y-120)<5 and x<100 and a>440 for x,y,a,b,t in lines))
            self.assertFalse(any(x<460 and a>610 and abs(y-120)<5 for x,y,a,b,t in lines))
            self.assertTrue(any(abs(x-a)>150 and abs(y-b)>150 for x,y,a,b,t in lines))
        self.assertEqual(engine.detect(data, 2, 55)['walls'], [])

    def test_shared_pdf(self):
        p = {'floors':[dict(page=i,pdf='data:application/pdf;base64,YWJj') for i in (1,2)]}
        raw = engine.pack(json.dumps(p))
        self.assertEqual(engine.unpack(raw),p)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            header = json.loads(z.read('project.json'))
            self.assertEqual(header['generator'], '信域')
            self.assertEqual((header['format'], header['format_version']), ('ondalux-project', 3))
            self.assertEqual(sum(n.endswith('.pdf') for n in z.namelist()),1)

    def test_unknown_version(self):
        out = io.BytesIO()
        with zipfile.ZipFile(out,'w') as z:
            z.writestr('project.json',json.dumps(dict(format='ondalux-project',format_version=4)))
        with self.assertRaises(ValueError):
            engine.unpack(out.getvalue())

    def test_dxf(self):
        import ezdxf
        doc = ezdxf.new()
        doc.modelspace().add_line((0,0),(10,20))
        stream = io.StringIO()
        doc.write(stream)
        self.assertTrue(convert(stream.getvalue().encode(),'dxf').startswith(b'\x89PNG'))
