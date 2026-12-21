import {randomUUID,createHash,createHmac,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
export const id=()=>randomUUID(), now=()=>new Date().toISOString(), hash=v=>createHash('sha256').update(String(v)).digest('hex');
export class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
export function requireThat(ok,message='Invalid input',status=400){if(!ok)throw new HttpError(status,message)}
export const text=(v,max=200)=>{requireThat(typeof v==='string'&&v.trim().length>0&&v.length<=max,'Invalid text');return v.trim()};
export const num=(v,min=0,max=1e9)=>{requireThat(typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max,'Invalid number');return v};
export const integer=(v,min=0,max=1e9)=>{num(v,min,max);requireThat(Number.isInteger(v),'Expected integer');return v};
export const strategies=['popularity','content','collaborative','hybrid'];export const eventTypes=['product_view','product_click','add_to_cart','purchase','search','recommendation_impression'];
export const strategy=v=>{requireThat(strategies.includes(v),'Invalid strategy');return v};
export function password(p){requireThat(typeof p==='string'&&p.length>=10&&p.length<=128,'Password must have 10–128 characters');const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex')}
export function verifyPassword(p,stored){if(typeof p!=='string'||p.length>128)return false;const [s,h]=stored.split(':');return timingSafeEqual(Buffer.from(h,'hex'),scryptSync(p,s,64))}
const secret=()=>{const s=process.env.JWT_SECRET;requireThat(s&&s.length>=32,'JWT_SECRET must be configured',503);return s};
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
export function jwt(payload){const data=b64({alg:'HS256',typ:'JWT'})+'.'+b64(payload);return data+'.'+createHmac('sha256',secret()).update(data).digest('base64url')}
export function decode(token){try{const [a,b,c,...extra]=token.split('.');requireThat(!extra.length&&a&&b&&c,'Invalid JWT',401);const expected=createHmac('sha256',secret()).update(a+'.'+b).digest();const got=Buffer.from(c,'base64url');requireThat(got.length===expected.length&&timingSafeEqual(got,expected),'Invalid JWT',401);const p=JSON.parse(Buffer.from(b,'base64url'));requireThat(p.exp>Date.now()/1000&&p.sub&&p.sid,'Expired JWT',401);return p}catch(e){throw new HttpError(401,'Invalid or expired session')}}
export const visitorRef=(store,v)=>createHmac('sha256',secret()).update(store+'\0'+text(v,200)).digest('hex');
export const json=(v)=>JSON.stringify(v??{});
