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
    mask = cv.threshold(image, min(235,80+sensitivity*1.55),255,cv.THRESH_BINARY_INV)[1]
    dist = cv.distanceTransform(mask,cv.DIST_L2,5)
    minimum = max(12,int(max(mask.shape)*(.085-sensitivity*.00072)))
    # Trace center ridges, retaining one-pixel vector strokes.
    ridge = ((dist>0)&(dist>=cv.dilate(dist,np.ones((3,3),np.uint8))-.05)).astype('uint8')*255
    lines = cv.HoughLinesP(ridge,1,np.pi/360,max(9,minimum//3),
                           minLineLength=minimum,maxLineGap=max(2,minimum//10))
    walls = []
    if lines is not None:
        for x,y,a,b in lines[:1500,0]:
            samples = dist[np.linspace(y,b,21).round().astype(int),np.linspace(x,a,21).round().astype(int)]
            if np.count_nonzero(samples)<16:
                continue
            walls.append([float(t/ratio) for t in (x,y,a,b,max(1,2*np.median(samples)-1))])
    return dict(vector=vector,walls=walls)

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
