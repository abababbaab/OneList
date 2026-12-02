import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from './db.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.join(__dirname, '../client/dist');

const app=express();
const PORT=Number(process.env.PORT||4000);
const ORIGIN=process.env.CLIENT_ORIGIN||'http://localhost:5173';
const SECRET=process.env.JWT_SECRET;
if(!SECRET || SECRET.length<32) throw new Error('Set JWT_SECRET (32+ characters) in server/.env');
app.use(cors({origin:ORIGIN,credentials:true}));
app.use(express.json({limit:'30kb'}));
app.use(cookieParser());
// For browser state-changing requests, require the expected frontend Origin.
app.use((req,res,next)=>{
 if(!['GET','HEAD','OPTIONS'].includes(req.method) && req.get('origin') && req.get('origin')!==ORIGIN)
   return res.status(403).json({error:'Invalid request origin'});
 next();
});
const wrap=fn=>(req,res,next)=>{try{fn(req,res,next)}catch(e){next(e)}};
const fail=(res,message,status=400)=>res.status(status).json({error:message});
const str=(v,max=120)=>typeof v==='string'?v.trim().slice(0,max):'';
const int=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):null;
const validEmail=s=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const userView=u=>({id:u.id,username:u.username,email:u.email});
function auth(req,res,next){
 try { const token=req.cookies.onelist_session; if(!token) return fail(res,'Please log in',401);
  req.user=jwt.verify(token,SECRET,{algorithms:['HS256']}); next(); }
 catch{return fail(res,'Session expired. Log in again.',401)}
}
function member(groupId,userId){return db.prepare('SELECT role FROM family_group_members WHERE family_group_id=? AND user_id=?').get(groupId,userId)}
function authorize(req,res,groupId,allowed=['owner','admin','member']){
 const m=member(groupId,req.user.id);
 if(!m||!allowed.includes(m.role)){fail(res,'You do not have permission for this group',403);return false}return true;
}
function listFor(id){return db.prepare('SELECT * FROM shop_list WHERE id=?').get(id)}
function itemFor(id){return db.prepare('SELECT * FROM items WHERE id=?').get(id)}
function categoryFor(id){return db.prepare('SELECT * FROM category WHERE id=?').get(id)}
function groupFor(id){return db.prepare('SELECT * FROM family_groups WHERE id=?').get(id)}
function session(res,user){const token=jwt.sign({id:user.id,username:user.username},SECRET,{expiresIn:'12h'});
 res.cookie('onelist_session',token,{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:12*60*60*1000,path:'/'});
 res.json({user:userView(user)});
}
app.get('/api/health',(_,res)=>res.json({status:'ok'}));
app.post('/api/auth/register',wrap((req,res)=>{
 const username=str(req.body.username,40),email=str(req.body.email,160).toLowerCase(),password=req.body.password;
 if(username.length<3||!validEmail(email)||typeof password!=='string'||password.length<8||password.length>128)return fail(res,'Username (3+), valid email, and password (8–128 characters) required');
 if(db.prepare('SELECT 1 FROM users WHERE username=?').get(username))return fail(res,'Username taken',409);
 if(db.prepare('SELECT 1 FROM users WHERE email=?').get(email))return fail(res,'Email already in use',409);
 const result=db.prepare('INSERT INTO users(username,email,password_hash) VALUES(?,?,?)').run(username,email,bcrypt.hashSync(password,12));
 session(res,{id:result.lastInsertRowid,username,email});
}));
app.post('/api/auth/login',wrap((req,res)=>{
 const username=str(req.body.username,160),password=req.body.password;
 const u=db.prepare('SELECT * FROM users WHERE username=? OR email=?').get(username,username);
 if(!u||typeof password!=='string'||!bcrypt.compareSync(password,u.password_hash))return fail(res,'Invalid login credentials',401);
 session(res,u);
}));
app.post('/api/auth/logout',(_req,res)=>{res.clearCookie('onelist_session',{path:'/'});res.json({ok:true})});
app.get('/api/auth/me',auth,wrap((req,res)=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);if(!u)return fail(res,'User not found',401);res.json({user:userView(u)})}));
app.patch('/api/auth/password',auth,wrap((req,res)=>{
 const u=db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
 if(!bcrypt.compareSync(req.body.currentPassword||'',u.password_hash))return fail(res,'Current password incorrect',403);
 if(typeof req.body.newPassword!=='string'||req.body.newPassword.length<8||req.body.newPassword.length>128)return fail(res,'New password must be 8–128 characters');
 db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(req.body.newPassword,12),u.id);res.json({ok:true});
}));
app.use('/api',auth);
// Groups
app.get('/api/groups',wrap((req,res)=>res.json(db.prepare(`SELECT g.*,m.role,(SELECT COUNT(*) FROM family_group_members x WHERE x.family_group_id=g.id) AS member_count FROM family_groups g JOIN family_group_members m ON m.family_group_id=g.id WHERE m.user_id=? ORDER BY g.id DESC`).all(req.user.id))));
app.post('/api/groups',wrap((req,res)=>{
 const name=str(req.body.name);if(!name)return fail(res,'Group name required');
 const id=db.transaction(()=>{const r=db.prepare('INSERT INTO family_groups(name,created_by) VALUES(?,?)').run(name,req.user.id);db.prepare("INSERT INTO family_group_members(family_group_id,user_id,role) VALUES(?,?,'owner')").run(r.lastInsertRowid,req.user.id);return r.lastInsertRowid})();res.status(201).json({id});
}));
app.patch('/api/groups/:gid',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid,['owner','admin']))return;const name=str(req.body.name);if(!name)return fail(res,'Group name required');db.prepare('UPDATE family_groups SET name=? WHERE id=?').run(name,gid);res.json({ok:true})}));
app.delete('/api/groups/:gid',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid,['owner']))return;db.prepare('DELETE FROM family_groups WHERE id=?').run(gid);res.json({ok:true})}));
app.get('/api/groups/:gid/members',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid))return;res.json(db.prepare('SELECT u.id,u.username,u.email,m.role FROM family_group_members m JOIN users u ON u.id=m.user_id WHERE m.family_group_id=? ORDER BY m.role,u.username').all(gid))}));
app.post('/api/groups/:gid/members',wrap((req,res)=>{
 const gid=int(req.params.gid);if(!authorize(req,res,gid,['owner','admin']))return;
 const u=db.prepare('SELECT id FROM users WHERE username=?').get(str(req.body.username,40));if(!u)return fail(res,'That username does not exist',404);
 if(member(gid,u.id))return fail(res,'User is already in this group',409);
 db.prepare("INSERT INTO family_group_members(family_group_id,user_id,role) VALUES(?,?,'member')").run(gid,u.id);res.status(201).json({ok:true});
}));
app.patch('/api/groups/:gid/members/:uid',wrap((req,res)=>{
 const gid=int(req.params.gid),uid=int(req.params.uid),role=req.body.role;
 if(!authorize(req,res,gid,['owner']))return;
 const target=member(gid,uid);if(!target)return fail(res,'Member not found',404);
 if(target.role==='owner')return fail(res,'Cannot change owner role');
 if(!['admin','member'].includes(role))return fail(res,'Invalid role');
 db.prepare('UPDATE family_group_members SET role=? WHERE family_group_id=? AND user_id=?').run(role,gid,uid);res.json({ok:true});
}));
app.delete('/api/groups/:gid/members/:uid',wrap((req,res)=>{
 const gid=int(req.params.gid),uid=int(req.params.uid),actor=member(gid,req.user.id),target=member(gid,uid);
 if(!actor||!target)return fail(res,'Member not found',404);
 if(target.role==='owner')return fail(res,'Cannot remove group owner');
 if(req.user.id!==uid && actor.role!=='owner' && !(actor.role==='admin'&&target.role==='member'))return fail(res,'Permission denied',403);
 db.prepare('DELETE FROM family_group_members WHERE family_group_id=? AND user_id=?').run(gid,uid);res.json({ok:true});
}));
// Lists
app.get('/api/groups/:gid/lists',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid))return;res.json(db.prepare('SELECT * FROM shop_list WHERE family_group_id=? ORDER BY id DESC').all(gid))}));
app.post('/api/groups/:gid/lists',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid))return;const name=str(req.body.name);if(!name)return fail(res,'List name required');const r=db.prepare('INSERT INTO shop_list(family_group_id,name) VALUES(?,?)').run(gid,name);res.status(201).json({id:r.lastInsertRowid})}));
app.patch('/api/lists/:lid',wrap((req,res)=>{const l=listFor(int(req.params.lid));if(!l)return fail(res,'List not found',404);if(!authorize(req,res,l.family_group_id,['owner','admin']))return;const name=str(req.body.name);if(!name)return fail(res,'List name required');db.prepare('UPDATE shop_list SET name=? WHERE id=?').run(name,l.id);res.json({ok:true})}));
app.delete('/api/lists/:lid',wrap((req,res)=>{const l=listFor(int(req.params.lid));if(!l)return fail(res,'List not found',404);if(!authorize(req,res,l.family_group_id,['owner','admin']))return;db.prepare('DELETE FROM shop_list WHERE id=?').run(l.id);res.json({ok:true})}));
// Categories
app.get('/api/groups/:gid/categories',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid))return;res.json(db.prepare('SELECT * FROM category WHERE family_group_id=? ORDER BY name').all(gid))}));
app.post('/api/groups/:gid/categories',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid,['owner','admin']))return;const name=str(req.body.name),aisle=str(req.body.aisle_number,30);if(!name)return fail(res,'Category name required');const r=db.prepare('INSERT INTO category(family_group_id,name,aisle_number) VALUES(?,?,?)').run(gid,name,aisle);res.status(201).json({id:r.lastInsertRowid})}));
app.patch('/api/categories/:cid',wrap((req,res)=>{const c=categoryFor(int(req.params.cid));if(!c)return fail(res,'Category not found',404);if(!authorize(req,res,c.family_group_id,['owner','admin']))return;const name=str(req.body.name),aisle=str(req.body.aisle_number,30);if(!name)return fail(res,'Category name required');db.prepare('UPDATE category SET name=?,aisle_number=? WHERE id=?').run(name,aisle,c.id);res.json({ok:true})}));
app.delete('/api/categories/:cid',wrap((req,res)=>{const c=categoryFor(int(req.params.cid));if(!c)return fail(res,'Category not found',404);if(!authorize(req,res,c.family_group_id,['owner','admin']))return;db.prepare('DELETE FROM category WHERE id=?').run(c.id);res.json({ok:true})}));
// Catalog items
app.get('/api/groups/:gid/items',wrap((req,res)=>{const gid=int(req.params.gid);if(!authorize(req,res,gid))return;res.json(db.prepare('SELECT i.*,c.name AS category_name,c.aisle_number FROM items i LEFT JOIN category c ON c.id=i.category_id WHERE i.family_group_id=? ORDER BY i.name').all(gid))}));
app.post('/api/groups/:gid/items',wrap((req,res)=>{
 const gid=int(req.params.gid);if(!authorize(req,res,gid))return;
 const name=str(req.body.name),unit=str(req.body.unit,30)||'each',categoryId=req.body.category_id?int(req.body.category_id):null,price=Number(req.body.price??0);
 if(!name||!Number.isFinite(price)||price<0)return fail(res,'Valid name and nonnegative price required');
 if(categoryId && categoryFor(categoryId)?.family_group_id!==gid)return fail(res,'Category must belong to group');
 const r=db.prepare('INSERT INTO items(family_group_id,name,unit,category_id,price) VALUES(?,?,?,?,?)').run(gid,name,unit,categoryId,price);res.status(201).json({id:r.lastInsertRowid});
}));
app.patch('/api/items/:iid',wrap((req,res)=>{
 const i=itemFor(int(req.params.iid));if(!i)return fail(res,'Item not found',404);if(!authorize(req,res,i.family_group_id))return;
 const name=str(req.body.name),unit=str(req.body.unit,30)||'each',categoryId=req.body.category_id?int(req.body.category_id):null,price=Number(req.body.price??0);
 if(!name||!Number.isFinite(price)||price<0)return fail(res,'Valid name and nonnegative price required');
 if(categoryId && categoryFor(categoryId)?.family_group_id!==i.family_group_id)return fail(res,'Category must belong to group');
 db.prepare('UPDATE items SET name=?,unit=?,category_id=?,price=? WHERE id=?').run(name,unit,categoryId,price,i.id);res.json({ok:true});
}));
app.delete('/api/items/:iid',wrap((req,res)=>{const i=itemFor(int(req.params.iid));if(!i)return fail(res,'Item not found',404);if(!authorize(req,res,i.family_group_id,['owner','admin']))return;db.prepare('DELETE FROM items WHERE id=?').run(i.id);res.json({ok:true})}));
// Shopping list item operations
app.get('/api/lists/:lid/items',wrap((req,res)=>{const l=listFor(int(req.params.lid));if(!l)return fail(res,'List not found',404);if(!authorize(req,res,l.family_group_id))return;res.json(db.prepare(`SELECT li.shop_list_id,li.item_id,li.quantity,li.is_purchased,i.name,i.unit,i.price,c.name AS category_name,c.aisle_number FROM shop_list_items li JOIN items i ON i.id=li.item_id LEFT JOIN category c ON c.id=i.category_id WHERE li.shop_list_id=? ORDER BY li.is_purchased,c.name,i.name`).all(l.id))}));
app.post('/api/lists/:lid/items',wrap((req,res)=>{
 const l=listFor(int(req.params.lid));if(!l)return fail(res,'List not found',404);if(!authorize(req,res,l.family_group_id))return;
 const iid=int(req.body.item_id),i=itemFor(iid),qty=Number(req.body.quantity??1);
 if(!i||i.family_group_id!==l.family_group_id)return fail(res,'Item does not belong to this group');
 if(!Number.isFinite(qty)||qty<=0)return fail(res,'Quantity must be greater than zero');
 db.prepare('INSERT INTO shop_list_items(shop_list_id,item_id,quantity) VALUES(?,?,?) ON CONFLICT(shop_list_id,item_id) DO UPDATE SET quantity=excluded.quantity').run(l.id,iid,qty);res.status(201).json({ok:true});
}));
app.patch('/api/lists/:lid/items/:iid',wrap((req,res)=>{
 const l=listFor(int(req.params.lid));if(!l)return fail(res,'List not found',404);if(!authorize(req,res,l.family_group_id))return;
 const iid=int(req.params.iid),existing=db.prepare('SELECT * FROM shop_list_items WHERE shop_list_id=? AND item_id=?').get(l.id,iid);
 if(!existing)return fail(res,'Item not on list',404);
 const qty=req.body.quantity===undefined?existing.quantity:Number(req.body.quantity),checked=req.body.is_purchased===undefined?existing.is_purchased:(req.body.is_purchased?1:0);
 if(!Number.isFinite(qty)||qty<=0)return fail(res,'Quantity must be greater than zero');
 db.prepare('UPDATE shop_list_items SET quantity=?,is_purchased=? WHERE shop_list_id=? AND item_id=?').run(qty,checked,l.id,iid);res.json({ok:true});
}));
app.delete('/api/lists/:lid/items/:iid',wrap((req,res)=>{const l=listFor(int(req.params.lid));if(!l)return fail(res,'List not found',404);if(!authorize(req,res,l.family_group_id))return;db.prepare('DELETE FROM shop_list_items WHERE shop_list_id=? AND item_id=?').run(l.id,int(req.params.iid));res.json({ok:true})}));
app.use(express.static(clientDist));
app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(clientDist, 'index.html')));

app.use((err,req,res,next)=>{
 if(err.code?.startsWith('SQLITE_CONSTRAINT'))return fail(res,'Duplicate or invalid database value',409);
 if(err instanceof SyntaxError && 'body' in err)return fail(res,'Invalid JSON');
 console.error(err);return fail(res,'Internal server error',500);
});
if(process.env.NODE_ENV!=='test')app.listen(PORT,()=>console.log(`OneList API running at http://localhost:${PORT}`));
export default app;
