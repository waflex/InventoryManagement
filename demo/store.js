'use strict';
const {seed}=require('./domain');
const mysql=require('mysql2/promise');
const session=require('express-session');
const clone=state=>structuredClone(state);
// The demo persists a separate, bounded workspace per session. A row lock
// makes stock validation and every mutation atomic, even between processes.
class MysqlStore{
  constructor(pool){this.pool=pool;}
  async init(){
    await this.pool.query('CREATE TABLE IF NOT EXISTS demo_workspaces (id CHAR(36) PRIMARY KEY, state JSON NOT NULL, touched_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB');
    await this.pool.query('CREATE TABLE IF NOT EXISTS demo_sessions (id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, data JSON NOT NULL, expires BIGINT NOT NULL, INDEX (expires)) ENGINE=InnoDB');
  }
  async transact(id,operation){
    const conn=await this.pool.getConnection();
    try{
      await conn.beginTransaction();
      await conn.execute('INSERT IGNORE INTO demo_workspaces (id,state) VALUES (?,?)',[id,JSON.stringify(seed())]);
      const [rows]=await conn.execute('SELECT state FROM demo_workspaces WHERE id=? FOR UPDATE',[id]);
      const state=typeof rows[0].state==='string'?JSON.parse(rows[0].state):rows[0].state;
      const result=await operation(state);
      await conn.execute('UPDATE demo_workspaces SET state=?, touched_at=CURRENT_TIMESTAMP WHERE id=?',[JSON.stringify(state),id]);
      await conn.commit();return clone(result);
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
  }
  async cleanup(){
    await this.pool.execute('DELETE FROM demo_sessions WHERE expires<?',[Date.now()]);
    await this.pool.query('DELETE FROM demo_workspaces WHERE touched_at < NOW() - INTERVAL 1 DAY');
  }
  async close(){await this.pool.end();}
}
class MysqlSessionStore extends session.Store {
  constructor(pool){super();this.pool=pool;}
  expiration(data){return data.cookie?.expires?new Date(data.cookie.expires).getTime():Date.now()+86400000;}
  get(id,cb){this.pool.execute('SELECT data FROM demo_sessions WHERE id=? AND expires>?',[id,Date.now()]).then(([rows])=>cb(null,rows.length?(typeof rows[0].data==='string'?JSON.parse(rows[0].data):rows[0].data):null),cb);}
  set(id,data,cb){this.pool.execute('INSERT INTO demo_sessions (id,data,expires) VALUES (?,?,?) ON DUPLICATE KEY UPDATE data=?,expires=?',[id,JSON.stringify(data),this.expiration(data),JSON.stringify(data),this.expiration(data)]).then(()=>cb?.(),cb);}
  touch(id,data,cb){this.pool.execute('UPDATE demo_sessions SET expires=? WHERE id=?',[this.expiration(data),id]).then(()=>cb?.(),cb);}
  destroy(id,cb){this.pool.execute('DELETE FROM demo_sessions WHERE id=?',[id]).then(()=>cb?.(),cb);}
}
class MemoryStore{
  constructor(){this.map=new Map();this.queue=Promise.resolve();}
  async init(){}
  async transact(id,operation){
    const task=this.queue.then(async()=>{
      const state=clone(this.map.get(id)||seed());const result=await operation(state);
      this.map.set(id,state);return clone(result);
    });
    this.queue=task.catch(()=>{});return task;
  }
  async cleanup(){}
  async close(){}
}
function createStore(env=process.env){
  if(env.DEMO_MEMORY==='1'){
    if(env.NODE_ENV==='production')throw new Error('In-memory storage prohibited for production');
    return new MemoryStore();
  }
  for(const key of ['DB_HOST','DB_USER','DB_PASSWORD','DB_NAME']) if(!env[key])throw new Error('Missing '+key);
  return new MysqlStore(mysql.createPool({host:env.DB_HOST,port:Number(env.DB_PORT||3306),user:env.DB_USER,password:env.DB_PASSWORD,database:env.DB_NAME,connectionLimit:8,timezone:'Z'}));
}
module.exports={MysqlStore,MysqlSessionStore,MemoryStore,createStore};
