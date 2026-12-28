'use strict';
const path=require('node:path');
const crypto=require('node:crypto');
const express=require('express');
const session=require('express-session');
const {engine}=require('express-handlebars');
const d=require('./domain');
const {createStore,MysqlSessionStore}=require('./store');
const time=v=>new Intl.DateTimeFormat('es-CL',{dateStyle:'short',timeStyle:'short',timeZone:'America/Santiago'}).format(new Date(v));
const formatRequest=(state,r)=>({...r,open:d.open(r),canPrepare:r.status==='Enviada',date:time(r.createdAt),statusClass:({'Enviada':'sent','En preparación':'preparing','Entregada':'delivered','Cancelada':'cancelled'})[r.status],lines:r.lines.map(l=>({...l,name:d.product(state,l.productId).name,sku:d.product(state,l.productId).sku})),history:r.history.map(h=>({...h,date:time(h.at)}))});
const present=(state,role,selected=null)=>{
  const products=state.products.map(p=>({...p,reserved:d.reserved(state,p.id),available:d.available(state,p,selected),...d.stockState(d.available(state,p,selected),p.min),cartQty:0}));
  return {products,requests:state.requests.map(r=>formatRequest(state,r)),notifications:state.notifications.filter(n=>n.audience===role).map(n=>({...n,date:time(n.createdAt)})),movements:state.movements.map(m=>({...m,date:time(m.createdAt),deltaLabel:m.delta>0?'+'+m.delta:String(m.delta)})),counts:{products:products.length,pending:state.requests.filter(d.open).length,critical:products.filter(p=>['empty','critical'].includes(p.tone)).length,delivered:state.requests.filter(r=>r.status==='Entregada').length}};
};
function buildApp({store,secret,sessionStore,production=false,basePath=''}){
  if(!secret || secret.length<32)throw Error('SESSION_SECRET must have at least 32 characters');
  if(basePath && !/^\/[a-zA-Z0-9_-]+$/.test(basePath))throw Error('Invalid BASE_PATH');
  const app=express();app.disable('x-powered-by');
  if(production)app.set('trust proxy',1);
  app.engine('hbs',engine({extname:'.hbs',layoutsDir:path.join(__dirname,'views/layouts'),helpers:{eq:(a,b)=>a===b}}));
  app.set('view engine','hbs');app.set('views',path.join(__dirname,'views'));
  app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"});next();});
  app.get('/healthz',(req,res)=>res.type('text/plain').send('OK'));
  app.use('/assets',express.static(path.join(__dirname,'public'),{maxAge:'1h'}));
  app.use(express.urlencoded({extended:true,limit:'30kb',parameterLimit:250}));
  const limits=new Map();
  app.use((req,res,next)=>{
    const now=Date.now(), key=req.ip;
    if(limits.size>10000)for(const [ip,v] of limits)if(v.until<now)limits.delete(ip);
    const current=limits.get(key);
    if(!current&&limits.size>=10000)return res.status(429).send('Intenta nuevamente más tarde.');
    const entry=(!current||current.until<now)?{count:0,until:now+60000}:current;
    limits.set(key,entry);if(++entry.count>100)return res.status(429).send('Demasiadas solicitudes. Intenta en un minuto.');
    next();
  });
  app.use(session({name:'inventory_demo',secret,store:sessionStore,resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:production,maxAge:86400000,path:basePath||'/'}}));
  app.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    req.session.workspace ||= crypto.randomUUID();

    req.session.csrf ||= crypto.randomBytes(32).toString('hex');
    req.session.cart ||= {};
    const role=req.session.role;
    Object.assign(res.locals,{basePath,csrf:req.session.csrf,role,roleName:d.roles[role],actor:d.actors[role],isRequester:role==='requester',isWarehouse:role==='warehouse',isAdmin:role==='admin',canManage:['warehouse','admin'].includes(role),flash:req.session.flash,cartSize:Object.values(req.session.cart).reduce((a,b)=>a+Number(b||0),0)});
    delete req.session.flash;
    if(req.method==='POST'&&(typeof req.body.csrf!=='string'||req.body.csrf!==req.session.csrf))return res.status(403).render('error',{title:'Solicitud no válida',message:'Recarga la página y vuelve a intentar.'});
    if(!role&&!['/login','/healthz'].includes(req.path))return res.redirect(303,basePath+'/login');
    next();
  });
  const run=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
  const read=(req,fn)=>store.transact(req.session.workspace,fn);
  const redirect=(req,res,href,msg)=>{req.session.flash=msg;res.redirect(303,basePath+href);};
  const access=(req,allowed)=>{if(!allowed.includes(req.session.role))throw new d.DomainError('No tienes permiso para esta operación.');};
  app.get('/',run(async(req,res)=>res.render('dashboard',{title:'Resumen',nav:'dashboard',...await read(req,s=>present(s,req.session.role))})));
  app.get('/login',(req,res)=>res.render('login',{layout:false,title:'Ingreso de demostración'}));
  app.post('/login',run(async(req,res)=>{
    const profiles={usuario:'requester',encargado:'warehouse',admin:'admin'};
    const username=String(req.body.username||'');
    if(!Object.hasOwn(profiles,username)||req.body.password!==username)
      return res.status(401).render('login',{layout:false,title:'Ingreso de demostración',message:'Credenciales de prueba incorrectas.'});
    const workspace=req.session.workspace,cart=req.session.cart;
    await new Promise((resolve,reject)=>req.session.regenerate(err=>err?reject(err):resolve()));
    req.session.workspace=workspace;req.session.cart=cart;req.session.role=profiles[username];
    req.session.csrf=crypto.randomBytes(32).toString('hex');
    redirect(req,res,'/','Perfil de demostración actualizado.');
  }));
  app.post('/reset',run(async(req,res)=>{req.session.workspace=crypto.randomUUID();req.session.cart={};redirect(req,res,'/','Datos de ejemplo restablecidos.');}));
  app.get('/catalog',run(async(req,res)=>{
    const data=await read(req,s=>present(s,req.session.role));
    const search=String(req.query.q||'').slice(0,100).toLowerCase();
    const category=String(req.query.category||'');
    const categories=[...new Set(data.products.map(p=>p.category))];
    data.products=data.products.filter(p=>(!search||[p.name,p.sku,p.category].join(' ').toLowerCase().includes(search))&&(!category||p.category===category)).map(p=>({...p,cartQty:req.session.cart[p.id]||0}));
    res.render('catalog',{...data,title:'Inventario',nav:'catalog',q:search,category,categories});
  }));
  app.post('/cart',run(async(req,res)=>{
    access(req,['requester']);
    const id=String(req.body.productId);const qty=d.integer(req.body.quantity,'Cantidad');
    await read(req,s=>{const p=d.product(s,id);if(qty>d.available(s,p))throw new d.DomainError('No hay stock suficiente.');});
    if(qty)req.session.cart[id]=qty;else delete req.session.cart[id];
    redirect(req,res,'/catalog','Borrador actualizado.');
  }));
  app.get('/cart',run(async(req,res)=>{
    access(req,['requester']);
    const data=await read(req,s=>present(s,req.session.role));
    data.products=data.products.filter(p=>req.session.cart[p.id]).map(p=>({...p,quantity:req.session.cart[p.id]}));
    res.render('cart',{...data,title:'Nueva solicitud',nav:'cart'});
  }));
  app.post('/cart/save',run(async(req,res)=>{
    access(req,['requester']);
    const lines=await read(req,s=>{
      const updated={};
      for(const [id,value] of Object.entries(req.body.quantity||{})){const q=d.integer(value,'Cantidad');const p=d.product(s,id);if(q>d.available(s,p))throw new d.DomainError('Stock insuficiente para '+p.name);if(q)updated[id]=q;}
      return updated;
    });
    req.session.cart=lines;redirect(req,res,'/cart','Borrador guardado.');
  }));
  app.post('/requests',run(async(req,res)=>{
    access(req,['requester']);
    const r=await read(req,s=>d.submit(s,req.session.role,req.body.quantity,req.body.note));
    req.session.cart={};redirect(req,res,'/requests/'+r.id,'Solicitud enviada; unidades reservadas.');
  }));
  app.get('/requests',run(async(req,res)=>res.render('requests',{title:req.session.role==='requester'?'Mis solicitudes':'Solicitudes',nav:'requests',...await read(req,s=>present(s,req.session.role))})));
  app.get('/requests/:id',run(async(req,res)=>{
    const data=await read(req,s=>{
      const r=d.request(s,req.params.id);
      const v=present(s,req.session.role,r.id);const selected=formatRequest(s,r);
      return {...v,selected,editProducts:v.products.map(p=>({...p,quantity:r.lines.find(l=>l.productId===p.id)?.quantity||0}))};
    });
    res.render('request',{...data,title:'Detalle de solicitud',nav:'requests'});
  }));
  app.post('/requests/:id/edit',run(async(req,res)=>{
    await read(req,s=>d.edit(s,req.session.role,req.params.id,req.body.quantity,req.body.note,req.body.revision));
    redirect(req,res,'/requests/'+req.params.id,'Cambios registrados y notificaciones enviadas.');
  }));
  app.post('/requests/:id/status',run(async(req,res)=>{
    await read(req,s=>d.transition(s,req.session.role,req.params.id,req.body.action,req.body.revision));
    redirect(req,res,'/requests/'+req.params.id,'Estado de solicitud actualizado.');
  }));
  app.get('/products/new',run(async(req,res)=>{access(req,['admin']);res.render('product',{title:'Nuevo producto',nav:'catalog',product:{}});}));
  app.get('/products/:id',run(async(req,res)=>{access(req,['admin']);res.render('product',{title:'Editar producto',nav:'catalog',product:await read(req,s=>d.product(s,req.params.id))});}));
  app.post('/products',run(async(req,res)=>{await read(req,s=>d.updateProduct(s,req.session.role,null,req.body));redirect(req,res,'/catalog','Producto agregado.');}));
  app.post('/products/:id',run(async(req,res)=>{await read(req,s=>d.updateProduct(s,req.session.role,req.params.id,req.body));redirect(req,res,'/catalog','Producto actualizado.');}));
  app.get('/movements',run(async(req,res)=>{access(req,['admin']);res.render('movements',{title:'Movimientos',nav:'movements',...await read(req,s=>present(s,req.session.role))});}));
  app.get('/notifications',run(async(req,res)=>res.render('notifications',{title:'Notificaciones',nav:'notifications',...await read(req,s=>present(s,req.session.role))})));
  app.post('/notifications/read',run(async(req,res)=>{
    await read(req,s=>{for(const n of s.notifications)if(n.audience===req.session.role)n.read=true;});redirect(req,res,'/notifications','Notificaciones marcadas como leídas.');
  }));
  app.use((req,res)=>res.status(404).render('error',{title:'Página no encontrada',message:'La página solicitada no existe.'}));
  app.use((err,req,res,next)=>{
    if(err instanceof d.DomainError)return res.status(400).render('error',{title:'No se pudo completar la operación',message:err.message});
    console.error('Demo request failed:',err.code||err.name);res.status(500).render('error',{title:'Error temporal',message:'Intenta nuevamente.'});
  });
  return app;
}
async function start(){
  const store=createStore();await store.init();
  const production=process.env.NODE_ENV==='production';
  const sessionStore=production?new MysqlSessionStore(store.pool):undefined;
  const secret=process.env.SESSION_SECRET||(!production?crypto.randomBytes(32).toString('hex'):'');
  const basePath=process.env.BASE_PATH||'';
  const app=buildApp({store,secret,sessionStore,production,basePath});
  const root=express();root.disable('x-powered-by');if(production)root.set('trust proxy',1);
  root.get('/healthz',(req,res)=>res.type('text/plain').send('OK'));
  root.use(basePath||'/',app);
  setInterval(()=>store.cleanup().catch(e=>console.error('Cleanup failed:',e.code||e.name)),3600000).unref();
  root.listen(Number(process.env.PORT||4000),'0.0.0.0',()=>console.log('Inventory demo ready'));
}
if(require.main===module)start().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={buildApp};
