import {execFileSync,spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

// Docker and externally managed databases do not need pg_ctl.
const directory=process.env.LOCAL_PG_DATA;
if(directory){
  const db=new URL(process.env.DATABASE_URL);
  if(db.hostname!=='127.0.0.1'||!db.port||process.env.NODE_ENV==='production'){
    throw Error('LOCAL_PG_DATA requires a development database at 127.0.0.1 with an explicit port');
  }
  const options={windowsHide:true,stdio:'inherit'};
  const args=['-D',directory];
  const status=spawnSync('pg_ctl',[...args,'status'],{windowsHide:true,stdio:'ignore'});
  if(status.error)throw status.error;
  if(status.status===3){
    // Windows recovery needs to open every file under PGDATA, including any logs.
    execFileSync('pg_ctl',[...args,'-l',resolve(directory,'..','postgres-local.log'),
      '-o',`-p ${db.port} -h 127.0.0.1`,'-w','start'],options);
    process.once('exit',()=>{
      spawnSync('pg_ctl',[...args,'-m','fast','-w','stop'],options);
    });
    process.once('SIGINT',()=>process.exit(130));
    process.once('SIGTERM',()=>process.exit(143));
  }else if(status.status!==0){
    throw Error('Cannot check the configured PostgreSQL data directory');
  }
}
await import('./server.mjs');
