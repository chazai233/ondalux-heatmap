// Run from WiFiPlanner with Node 22+, Chrome and Python on PATH.
import {spawn,spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
const profile=mkdtempSync(join(tmpdir(),'planner-'))
const server=spawn('python',['server.py'],{env:{...process.env,PLANNER_PORT:'18741'},windowsHide:true})
server.stderr.pipe(process.stderr)
const chrome=spawn(process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true})
try{
 const port=await Promise.race([new Promise(resolve=>chrome.stderr.on('data',data=>{
  const match=String(data).match(/127\.0\.0\.1:(\d+)\//)
  if(match)resolve(match[1])
 })),wait(10000,null,{ref:false})])
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json')).json()
 const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
 await new Promise(r=>ws.onopen=r)
 let id=0
 const requests=new Map(),errors=[]
 ws.onmessage=e=>{
  const msg=JSON.parse(e.data)
  if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception.description)
  if(msg.method==='Page.javascriptDialogOpening'){errors.push(msg.params.message);send('Page.handleJavaScriptDialog',{accept:true})}
  requests.get(msg.id)?.(msg.result)
 }
 function send(method,params={}){
  return new Promise(r=>{requests.set(++id,r);ws.send(JSON.stringify({method,params,id}))})
 }
 await send('Runtime.enable');await send('Page.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:'http://127.0.0.1:18741/#classic'})
 for(let i=0;i<60;i++){
  await wait(150)
  const ready=await send('Runtime.evaluate',{expression:'typeof grid!=="undefined" && grid.length>0 && catalog.length>0'})
  if(ready.result.value)break
 }
 if(process.env.PLANNER_SCREENSHOTS){
  for(const name of ['plan','scene','review']){
   if(name==='scene')await send('Runtime.evaluate',{expression:"$('three').click()"})
   if(name==='review')await send('Runtime.evaluate',{expression:"$('view').close();detect()",awaitPromise:true})
   await wait(600)
   const shot=await send('Page.captureScreenshot',{format:'png'})
   writeFileSync(name+'.png',Buffer.from(shot.data,'base64'))
  }
  await send('Runtime.evaluate',{expression:"$('review').close()"})
 }
 const result=await send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
 const check=(value,label)=>{if(!value)throw Error(label)}
 check(grid.length&&catalog.length===119,'启动 '+[grid.length,catalog.length,$('note').textContent])
 check(overlapMHz(1,{channel:36,width:80},{channel:48,width:20})===20,'绑定信道')
 const old=prepare({name:'旧版',img:'',scale:.1,w:[],a:[[20,25,15,36]],rooms:[]})
 check(old.a[0][4].radios[1].power===15&&!old.a[0][4].radios[0],'旧设备迁移')
 const first=f.a[0],before=JSON.stringify(first)
 select(first);$('band').selectedIndex=0;$('band').onchange();$('band').selectedIndex=1;$('band').onchange()
 check(before===JSON.stringify(first),'切频保留配置')
 const values=evaluator(f,1,0)(200,200)
 check(values.every(Number.isFinite),'射频')
 const q=floors[1],t=()=>transmitter(f,q,q.a[0],1).db,db=t()
 q.slab=25;check(Math.abs(db-t()-10)<.001,'楼板');q.slab=15
 $('three').click();await new Promise(r=>setTimeout(r,900))
 check(scene3d.ready&&$('viewport').querySelector('canvas')&&scene3d.root.children.length>12,'三维')
 const beforeDistance=scene3d.distance;$('viewport').dispatchEvent(new WheelEvent('wheel',{deltaY:-50}));check(scene3d.distance<beforeDistance,'缩放');$('reset').click();check(Math.abs(scene3d.distance-scene3d.home.distance)<.1,'复位')
 $('view').close()
 const blob=await post('pack',JSON.stringify(toLux()))
 const p=fromLux(await post('unpack',blob))
 check(p.floors.length===2&&p.floors[0].a.length===2&&p.floors[1].img,'lux')
 await detect();check(pending.length>3,'图片识墙 '+$('origin').textContent)
 const n=f.w.length,wall=f.w[0],depth=historyList.length
 pending.push([...wall.slice(2,4),...wall.slice(0,2),...wall.slice(4)])
 $('accept').click();check(f.w.length===n&&historyList.length===depth,'反向或局部重复墙')
 f.w.shift()
 await new Promise(r=>setTimeout(r,100));await detect()
 const row=$('candidates').firstElementChild
 for(const [i,v] of [1160,40,40,40,4,18].entries()){
  const el=row.querySelectorAll('label input,label select')[i]
  el.value=v;el.oninput()
 }
 $('accept').click();check(f.w.length===n&&f.w.at(-1)[4]===4&&f.w.at(-1)[5]===18,'修订合并')
 const merged=JSON.stringify(f.w)
 $('undo').click();await new Promise(r=>setTimeout(r,300));check(f.w.length===n-1,'撤销')
 $('redo').click();await new Promise(r=>setTimeout(r,300));check(JSON.stringify(f.w)===merged,'重做')
 const original=download,files=[]
 download=(url,name)=>files.push(fetch(url).then(r=>r.blob()).then(blob=>new File([blob],name,{type:blob.type})))
 try{$('save').click();$('exportBtn').click();$('csv').click()}finally{download=original}
 const [json,png,csv]=await Promise.all(files)
 check(!dirty&&png.type==='image/png'&&(await createImageBitmap(png)).width>=1200&&(await csv.text()).includes('楼层'),'导出')
 f.w=[];await openProject(json)
 check(floors.length===2&&JSON.stringify(f.w)===merged&&!dirty,'JSON 恢复')
 await importSurvey(new Blob(['point,x_m,y_m,timestamp_ms,ssid,bssid,rssi_dbm,frequency_mhz,security\\n1,2,2,0,test,00:11:22:33:44:55,-63,5180,open']))
 for(const kriging of [true,false]){f.kriging=kriging;check(evaluator(f,1,1)(80,80)[0]===-63,'插值')}
 $('field').close();window.print=()=>{};await report()
 check($('printout').querySelectorAll('canvas').length===6,'报告')
 dirty=false
 return [values,n,blob.size]
})()`})
 if(result.exceptionDetails||errors.length)throw Error(JSON.stringify([errors,result.exceptionDetails]))
 const pdf=await send('Page.printToPDF',{printBackground:true})
 if(!pdf.data||Buffer.from(pdf.data,'base64').subarray(0,4).toString()!=='%PDF')throw Error('PDF')
 const audit=spawnSync('python',['-c',String.raw`import fitz,sys
doc=fitz.open(stream=sys.stdin.buffer.read(),filetype='pdf')
text=''.join(p.get_text() for p in doc)
assert len(doc)>=6 and '无线覆盖报告' in text and '设备' in text, (len(doc),repr(text[:60]))
for needle in ('面积覆盖率','房间达标率','三频段对比','信道调整建议','风险诊断'):
    assert needle in text, needle
print('PDF pages',len(doc))`],{input:Buffer.from(pdf.data,'base64'),windowsHide:true})
 if(audit.status)throw Error(String(audit.stderr))
 console.log(result.result.value,String(audit.stdout))
 ws.close()
}finally{
 chrome.kill();server.kill();await wait(500)
 rmSync(profile,{recursive:true,force:true,maxRetries:5})
}
