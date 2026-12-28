'use strict';
const { randomUUID } = require('node:crypto');
const roles = { requester: 'Usuario', warehouse: 'Encargado de almacén', admin: 'Administrador' };
const actors = { requester: 'Camila Torres · Administración', warehouse: 'Diego Soto · Almacén', admin: 'Alex Rivera · Administración TI' };
const MAX = 10000;
class DomainError extends Error {}
const fail = message => { throw new DomainError(message); };
const integer = (value, label, min=0, max=MAX) => {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) fail(label + ' debe ser un número entero.');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n<min || n>max) fail(label+' fuera del rango permitido.');
  return n;
};
const clean = (value, label, max=100) => {
  if(typeof value !== 'string' || !value.trim() || value.trim().length>max) fail(label+' no válido.');
  return value.trim();
};
const time = () => new Date().toISOString();
const revisionTime = old => new Date(Math.max(Date.now(), Date.parse(old)+1)).toISOString();
const open = r => ['Enviada','En preparación'].includes(r.status);
const reserved = (state,id,except=null) => state.requests.filter(r=>open(r)&&r.id!==except).reduce((n,r)=>n+(r.lines.find(l=>l.productId===id)?.quantity||0),0);
const available = (state,p,except=null) => p.stock-reserved(state,p.id,except);
function stockState(quantity, min) {
  return quantity===0?{tone:'empty',label:'Agotado'}:quantity<=min?{tone:'critical',label:'Stock crítico'}:quantity<=Math.ceil(min*1.5)?{tone:'warning',label:'Próximo al mínimo'}:{tone:'healthy',label:'Disponible'};
}
function product(state,id) { const p=state.products.find(p=>p.id===id); if(!p)fail('Producto no encontrado.');return p; }
function request(state,id) { const r=state.requests.find(r=>r.id===id);if(!r)fail('Solicitud no encontrada.');return r; }
function notify(state, audience, message, requestId) {
  state.notifications.unshift({id:randomUUID(),audience,message,requestId,createdAt:time(),read:false});
  state.notifications=state.notifications.slice(0,200);
}
function movement(state,p,delta,role,reason,requestId=null) {
  state.movements.unshift({id:randomUUID(),productId:p.id,product:p.name,delta,balance:p.stock,actor:actors[role],reason,requestId,createdAt:time()});
}
function lineList(state, raw, except=null) {
  if(!raw || typeof raw!=='object' || Array.isArray(raw))fail('Selecciona al menos un producto.');
  const lines=[];
  for(const [id,value] of Object.entries(raw)){
    const qty=integer(value,'Cantidad');
    if(!qty)continue;
    const p=product(state,id);
    if(qty>available(state,p,except))fail('Stock insuficiente para '+p.name+'. Disponible: '+available(state,p,except)+'.');
    lines.push({productId:id,quantity:qty});
  }
  if(!lines.length)fail('Selecciona al menos un producto.');
  if(lines.length>100)fail('Demasiados productos.');
  return lines;
}
function requireRole(role, allowed){if(!allowed.includes(role))fail('No tienes permiso para esta operación.');}
function submit(state,role,raw,note='') {
  requireRole(role,['requester']);
  if(state.requests.length>=100)fail('Límite de solicitudes de esta demo.');
  const r={id:randomUUID(),number:state.nextNumber++,status:'Enviada',lines:lineList(state,raw),note:String(note||'').slice(0,300),createdAt:time(),updatedAt:time(),history:[]};
  r.history.push({actor:actors[role],event:'Solicitud enviada',at:time()});
  state.requests.unshift(r);
  notify(state,'warehouse','Nueva solicitud SOL-'+r.number,r.id);
  return r;
}
function edit(state,role,id,raw,note='',revision) {
  requireRole(role,['requester']);
  const r=request(state,id);
  if(!open(r))fail('Esta solicitud ya está cerrada.');
  if(String(revision)!==String(r.updatedAt))fail('La solicitud cambió. Recarga y vuelve a intentar.');
  const next=lineList(state,raw,id);
  const previous=r.lines.map(l=>({product:product(state,l.productId).name,quantity:l.quantity}));
  r.lines=next; r.note=String(note||'').slice(0,300); r.updatedAt=revisionTime(r.updatedAt);
  r.history.push({actor:actors[role],event:'Solicitud editada',at:time(),previous});
  notify(state,'requester','Modificaste SOL-'+r.number,r.id);
  notify(state,'warehouse','SOL-'+r.number+' modificada: revisa las cantidades.',r.id);
  return r;
}
function transition(state,role,id,action,revision) {
  requireRole(role,['warehouse','admin']);
  const r=request(state,id);
  if(!open(r))fail('Esta solicitud ya está cerrada.');
  if(String(revision)!==String(r.updatedAt))fail('La solicitud cambió. Recarga y vuelve a intentar.');
  if(action==='prepare'&&r.status==='Enviada')r.status='En preparación';
  else if(action==='cancel')r.status='Cancelada';
  else if(action==='deliver'){
    if(r.lines.some(l=>product(state,l.productId).stock<l.quantity))fail('No se puede entregar sin existencias suficientes.');
    for(const l of r.lines) {
      const p=product(state,l.productId); p.stock-=l.quantity;
      movement(state,p,-l.quantity,role,'Entrega SOL-'+r.number,r.id);
    }
    r.status='Entregada';
  } else fail('Transición no válida.');
  r.updatedAt=revisionTime(r.updatedAt);
  r.history.push({actor:actors[role],event:r.status,at:time()});
  notify(state,'requester','SOL-'+r.number+': '+r.status,r.id);
  return r;
}
function updateProduct(state,role,id,values) {
  requireRole(role,['admin']);
  const name=clean(values.name,'Nombre');
  const category=clean(values.category,'Categoría',60);
  const location=clean(values.location,'Ubicación',60);
  const stock=integer(values.stock,'Stock');
  const min=integer(values.min,'Stock mínimo');
  let p=id?product(state,id):null;
  if(p && stock<reserved(state,p.id))fail('El stock no puede quedar por debajo de las unidades reservadas.');
  if(!p){
    if(state.products.length>=100)fail('Límite de productos de esta demo.');
    p={id:randomUUID(),sku:'MAT-'+String(state.nextProduct++).padStart(3,'0'),name,category,location,stock,min};state.products.push(p);
    movement(state,p,stock,role,'Alta de producto');
  }else {
    const delta=stock-p.stock;Object.assign(p,{name,category,location,stock,min});
    if(delta)movement(state,p,delta,role,'Ajuste de inventario');
  }
  return p;
}
function seed(){
  const sample=[
    ['Resma de papel A4','Oficina','A-01',96,20],
    ['Bolígrafo azul','Oficina','A-02',42,15],
    ['Carpeta archivadora','Oficina','A-03',13,10],
    ['Tóner negro universal','Impresión','B-01',4,5],
    ['Cable HDMI 2 m','Tecnología','C-01',0,4],
    ['Mouse USB','Tecnología','C-02',24,5],
    ['Jabón líquido 1 L','Limpieza','D-01',16,10],
    ['Paño de microfibra','Limpieza','D-02',30,8]
  ];
  const state={products:sample.map(([name,category,location,stock,min],i)=>({id:'p'+(i+1),sku:'MAT-'+String(i+1).padStart(3,'0'),name,category,location,stock,min})),requests:[],notifications:[],movements:[],nextNumber:1001,nextProduct:9};
  for(const p of state.products)movement(state,p,p.stock,'admin','Carga inicial de demostración');
  const r=submit(state,'requester',{p1:4,p2:6},'Material para la oficina de administración.');
  transition(state,'warehouse',r.id,'prepare',r.updatedAt);
  submit(state,'requester',{p3:2,p4:1},'Reposición semanal.');
  const delivered=submit(state,'requester',{p6:2},'Equipamiento de puesto de trabajo.');
  transition(state,'warehouse',delivered.id,'deliver',delivered.updatedAt);
  return state;
}
module.exports={roles,actors,DomainError,integer,stockState,reserved,available,product,request,open,submit,edit,transition,updateProduct,seed};
