import io, json, zipfile, base64, csv
from contextlib import closing

def detect(data, page, sensitivity):
    import cv2 as cv
    import numpy as np
    import pypdfium2 as pdf
    vector = False
    if page:
        with closing(pdf.PdfDocument(data)) as doc:
            p = doc[page-1]
            objects = list(p.get_objects(max_depth=1))
            if any(o.type == pdf.raw.FPDF_PAGEOBJ_PATH for o in objects):
                for obj in objects:
                    if obj.type != pdf.raw.FPDF_PAGEOBJ_PATH:
                        p.remove_obj(obj)
                vector = True
            image = np.array(p.render(scale=min(4,3000/max(p.get_size()))).to_pil().convert('L'))
    else:
        image = cv.imdecode(np.frombuffer(data, np.uint8),0)
    h,w = image.shape
    ratio = min(1,3000/max(h,w))
    image = cv.resize(image,None,fx=ratio,fy=ratio,interpolation=cv.INTER_AREA)
    # Otsu adapts to clean CAD exports, while the cap avoids turning light
    # grey fills or antialiasing into walls.
    otsu = cv.threshold(image, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU)[0]
    threshold = int(min(225, max(70, min(otsu, 85 + sensitivity * 1.55))))
    mask = cv.threshold(image, threshold, 255, cv.THRESH_BINARY_INV)[1]

    # CAD plans usually draw a wall as two thin parallel lines. Close small
    # gaps along both axes so the distance transform sees one solid band.
    # Keep the original mask too: single-stroke vector walls still work.
    kernel_h = cv.getStructuringElement(cv.MORPH_RECT, (9, 1))
    kernel_v = cv.getStructuringElement(cv.MORPH_RECT, (1, 9))
    filled = cv.morphologyEx(mask, cv.MORPH_CLOSE, kernel_h)
    filled = cv.morphologyEx(filled, cv.MORPH_CLOSE, kernel_v)
    mask = cv.bitwise_or(mask, filled)

    dist = cv.distanceTransform(mask, cv.DIST_L2, 5)
    # Trace the centre ridge of both thin strokes and filled double lines.
    ridge = ((dist > 0) & (dist >= cv.dilate(dist, np.ones((3, 3), np.uint8)) - .05)).astype('uint8') * 255
    # Hough with fine angular resolution catches diagonals as well as axis
    # aligned walls. minLineLength follows the same sensitivity control as
    # the original detector.
    minimum = max(10, int(max(mask.shape) * (.095 - sensitivity * .00078)))
    lines = cv.HoughLinesP(
        ridge, 1, np.pi / 360, max(9, minimum // 3),
        minLineLength=minimum, maxLineGap=max(2, minimum // 12)
    )

    raw = []
    if lines is not None:
        for x, y, a, b in lines[:2200, 0]:
            # Reject short stray marks, then require ink along most of the
            # proposed segment. This removes text, furniture and circle chords.
            length = float(np.hypot(a - x, b - y))
            if length < minimum:
                continue
            xs = np.linspace(x, a, 25).round().astype(int)
            ys = np.linspace(y, b, 25).round().astype(int)
            samples = dist[ys, xs]
            coverage = float(np.count_nonzero(samples)) / len(samples)
            if coverage < .68:
                continue
            thick = max(1.0, float(2 * np.median(samples) - 1))
            # Extremely thick blobs are usually filled symbols, not walls.
            if thick > max(48, max(mask.shape) * .055):
                continue
            raw.append((float(x), float(y), float(a), float(b), thick, length))

    # Merge nearly collinear pieces. Only close gaps are joined so doorways
    # and intentional wall breaks remain open.
    raw.sort(key=lambda q: q[5], reverse=True)
    merged = []
    for x, y, a, b, thick, length in raw:
        dx, dy = a - x, b - y
        norm = max(1.0, float(np.hypot(dx, dy)))
        ux, uy = dx / norm, dy / norm
        best = None
        for i, q in enumerate(merged):
            qx, qy, qa, qb, qt, ql = q
            # angle between unit vectors
            qdx, qdy = qa - qx, qb - qy
            qn = max(1.0, float(np.hypot(qdx, qdy)))
            angle = abs(ux * qdy / qn - uy * qdx / qn)
            if angle > .055:
                continue
            # endpoint distance to the other line
            def point_line(px, py, ax, ay, bx, by):
                vx, vy = bx - ax, by - ay
                t = max(0.0, min(1.0, ((px - ax) * vx + (py - ay) * vy) / max(1e-6, vx * vx + vy * vy)))
                return float(np.hypot(px - (ax + t * vx), py - (ay + t * vy)))
            d1 = point_line(x, y, qx, qy, qa, qb)
            d2 = point_line(a, b, qx, qy, qa, qb)
            if max(d1, d2) > max(3.0, thick * .8):
                continue
            # Gap along the dominant axis
            px = sorted([x, a, qx, qa])
            py = sorted([y, b, qy, qb])
            gap = min(px[2] - px[1], py[2] - py[1])
            if gap > max(12.0, max(mask.shape) * .012):
                continue
            score = d1 + d2 + gap * .05
            if best is None or score < best[0]:
                best = (score, i)
        if best is not None:
            i = best[1]
            qx, qy, qa, qb, qt, ql = merged[i]
            pts = [(x, y), (a, b), (qx, qy), (qa, qb)]
            # choose the two farthest endpoints along the segment direction
            mx, my = sum(p[0] for p in pts) / 4, sum(p[1] for p in pts) / 4
            pts.sort(key=lambda p: (p[0] - mx) * ux + (p[1] - my) * uy)
            p1, p2 = pts[0], pts[-1]
            merged[i] = (p1[0], p1[1], p2[0], p2[1], max(thick, qt), float(np.hypot(p2[0] - p1[0], p2[1] - p1[1])))
        else:
            merged.append((x, y, a, b, thick, length))

    walls = []
    for x, y, a, b, thick, length in merged:
        if length < minimum:
            continue
        # Normalize direction for stable downstream deduplication.
        if a < x - .5 or (abs(a - x) <= .5 and b < y):
            x, y, a, b = a, b, x, y
        walls.append([float(t / ratio) for t in (x, y, a, b, thick)])
    return dict(vector=vector, walls=walls[:1800], threshold=threshold, sensitivity=int(sensitivity))

def unpack(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        if sum(i.file_size for i in z.infolist())>120_000_000:
            raise ValueError()
        header=json.loads(z.read('project.json'))
        if header['format'] not in ('ondalux-project','heatcraft-project') or header['format_version'] not in (1,2,3):
            raise ValueError()
        project=header['project']
        names=set(z.namelist())
        def directory(i):
            return f'floors/{i}/' if i else ''
        def url(path, mime):
            return 'data:'+mime+';base64,'+base64.b64encode(z.read(path)).decode()
        for i,f in enumerate(project.setdefault('floors',[project.copy()])):
            base=directory(i)+'floorplan'
            for ext in ('png','jpg','jpeg'):
                if base+'.'+ext in names:
                    f['img']=url(base+'.'+ext,'image/'+('png' if ext=='png' else 'jpeg'))
            info=base+'-source.json'
            meta=json.loads(z.read(info)) if info in names else {}
            path=directory(int(meta.get('same_as',i)))+'floorplan-source.pdf'
            if path in names:
                f['pdf']=url(path,'application/pdf')
                f['page']=meta.get('page',0)+1
        return project

def pack(data):
    p=json.loads(data)
    out=io.BytesIO()
    sources={}
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
        for i,f in enumerate(p['floors']):
            base=(f'floors/{i}/' if i else '')+'floorplan'
            img=f.pop('img','')
            if img:
                z.writestr(base+('.jpg' if img.startswith('data:image/jpeg') else '.png'),base64.b64decode(img.split(',')[1]))
            pdf=f.pop('pdf',None)
            if pdf:
                meta={'page':f.pop('page',1)-1}
                if pdf in sources:
                    meta['same_as']=sources[pdf]
                else:
                    sources[pdf]=i
                    z.writestr(base+'-source.pdf',base64.b64decode(pdf.split(',')[1]))
                z.writestr(base+'-source.json',json.dumps(meta))
        z.writestr('project.json',json.dumps(dict(format='ondalux-project',format_version=3,generator='波图',project=p)))
    return out.getvalue()

def dispatch(data,kind):
    if kind.startswith('detect/'):
        _,page,s=kind.split('/')
        return detect(data,int(page),int(s))
    if kind=='csv':
        return list(csv.DictReader(io.StringIO(data.decode('utf-8-sig'))))
    if kind=='unpack':
        return unpack(data)
    if kind=='pack':
        return pack(data)
    if kind=='pages':
        import pypdfium2 as pdf
        with closing(pdf.PdfDocument(data)) as doc:
            return len(doc)
    if kind=='scan':
        import pywifi,time
        card=pywifi.PyWiFi().interfaces()[0]
        card.scan()
        time.sleep(4)
        return [dict(ssid=b.ssid,bssid=b.bssid.strip(':'),frequency_mhz=int(b.freq/1000 if b.freq>100000 else b.freq),
                     rssi=int(b.signal),security='unknown') for b in card.scan_results()]
    raise ValueError()
