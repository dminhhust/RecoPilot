import http from 'k6/http';
import {Counter,Trend} from 'k6/metrics';

const http200=new Counter('response_http_200');
const httpOther=new Counter('response_http_other');
const http4xx=new Counter('response_http_4xx');
const http5xx=new Counter('response_http_5xx');
const http503=new Counter('response_http_503');
const transportErrors=new Counter('response_transport_errors');
const http200Duration=new Trend('response_http_200_duration');
const vus=Number(__ENV.VUS);
const keys=JSON.parse(open(__ENV.TEST_KEYS_FILE));

export const options={
  scenarios:{recommendations:{executor:'per-vu-iterations',vus,iterations:1,maxDuration:__ENV.MAX_DURATION||'180s'}},
  summaryTrendStats:['p(50)','p(95)','p(99)','max']
};

export default function(){
  const keyIndex=(Number(__ENV.KEY_OFFSET)+__VU-1)%keys.length;
  const response=http.post(`${__ENV.BASE_URL}/api/v1/recommendations`,JSON.stringify({widget_id:'uci-demo-widget'}),{
    headers:{'content-type':'application/json','x-api-key':keys[keyIndex]},
    tags:{name:'recommendations'},
    timeout:__ENV.REQUEST_TIMEOUT||'180s'
  });
  if(!response||response.status===0){transportErrors.add(1);httpOther.add(1);return;}
  if(response.status===200){http200.add(1);http200Duration.add(response.timings.duration);return;}
  httpOther.add(1);
  if(response.status>=400&&response.status<500)http4xx.add(1);
  if(response.status>=500)http5xx.add(1);
  if(response.status===503)http503.add(1);
}

export function handleSummary(data){
  const count=name=>data.metrics[name]?.values?.count||0;
  const duration=data.metrics.response_http_200_duration?.values||{};
  const allDuration=data.metrics.http_req_duration?.values||{};
  const result={
    iterations:data.metrics.iterations?.values?.count||0,
    http_200:count('response_http_200'),
    other_http:count('response_http_other')-count('response_transport_errors'),
    http_4xx:count('response_http_4xx'),
    http_5xx:count('response_http_5xx'),
    http_503:count('response_http_503'),
    transport_errors:count('response_transport_errors'),
    http_200_p50_ms:duration['p(50)']??null,
    http_200_p95_ms:duration['p(95)']??null,
    http_200_p99_ms:duration['p(99)']??null,
    http_req_p95_ms:allDuration['p(95)']??null,
    elapsed_seconds:Number(((data.state?.testRunDurationMs||0)/1000).toFixed(3))
  };
  return {stdout:`K6_RESULT_JSON=${JSON.stringify(result)}\n`};
}
