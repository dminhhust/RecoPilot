export function createAdmissionControl(limit,{maxWaiting=0,timeoutMs=0}={}){
  if(!Number.isInteger(limit)||limit<1)throw new Error('Admission limit must be a positive integer');
  if(!Number.isInteger(maxWaiting)||maxWaiting<0)throw new Error('Admission maxWaiting must be a non-negative integer');
  if(!Number.isInteger(timeoutMs)||timeoutMs<0)throw new Error('Admission timeoutMs must be a non-negative integer');

  let inFlight=0;
  const waiting=[];

  const releaseHandle=()=>{
    let released=false;
    return ()=>{
      if(released)return;
      released=true;
      inFlight--;
      while(waiting.length){
        const waiter=waiting.shift();
        if(waiter.done)continue;
        waiter.done=true;
        if(waiter.timer)clearTimeout(waiter.timer);
        waiter.signal?.removeEventListener('abort',waiter.onAbort);
        inFlight++;
        waiter.resolve(releaseHandle());
        break;
      }
    };
  };

  function tryAcquire(){
    if(inFlight>=limit||waiting.length)return null;
    inFlight++;
    return releaseHandle();
  }

  function acquire({signal,timeoutMs:waitTimeoutMs=timeoutMs}={}){
    if(signal?.aborted)return Promise.resolve(null);
    if(inFlight<limit&&!waiting.length){
      inFlight++;
      return Promise.resolve(releaseHandle());
    }
    if(waiting.length>=maxWaiting)return Promise.resolve(null);

    return new Promise(resolve=>{
      const waiter={resolve,signal,onAbort:null,timer:null,done:false};
      const remove=()=>{
        const index=waiting.indexOf(waiter);
        if(index>=0)waiting.splice(index,1);
        if(waiter.timer)clearTimeout(waiter.timer);
        signal?.removeEventListener('abort',waiter.onAbort);
      };
      waiter.onAbort=()=>{
        if(waiter.done)return;
        waiter.done=true;
        remove();
        resolve(null);
      };
      waiting.push(waiter);
      if(signal){
        if(signal.aborted){waiter.onAbort();return;}
        signal.addEventListener('abort',waiter.onAbort,{once:true});
      }
      if(waitTimeoutMs>0){
        waiter.timer=setTimeout(()=>{
          if(waiter.done)return;
          waiter.done=true;
          remove();
          resolve(null);
        },waitTimeoutMs);
      }
    });
  }

  return {
    limit,
    maxWaiting,
    get inFlight(){return inFlight;},
    get waitingCount(){return waiting.length;},
    tryAcquire,
    acquire
  };
}
