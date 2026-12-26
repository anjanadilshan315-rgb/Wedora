import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { findMany, findOne, pool } from '../../config/database';
import type { PoolConnection } from 'mysql2/promise';
import { AppError } from '../../common/errors/app-error';
import { PERMISSIONS } from '../../common/constants/permissions';
import { currentCustomer, requirePermission } from '../../common/middlewares/authorize';
import { validate } from '../../common/middlewares/validate';
import { sendNoContent, sendSuccess } from '../../common/utils/api-response';
import { buildPaginationMeta, paginationSchema, toLimitOffset } from '../../common/utils/pagination';

const plans = ['free','basic','standard','premium'] as const;
type Plan = typeof plans[number];
const prefixes: Record<Plan,string> = {free:'studio',basic:'basic',standard:'standard',premium:'premium'};
const paramsSchema = z.object({plan:z.enum(plans),id:z.uuid()});
const listSchema = paginationSchema.extend({plan:z.enum(plans).optional(),search:z.string().trim().max(100).optional(),customerId:z.coerce.number().int().positive().optional()});
const detailsSchema = z.object({
  groomName:z.string().trim().min(1).max(150).optional(),brideName:z.string().trim().min(1).max(150).optional(),
  weddingDate:z.iso.date().optional(),weddingTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  venueName:z.string().trim().min(1).max(150).optional(),venueAddress:z.string().trim().max(250).optional(),
  greetingMessage:z.string().trim().max(600).optional(),
});
const updateSchema = z.object({blocked:z.boolean().optional(),published:z.boolean().optional(),notes:z.string().max(5000).optional(),details:detailsSchema.optional()});
interface StudioRow {
  id:string; plan:Plan; owner_id:number; slug:string; draft_details:string; published_details:string|null;
  version:number; published_version:number|null; updated_at:string; admin_blocked:number; admin_notes:string|null;
  email:string; full_name:string; guest_count:number; attending_count:number; password_hash?:string|null;
}
function details(row: StudioRow) { return JSON.parse(row.draft_details) as Record<string,unknown>; }
function summary(row:StudioRow) {
  const draft=details(row);
  const route=row.plan==='free'?'celebrate':`celebrate/${row.plan}`;
  return {id:row.id,plan:row.plan,customerId:row.owner_id,email:row.email,customerName:row.full_name,
    groomName:draft.groomName,brideName:draft.brideName,weddingDate:draft.weddingDate,venueName:draft.venueName,
    published:row.published_details!==null,blocked:Boolean(row.admin_blocked),hasChanges:row.version!==row.published_version,
    guestCount:Number(row.guest_count),attendingCount:Number(row.attending_count),updatedAt:row.updated_at,
    inviteUrl:`${env.WEBSITE_URL.replace(/\/$/,'')}/${route}/${row.slug}`};
}
const select = (plan:Plan) => {
  const prefix=prefixes[plan];
  return `SELECT '${plan}' AS plan,i.*,c.email,CONCAT(c.first_name,' ',c.last_name) AS full_name,
    (SELECT COUNT(*) FROM ${prefix}_guests g WHERE g.invitation_id=i.id) AS guest_count,
    (SELECT COUNT(*) FROM ${prefix}_guests g WHERE g.invitation_id=i.id AND g.status='attending') AS attending_count
    FROM ${prefix}_invitations i JOIN customers c ON c.id=i.owner_id`;
};
async function get(plan:Plan,id:string) {
  const row=await findOne<StudioRow>(`${select(plan)} WHERE i.id=?`,[id]);
  if(!row) throw AppError.notFound('Studio invitation not found');
  return row;
}
async function write<T>(action:(connection:PoolConnection)=>Promise<T>) {
  const connection=await pool.getConnection();
  const lock=`${env.DB_NAME}:studios`;
  let locked=false;
  try {
    const rows=await findOne<{acquired:number}>('SELECT GET_LOCK(?,30) AS acquired',[lock],connection);
    if(Number(rows?.acquired)!==1) throw AppError.conflict('Studios are busy. Please retry.');
    locked=true;
    await connection.beginTransaction();
    const result=await action(connection);
    await connection.commit();
    return result;
  } catch(error) { await connection.rollback(); throw error; }
  finally { if(locked) await connection.query('SELECT RELEASE_LOCK(?)',[lock]); connection.release(); }
}
export async function studioStats() {
  const rows=await findMany<{plan:Plan;total:number;published:number;blocked:number}>(plans.map(plan=>`SELECT '${plan}' AS plan,COUNT(*) AS total,COALESCE(SUM(published_details IS NOT NULL),0) AS published,COALESCE(SUM(admin_blocked=1),0) AS blocked FROM ${prefixes[plan]}_invitations`).join(' UNION ALL '));
  return rows.map(row=>({...row,total:Number(row.total),published:Number(row.published),blocked:Number(row.blocked)}));
}
export async function listCustomerStudios(customerId:number) {
  const rows=(await Promise.all(plans.map(plan=>findMany<StudioRow>(`${select(plan)} WHERE i.owner_id=?`,[customerId])))).flat();
  return rows.map(summary);
}
export const studioRouter=Router();
export const customerStudioRouter=Router();
customerStudioRouter.get('/',async(req,res)=>{sendSuccess(res,await listCustomerStudios(currentCustomer(req).id));});
studioRouter.use(requirePermission(PERMISSIONS.INVITATIONS_VIEW));
studioRouter.get('/',validate({query:listSchema}),async(req,res)=>{
  const query=req.query as unknown as z.infer<typeof listSchema>;
  const [limit,offset]=toLimitOffset(query);
  // Tables are selected only from the fixed plan catalog, never user SQL.
  const selected=query.plan?[query.plan]:[...plans];
  const where:string[]=[]; const args:unknown[]=[];
  if(query.search){where.push("(c.email LIKE ? OR i.draft_details LIKE ?)");args.push(`%${query.search}%`,`%${query.search}%`);}
  if(query.customerId){where.push('i.owner_id=?');args.push(query.customerId);}
  const filter=where.length?` WHERE ${where.join(' AND ')}`:'';
  // The result set is bounded by one invitation per customer per plan.
  const rows=(await Promise.all(selected.map(plan=>findMany<StudioRow>(`${select(plan)}${filter}`,args)))).flat().sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
  sendSuccess(res,rows.slice(offset,offset+limit).map(summary),{meta:buildPaginationMeta(query,rows.length)});
});
studioRouter.get('/:plan/:id',validate({params:paramsSchema}),async(req,res)=>{
  const {plan,id}=req.params as z.infer<typeof paramsSchema>;
  const row=await get(plan,id);
  const guests=await findMany<Record<string,unknown>>(`SELECT * FROM ${prefixes[plan]}_guests WHERE invitation_id=? ORDER BY name`,[id]);
  const tickets=plan==='premium'?await findMany('SELECT id,message,status,created_at AS createdAt FROM premium_support WHERE owner_id=? ORDER BY created_at DESC',[row.owner_id]):[];
  sendSuccess(res,{...summary(row),details:details(row),notes:row.admin_notes??'',version:row.version,
    guests:guests.map(g=>({token:g.token,name:g.name,status:g.status,repliedAt:g.replied_at,reply:g.reply?JSON.parse(String(g.reply)):null,tableId:g.table_id??'',group:g.guest_group??'',notes:g.notes??''})),tickets});
});
studioRouter.patch('/:plan/:id',requirePermission(PERMISSIONS.INVITATIONS_UPDATE),validate({params:paramsSchema,body:updateSchema}),async(req,res)=>{
  const {plan,id}=req.params as z.infer<typeof paramsSchema>;
  const input=req.body as z.infer<typeof updateSchema>;
  await write(async connection=>{
    const row=await findOne<StudioRow>(`${select(plan)} WHERE i.id=?`,[id],connection);
    if(!row) throw AppError.notFound('Studio invitation not found');
    const draft:Record<string,unknown>={...details(row),...input.details};
    const blocked=input.blocked??Boolean(row.admin_blocked);
    if(input.published===true) {
      if(blocked) throw AppError.conflict('Unblock this invitation before publishing.');
      if(!draft.brideName||!draft.groomName||!draft.weddingDate||!draft.weddingTime||!draft.venueName) throw AppError.badRequest('Add couple names, wedding date, time and venue before publishing.');
      if(draft.rsvpDeadline&&String(draft.rsvpDeadline)>String(draft.weddingDate)) throw AppError.badRequest('The reply deadline must be on or before the wedding date.');
      if(Array.isArray(draft.events)&&draft.events.some((event:Record<string,unknown>)=>!event.date||!event.time||!event.venue)) throw AppError.badRequest('Complete each celebration before publishing.');
      if(plan==='premium'&&draft.passwordEnabled&&!row.password_hash) throw AppError.badRequest('The customer must save an invitation password before publishing.');
    }
    const version=row.version+(input.details?1:0);
    const published=blocked||input.published===false?null:input.published===true?JSON.stringify(draft):row.published_details;
    const publishedVersion=published===null?null:input.published===true?version:row.published_version;
    const passwordFields=plan==='premium'?`,published_password_hash=${published===null?'NULL':input.published===true?'password_hash':'published_password_hash'}`:'';
    await connection.query(`UPDATE ${prefixes[plan]}_invitations SET draft_details=?,version=?,published_details=?,published_version=?,admin_blocked=?,admin_notes=?,updated_at=?${passwordFields} WHERE id=?`,[JSON.stringify(draft),version,published,publishedVersion,blocked?1:0,input.notes??row.admin_notes,new Date().toISOString(),id]);
    if(blocked&&plan==='premium') await connection.query('DELETE FROM premium_access WHERE invitation_id=?',[id]);
  });
  sendSuccess(res,summary(await get(plan,id)),{message:'Studio invitation updated'});
});
studioRouter.patch('/premium/:id/support/:ticketId',requirePermission(PERMISSIONS.INVITATIONS_UPDATE),validate({params:z.object({id:z.uuid(),ticketId:z.uuid()}),body:z.object({status:z.enum(['priority-queued','in-progress','resolved'])})}),async(req,res)=>{
  const row=await get('premium',String(req.params.id));
  const ticket=await findOne('SELECT id FROM premium_support WHERE id=? AND owner_id=?',[req.params.ticketId,row.owner_id]);
  if(!ticket) throw AppError.notFound('Support request not found');
  await pool.query('UPDATE premium_support SET status=? WHERE id=? AND owner_id=?',[req.body.status,req.params.ticketId,row.owner_id]);
  sendSuccess(res,null,{message:'Support request updated'});
});
studioRouter.delete('/:plan/:id',requirePermission(PERMISSIONS.INVITATIONS_DELETE),validate({params:paramsSchema}),async(req,res)=>{
  const {plan,id}=req.params as z.infer<typeof paramsSchema>;
  await get(plan,id);
  await write(async connection=>{ await connection.query(`DELETE FROM ${prefixes[plan]}_invitations WHERE id=?`,[id]); });
  sendNoContent(res);
});
