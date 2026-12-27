import { getDatabase } from "@netlify/database";
import { createHmac, timingSafeEqual } from "node:crypto";
const db = getDatabase();
const secret = () => process.env.SESSION_SECRET || "";
const pass = () => process.env.ADMIN_PASSWORD || "";
const cookieName = "grapeseed_admin";
const enc = (s) => Buffer.from(s).toString("base64url");
const sign = (s) => createHmac("sha256", secret()).update(s).digest("base64url");
function token() { const payload=enc(JSON.stringify({exp:Date.now()+8*60*60*1000})); return payload+"."+sign(payload); }
function valid(req) {
  if(!secret() || !pass()) return false;
  const raw=(req.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(cookieName+"="))?.slice(cookieName.length+1);
  if(!raw) return false;
  const [p,s]=raw.split("."); if(!p||!s) return false;
  const expected=sign(p); if(s.length!==expected.length || !timingSafeEqual(Buffer.from(s),Buffer.from(expected))) return false;
  try { return JSON.parse(Buffer.from(p,"base64url").toString()).exp>Date.now(); } catch { return false; }
}
const json=(data,status=200,headers={})=>Response.json(data,{status,headers});
const cookie=(value,maxAge)=>`${cookieName}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
async function stockRows(){
 return await db.sql`SELECT e.id employee_id,e.first_name,e.last_name,p.id product_id,p.name product,
 COALESCE(c.qty,0)-COALESCE(a.qty,0) quantity
 FROM employees e CROSS JOIN products p
 LEFT JOIN (SELECT employee_id,product_id,SUM(quantity) qty FROM contributions GROUP BY 1,2) c
 ON c.employee_id=e.id AND c.product_id=p.id
 LEFT JOIN (SELECT employee_id,product_id,SUM(quantity) qty FROM allocations GROUP BY 1,2) a
 ON a.employee_id=e.id AND a.product_id=p.id
 WHERE e.active=TRUE AND p.active=TRUE ORDER BY e.id,p.id`;
}
export default async (req) => {
 const url=new URL(req.url), action=url.searchParams.get("action")||"";
 if(req.method==="POST" && action==="login"){
  const body=await req.json(); if(!pass()||!secret())return json({error:"ADMIN_PASSWORD et SESSION_SECRET doivent être configurés."},500);
  if(body.password!==pass())return json({error:"Mot de passe incorrect."},401);
  return json({ok:true},200,{"Set-Cookie":cookie(token(),28800)});
 }
 if(action==="logout")return json({ok:true},200,{"Set-Cookie":cookie("",0)});
 if(!valid(req))return json({error:"Authentification requise."},401);
 try {
  if(req.method==="GET" && action==="dashboard"){
   const [employees,products,stocks,orders,history]=await Promise.all([
    db.sql`SELECT * FROM employees ORDER BY id`,
    db.sql`SELECT * FROM products WHERE active=TRUE ORDER BY id`,
    stockRows(),
    db.sql`SELECT COALESCE(SUM(total),0) revenue,COUNT(*) order_count FROM orders`,
    db.sql`SELECT COALESCE(SUM(quantity),0) units FROM (SELECT quantity FROM contributions UNION ALL SELECT -quantity FROM allocations) x`
   ]);
   return json({employees,products,stocks,orders:orders[0],units:Number(history[0]?.units||0)});
  }
  if(req.method==="POST" && action==="employee"){
   const b=await req.json(); if(!b.first_name?.trim())return json({error:"Prénom obligatoire."},400);
   const rows=b.id?await db.sql`UPDATE employees SET first_name=${b.first_name.trim()},last_name=${(b.last_name||"").trim()},active=${b.active!==false} WHERE id=${b.id} RETURNING *`
    :await db.sql`INSERT INTO employees(first_name,last_name) VALUES(${b.first_name.trim()},${(b.last_name||"").trim()}) RETURNING *`;
   return json(rows[0]);
  }
  if(req.method==="POST" && action==="contribution"){
   const b=await req.json(),q=Number(b.quantity); if(!(q>0))return json({error:"Quantité invalide."},400);
   const rows=await db.sql`INSERT INTO contributions(employee_id,product_id,quantity,note,source) VALUES(${b.employee_id},${b.product_id},${q},${b.note||null},'manual') RETURNING *`;return json(rows[0],201);
  }
  if(req.method==="POST" && action==="order"){
   const b=await req.json();if(!b.customer?.trim()||!Array.isArray(b.lines)||!b.lines.length)return json({error:"Client et lignes de commande requis."},400);
   const client=await db.pool.connect();
   try{
    await client.query("BEGIN");
    const {rows:[ord]}=await client.query("INSERT INTO orders(customer,order_date,total) VALUES($1,$2,0) RETURNING id",[b.customer.trim(),b.order_date||new Date().toISOString().slice(0,10)]);
    let total=0;
    for(const line of b.lines){
     const pid=Number(line.product_id),qty=Number(line.quantity);if(!(qty>0))throw new Error("Quantité invalide.");
     const {rows:[prod]}=await client.query("SELECT * FROM products WHERE id=$1 AND active=TRUE",[pid]);if(!prod)throw new Error("Produit introuvable.");
     const {rows:holders}=await client.query(`SELECT e.id employee_id,COALESCE(c.qty,0)-COALESCE(a.qty,0) available
      FROM employees e LEFT JOIN (SELECT employee_id,SUM(quantity) qty FROM contributions WHERE product_id=$1 GROUP BY employee_id)c ON c.employee_id=e.id
      LEFT JOIN (SELECT employee_id,SUM(quantity) qty FROM allocations WHERE product_id=$1 GROUP BY employee_id)a ON a.employee_id=e.id
      WHERE e.active=TRUE AND COALESCE(c.qty,0)-COALESCE(a.qty,0)>0 ORDER BY e.id FOR UPDATE OF e`,[pid]);
     const sum=holders.reduce((s,x)=>s+Number(x.available),0);if(sum+0.00001<qty)throw new Error(`Stock insuffisant pour ${prod.name} (${sum} disponible, ${qty} demandé).`);
     let left=qty;const takes=holders.map((h,i)=>{const v=i===holders.length-1?left:Math.min(left,Math.round(qty*Number(h.available)/sum*100)/100);left=Math.round((left-v)*100)/100;return {employee_id:h.employee_id,quantity:v};}).filter(x=>x.quantity>0);
     if(left>0)takes[takes.length-1].quantity+=left;
     const unit=Number(prod.unit_price),lineTotal=Math.round(qty*unit*100)/100;total+=lineTotal;
     const {rows:[ol]}=await client.query("INSERT INTO order_lines(order_id,product_id,quantity,unit_price,line_total) VALUES($1,$2,$3,$4,$5) RETURNING id",[ord.id,pid,qty,unit,lineTotal]);
     let distributed=0;
     for(let i=0;i<takes.length;i++){const t=takes[i],share=i===takes.length-1?Math.round((lineTotal-distributed)*100)/100:Math.round((lineTotal/takes.length)*100)/100;distributed+=share;
      await client.query("INSERT INTO allocations(order_line_id,employee_id,product_id,quantity,revenue_share) VALUES($1,$2,$3,$4,$5)",[ol.id,t.employee_id,pid,t.quantity,share]);
     }
    }
    await client.query("UPDATE orders SET total=$1 WHERE id=$2",[Math.round(total*100)/100,ord.id]);await client.query("COMMIT");return json({ok:true,order_id:ord.id,total});
   }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(req.method==="GET" && action==="corrections"){
   const [contributions,lines,audit]=await Promise.all([
    db.sql`SELECT c.id,c.employee_id,c.product_id,c.quantity,c.note,c.source,c.created_at,e.first_name,e.last_name,p.name product
      FROM contributions c JOIN employees e ON e.id=c.employee_id JOIN products p ON p.id=c.product_id ORDER BY c.created_at DESC,c.id DESC`,
    db.sql`SELECT l.id,l.order_id,l.product_id,l.quantity,l.unit_price,l.line_total,o.customer,o.order_date,p.name product
      FROM order_lines l JOIN orders o ON o.id=l.order_id JOIN products p ON p.id=l.product_id ORDER BY o.id DESC,l.id DESC`,
    db.sql`SELECT id,entity_type,entity_id,old_quantity,new_quantity,note,changed_at FROM correction_log ORDER BY changed_at DESC LIMIT 100`
   ]);
   return json({contributions,lines,audit});
  }
  if(req.method==="POST" && action==="edit-contribution"){
   const b=await req.json(),id=Number(b.id),q=Number(b.quantity);
   if(!Number.isInteger(id)||id<=0||!(q>0)||!Number.isFinite(q))return json({error:"Identifiant ou quantité invalide."},400);
   const client=await db.pool.connect();
   try{
    await client.query("BEGIN");
    const {rows:[old]}=await client.query("SELECT * FROM contributions WHERE id=$1 FOR UPDATE",[id]);
    if(!old)throw new Error("Apport introuvable.");
    const {rows:[used]}=await client.query("SELECT COALESCE(SUM(quantity),0) qty FROM allocations WHERE employee_id=$1 AND product_id=$2",[old.employee_id,old.product_id]);
    if(q+0.00001<Number(used.qty))throw new Error(`Impossible : ${used.qty} unité(s) de cet apport sont déjà affectées à des commandes. Corrige d'abord les commandes concernées.`);
    await client.query("UPDATE contributions SET quantity=$1 WHERE id=$2",[q,id]);
    await client.query("INSERT INTO correction_log(entity_type,entity_id,old_quantity,new_quantity,note) VALUES('contribution',$1,$2,$3,$4)",[id,old.quantity,q,(b.note||"Correction d'apport").slice(0,500)]);
    await client.query("COMMIT");return json({ok:true});
   }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(req.method==="POST" && action==="edit-order-line"){
   const b=await req.json(),id=Number(b.id),q=Number(b.quantity);
   if(!Number.isInteger(id)||id<=0||!(q>0)||!Number.isFinite(q))return json({error:"Identifiant ou quantité invalide."},400);
   const client=await db.pool.connect();
   try{
    await client.query("BEGIN");
    const {rows:[line]}=await client.query("SELECT l.*,o.id order_id FROM order_lines l JOIN orders o ON o.id=l.order_id WHERE l.id=$1 FOR UPDATE OF l,o",[id]);
    if(!line)throw new Error("Ligne de commande introuvable.");
    const {rows:holders}=await client.query(`SELECT e.id employee_id,
      COALESCE(c.qty,0)-COALESCE(a.qty,0) available
      FROM employees e
      LEFT JOIN (SELECT employee_id,SUM(quantity) qty FROM contributions WHERE product_id=$1 GROUP BY employee_id)c ON c.employee_id=e.id
      LEFT JOIN (SELECT employee_id,SUM(quantity) qty FROM allocations WHERE product_id=$1 AND order_line_id<>$2 GROUP BY employee_id)a ON a.employee_id=e.id
      WHERE e.active=TRUE AND COALESCE(c.qty,0)-COALESCE(a.qty,0)>0 ORDER BY e.id FOR UPDATE OF e`,[line.product_id,id]);
    const sum=holders.reduce((v,x)=>v+Number(x.available),0);
    if(sum+0.00001<q)throw new Error(`Stock insuffisant : ${sum} disponible(s), ${q} demandé(s). La commande n'a pas été modifiée.`);
    const oldQty=Number(line.quantity);
    await client.query("DELETE FROM allocations WHERE order_line_id=$1",[id]);
    let left=q;const takes=holders.map((h,i)=>{const v=i===holders.length-1?left:Math.min(left,Math.round(q*Number(h.available)/sum*100)/100);left=Math.round((left-v)*100)/100;return {employee_id:h.employee_id,quantity:v};}).filter(x=>x.quantity>0);
    if(left>0){if(!takes.length)throw new Error("Répartition du stock impossible.");takes[takes.length-1].quantity=Math.round((takes[takes.length-1].quantity+left)*100)/100;}
    const lineTotal=Math.round(q*Number(line.unit_price)*100)/100;
    await client.query("UPDATE order_lines SET quantity=$1,line_total=$2 WHERE id=$3",[q,lineTotal,id]);
    let distributed=0;
    for(let i=0;i<takes.length;i++){
      const t=takes[i],share=i===takes.length-1?Math.round((lineTotal-distributed)*100)/100:Math.round((lineTotal/takes.length)*100)/100;distributed+=share;
      await client.query("INSERT INTO allocations(order_line_id,employee_id,product_id,quantity,revenue_share) VALUES($1,$2,$3,$4,$5)",[id,t.employee_id,line.product_id,t.quantity,share]);
    }
    await client.query("UPDATE orders SET total=(SELECT COALESCE(SUM(line_total),0) FROM order_lines WHERE order_id=$1) WHERE id=$1",[line.order_id]);
    await client.query("INSERT INTO correction_log(entity_type,entity_id,old_quantity,new_quantity,note) VALUES('order_line',$1,$2,$3,$4)",[id,oldQty,q,(b.note||"Correction de commande").slice(0,500)]);
    await client.query("COMMIT");return json({ok:true,line_total:lineTotal});
   }catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  if(req.method==="GET" && action==="history"){
   const rows=await db.sql`SELECT o.id order_id,o.customer,o.order_date,o.total,p.name product,a.quantity,e.first_name,e.last_name,a.revenue_share
    FROM orders o JOIN order_lines l ON l.order_id=o.id JOIN products p ON p.id=l.product_id
    JOIN allocations a ON a.order_line_id=l.id JOIN employees e ON e.id=a.employee_id ORDER BY o.id DESC,a.id`;
   return json(rows);
  }
  if(req.method==="POST" && action==="price"){
   const b=await req.json(),v=Number(b.unit_price);if(!(v>=0))return json({error:"Prix invalide."},400);
   const rows=await db.sql`UPDATE products SET unit_price=${v} WHERE id=${b.id} RETURNING *`;return json(rows[0]);
  }
  if(req.method==="POST" && action==="import"){
   const b=await req.json();if(!Array.isArray(b.rows)||b.rows.length>1000)return json({error:"Import invalide (1000 lignes maximum)."},400);
   const employees=await db.sql`SELECT id,LOWER(TRIM(first_name||' '||last_name)) name FROM employees`;
   const products=await db.sql`SELECT id,LOWER(name) name FROM products`;
   const em=new Map(employees.map(x=>[x.name,Number(x.id)])),pr=new Map(products.map(x=>[x.name,Number(x.id)]));
   const client=await db.pool.connect();let count=0;
   try{await client.query("BEGIN");for(const r of b.rows){const eid=em.get(String(r.employee||"").trim().toLowerCase()),pid=pr.get(String(r.product||"").trim().toLowerCase()),q=Number(r.quantity);if(!eid||!pid||!(q>0))throw new Error("Ligne CSV invalide : vérifiez employé, produit et quantité.");await client.query("INSERT INTO contributions(employee_id,product_id,quantity,note,source) VALUES($1,$2,$3,'Import CSV','csv')",[eid,pid,q]);count++;}await client.query("COMMIT");return json({ok:true,count});}catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  return json({error:"Action inconnue."},404);
 }catch(e){return json({error:e.message||"Erreur serveur."},400);}
};
export const config={path:"/api"};
