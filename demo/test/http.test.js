'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const express=require('express');
const {buildApp}=require('../app');
const {MemoryStore}=require('../store');
async function client(base){
  let cookie='',csrf='';
  return {async get(p){return req(p);},async post(p,data){return req(p,{...data,csrf});}};
  async function req(p,data){
    const r=await fetch(base+p,{redirect:'manual',method:data?'POST':'GET',headers:{Cookie:cookie,...(data?{'content-type':'application/x-www-form-urlencoded'}:{})},...(data?{body:new URLSearchParams(data)}:{})});
    if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
    const html=await r.text();const token=html.match(/name="csrf" value="([^"]+)"/);if(token)csrf=token[1];
    return {status:r.status,location:r.headers.get('location'),html};
  }
}
test('subpath, demo credentials, CSRF, roles, complete request workflow',async()=>{
 const root=express(),store=new MemoryStore();
 root.use('/inventario',buildApp({store,secret:'a'.repeat(64),basePath:'/inventario'}));
 const server=root.listen(0,'127.0.0.1');
 try{
  await new Promise(r=>server.once('listening',r));
  const a=await client('http://127.0.0.1:'+server.address().port+'/inventario');
  const b=await client('http://127.0.0.1:'+server.address().port+'/inventario');
  assert.equal((await a.get('/')).location,'/inventario/login');
  const login=await a.get('/login');assert.equal(login.status,200);assert.ok(login.html.includes('/inventario/assets/app.css'));
  assert.equal((await a.post('/login',{username:'usuario',password:'incorrecta'})).status,401);
  assert.equal((await a.post('/login',{username:'usuario',password:'usuario'})).status,303);
  const home=await a.get('/');assert.equal(home.status,200);assert.match(home.html,/Resumen de operaciones/);
  assert.match(home.html,/href="\/inventario\/catalog"/);
  assert.equal((await a.get('/catalog')).status,200);
  assert.equal((await a.get('/products/new')).status,400);
  assert.equal((await a.post('/cart',{productId:'p1',quantity:'3'})).status,303);
  const cart=await a.get('/cart');assert.match(cart.html,/Resma de papel/);
  const created=await a.post('/requests',{'quantity[p1]':'3',note:'DEMO-UNIQUE'});
  assert.equal(created.status,303);const detail=created.location.replace('/inventario','');
  const before=await a.get(detail);assert.match(before.html,/DEMO-UNIQUE/);assert.match(before.html,/Editar solicitud/);
  const revision=before.html.match(/name="revision" value="([^"]+)"/)[1];
  assert.equal((await a.post(detail+'/edit',{'quantity[p1]':'5',revision,note:'DEMO-EDIT'})).status,303);
  assert.equal((await a.post(detail+'/edit',{'quantity[p1]':'4',revision,note:'stale'})).status,400);
  assert.equal((await a.post(detail+'/status',{action:'deliver',revision})).status,400);
  await b.get('/login');await b.post('/login',{username:'usuario',password:'usuario'});
  assert.equal((await b.get(detail)).status,400);
  await a.get('/login');assert.equal((await a.post('/login',{username:'encargado',password:'encargado'})).status,303);
  assert.match((await a.get('/notifications')).html,/modificada/);
  const warehouse=await a.get(detail);assert.match(warehouse.html,/Confirmar entrega completa/);
  const current=warehouse.html.match(/name="revision" value="([^"]+)"/)[1];
  assert.equal((await a.post(detail+'/status',{action:'deliver',revision:current})).status,303);
  assert.match((await a.get(detail)).html,/Entregada/);
  assert.equal((await a.post(detail+'/status',{action:'deliver',revision:current})).status,400);
  await a.get('/login');await a.post('/login',{username:'admin',password:'admin'});
  assert.equal((await a.get('/products/new')).status,200);
  assert.equal((await a.post('/products',{name:'Material de prueba',category:'Oficina',location:'Z-01',stock:'12',min:'3'})).status,303);
  assert.match((await a.get('/movements')).html,/Material de prueba/);
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/inventario/login',{method:'POST',body:new URLSearchParams({username:'admin',password:'admin'})});
  assert.equal(res.status,403);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
