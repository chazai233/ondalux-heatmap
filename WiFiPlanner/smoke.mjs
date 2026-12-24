// Run from WiFiPlanner with Node 22+, Chrome and Python on PATH.
import {spawn,spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
const profile=mkdtempSync(join(tmpdir(),'planner-'))
const appPort=process.env.PLANNER_TEST_PORT||'18759'
const server=spawn('python',['server.py'],{env:{...process.env,PLANNER_PORT:appPort},windowsHide:true})
server.stderr.pipe(process.stderr)
let ws
const chrome=spawn(process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true})
try{
 const port=await Promise.race([new Promise(resolve=>chrome.stderr.on('data',data=>{
  const match=String(data).match(/127\.0\.0\.1:(\d+)\//)
  if(match)resolve(match[1])
 })),wait(10000,null,{ref:false})])
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json')).json()
 ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl)
 await new Promise(r=>ws.onopen=r)
 let id=0
 const requests=new Map(),errors=[]
 ws.onmessage=e=>{
  const msg=JSON.parse(e.data)
  if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text)
  if(msg.method==='Page.javascriptDialogOpening'){errors.push(msg.params.message);send('Page.handleJavaScriptDialog',{accept:true})}
  if(requests.has(msg.id)){
   requests.get(msg.id)(msg)
   requests.delete(msg.id)
  }
 }
 function send(method,params={}){
  return new Promise((resolve,reject)=>{
   const key=++id
   const timer=setTimeout(()=>{requests.delete(key);reject(Error('CDP timeout '+method))},45000)
   requests.set(key,msg=>{
    clearTimeout(timer)
    if(msg.error)reject(Error(method+' '+msg.error.message))
    else resolve(msg.result)
   })
   ws.send(JSON.stringify({method,params,id:key}))
  })
 }
 await send('Runtime.enable');await send('Page.enable')
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false})
 await send('Page.navigate',{url:'http://127.0.0.1:'+appPort+'/#classic'})
 for(let i=0;i<60;i++){
  await wait(150)
  const ready=await send('Runtime.evaluate',{expression:'typeof grid!=="undefined" && grid.length>0 && catalog.length>0 && !!window.scene3d && !!window.analysisData'})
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
 await $('three').onclick()
 check(scene3d.ready&&$('viewport').querySelector('canvas')&&scene3d.root.children.length>12&&scene3d.floorPlanes.length===2,'三维 '+[$('view').open,scene3d.ready,scene3d.root?.children.length,$('toast').textContent])
 const beforeDistance=scene3d.distance;$('viewport').dispatchEvent(new WheelEvent('wheel',{deltaY:-50}));check(scene3d.distance<beforeDistance,'缩放');$('reset').click();check(Math.abs(scene3d.distance-scene3d.home.distance)<.1,'复位')
 await (${checkViewer.toString()})(check)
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
 check($('printout').querySelectorAll('.report-map canvas').length===6,'报告')
 const logos=[...$('printout').querySelectorAll('.report-sheet header img')]
 check(logos.length===$('printout').childElementCount&&logos.every(img=>img.src===printMark.src),'报告页眉标识')
 await Promise.all(logos.map(img=>img.decode()))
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
assert all('信域' in page.get_text() for page in doc), 'Missing product name in PDF header'
for needle in ('面积覆盖率','房间达标率','三频段对比','信道调整建议','风险诊断'):
    assert needle in text, needle
print('PDF pages',len(doc))`],{input:Buffer.from(pdf.data,'base64'),windowsHide:true})
 if(audit.status)throw Error(String(audit.stderr))
 console.log(result.result.value,String(audit.stdout))
 await testDefault(send,errors)
}finally{
 ws?.close()
 chrome.kill();server.kill();await wait(500)
 rmSync(profile,{recursive:true,force:true,maxRetries:5})
}

async function testDefault(send,errors){
  await send('Page.navigate',{url:'http://127.0.0.1:'+appPort+'/?smoke=main'})
  const evaluate=async fn=>{
    const {result,exceptionDetails}=await send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:'('+fn.toString()+')()'})
    if(exceptionDetails||errors.length)throw Error(JSON.stringify([errors,exceptionDetails]))
    return result.value
  }
  let ready=false
  for(let i=0;i<80&&!ready;i++){
    await wait(150)
    ready=await evaluate(()=>typeof f!=='undefined'&&f?.fictional&&window.analysisData?.hasData&&window.scene3d?.floorPlanes.length===1&&scene3d.apLabels.length>0&&$('view').open)
  }
  if(!ready)throw Error('新版示例加载超时')
  await evaluate(checkSpatialAnalysis)
  await wait(100)
  const pos=await evaluate(()=>{
    const rect=canvas.getBoundingClientRect(),v=viewport2d
    return {x:rect.left+v.x+f.a[0][0]*v.scale,y:rect.top+v.y+f.a[0][1]*v.scale}
  })
  for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...pos,button:'left',clickCount:1})
  console.log('Workbench',await evaluate(checkWorkbench))
  for(const width of [320,390,768,820,1024,1280,1366,1440]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false})
    await wait(120)
    await evaluate(checkViewport)
  }
  await send('Emulation.setDeviceMetricsOverride',{width:320,height:1000,deviceScaleFactor:1,mobile:false})
  await evaluate(checkReportNavigation)
  if(errors.length)throw Error(JSON.stringify(errors))
}

async function checkSpatialAnalysis(){
  const check=(v,label)=>{if(!v)throw Error(label)}
  check(document.title==='信域 · 无线网络规划'&&one('.wordmark').textContent==='信域'&&one('.brand-name').textContent==='无线网络规划','网页名称')
  const favicon=one('link[rel="icon"]').href,mark=one('.brand .symbol')
  await Promise.all([mark.decode(),printMark.decode()])
  check(mark.src===favicon+'#nav'&&printMark.src===favicon+'#paper','标签、导航和图签共用标识')
  check(one('.radio-node')&&one('.level-option')&&!one('.inspector').offsetWidth&&$('scopeValue').innerText.includes('92'),'三维首屏未加载')
  check(scene3d.root.children.some(node=>node.isInstancedMesh)&&$('orient').childElementCount,'三维家具与方位')
  const weak=one('#weakQueue button')
  weak.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))
  check($('locationTrace').style.display==='block'&&one('#areaList .linked'),'列表高亮对应房间')
  weak.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}))
  const room=f.rooms.find(r=>r[4]==='培训室'),i=f.rooms.indexOf(room)
  const x=(room[0]+room[2])/2,y=(room[1]+room[3])/2
  const pt=scene3d.floorPlanes[0].position.clone()
  pt.x+=(x-f.width/2)*f.scale
  pt.y+=(f.heightPx/2-y)*f.scale
  pt.project(scene3d.camera)
  const rect=$('viewport').getBoundingClientRect()
  await scene3d.pick({clientX:rect.left+rect.width*(1+pt.x)/2,clientY:rect.top+rect.height*(1-pt.y)/2})
  check(scene3d.activeHit===room&&$('viewerSelection').innerText.includes(analysisPercent(analysisData.current.rooms[i].coverage)),'三维房间命中与覆盖率')
  scene3d.clearDetail()
  const plane=scene3d.floorPlanes[0]
  scene3d.preset=null;scene3d.yaw=-.91;scene3d.updateCamera()
  $('analysisMode').click()
  analysisRenderOverview(analysisData)
  const map=$('zoneMap'),area=map.getBoundingClientRect()
  check(area.width>200&&map.width>=area.width*1.9&&map.height>0,'问题分布图绘制')
  const counts=[...$('overviewMetrics').querySelectorAll('b')].map(e=>Number(e.textContent))
  check(counts[2]>0&&counts[2]===analysisData.current.points.filter(p=>p.rssi<threshold()).length,'低于信号门限的点数')
  const event={clientX:area.left+area.width*x/f.width,clientY:area.top+area.height*y/f.heightPx}
  map.dispatchEvent(new PointerEvent('pointermove',event))
  check(one('#stats .linked')?.dataset.quickRoom===String(i)&&$('zoneReadout').innerText.includes(room[4]),'覆盖图联动排序')
  $('planMode').click()
  check($('view').open&&Math.abs(scene3d.yaw+.91)<.001,'分析返回时保持观察角度')
  check(scene3d.floorPlanes[0]===plane,'同一场景返回时复用楼板纹理')
  $('analysisMode').click()
  const savedBand=band()
  const setBand=i=>{$('band').selectedIndex=i;$('band').dispatchEvent(new Event('change'))}
  setBand(0)
  $('planMode').click()
  check(band()===0&&scene3d.floorPlanes[0]!==plane&&$('band3').selectedIndex===0,'频段改变后更新三维纹理')
  setBand(savedBand)
  $('analysisMode').click()
  analysisRenderOverview(analysisData)
  map.dispatchEvent(new MouseEvent('click',event))
  check(activePage==='plan'&&sel===room&&zoom>1&&!dirty&&!$('view').open,'从问题分布图定位到平面图')
  $('closeInspector').click()
  $('fitBtn').click()
}

async function checkReportNavigation(){
  await report(true)
  const pages=$('printout').childElementCount
  if(pages<3||$('reportDialog').scrollWidth>innerWidth||!one('.report-body h2').offsetHeight)throw Error('窄屏报告预览')
  for(const step of [1,-1]){
    for(let i=step>0?1:pages;i>=1&&i<=pages;i+=step){
      if($('reportIndex').textContent!==i+' / '+pages)throw Error('报告跳页 '+$('reportIndex').textContent+' 期望 '+i)
      $(step>0?'nextPage':'prevPage').click()
      await new Promise(resolve=>requestAnimationFrame(resolve))
    }
  }
  $('reportDialog').close()
}

async function checkViewport(){
  const bounds=q=>{
    const node=one(q)
    if(node?.offsetWidth&&getComputedStyle(node).visibility!=='hidden')return node.getBoundingClientRect()
  }
  function fitAt(label){
    if(document.documentElement.scrollWidth>innerWidth+1)throw Error(label+' 横向溢出 '+innerWidth)
    const logo=bounds('.brand .symbol'),word=bounds('.brand .wordmark')
    if(!logo||!word||logo.width<20||logo.width!==logo.height||logo.right>word.left)throw Error(label+' 标识被遮挡 '+innerWidth)
    for(const group of [
      ['.brand','#toggleTree','.project-heading','.rail','#themeToggle','#save','#exportMenu'],
      ['#floorButton','.view-picker','.selector','.band-picker','.quick-buttons'],
      ['.legend-scale','#mapScale','.zoom-grid','.viewer-toolbar','.toolstrip','#viewerPoseOverlay'],
      ['#weakQueue','#histPlot','#coverageCard','#drawingActions']
    ])for(const [index,q] of group.entries()){
      const a=bounds(q)
      if(!a)continue
      if(a.left < -1 || a.right>innerWidth+1)throw Error(label+' 边界 '+q+' '+innerWidth)
      for(const qq of group.slice(index+1)){
        const b=bounds(qq)
        if(b&&Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1){
          throw Error(label+' 控件重叠 '+q+'/'+qq+' '+innerWidth)
        }
      }
    }
  }
  switchPage('plan')
  await openSpatial()
  fitAt('三维')
  $('flatView').click()
  fitAt('平面')
  navigateTo(f.a[0])
  fitAt('属性')
  if(innerWidth<1370){
    $('toggleTree').click()
    if(!bounds('#projectTree')||$('toggleTree').getAttribute('aria-expanded')!=='true')throw Error('项目树抽屉')
    $('toggleTree').click()
  }
  $('closeInspector').click()
  switchPage('analysis')
  analysisRenderOverview(analysisData)
  fitAt('分析')
  switchPage('compare')
  fitAt('对比')
}

async function checkWorkbench(){
  const check=(value,label)=>{if(!value)throw Error(label)}
  const until=async(test,label)=>{
    for(let i=0;i<120;i++){
      if(test())return
      await new Promise(resolve=>setTimeout(resolve,30))
    }
    throw Error(label)
  }
  const undo=async()=>{
    const previous=f
    $('undo').click()
    await until(()=>f!==previous,'撤销后重载楼层')
  }
  check(sel===f.a[0]&&!dirty,'点选路由器不修改工程')
  const initial=analysisData.current.all,original=structuredClone(f.a)
  const initialRooms=analysisData.current.rooms.map(r=>r.coverage>=.9)
  check(lastCompute.all[0]===initial.ok&&lastCompute.all[1]===initial.total,'图纸与分析的统计口径')
  const countRows=()=>document.querySelectorAll('.rank-row').length
  const pass=analysisData.roomPass
  check(countRows()===pass.total-pass.passed&&pass.total>pass.passed&&initial.coverage>.5&&initial.coverage<1,'未达标房间')
  $('filterWeak').click()
  check(countRows()===f.rooms.length,'房间覆盖排名')
  $('filterWeak').click()
  check(!one('.inspector').hidden&&document.querySelectorAll('.histogram i').length===20,'联动面板')
  $('closeInspector').click()
  check(!sel&&one('.inspector').hidden,'取消图纸选择')
  $('compareMode').click()
  check($('startingMap')?.width>1000&&$('newBaseline')&&!$('newBaseline').hidden&&$('previewFromCompare')&&!dirty,'首次对比展示当前图纸和操作')
  $('compareReturn').click()
  check(activePage==='plan'&&!dirty,'查看对比后返回原图纸')
  one('#weakQueue button').click()
  check(f.rooms.includes(sel)&&!one('.inspector').hidden,'弱覆盖房间定位')
  one('.radio-node').click()
  check(sel===f.a[0]&&!dirty,'项目树跳转')
  $('positionLock').click()
  $('chooseModel').click()
  $('modelSearch').value='U6 Lite'
  $('modelSearch').dispatchEvent(new Event('input'))
  check(pendingModel?.model==='U6 Lite'&&sel[4].model===original[0][4].model,'型号筛选预览')
  $('apply').click()
  check(!sel[4].radios[2]&&sel[4].locked&&sel[4].model==='U6 Lite','设备与频段限制')
  await undo();await undo()
  check(JSON.stringify(original)===JSON.stringify(f.a),'恢复型号与位置锁定')
  tool(1)
  const state=placement.radios[band()].off
  $('enabled').click()
  check(!!placement.radios[band()].off!==!!state&&JSON.stringify(original)===JSON.stringify(f.a),'新设备模板隔离')
  $('enabled').click()
  tool(0)
  dirty=false
  switchPage('analysis','deep')
  one('#blindSpotTable [data-spot]').click()
  check(locator&&activePage==='plan','盲点定位')
  tool(0)
  check(checkPolygon([[0,0],[4,3],[4,0],[0,3]],4,3),'拒绝自交楼层轮廓')
  const shape=[[0,0],[10,0],[10,8],[8,8],[8,2],[4,2],[4,8],[0,8]]
  check(polygonArea(clipToRoom(shape,[1,4,9,7]))===12,'凹多边形裁切与分离区域')
  const outline=JSON.stringify(f.footprint)
  $('editBoundary').click();$('outlineAll').click();$('outlineBack').click()
  check(!$('outlineForward').disabled,'轮廓编辑历史')
  $('outlineForward').click();$('outlineApply').click()
  check(!f.footprint&&dirty,'应用楼层轮廓')
  await undo()
  check(JSON.stringify(f.footprint)===outline&&analysisData.current.all.total===initial.total,'还原楼层轮廓')
  await detect()
  const count=pending.length
  check(count>3,'识别示例底图')
  one('.candidate-tools .icon-button').click()
  check(pending.length===count-1,'剔除候选墙线')
  $('wallBack').click();check(keptWalls().length===count,'还原剔除')
  $('wallMin').value=3;$('wallMin').onchange()
  check(keptWalls().length<count&&keptWalls().every(w=>wallLength(w)>=3),'按米筛选')
  $('review').close()
  dirty=false
  await previewOptimization()
  check(!dirty&&!$('optApply').disabled&&JSON.stringify(original)===JSON.stringify(f.a),'预览保留原规划')
  $('optApply').click()
  const optimized=analysisData.current.all.coverage,proposed=JSON.stringify(f.a)
  check(dirty&&validReference(f)&&optimized>initial.coverage,'应用优化并保存基准')
  check(analysisData.current.rooms.every((r,i)=>r.coverage>=.9||!initialRooms[i]),'保护达标房间')
  $('compareMode').click()
  const oldTarget=threshold()
  $('target').value=-70;$('target').dispatchEvent(new Event('change'));$('restoreTargets').click()
  check(threshold()===oldTarget,'恢复基准门限')
  one('[data-band="2"]').click();$('newBaseline').click()
  check(band()===1,'返回基准频段')
  $('restoreRef').click();$('promptAccept').click()
  await until(()=>JSON.stringify(f.a)===JSON.stringify(original),'还原基准布置')
  await undo()
  check(proposed===JSON.stringify(f.a),'撤销还原')
  switchPage('plan')
  const files=[],originalDownload=download
  download=(url,name)=>files.push(fetch(url).then(r=>r.blob()).then(blob=>new File([blob],name,{type:blob.type})))
  try{$('save').click();$('exportBtn').click();$('csv').click()}finally{download=originalDownload}
  const [json,png,csv]=await Promise.all(files)
  check((await createImageBitmap(png)).width>=3000&&(await csv.text()).includes('楼层'),'高清图纸及清单')
  const current=f
  check(!await openProject(new File(['{"version":2,"floors":[{}]}'],'bad.json'))&&f===current,'打开错误文件时保留工程')
  check(await openProject(json)&&validReference(f)&&proposed===JSON.stringify(f.a)&&!dirty,'优化方案及基准存档')
  await report(true)
  check($('reportDialog').open&&$('printout').querySelectorAll('.report-map canvas').length===3,'预览报告')
  check(one('.report-zone canvas')?.width>0&&one('.pair-signal')?.textContent.includes('同频干扰占比')&&
    document.querySelectorAll('.report-pair canvas').length===2,'报告覆盖分布与方案取舍')
  check([...document.querySelectorAll('.report-body')].every(q=>q.scrollHeight<=q.clientHeight+1),'报告分页')
  $('nextPage').click()
  check($('reportIndex').textContent.startsWith('2 / '),'预览翻页')
  $('reportDialog').close()
  await importSurvey(new Blob(['point,x_m,y_m,timestamp_ms,ssid,bssid,rssi_dbm,frequency_mhz,security\n1,2,2,0,test,00:11:22:33:44:55,-63,5180,open\n2,2,2,10,test,00:11:22:33:44:55,-82,5180,open']))
  check(errors(f,1).length===1&&evaluator(f,1,1)(2/f.scale,2/f.scale)[0]===-63,'同位置实测值去重')
  $('field').close();$('source').selectedIndex=2;render()
  check(analysisData.difference&&analysisData.hasData,'实测与预测差值')
  $('source').selectedIndex=0;render();dirty=false
  return {rooms:f.rooms.length,points:initial.total,before:initial.coverage,after:optimized,candidates:count}
}

async function checkViewer(check){
  const box=$('viewport'),rect=box.getBoundingClientRect()
  const gesture=(button,dx,dy)=>{
    const options={button,pointerId:22,clientX:rect.left+100,clientY:rect.top+80}
    box.dispatchEvent(new PointerEvent('pointerdown',options))
    options.clientX+=dx;options.clientY+=dy
    box.dispatchEvent(new PointerEvent('pointermove',options))
    box.dispatchEvent(new PointerEvent('pointerup',options))
  }
  const {yaw,pitch}=scene3d
  gesture(0,112,-55)
  check(scene3d.yaw<yaw&&scene3d.pitch<pitch&&scene3d.pitch>=0,'轴测视图旋转')
  const center=scene3d.target.clone()
  gesture(2,70,32)
  check(scene3d.target.distanceTo(center)>0,'右键平移')
  gesture(0,100,1600)
  check(scene3d.pitch===Math.PI/2,'俯视上限防翻转')
  scene3d.setPreset('iso')
  const still={yaw:scene3d.yaw,pitch:scene3d.pitch}
  box.dispatchEvent(new PointerEvent('pointerdown',{button:0,pointerId:23,clientX:rect.left+100,clientY:rect.top+80}))
  box.dispatchEvent(new PointerEvent('pointermove',{button:0,pointerId:23,clientX:rect.left+102,clientY:rect.top+81}))
  check(scene3d.yaw===still.yaw&&scene3d.pitch===still.pitch&&scene3d.preset==='iso','点击抖动不旋转视角')
  box.dispatchEvent(new PointerEvent('pointerup',{button:2,pointerId:23,clientX:rect.left+102,clientY:rect.top+81}))
  gesture(0,90,30)
  box.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))
  check(scene3d.preset===null,'拖动结束不触发双击复位')
  scene3d.setPreset('front')
  check(scene3d.pitch===0,'正视预设')
  scene3d.setPreset('top')
  check(scene3d.pitch===Math.PI/2&&scene3d.yaw===0,'俯视预设')
  $('solo').checked=true;await scene3d.rebuild({keepView:false})
  check(scene3d.floorPlanes.length===1,'仅显示当前层')
  const tag=scene3d.apLabels.find(l=>l.visible),q=tag.position.clone().project(scene3d.camera)
  await scene3d.pick({clientX:rect.left+(q.x+1)*rect.width/2,clientY:rect.top+(1-q.y)*rect.height/2})
  check(!$('viewerSelection').hidden&&document.querySelector('.viewer-jump'),'投影位置点选路由器')
  $('solo').checked=false;$('gap3').value=4
  await scene3d.rebuild({keepView:false})
  check(scene3d.floorPlanes.length===2&&scene3d.apMeshes.length>=4,'多层分离')
}
