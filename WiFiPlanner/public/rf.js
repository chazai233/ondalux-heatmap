// Metric definitions follow ondalux-core metrics.rs and project.rs.
const bands=['2.4GHz','5GHz','6GHz'], freq=(b,c)=>b===0&&c===14?2484:[2407,5000,5950][b]+5*c
const radio=(a,b)=>a[4]?.radios[b]??(a[4]?null:{power:a[2],channel:a[3],width:20,gain:0})
var lastCompute=null
function elevate(i,key){
 return floors.slice(0,i).reduce((v,l,j)=>v+(key==='height'?l.height??3:floors[j+1].slab??15),0)
}
function transmitter(l,q,a,b){
 const r=radio(a,b)
 if(!r||r.off)return null
 const i=floors.indexOf(l),j=floors.indexOf(q)
 return {a,r,x:(a[0]*q.scale+(q.dx||0)-(l.dx||0))/l.scale,y:(a[1]*q.scale+(q.dy||0)-(l.dy||0))/l.scale,
 z:elevate(j,'height')-elevate(i,'height')+(a[4]?.height??2.6)-(l.receiver??1.2),
 db:r.power+r.gain+(l.receiverGain??0)-Math.abs(elevate(i,'loss')-elevate(j,'loss'))-20*Math.log10(freq(b,r.channel))+27.55}
}
function strength(l,t,b,x,y){
 const rx=x-t.x,ry=y-t.y,d=Math.max(.1,Math.hypot(rx*l.scale,ry*l.scale,t.z))
 let v=t.db-(d<=1?20:10*(l.exp??2.2))*Math.log10(d)
 const m=t.a[4]
 if(m?.wall&&m.beam!==360){
  const angle=Math.acos(clamp(Math.cos(Math.atan2(ry,rx)-m.angle*Math.PI/180),-1,1))
  v-=Math.min(m.back??10,12*(angle*180/Math.PI/(m.beam||180))**2)
 }
 for(const w of l.w){
  const dx=w[2]-w[0],dy=w[3]-w[1],px=w[0]-t.x,py=w[1]-t.y,det=rx*dy-ry*dx
  if(!det)continue
  const u=(px*dy-py*dx)/det,s=(px*ry-py*rx)/det
  if(u>0&&u<1&&s>=0&&s<1){
   v-=wallLoss(w,b)
  }
 }
 return v
}
function signal(a,x,y){
 const t=transmitter(f,f,a,band())
 return t?strength(f,t,band(),x,y):-Infinity
}
function transmittersFor(l,b,devices=l.a){
 const li=floors.indexOf(l)
 return floors.flatMap((q,i)=>q.scale&&Math.abs(i-li)<=(l.local?0:2)?(q===l?devices:q.a).map((a,ai)=>{
  const t=transmitter(l,q,a,b)
  return t?{...t,floor:q,floorIndex:i,apIndex:ai}:null
 }).filter(Boolean):[])
}
function strongestAp(l,b,x,y,tx=transmittersFor(l,b)){
 let best=null
 for(const t of tx){
  const v=strength(l,t,b,x,y)
  if(!best||v>best.rssi)best={label:'R'+(t.apIndex+1)+(t.floorIndex!==floors.indexOf(l)?' · '+(t.floor.name||t.floorIndex+1+'层'):''),rssi:v,channel:t.r.channel,width:t.r.width,floorIndex:t.floorIndex,apIndex:t.apIndex,floor:t.floor}
 }
 return best
}
// Lower edge of the occupied block, matching Channel::range.
function lower(b,{channel:c,width:w}){
 if(!b)return freq(b,c)-(w===40&&c>7?30:10)
 const base=b===2?1:c>=149?149:36
 return freq(b,base+Math.floor((c-base)/(w/5))*(w/5))-10
}
function overlapMHz(b,a,r){
 const x=lower(b,a),y=lower(b,r)
 return Math.max(0,Math.min(x+a.width,y+r.width)-Math.max(x,y))
}
function noiseFloor(l,width){return -174+10*Math.log10(width*1e6)+(l.noise??7)}
function metrics(l,b,rows){
 let best=null
 for(const r of rows)if(!best||r.v>best.v)best=r
 if(!best)return null
 const noise=noiseFloor(l,best.width),snr=best.v-noise
 let mw=10**(noise/10),count=0,over=0
 for(const r of rows){
  if(r.v>=(l.target??-67))count++
  if(r===best)continue
  const overlap=overlapMHz(b,r,best)
  mw+=overlap/r.width*10**(r.v/10)
  if(overlap&&r.v>=(l.cca??-82))over++
 }
 return [best.v,+(best.v>=(l.target??-67)&&snr>=(l.snr??25)),over,0,snr,best.v-10*Math.log10(mw),count]
}
// Ordinary kriging with a linear variogram, inverse reused across grid cells.
function inverse(points){
 const n=points.length+1
 const m=Array.from({length:n},(_,i)=>Array.from({length:2*n},(_,j)=>j>=n?+(j===i+n):i===n-1||j===n-1?+(i!==j):distance(points[i],points[j])))
 for(let i=0;i<n;i++){
  let p=i
  for(let k=i+1;k<n;k++)if(Math.abs(m[k][i])>Math.abs(m[p][i]))p=k
  ;[m[i],m[p]]=[m[p],m[i]]
  const pivot=m[i][i]
  if(Math.abs(pivot)<1e-9)return null
  m[i]=m[i].map(v=>v/pivot)
  for(let k=0;k<n;k++)if(k!==i){
   const a=m[k][i]
   for(let j=0;j<n*2;j++)m[k][j]-=a*m[i][j]
  }
 }
 return m.map(row=>row.slice(n))
}
function evaluator(l,b,source,devices=l.a){
 const tx=transmittersFor(l,b,devices)
 const predict=(x,y)=>metrics(l,b,tx.map(t=>({...t.r,v:strength(l,t,b,x,y)})))
 if(!source)return tx.length?predict:null
 const groups=new Map(),sites=new Map()
 for(const r of l.samples||[]){
  if(r.band!==b||!r.sim&&l.ssid&&r.ssid!==l.ssid||!!r.sim!==(source===3))continue
  const key=r.bssid+' '+r.channel,site=r.x+','+r.y
  if(!groups.has(key))groups.set(key,{channel:r.channel,values:new Map()})
  sites.set(site,[r.x,r.y])
  const values=groups.get(key).values
  values.set(site,Math.max(values.get(site)??-Infinity,r.rssi))
 }
 if(!groups.size||source===2&&!tx.length)return null
 const matrix=l.kriging&&sites.size<=64&&inverse([...sites.values()])
 const fields=[...groups.values()].map(({channel,values})=>{
  const points=Array.from(sites,([key,p])=>[...p,values.get(key)??-100,channel])
  const inv=matrix
  return (x,y)=>{
   const ds=points.map(p=>distance(p,[x,y])),at=ds.indexOf(0)
   let v
   if(at>=0)v=points[at][2]
   else if(inv){
    ds.push(1)
    v=points.reduce((s,p,i)=>s+p[2]*inv[i].reduce((a,c,j)=>a+c*ds[j],0),0)
   }else v=points.reduce((s,p,i)=>s+p[2]/ds[i]**2,0)/ds.reduce((s,d)=>s+1/d**2,0)
   return {v,channel:points[0][3],width:20}
  }
 })
 return (x,y)=>{
  const measured=metrics(l,b,fields.map(fn=>fn(x,y)))
  if(source===2){
   const predicted=predict(x,y)
   return measured.map((v,i)=>v-predicted[i])
  }
  return measured
 }
}
const ranges=[[-85,-45,'dBm'],[0,1,'达标'],[0,4,'台'],[0,0,''],[0,50,'dB'],[-10,40,'dB'],[0,4,'台']]
function rangeFor(k,s) {
 if(s!==2 || k===3)return ranges[k]
 const limit=k===1?1:[2,6].includes(k)?4:15
 return [-limit,limit,k===0?'dB':k===1?'':ranges[k][2]]
}
function mapColor(value,k,s,lo,hi){
 if(s===2) {
  const scale=clamp(Math.abs(value)/hi,0,1)
  return (value<0?[20,113,186]:[221,78,35]).map(c=>248+(c-248)*scale)
 }
 if(k===1)return value>=.5?[34,187,150]:[244,119,79]
 const t=(value-lo)/(hi-lo||1)
 return rgb(-85+40*(k===2?1-t:t))
}
function colorKey(k,s){
 const [lo,hi,unit]=rangeFor(k,s)
 const binary=k===1 && s!==2
 const stops=binary?[0,.49999,.5,1]:s===2?[0,.5,1]:colors.map((_,i)=>i/(colors.length-1))
 const labels=k===3?[]:binary?['未达标','达标']:s===2?[-hi,0,hi]:Array.from({length:5},(_,n)=>lo+(hi-lo)*n/4)
 return {unit:binary?'':unit,labels,stops:stops.map(t=>[t,`rgb(${mapColor(lo+t*(hi-lo),k,s,lo,hi).map(Math.round)})`])}
}
function smoothField(v,cols,rows,r,mask){
 // Masked box blur: cells outside the building neither give nor take value,
 // so the weak signal outside the shell does not drag the facade down.
 const a=new Float64Array(v.length),wt=new Float64Array(v.length),tv=new Float64Array(v.length),tw=new Float64Array(v.length)
 for(let n=0;n<v.length;n++){wt[n]=mask?mask[n]:1;a[n]=v[n]*wt[n]}
 const line=(get,set,len)=>{let s1=0,s2=0
  for(let i=-r;i<len+r;i++){
   if(i+r<len){const q=get(i+r);s1+=q[0];s2+=q[1]}
   if(i-r-1>=0){const q=get(i-r-1);s1-=q[0];s2-=q[1]}
   if(i>=0&&i<len)set(i,s1,s2)}}
 for(let pass=0;pass<3;pass++){
  for(let j=0;j<rows;j++)line(i=>[a[j*cols+i],wt[j*cols+i]],(i,x,y)=>{tv[j*cols+i]=x;tw[j*cols+i]=y},cols)
  for(let i=0;i<cols;i++)line(j=>[tv[j*cols+i],tw[j*cols+i]],(j,x,y)=>{a[j*cols+i]=x;wt[j*cols+i]=y},rows)
  for(let n=0;n<v.length;n++){const m=mask?mask[n]:1;if(wt[n]>0){const val=a[n]/wt[n];a[n]=val*m;wt[n]=m}else{a[n]=0;wt[n]=0}}
 }
 for(let n=0;n<v.length;n++)if(!mask||mask[n])v[n]=a[n]
}
// Signal error assumed around a prediction: measured RMSE once there are enough
// on-site points, otherwise a stated rule-of-thumb for uncalibrated indoor models.
function uncertainty(l,b){
 const rows=l.samples?.length&&l.scale?errors(l,b):[],n=rows.length
 const rmse=n?Math.sqrt(rows.reduce((s,r)=>s+r[3]**2,0)/n):NaN,bias=n?rows.reduce((s,r)=>s+r[3],0)/n:NaN
 return n>=10?{hasSurvey:true,n,rmse,bias,margin:Math.max(3,rmse),basis:'本层 '+n+' 个实测点的 RMSE'}
  :{hasSurvey:false,n,rmse,bias,margin:8,basis:'未校准室内模型的经验值'}
}
// One raw sample lattice for map, thresholds, room statistics, comparisons
// and documents. Only the painted copy is smoothed. Cache bounded by entry
// count and keyed by RF inputs (including neighbouring floors, never images).
const meshCache=[]
function radioGrid(l,b,source,devices=l.a,quick=false) {
 if(!l.scale)return null
 const w=l.width,h=l.heightPx
 const step=quick?Math.max(w/86,h/58,.45/l.scale):Math.max(w/246,h/184,.18/l.scale)
 const cols=Math.max(1,Math.ceil(w/step)),rows=Math.max(1,Math.ceil(h/step))
 const tx=transmittersFor(l,b,devices)
 const hasPrediction=source===0||source===2
 if(hasPrediction&&!tx.length)return null
 const key=quick?'':JSON.stringify([b,source,w,h,l.scale,l.target,l.snr,l.cca,l.noise,l.footprint,
   hasPrediction?[l.exp,l.w,materials,tx.map(t=>[t.a[4]?.angle,t.a[4]?.wall,t.a[4]?.beam,t.a[4]?.back,t.r,t.x,t.y,t.z,t.db,t.floorIndex,t.apIndex])]:null,
   source?[l.ssid,l.kriging,l.samples]:null])
 if(!quick){
  const hit=meshCache.findIndex(entry=>entry.key===key)
  if(hit>=0){
   const [cached]=meshCache.splice(hit,1)
   meshCache.push(cached)
   return {...cached.mesh,tx}
  }
 }
 const fn=source?evaluator(l,b,source,devices):null
 if(source&&!fn)return null
 const length=cols*rows, dx=w/cols,dy=h/rows
 const samples=Array.from({length:7},()=>new Float64Array(length))
 const serving=new Int32Array(length).fill(-1)
 const shape=l.footprint?.length?geometryPath(l):null
 const mask=shape?new Uint8Array(length):null
 const local=shape?document.createElement('canvas').getContext('2d'):null
 const radioRows=tx.map(t=>({...t.r,v:0}))
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const x=(i+.5)*dx,y=(j+.5)*dy,n=j*cols+i
  if(mask)mask[n]=+local.isPointInPath(shape,x,y)
  let m
  if(source)m=fn(x,y)
  else{
   let strongest=-Infinity
   for(let a=0;a<tx.length;a++){
    const v=radioRows[a].v=strength(l,tx[a],b,x,y)
    if(v>strongest){strongest=v;serving[n]=a}
   }
   m=metrics(l,b,radioRows)
  }
  for(let k=0;k<7;k++)samples[k][n]=m[k]
 }
 const mesh={samples,serving,cols,rows,dx,dy,mask}
 if(!quick){
  meshCache.push({key,mesh})
  if(meshCache.length>6)meshCache.shift()
 }
 return {...mesh,tx}
}
function surface(l,b,s,k,w,h,c,quick=false,devices=l.a){
 const mesh=radioGrid(l,b,s,devices,quick)
 if(!mesh)return null
 const {samples,cols,rows,dx,dy,mask}=mesh
 c.width=cols;c.height=rows
 const g=c.getContext('2d'),data=g.createImageData(cols,rows),all=[0,0],rooms=l.rooms.map(()=>[0,0])
 const margin=s===0?uncertainty(l,b).margin:0,target=l.target??-67,snr=l.snr??25,interval=[[0,0],[0,0]]
 const [lo,hi]=rangeFor(k,s),values=samples[k].slice()
 if(!quick && s!==2){
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
   const n=j*cols+i
   if(mask&&!mask[n])continue
   const x=(i+.5)*dx,y=(j+.5)*dy,ok=samples[1][n]
   let use=!rooms.length
   l.rooms.forEach((r,index)=>{if(inside(r,x,y)){rooms[index][0]+=ok;rooms[index][1]++;use=true}})
   if(!use)continue
   all[0]+=ok;all[1]++
   if(s===0){
    for(let q=0;q<2;q++){
     const adj=q?margin:-margin
     interval[q][0]+=+(samples[0][n]+adj>=target&&samples[4][n]+adj>=snr)
     interval[q][1]++
    }
   }
  }
 }
 if([0,4,5].includes(k)){
  smoothField(values,cols,rows,Math.max(1,Math.round(.25/(Math.max(dx,dy)*l.scale))),mask)
 }
 for(let n=0;n<values.length;n++){
  data.data.set([...mapColor(values[n],k,s,lo,hi),mask&&!mask[n]?0:255],n*4)
 }
 g.putImageData(data,0,0)
 return {values,rooms,all,layer:k,source:s,band:b,cols,rows,interval:s===0&&all[1]?interval:null}
}
function compute(){
 const s=$('source').selectedIndex,k=$('layer').selectedIndex
 const b=band(),t0=performance.now(),result=surface(f,b,s,k,W,H,heat)
 lastCompute=result&&{...result,layer:k,source:s,band:b,ms:performance.now()-t0}
 grid=result?.values||[]
 $('coverage').textContent=result?pct(result.all):'—'
 return result?.rooms
}
function legend(){
 const k=$('layer').selectedIndex,s=$('source').selectedIndex
 const key=colorKey(k,s)
 const wrapper=document.querySelector('.legend-scale')
 wrapper.hidden=k===3 || !grid.length
 $('low').textContent=s===2?'偏差': ['RSSI','区域','重叠','','SNR','SINR','可见'][k]
 $('high').textContent=key.unit
 const strip=wrapper.querySelector('i')
 strip.style.background='linear-gradient(90deg,'+key.stops.map(([t,c])=>c+' '+100*t+'%').join(',')+')'
 $('ticks').innerHTML=key.labels.map((v,i)=>`<b style="left:${100*i/Math.max(1,key.labels.length-1)}%">${v}</b>`).join('')
 $('scope').textContent+=s===2?' · 实测减预测':' · SNR ≥ '+(f.snr??25)+' dB'
}
function previewMove(){
 const s=$('source').selectedIndex,k=$('layer').selectedIndex
 lastCompute=surface(f,band(),s,k,W,H,heat,true)
 if(lastCompute)lastCompute.quick=true
 paint()
}
var readout=()=>{}
