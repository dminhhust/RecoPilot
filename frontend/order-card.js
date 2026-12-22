const labels={placed:'Order placed',ready:'Ready for pickup',completed:'Completed',cancelled:'Cancelled'};
export const orderNumber=id=>'#'+id.slice(0,8).toUpperCase();

export function orderCard(order){
  const money=n=>new Intl.NumberFormat('en-GB',{style:'currency',currency:order.currency}).format(n);
  const card=document.createElement('article');
  card.className='receipt';
  function row(cls,left,right){
    const line=document.createElement('div');
    line.className=cls;
    for(const text of [left,right]){
      const span=document.createElement('span');
      span.textContent=text;
      line.append(span);
    }
    card.append(line);
  }
  row('receipt-title',orderNumber(order.id),labels[order.status]);
  if(order.store_name)row('receipt-line',order.store_name,'');
  card.dataset.status=order.status;
  const when=document.createElement('time');
  when.dateTime=order.created_at;
  when.textContent=new Date(order.created_at).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});
  card.append(when);
  for(const item of order.items)row('receipt-line',item.quantity+' × '+item.name,money(item.unit_price*item.quantity));
  row('receipt-total','Total',money(order.total));
  return card;
}
