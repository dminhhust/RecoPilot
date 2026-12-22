import {readFile} from 'node:fs/promises';
import {postgresPoolMax} from './runtime-config.mjs';
async function schema(){
 const files=['001_initial.sql','002_demo_orders.sql','003_marketplace.sql','004_shopping.sql'];
 return (await Promise.all(files.map(file=>readFile(new URL('../../migrations/'+file,import.meta.url),'utf8')))).join('\n');
}
export async function connect(url=process.env.DATABASE_URL){
 if(url){const {Pool}=await import('pg');const pool=new Pool({connectionString:url,max:postgresPoolMax()});
 const adapter=c=>({async all(q,p=[]){let n=0;return (await c.query(q.replace(/\?/g,()=>'$'+(++n)),p)).rows},async run(q,p=[]){let n=0;return (await c.query(q.replace(/\?/g,()=>'$'+(++n)),p)).rowCount}});
 return {...adapter(pool),dialect:'postgres',async migrate(){await pool.query(await schema());await pool.query('ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lease_owner TEXT');await pool.query('ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lease_until TEXT')},async tx(fn){const c=await pool.connect();try{await c.query('BEGIN');const result=await fn(adapter(c));await c.query('COMMIT');return result}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}},close:()=>pool.end()};}
 const {DatabaseSync}=await import('node:sqlite');const c=new DatabaseSync(process.env.SQLITE_PATH||'recopilot.db');c.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');let queue=Promise.resolve(); const a={async all(q,p=[]){return c.prepare(q).all(...p)},async run(q,p=[]){return Number(c.prepare(q).run(...p).changes)}};
 return {...a,dialect:'sqlite',async migrate(){c.exec(await schema());const columns=new Set(c.prepare('PRAGMA table_info(jobs)').all().map(row=>row.name));if(!columns.has('lease_owner'))c.exec('ALTER TABLE jobs ADD COLUMN lease_owner TEXT');if(!columns.has('lease_until'))c.exec('ALTER TABLE jobs ADD COLUMN lease_until TEXT')},async tx(fn){const prev=queue;let release;queue=new Promise(r=>release=r);await prev;c.exec('BEGIN');try{const r=await fn(a);c.exec('COMMIT');return r}catch(e){c.exec('ROLLBACK');throw e}finally{release()}},close:()=>c.close()};
}
export const one=async(db,q,p=[]) => (await db.all(q,p))[0];
