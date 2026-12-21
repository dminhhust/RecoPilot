const RECOMMENDATION_CACHE_PREFIX='recommendations:';
const DEFAULT_RECOMMENDATION_L1_MAX_ENTRIES=1000;
const RATE_LIMIT_SCRIPT="local count=redis.call('INCR',KEYS[1]); if count==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return count";

export class Cache {
  constructor({recommendationL1MaxEntries=DEFAULT_RECOMMENDATION_L1_MAX_ENTRIES,redisUrl=process.env.REDIS_URL}={}){
    if(!Number.isInteger(recommendationL1MaxEntries)||recommendationL1MaxEntries<1)throw new Error('Recommendation L1 cache size must be a positive integer');
    this.mem=new Map();
    this.recommendationL1=new Map();
    this.recommendationL1MaxEntries=recommendationL1MaxEntries;
    this.redisUrl=redisUrl;
  }

  get shared(){
    return Boolean(process.env.REDIS_REST_URL || this.redisUrl);
  }

  async connectRedis(){
    const {createClient}=await import('@redis/client');
    const client=createClient({
      url:this.redisUrl,
      socket:{connectTimeout:1000,reconnectStrategy:false},
      commandOptions:{timeout:1000,rejectInFlight:true},
      disableOfflineQueue:true
    });
    // A rejected command uses the existing fallback. Reconnect on the next request.
    client.on('error',()=>{});
    await client.connect();
    this.client=client;
    return client;
  }

  async close(){
    await this.connecting?.catch(()=>{});
    if(this.client?.isOpen)this.client.destroy();
    this.client=undefined;
  }

  async command(parts){
    const url=process.env.REDIS_REST_URL;
    if(!url){
      if(!this.redisUrl)return undefined;
      if(!this.client?.isReady){
        this.connecting??=this.connectRedis().finally(()=>{this.connecting=undefined;});
        await this.connecting;
      }
      return this.client.sendCommand(parts.map(String));
    }
    const response=await fetch(url,{method:'POST',headers:{Authorization:`Bearer ${process.env.REDIS_REST_TOKEN}`,'Content-Type':'application/json'},body:JSON.stringify(parts),signal:AbortSignal.timeout(1000)});
    if(!response.ok)throw Error('Redis unavailable');
    const body=await response.json();
    if(body.error)throw Error('Redis command failed');
    return body.result;
  }

  getRecommendationL1(key){
    if(!key.startsWith(RECOMMENDATION_CACHE_PREFIX))return {hit:false};
    const entry=this.recommendationL1.get(key);
    if(!entry)return {hit:false};
    if(entry.expires<=Date.now()){
      this.recommendationL1.delete(key);
      return {hit:false};
    }
    this.recommendationL1.delete(key);
    this.recommendationL1.set(key,entry);
    return {hit:true,value:entry.value};
  }

  setRecommendationL1(key,value,ttl){
    if(!key.startsWith(RECOMMENDATION_CACHE_PREFIX)||ttl<=0)return;
    this.recommendationL1.delete(key);
    this.recommendationL1.set(key,{value,expires:Date.now()+ttl*1000});
    while(this.recommendationL1.size>this.recommendationL1MaxEntries)this.recommendationL1.delete(this.recommendationL1.keys().next().value);
  }

  async get(key){
    const local=this.getRecommendationL1(key);
    if(local.hit)return local.value;
    try{
      if(this.shared){
        const result=await this.command(['GET',key]);
        const value=result?JSON.parse(result):null;
        if(value!==null)this.setRecommendationL1(key,value,60);
        return value;
      }
      const entry=this.mem.get(key);
      return entry&&entry.expires>Date.now()?entry.value:null;
    }catch{return null;}
  }

  async set(key,value,ttl=60){
    this.setRecommendationL1(key,value,ttl);
    try{
      if(this.shared)return await this.command(['SET',key,JSON.stringify(value),'EX',ttl]);
      if(this.mem.size>5000)this.mem.clear();
      this.mem.set(key,{value,expires:Date.now()+ttl*1000});
    }catch{}
  }

  async rate(key,max=120){
    const bucket=`rate:${key}:${Math.floor(Date.now()/60000)}`;
    if(this.shared){
      try{
        const count=await this.command(['EVAL',RATE_LIMIT_SCRIPT,'1',bucket,'65']);
        return count<=max;
      }catch{
        const current=this.mem.get(bucket),count=current&&current.expires>Date.now()?current.value+1:1;
        if(this.mem.size>5000)this.mem.clear();
        this.mem.set(bucket,{value:count,expires:Date.now()+65000});
        return count<=max;
      }
    }
    const count=(await this.get(bucket)||0)+1;
    await this.set(bucket,count,65);
    return count<=max;
  }
}
