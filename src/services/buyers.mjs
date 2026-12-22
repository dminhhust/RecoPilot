import {randomBytes} from 'node:crypto';
import {hash,id,now,password,requireThat,text,verifyPassword} from '../domain/core.mjs';
import {one} from '../infrastructure/db.mjs';

export async function signIn(db,body,register){
  const email=text(body.email,254).toLowerCase();
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email address.');
  let buyer;
  if(register){
    buyer={id:id(),email,name:text(body.name,80)};
    const inserted=await db.run('INSERT INTO buyers(id,email,name,password_hash) VALUES (?,?,?,?) ON CONFLICT(email) DO NOTHING',
      [buyer.id,email,buyer.name,password(body.password)]);
    requireThat(inserted,'This email already has a shopping account. Sign in instead.',409);
  }else{
    const row=await one(db,'SELECT * FROM buyers WHERE email=?',[email]);
    requireThat(row&&verifyPassword(body.password,row.password_hash),'Incorrect email or password.',401);
    buyer={id:row.id,email,name:row.name};
  }
  const token=randomBytes(32).toString('hex');
  await db.run('DELETE FROM buyer_sessions WHERE expires_at<=?',[now()]);
  await db.run('INSERT INTO buyer_sessions(token_hash,buyer_id,expires_at) VALUES (?,?,?)',
    [hash(token),buyer.id,new Date(Date.now()+86400000).toISOString()]);
  return {buyer,token};
}

export async function buyerSession(db,req,logout=false){
  const auth=req.headers.get('authorization');
  if(!auth&&!logout)return null;
  const key=hash(auth?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]||'');
  const buyer=await one(db,`SELECT b.id,b.name,b.email FROM buyer_sessions a JOIN buyers b ON b.id=a.buyer_id
    WHERE a.token_hash=? AND a.expires_at>?`,[key,now()]);
  requireThat(buyer,'Your shopping session expired. Sign in again.',401);
  if(logout)await db.run('DELETE FROM buyer_sessions WHERE token_hash=?',[key]);
  return buyer;
}

export async function requireBuyer(db,req){
  const buyer=await buyerSession(db,req);
  requireThat(buyer,'Sign in to your shopping account to continue.',401);
  return buyer;
}
