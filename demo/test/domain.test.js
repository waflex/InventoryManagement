'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const d=require('../domain');
const {MemoryStore}=require('../store');
test('stock statuses: empty, critical, warning, healthy',()=>{
  for(const [quantity,min,label] of [[0,10,'empty'],[10,10,'critical'],[11,10,'warning'],[16,10,'healthy']])assert.equal(d.stockState(quantity,min).tone,label);
});
test('reservation, edit, cancellation and delivery preserve stock',()=>{
  const s=d.seed();const p=d.product(s,'p1');const initialStock=p.stock;const initialAvailable=d.available(s,p);
  const r=d.submit(s,'requester',{p1:3});
  assert.equal(d.available(s,p),initialAvailable-3);assert.equal(p.stock,initialStock);
  d.edit(s,'requester',r.id,{p1:5, p2:2},'modification',r.updatedAt);
  assert.equal(d.available(s,p),initialAvailable-5);
  assert.ok(s.notifications.some(n=>n.audience==='requester'&&n.requestId===r.id));
  assert.ok(s.notifications.some(n=>n.audience==='warehouse'&&n.requestId===r.id));
  assert.throws(()=>d.transition(s,'requester',r.id,'deliver',r.updatedAt),/permiso/);
  const old=r.updatedAt;d.transition(s,'warehouse',r.id,'deliver',r.updatedAt);
  assert.equal(p.stock,initialStock-5);assert.equal(d.available(s,p),initialAvailable-5);
  assert.throws(()=>d.transition(s,'warehouse',r.id,'deliver',old),/cerrada/);
  assert.throws(()=>d.edit(s,'requester',r.id,{p1:1},'',r.updatedAt),/cerrada/);
  assert.equal(s.movements.filter(m=>m.requestId===r.id).length,2);
  const r2=d.submit(s,'requester',{p1:2});d.transition(s,'admin',r2.id,'cancel',r2.updatedAt);
  assert.equal(p.stock,initialStock-5);assert.equal(d.available(s,p),initialAvailable-5);
});
test('reject over-order, invalid quantities and stale edits; no partial mutation',()=>{
  const s=d.seed(),p=d.product(s,'p1');const free=d.available(s,p);
  assert.throws(()=>d.submit(s,'requester',{p1:free+1}),/insuficiente/);
  assert.throws(()=>d.submit(s,'requester',{p1:'1.5'}),/entero/);
  assert.throws(()=>d.submit(s,'requester',{p1:-1}),/rango/);
  const r=d.submit(s,'requester',{p1:1});const old=r.updatedAt;
  d.edit(s,'requester',r.id,{p1:2},'',old);
  assert.throws(()=>d.edit(s,'requester',r.id,{p1:3},'',old),/cambió/);
  assert.throws(()=>d.updateProduct(s,'admin','p1',{...p,stock:0}),/reservadas/);
  assert.throws(()=>d.updateProduct(s,'warehouse','p1',{...p}),/permiso/);
});
test('transaction serialization and isolation between demo visitors',async()=>{
  const store=new MemoryStore();
  const free=await store.transact('a',s=>d.available(s,d.product(s,'p1')));
  const outcomes=await Promise.allSettled([store.transact('a',s=>d.submit(s,'requester',{p1:free})),store.transact('a',s=>d.submit(s,'requester',{p1:1}))]);
  assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);
  assert.equal(await store.transact('a',s=>d.available(s,d.product(s,'p1'))),0);
  assert.equal(await store.transact('b',s=>d.available(s,d.product(s,'p1'))),free);
});
