'use strict';
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Server}=require('socket.io');
const PORT=process.env.PORT||3000,VERSION=4,MAX=4,GRACE=+process.env.GRACE||30000;
/* aceita index.html em public/ ou na raiz (mais fácil de enviar pelo celular) */
const PAGE=[path.join(__dirname,'public','index.html'),path.join(__dirname,'index.html')].find(fs.existsSync);
const server=http.createServer((req,res)=>{
 const url=req.url.split('?')[0];
 if(url==='/health'){res.writeHead(200);return res.end('ok')}
 if(url==='/'||url==='/index.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});return fs.createReadStream(PAGE).pipe(res)}
 res.writeHead(404);res.end('404')});
const io=new Server(server,{cors:{origin:'*'},pingInterval:5000,pingTimeout:10000,maxHttpBufferSize:16384});

/* dano, cadência e alcance são decididos aqui, não no celular */
const W={pistol:{dmg:20,rate:.32,range:60,n:1},smg:{dmg:15,rate:.09,range:50,n:1},rifle:{dmg:24,rate:.14,range:95,n:1},shotgun:{dmg:12,rate:.85,range:28,n:8},sniper:{dmg:85,rate:1.3,range:170,n:1}};
const KINDS=Object.keys(W),RADII=[145,85,52,30,15,3],ZDMG=[1,2,4,6,9,12];
const rooms=new Map();
const num=(v,a,b)=>Number.isFinite(v)?Math.max(a,Math.min(b,v)):null;
const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<max?v:0;
const cleanName=s=>String(s||'').replace(/[^\w.-]/g,'').slice(0,16)||'Jogador';
function newCode(){const A='ABCDEFGHJKMNPQRSTUVWXYZ23456789';let c;do{c=Array.from({length:5},()=>A[crypto.randomInt(A.length)]).join('')}while(rooms.has(c));return c}
const list=r=>r.players.filter(Boolean).map(p=>({idx:p.idx,name:p.name,skin:p.skin,ws:p.ws,online:!!p.socket,host:p.idx===r.host,alive:p.alive}));
const lobby=r=>io.to(r.code).emit('lobby',{code:r.code,phase:r.phase,players:list(r)});

function addPlayer(r,socket,d){
 const idx=[0,1,2,3].find(i=>!r.players[i]);
 const p={idx,token:crypto.randomBytes(16).toString('hex'),name:cleanName(d.name),skin:int(d.skin,64),ws:int(d.ws,64),socket,alive:false,timer:null,admin:false,god:false};
 r.players[idx]=p;return p}
function attach(socket,r,p){socket.data.code=r.code;socket.data.idx=p.idx;p.socket=socket;socket.join(r.code);clearTimeout(p.timer)}
function fixHost(r){if(!r.players[r.host]||!r.players[r.host].socket){const h=r.players.find(p=>p&&p.socket);if(h)r.host=h.idx}}
function remove(r,p){
 clearTimeout(p.timer);
 if(r.phase==='playing'&&p.alive)eliminate(r,p,null);
 if(p.socket){p.socket.leave(r.code);p.socket.data.code=null}
 r.players[p.idx]=null;
 if(!r.players.some(Boolean)){clearInterval(r.loop);rooms.delete(r.code);return}
 fixHost(r);lobby(r)}

/* ---------- partida ---------- */
function startMatch(r){
 r.phase='playing';r.seed=crypto.randomInt(1,2**31);r.taken=new Set();r.drops=[];r.dropSeq=0;r.time=0;r.zoneHurt=0;
 r.zone={x:0,z:0,r:RADII[0],i:0,t:35,shrink:0,nx:0,nz:0,fx:0,fz:0,fr:0};nextCircle(r.zone);
 for(const p of r.players)if(p)Object.assign(p,{alive:true,hp:100,armor:0,med:1,kills:0,dmg:0,state:null,at:Date.now(),tokens:3,shotAt:Date.now(),healAt:0});
 r.fighters=r.players.filter(Boolean).map(p=>p.idx);
 for(const p of r.players)if(p&&p.socket)p.socket.emit('start',snapshotFor(r,p));
 lobby(r);
 clearInterval(r.loop);let last=Date.now();
 r.loop=setInterval(()=>{const now=Date.now(),dt=(now-last)/1000;last=now;tick(r,dt)},50)}
const snapshotFor=(r,p)=>({seed:r.seed,you:p.idx,players:list(r).filter(q=>r.fighters.includes(q.idx)),fighters:r.fighters,
 hp:p.hp,armor:p.armor,med:p.med,kills:p.kills,alive:p.alive,time:r.time,state:p.state,taken:[...r.taken],drops:r.drops,zone:r.zone});
function nextCircle(z){const nr=RADII[z.i+1],room=Math.max(0,Math.min(z.r,100)-nr)*.6,a=Math.random()*6.283,d=Math.random()*room;
 z.nx=Math.max(-70,Math.min(70,z.x+Math.cos(a)*d));z.nz=Math.max(-70,Math.min(70,z.z+Math.sin(a)*d))}
function zoneStep(z,dt){
 if(z.i>=RADII.length-1)return;z.t-=dt;
 if(z.shrink){const k=Math.max(0,Math.min(1,1-z.t/22));z.r=z.fr+(RADII[z.i+1]-z.fr)*k;z.x=z.fx+(z.nx-z.fx)*k;z.z=z.fz+(z.nz-z.fz)*k;
  if(z.t<=0){z.i++;z.shrink=0;z.t=22;if(z.i<RADII.length-1)nextCircle(z)}}
 else if(z.t<=0){z.shrink=1;z.t=22;z.fx=z.x;z.fz=z.z;z.fr=z.r}}
function tick(r,dt){
 r.time+=dt;zoneStep(r.zone,dt);r.zoneHurt+=dt;
 if(r.zoneHurt>=1){r.zoneHurt=0;
  for(const p of r.players)if(p&&p.alive&&p.state&&Math.hypot(p.state[0]-r.zone.x,p.state[2]-r.zone.z)>r.zone.r)damage(r,p,ZDMG[r.zone.i],null,false);
  if(r.phase!=='playing')return}
 io.to(r.code).volatile.emit('snap',{z:r.zone,p:r.players.filter(p=>p&&p.alive&&p.state).map(p=>[p.idx,p.socket?1:0,...p.state])})}
function damage(r,v,amount,from,useArmor=true){
 if(!v.alive||r.phase!=='playing'||(v.admin&&v.god))return;
 if(useArmor&&v.armor>0){const a=Math.min(v.armor,amount*.5);v.armor-=a;amount-=a}
 if(from)from.dmg+=Math.min(v.hp,amount);
 v.hp=Math.max(0,v.hp-amount);
 io.to(r.code).emit('hp',{idx:v.idx,hp:v.hp,armor:v.armor,from:from?from.idx:null});
 if(v.hp<=0)eliminate(r,v,from)}
function eliminate(r,v,from){
 if(!v.alive)return;v.alive=false;v.hp=0;if(from)from.kills++;
 const alive=r.players.filter(p=>p&&p.alive);
 let drop=null;
 if(v.state){drop={id:'k'+v.idx,x:v.state[0],z:v.state[2],k:KINDS[v.state[6]]||'pistol'};r.drops.push({death:drop})}
 io.to(r.code).emit('dead',{idx:v.idx,by:from?from.idx:null,kills:from?from.kills:0,left:alive.length,drop});
 if(alive.length<=1){r.phase='lobby';clearInterval(r.loop);
  io.to(r.code).emit('over',{winner:alive[0]?alive[0].idx:null,time:r.time});lobby(r)}}

/* ---------- conexões ---------- */
io.on('connection',socket=>{
 let budget=200;const refill=setInterval(()=>{budget=200},1000);
 /* toda mensagem passa por limite de taxa e não pode derrubar o servidor */
 const on=(ev,fn)=>socket.on(ev,(d,ack)=>{if(--budget<0)return;try{fn(d&&typeof d==='object'?d:{},typeof ack==='function'?ack:()=>{})}catch(e){console.error(ev,e)}});
 const ctx=()=>{const r=rooms.get(socket.data.code),p=r&&r.players[socket.data.idx];return p&&p.socket===socket?{r,p}:null};
 const leave=()=>{const c=ctx();if(c)remove(c.r,c.p)};
 on('create',(d,ack)=>{
  if(d.v!==VERSION)return ack({error:'Versão do jogo diferente da do servidor. Atualize a página.'});
  if(rooms.size>=200)return ack({error:'Servidor cheio.'});
  leave();const r={code:newCode(),players:[null,null,null,null],host:0,phase:'lobby'};rooms.set(r.code,r);
  const p=addPlayer(r,socket,d);attach(socket,r,p);ack({code:r.code,token:p.token,you:p.idx});lobby(r)});
 on('join',(d,ack)=>{
  if(d.v!==VERSION)return ack({error:'Versão do jogo diferente da do servidor. Atualize a página.'});
  const r=rooms.get(String(d.code||'').toUpperCase());
  if(!r)return ack({error:'Sala não encontrada.'});
  if(r.phase!=='lobby')return ack({error:'A partida dessa sala já começou.'});
  if(r.players.filter(Boolean).length>=MAX)return ack({error:'Sala cheia (4 jogadores).'});
  leave();const p=addPlayer(r,socket,d);attach(socket,r,p);ack({code:r.code,token:p.token,you:p.idx});lobby(r)});
 on('rejoin',(d,ack)=>{
  const r=rooms.get(d.code),p=r&&r.players.find(q=>q&&q.token===d.token);
  if(!p)return ack({error:'Sessão da sala expirou.'});
  if(p.socket&&p.socket!==socket){p.socket.data.code=null;p.socket.disconnect(true)}
  attach(socket,r,p);fixHost(r);p.at=Date.now();
  ack({code:r.code,token:p.token,you:p.idx,match:r.phase==='playing'&&r.fighters.includes(p.idx)?snapshotFor(r,p):null});lobby(r)});
 on('admin:auth',(d,ack)=>{
  const c=ctx(),secret=process.env.ADMIN_KEY;
  if(!c)return ack({error:'Entre em uma sala primeiro.'});
  if(typeof secret!=='string'||secret.length<16)return ack({error:'ADMIN_KEY não configurada corretamente no Render.'});
  const supplied=typeof d.key==='string'?Buffer.from(d.key):Buffer.alloc(0),expected=Buffer.from(secret);
  if(supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected))return ack({error:'Chave de administrador inválida.'});
  c.p.admin=true;ack({ok:true,admin:true,god:!!c.p.god});
 });
 on('admin:grant',(d,ack)=>{
  const c=ctx();if(!c||!c.p.admin)return ack({error:'Acesso de administrador necessário.'});
  if(!Number.isInteger(d.target)||d.target<0||d.target>=MAX)return ack({error:'Jogador inválido.'});
  const targetIdx=d.target,target=c.r.players[targetIdx];
  if(!target||!target.socket)return ack({error:'Jogador não está conectado nesta sala.'});
  const type=String(d.type||''),id=type==='gun'?String(d.id||''):Number(d.id);
  const valid=type==='gun'?KINDS.includes(id):type==='char'?Number.isInteger(id)&&id>=0&&id<64:type==='ws'?Number.isInteger(id)&&id>=0&&id<64:false;
  if(!valid)return ack({error:'Item inválido.'});
  target.socket.emit('admin:grant:receive',{type,id});
  ack({ok:true,target:target.name,type,id});
 });
 on('admin:god',(d,ack)=>{
  const c=ctx();if(!c||!c.p.admin)return ack({error:'Acesso de administrador necessário.'});
  c.p.god=!!d.enabled;ack({ok:true,god:c.p.god});
 });

 on('emote:play',(d,ack)=>{
  const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return ack({error:'Só é possível usar emotes durante a partida.'});
  const type=String(d.type||'');
  if(!['flag','wave','laugh','heart','sit','dance','flex'].includes(type))return ack({error:'Emote inválido.'});
  const now=Date.now();if(c.p.emoteAt&&now-c.p.emoteAt<1800)return ack({error:'Espere um instante para usar outro emote.'});
  if(!c.p.state)return ack({error:'Aguarde o personagem aparecer.'});
  c.p.emoteAt=now;
  const yaw=c.p.state[3],x=c.p.state[0]+Math.sin(yaw)*1.25,z=c.p.state[2]+Math.cos(yaw)*1.25;
  io.to(c.r.code).emit('emote:play',{idx:c.p.idx,type,x,z,yaw,expiresAt:type==='flag'?now+21200:now+2600});
  ack({ok:true});
 });
 on('leave',leave);
 on('start',(d,ack)=>{const c=ctx();if(!c)return ack({error:'Fora da sala.'});const{r,p}=c;
  if(p.idx!==r.host)return ack({error:'Só o dono da sala pode iniciar.'});
  if(r.phase!=='lobby')return ack({error:'Partida em andamento.'});
  if(r.players.filter(q=>q&&q.socket).length<2)return ack({error:'São necessários pelo menos 2 jogadores.'});
  for(const q of r.players)if(q&&!q.socket)remove(r,q);
  ack({});startMatch(r)});
 on('st',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing'||!Array.isArray(d.s))return;const{p}=c,s=d.s;
  const x=num(s[0],-99,99),y=num(s[1],-20,30),z=num(s[2],-99,99),yaw=num(s[3],-1e6,1e6),pitch=num(s[4],-1.6,1.6);
  if([x,y,z,yaw,pitch].includes(null))return;
  const now=Date.now();
  /* rejeita teleporte */
  if(p.state&&Math.hypot(x-p.state[0],z-p.state[2])>12*Math.min(3,(now-p.at)/1000)+2.5)return;
  p.at=now;p.state=[x,y,z,yaw,pitch,int(s[5],16),int(s[6],KINDS.length),int(s[7],64)]});
 on('shot',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r,p}=c,w=W[d.w];
  if(!w||!Array.isArray(d.o)||!Array.isArray(d.d)||d.o.length!==3||d.d.length!==3||![...d.o,...d.d].every(Number.isFinite))return;
  /* cadência: balde de fichas com folga para atraso de rede */
  const now=Date.now();p.tokens=Math.min(3,p.tokens+(now-p.shotAt)/1000/w.rate);p.shotAt=now;
  if(p.tokens<1)return;p.tokens--;
  socket.to(r.code).emit('shot',{idx:p.idx,w:d.w,o:d.o,d:d.d});
  if(!p.state||!Array.isArray(d.h))return;
  for(const hit of d.h.slice(0,w.n)){if(!Array.isArray(hit))continue;const v=r.players[hit[0]];
   if(!v||v===p||!v.alive||!v.state)continue;
   const dist=Math.hypot(v.state[0]-p.state[0],v.state[2]-p.state[2]);
   if(dist>w.range+4)continue;
   damage(r,v,w.dmg*(hit[1]?1.8:1)*(dist>w.range*.6?.7:1),p)}});
 on('pick',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r,p}=c,id=String(d.id);
  if(!/^(\d{1,3}|k[0-3][ga]|d\d{1,3})$/.test(id)||r.taken.has(id))return;
  r.taken.add(id);
  if(d.type==='med')p.med=Math.min(5,p.med+1);
  if(d.type==='vest')p.armor=100;
  io.to(r.code).emit('taken',{id,by:p.idx,armor:p.armor,med:p.med})});
 on('drop',d=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r}=c;
  const x=num(d.x,-99,99),z=num(d.z,-99,99);if(!W[d.k]||x===null||z===null||r.dropSeq>=200)return;
  const drop={id:'d'+r.dropSeq++,k:d.k,mag:int(d.mag,31),x,z};r.drops.push({gun:drop});io.to(r.code).emit('drop',drop)});
 on('heal',()=>{const c=ctx();if(!c||!c.p.alive||c.r.phase!=='playing')return;const{r,p}=c,now=Date.now();
  if(p.med<1||now-p.healAt<2500)return;p.healAt=now;p.med--;p.hp=Math.min(100,p.hp+70);
  io.to(r.code).emit('hp',{idx:p.idx,hp:p.hp,armor:p.armor,med:p.med,from:null,heal:true})});
 on('ping_',(d,ack)=>ack({}));
 socket.on('disconnect',()=>{
  clearInterval(refill);const c=ctx();if(!c)return;const{r,p}=c;
  p.socket=null;fixHost(r);lobby(r);
  /* guarda a vaga para o jogador reconectar */
  p.timer=setTimeout(()=>remove(r,p),GRACE)});
});
server.listen(PORT,()=>console.log('Última Zona online na porta '+PORT));
