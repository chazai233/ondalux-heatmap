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
   const row=materials[w[4]]
   v-=(w[6]?.[b]??row[b+1])*(row[4]?clamp(w[5]/row[4],.1,5):1)
  }
 }
 return v
}
function signal(a,x,y){
 const t=transmitter(f,f,a,band())
 return t?strength(f,t,band(),x,y):-Infinity
}
function transmittersFor(l,b){
 const li=floors.indexOf(l)
 return floors.flatMap((q,i)=>q.scale&&Math.abs(i-li)<=(l.local?0:2)?q.a.map((a,ai)=>{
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
function metrics(l,b,rows){
 let best=null
 for(const r of rows)if(!best||r.v>best.v)best=r
 if(!best)return null
 const noise=-174+10*Math.log10(best.width*1e6)+(l.noise??7),snr=best.v-noise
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
function evaluator(l,b,source){
 const tx=transmittersFor(l,b)
 const predict=(x,y)=>metrics(l,b,tx.map(t=>({...t.r,v:strength(l,t,b,x,y)})))
 if(!source)return tx.length?predict:null
 const groups=new Map(),sites=new Map()
 for(const r of l.samples||[]){
  if(r.band!==b||l.ssid&&r.ssid!==l.ssid||!!r.sim!==(source===3))continue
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
function rangeFor(k,s){return s===2?[-(k===1?1:15),k===1?1:15,k===1?'':ranges[k][2]]:ranges[k]}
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
 return n>=10?{calibrated:true,n,rmse,bias,margin:Math.max(3,rmse),basis:'本层 '+n+' 个实测点的 RMSE'}
  :{calibrated:false,n,rmse,bias,margin:8,basis:'未校准室内模型的经验值'}
}
function surface(l,b,s,k,w,h,c){
 const fn=l.scale&&evaluator(l,b,s)
 if(!fn)return null
 const step=Math.max(w/320,h/220,.14/l.scale)
 c.width=Math.ceil(w/step);c.height=Math.ceil(h/step)
 const g=c.getContext('2d'),data=g.createImageData(c.width,c.height),all=[0,0],rooms=l.rooms.map(()=>[0,0]),values=[]
 const margin=s===0?uncertainty(l,b).margin:0,target=l.target??-67,snr=l.snr??25,interval=[[0,0],[0,0]]
 const [lo,hi]=rangeFor(k,s)
 for(let j=0;j<c.height;j++)for(let i=0;i<c.width;i++){
  const x=(i+.5)*w/c.width,y=(j+.5)*h/c.height,m=fn(x,y),ok=m[1]
  let use=!rooms.length
  l.rooms.forEach((r,n)=>{if(inside(r,x,y)){rooms[n][0]+=ok;rooms[n][1]++;use=true}})
  if(use){
   all[0]+=ok;all[1]++
   if(s===0)for(const [n,sign] of [[0,-1],[1,1]])interval[n][0]+=m[0]+sign*margin>=target&&m[4]+sign*margin>=snr,interval[n][1]++
  }
  values.push(m[k])
 }
 // Signal bends around door jambs and wall ends instead of stopping at a
 // hard ray shadow. Smoothing the continuous layers in the dB domain over
 // about 0.7 m approximates that diffraction and removes the sharp wedges.
 if([0,4,5].includes(k)){
  let mask=null
  if(l.w.length){
   const xs=l.w.flatMap(r=>[r[0],r[2]]),ys=l.w.flatMap(r=>[r[1],r[3]]),sx=c.width/(l.width||w),sy=c.height/(l.heightPx||h)
   const x0=Math.min(...xs)*sx,x1=Math.max(...xs)*sx,y0=Math.min(...ys)*sy,y1=Math.max(...ys)*sy
   mask=new Uint8Array(values.length)
   for(let j=0;j<c.height;j++)for(let i=0;i<c.width;i++)mask[j*c.width+i]=i+.5>=x0&&i+.5<=x1&&j+.5>=y0&&j+.5<=y1?1:0
  }
  smoothField(values,c.width,c.height,Math.max(1,Math.round(.25/(step*l.scale))),mask)
 }
 for(let n=0;n<values.length;n++){
  const t=(values[n]-lo)/(hi-lo||1)
  data.data.set([...rgb(-85+40*(k===2?1-t:t)),255],n*4)
 }
 g.putImageData(data,0,0)
 return {values,rooms,all,cols:c.width,rows:c.height,interval:s===0&&all[1]?interval:null}
}
function compute(){
 const s=$('source').selectedIndex,k=$('layer').selectedIndex
 const b=band(),t0=performance.now(),result=surface(f,b,s,k,W,H,heat)
 lastCompute=result&&{...result,layer:k,source:s,band:b,ms:performance.now()-t0}
 grid=result?.values||[]
 $('coverage').textContent=result?pct(result.all):'—'
 if(!grid.length)$('note').textContent=f.scale?'当前来源或频段没有可用设备或样本。':'请先标定图纸。'
 return result?.rooms
}
function legend(){
 const k=$('layer').selectedIndex,s=$('source').selectedIndex,[a,b,u]=rangeFor(k,s)
 $('low').textContent=''
 $('high').textContent=k===3?'':u
 const strip=document.querySelector('.legend-scale i')
 strip.style.background='linear-gradient(90deg,'+colors.map(c=>'rgb('+c+')').join(',')+')'
 strip.style.visibility=k===3?'hidden':'visible'
 const tk=$('ticks'),n=k===3?0:4
 tk.innerHTML=Array.from({length:n+1},(_,i)=>'<b style="left:'+100*i/n+'%">'+Math.round(k===2?b-(b-a)*i/n:a+(b-a)*i/n)+'</b>').join('')
 $('scope').textContent+=(s===2?' · 实测减预测（百分点）':' · SNR ≥ '+(f.snr??25)+' dB')
}
function readout([x,y]){
 const fn=f.scale&&evaluator(f,band(),$('source').selectedIndex)
 if(!fn){$('readout').textContent='当前来源没有可计算的信号';return}
 const m=fn(x,y),b=band(),ap=strongestAp(f,b,x,y)
 const parts=[`RSSI ${m[0].toFixed(1)} dBm`,`SNR ${m[4].toFixed(1)} dB`,`SINR ${m[5].toFixed(1)} dB`]
 if(ap)parts.push(`${ap.label} · CH ${ap.channel} / ${ap.width} MHz`)
 if(m[2])parts.push(`同频干扰 ${m[2]} 台`)
 $('readout').textContent=parts.join(' · ')
}
