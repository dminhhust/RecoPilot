export const published=`FROM stores s JOIN marketplace_stores ms ON ms.store_id=s.id
  JOIN merchants m ON m.id=s.merchant_id
  WHERE ms.published=1 AND s.status='active' AND m.status='active'`;
export const available=`FROM products p JOIN (SELECT s.id,s.name ${published}) shop ON shop.id=p.store_id
  WHERE p.status='active' AND p.hidden=0 AND p.stock>0`;
export const widget="(SELECT w.id FROM widgets w WHERE w.store_id=s.id AND w.status='active' ORDER BY w.id LIMIT 1)";
