// Local end-to-end checks against the running website, API and configured MySQL.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const mysql=require('mysql2/promise');
const load=require('./load-typescript.cjs');
const {FREE_SAMPLE}=load('src/lib/free-invitation.ts');
const {BASIC_SAMPLE}=load('src/lib/basic-invitation.ts');
const {STANDARD_SAMPLE}=load('src/lib/standard-invitation.ts');
const {PREMIUM_SAMPLE}=load('src/lib/premium-invitation.ts');
const base=process.env.QA_WEBSITE_URL||'http://localhost:3000';
const api=process.env.QA_API_URL||'http://localhost:3001/api/v1';
const jar=new Map();let checks=0,adminToken;
const tag=Date.now();const samples=[];
async function studio(plan,route,method='GET',body,cookies=jar,status=200){
  const res=await fetch(`${base}/api/${plan}/${route}`,{method,headers:{Origin:base,Cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join('; '),...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  for(const cookie of res.headers.getSetCookie()){const first=cookie.split(';')[0],index=first.indexOf('=');cookies.set(first.slice(0,index),first.slice(index+1));}
  const result=await res.json();assert.equal(res.status,status,`${plan}/${route}: ${JSON.stringify(result)}`);checks++;return result.data;
}
async function admin(route,method='GET',body,status=200){
  const res=await fetch(`${api}/admin${route}`,{method,headers:{Authorization:`Bearer ${adminToken}`,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const result=res.status===204?{}:await res.json();assert.equal(res.status,status,`${route}: ${JSON.stringify(result)}`);checks++;return result.data;
}
(async()=>{
  const host=process.env.DB_HOST||'127.0.0.1';
  const caPath=process.env.DB_SSL_CA;
  if(/\.tidbcloud\.com$/i.test(host)&&!caPath)throw new Error('DB_SSL_CA is required for TiDB Cloud connections.');
  const db=await mysql.createConnection({
    host,port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',
    password:process.env.DB_PASSWORD||'',database:process.env.DB_NAME||'wedora',
    ssl:caPath?{ca:fs.readFileSync(caPath),minVersion:'TLSv1.2',rejectUnauthorized:true,verifyIdentity:true}:undefined,
  });
  try{
    const login=await fetch(`${api}/admin/auth/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.com',password:'Admin@12345'})});
    const logged=await login.json();assert.equal(login.status,200);adminToken=logged.data.tokens.accessToken;
    const account=await studio('free','auth/login','POST',{email:'test@gmail.com',password:'Abc@1234'});
    assert.equal(account.session.user.email,'test@gmail.com');
    const customerId=account.session.user.id;
    for(const [plan,sample] of [['free',FREE_SAMPLE],['basic',BASIC_SAMPLE],['standard',STANDARD_SAMPLE],['premium',PREMIUM_SAMPLE]]){
      assert.equal((await studio(plan,'session')).user.email,'test@gmail.com');
      const current=await studio(plan,'studio');
      if(current.invitation)await admin(`/studios/${plan}/${current.invitation.id}`,'PATCH',{blocked:false});
      if(current.invitation?.published)await studio(plan,'unpublish','POST',{version:current.invitation.version});
      const details={...sample,brideName:`Sample ${plan} Bride`,groomName:'Sample Groom',weddingDate:'2099-12-20',rsvpDeadline:'2099-12-01'};
      if(plan==='standard')details.customSlug=`sample-standard-${tag}`;
      if(plan==='basic')details.couplePhoto='data:image/png;base64,'+fs.readFileSync('public/assets/evermore/opening-poster.png').toString('base64');
      if(plan==='premium'){
        details.passwordEnabled=true;
        // A valid silent WAV exceeds XAMPP's original 1 MiB packet limit.
        const wav=Buffer.alloc(44+44100*2*24);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
        const uploaded=await fetch(`${base}/api/premium/upload`,{method:'POST',headers:{Origin:base,'Content-Type':'audio/wav',Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; ')},body:wav});
        const result=await uploaded.json();assert.equal(uploaded.status,200,JSON.stringify(result));checks++;
        details.musicUrl=result.data.url;
        const ownerMedia=await fetch(base+result.data.url,{headers:{Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; '),Range:'bytes=0-99'}});
        assert.equal(ownerMedia.status,206);assert.equal((await ownerMedia.arrayBuffer()).byteLength,100);checks++;
        assert.equal((await fetch(base+result.data.url)).status,404);checks++;
      }
      const saved=await studio(plan,'invitation','PUT',{details,...(plan==='premium'?{password:'Guest@12345'}:{})});
      assert.ok(saved.invitation);
      const inv=saved.invitation;
      const prefix=plan==='free'?'studio':plan;
      const [rows]=await db.execute(`SELECT owner_id FROM ${prefix}_invitations WHERE id=?`,[inv.id]);
      assert.equal(rows[0].owner_id,customerId);
      await studio(plan,`public/${inv.slug}`,'GET',undefined,new Map(),404);
      await studio(plan,'publish','POST',{version:inv.version-1},jar,409);
      await studio(plan,'publish','POST',{version:inv.version});
      const guestJar=new Map();
      if(plan==='premium'){
        await studio(plan,`public/${inv.slug}`,'GET',undefined,guestJar,423);
        await studio(plan,`public/${inv.slug}/unlock`,'POST',{password:'wrong-password'},guestJar,401);
        await studio(plan,`public/${inv.slug}/unlock`,'POST',{password:'Guest@12345'},guestJar);
      }
      const published=await studio(plan,`public/${inv.slug}`,'GET',undefined,guestJar);
      assert.equal(published.details.brideName,details.brideName);
      const existingGuest=current.guests.find(g=>g.name.startsWith('Sample Personal Guest'));
      const added=existingGuest?current:await studio(plan,'guests','POST',{name:'Sample Personal Guest'});
      const guest=existingGuest||added.guests.find(g=>g.name==='Sample Personal Guest');assert.ok(guest);
      if(plan==='premium')await studio(plan,'guests','PATCH',{token:guest.token,tableId:'rose',group:'Family',notes:'Sample seating note'});
      const reply={attending:true,...(['standard','premium'].includes(plan)?{headCount:2,events:['wedding'],dietary:'Vegetarian',message:'Looking forward to it!',answers:{song:'A sample wedding song'}}:{})};
      const replied=await studio(plan,`public/${inv.slug}/rsvp?guest=${guest.token}`,'POST',reply,guestJar);
      assert.equal(replied.guest.status,'attending');
      if(plan==='premium'){
        const media=await fetch(base+details.musicUrl,{headers:{Cookie:[...guestJar].map(([k,v])=>`${k}=${v}`).join('; '),Range:'bytes=0-99'}});
        assert.equal(media.status,206);checks++;
        await studio(plan,'invitation','PUT',{details:{...details,seatingTables:details.seatingTables.map(t=>t.id==='rose'?{...t,capacity:1}:t)}},jar,409);
      }
      const detail=await admin(`/studios/${plan}/${inv.id}`);
      assert.equal(detail.customerId,customerId);assert.equal(detail.guests.find(g=>g.token===guest.token).status,'attending');
      if(plan==='premium'){
        const ticket=await studio(plan,'support','POST',{message:`Sample priority request ${tag}`});
        assert.ok(ticket.tickets.length);
        const updated=await admin(`/studios/${plan}/${inv.id}`);
        const t=updated.tickets.find(t=>t.message.includes(String(tag)));
        await admin(`/studios/premium/${inv.id}/support/${t.id}`,'PATCH',{status:'resolved'});
        assert.equal((await studio(plan,'studio')).tickets.find(item=>item.id===t.id)?.status,'resolved');
      }
      await admin(`/studios/${plan}/${inv.id}`,'PATCH',{details:{venueName:'Admin Sample Venue'},notes:'Sample QA admin notes'});
      assert.equal((await studio(plan,'studio')).invitation.details.venueName,'Admin Sample Venue');
      assert.equal((await studio(plan,`public/${inv.slug}`,'GET',undefined,guestJar)).details.venueName,details.venueName);
      await admin(`/studios/${plan}/${inv.id}`,'PATCH',{published:true});
      assert.equal((await studio(plan,`public/${inv.slug}`,'GET',undefined,guestJar)).details.venueName,'Admin Sample Venue');
      await admin(`/studios/${plan}/${inv.id}`,'PATCH',{blocked:true});
      await studio(plan,`public/${inv.slug}`,'GET',undefined,guestJar,404);
      const version=(await studio(plan,'studio')).invitation.version;
      await studio(plan,'publish','POST',{version},jar,403);
      await admin(`/studios/${plan}/${inv.id}`,'PATCH',{blocked:false,published:true});
      if(plan==='premium')await studio(plan,`public/${inv.slug}/unlock`,'POST',{password:'Guest@12345'},guestJar);
      await studio(plan,`public/${inv.slug}`,'GET',undefined,guestJar);
      samples.push({plan,id:inv.id,url:detail.inviteUrl});
      console.log(`PASS ${plan}: shared account, MySQL persistence, publication, RSVP, admin edit/block/unblock`);
    }
    const customer=await admin(`/customers/${customerId}`);assert.equal(customer.studioInvitations.length,4);
    const stats=await admin('/dashboard');assert.equal(stats.studios.length,4);assert.ok(stats.studios.every(s=>s.total>=1));
    const filtered=await admin(`/studios?customerId=${customerId}`);assert.equal(filtered.length,4);
    // Two separate owners cannot hijack a Standard URL through a MySQL upsert.
    const otherJar=new Map();const otherEmail=`studio-qa-${tag}@example.com`;
    const other=await studio('free','auth/register','POST',{email:otherEmail,password:'Studio@12345'},otherJar);
    assert.equal(other.session.user.email,otherEmail);
    await studio('standard','invitation','PUT',{details:{...STANDARD_SAMPLE,customSlug:`sample-standard-${tag}`}},otherJar,409);
    assert.equal((await admin(`/studios/standard/${samples.find(s=>s.plan==='standard').id}`)).customerId,customerId);
    const before=await studio('free','invitation','PUT',{details:{...FREE_SAMPLE,weddingDate:'2099-12-20',rsvpDeadline:'2099-12-01'}},otherJar);
    await studio('free','publish','POST',{version:before.invitation.version},otherJar);
    // Cross-process MySQL locking must enforce the ten-guest limit atomically.
    for(let i=0;i<9;i++)await studio('free','guests','POST',{name:`Capacity guest ${i}`},otherJar);
    const attempts=await Promise.allSettled(Array.from({length:4},(_,i)=>studio('free','guests','POST',{name:`Concurrent ${i}`},otherJar)));
    assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
    assert.ok(attempts.filter(r=>r.status==='rejected').every(r=>r.reason.actual===409));
    assert.equal((await studio('free','studio','GET',undefined,otherJar)).guests.length,10);
    await admin(`/studios/free/${before.invitation.id}`,'DELETE',undefined,204);
    assert.equal((await studio('free','studio','GET',undefined,otherJar)).invitation,null);
    await admin(`/customers/${other.session.user.id}`,'PATCH',{isActive:false});
    assert.equal((await studio('free','session','GET',undefined,otherJar)).user,null);
    fs.mkdirSync('.qa',{recursive:true});fs.writeFileSync('.qa/shared-mysql-results.json',JSON.stringify({checks,samples},null,2));
    console.log(`${checks} shared MySQL/API checks passed. All four sample plans belong to test@gmail.com.`);
  }finally{await db.end();}
})().catch(error=>{console.error(error);process.exitCode=1;});
