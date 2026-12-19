const URL0=Deno.env.get("SUPABASE_URL")!,SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,ANON=Deno.env.get("SUPABASE_ANON_KEY")!;
const cors={"Access-Control-Allow-Origin":"https://juscelinosr.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
async function db(path:string,method="GET",body?:unknown){const r=await fetch(URL0+"/rest/v1/"+path,{method,headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json",Prefer:"return=representation"},body:body===undefined?undefined:JSON.stringify(body)});if(!r.ok)throw Error("Database failure");return await r.json();}
const slim=(q:any)=>({id:q.id,revision:q.revision,decision:q.decision,decided_at:q.decided_at,expires_at:q.expires_at,superseded_at:q.superseded_at});
const str=(x:any,n:number)=>typeof x==="string"?x.trim().slice(0,n):"";
function snapshot(s:any){if(!s||!Array.isArray(s.items)||!s.items.length||s.items.length>100)throw Error("invalid");let sum=0;const items=s.items.map((i:any)=>{const cents=i.cents;if(!Number.isSafeInteger(cents)||cents<0||cents>100000000)throw Error("invalid");sum+=cents;const part=str(i.part,120),procedure=str(i.procedure,120);if(!part||!procedure)throw Error("invalid");return {part,procedure,damage:str(i.damage,120),cents}});const shop=str(s.shop,120),vehicle=str(s.vehicle,120),plate=str(s.plate,12);if(!shop||!vehicle||!plate)throw Error("invalid");return {shop,vehicle,plate,items,total_cents:sum};}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});if(req.method!=="POST")return reply({error:"Método não permitido."},405);
 try {const raw=await req.text();if(raw.length>50000)return reply({error:"Dados muito grandes."},413);const b=JSON.parse(raw);
 if(b.action==="view"||b.action==="decide"){
 if(typeof b.token!=="string"||!/^[a-f0-9]{64}$/.test(b.token))return reply({error:"Link inválido."},404);
 const h=await hash(b.token);const [q]=await db("quote_approvals?token_hash=eq."+h+"&limit=1");if(!q)return reply({error:"Link inválido."},404);
 if(q.superseded_at)return reply({error:"Este orçamento foi substituído. Solicite o novo link à oficina."},410);
 if(new Date(q.expires_at)<=new Date())return reply({error:"Link expirado. Solicite novo orçamento à oficina."},410);
 if(b.action==="view")return reply({...slim(q),order_id:q.order_id,snapshot:q.snapshot});
 if(!["approved","revision_requested"].includes(b.decision))return reply({error:"Escolha inválida."},400);
 if(q.decision!=="pending")return reply({...slim(q),order_id:q.order_id,snapshot:q.snapshot});
 const rows=await db("quote_approvals?id=eq."+q.id+"&decision=eq.pending&superseded_at=is.null&expires_at=gt."+encodeURIComponent(new Date().toISOString()),"PATCH",{decision:b.decision,decided_at:new Date().toISOString()});
 if(!rows.length)return reply({error:"Orçamento atualizado ou já respondido. Reabra o link."},409);
 return reply({...slim(rows[0]),order_id:q.order_id,snapshot:q.snapshot});
 }
 const auth=req.headers.get("Authorization");if(!auth?.startsWith("Bearer "))return reply({error:"Entre na conta da oficina."},401);
 const ur=await fetch(URL0+"/auth/v1/user",{headers:{apikey:ANON,Authorization:auth}});if(!ur.ok)return reply({error:"Sessão expirada. Entre novamente."},401);
 const u=await ur.json();if(!u.id||!u.email_confirmed_at||!u.email)return reply({error:"Conta não autorizada para este MVP."},403);
 const allowed=await db("workshop_access?email=eq."+encodeURIComponent(u.email.toLowerCase())+"&limit=1");if(!allowed.length)return reply({error:"Conta não autorizada para este MVP."},403);
 const order=str(b.order_id,80);if(!order)return reply({error:"OS inválida."},400);
 if(b.action==="status"){const [q]=await db("quote_approvals?owner_id=eq."+u.id+"&order_id=eq."+encodeURIComponent(order)+"&superseded_at=is.null&limit=1");return reply(q?slim(q):{decision:"unpublished"});}
 if(b.action==="revoke"){await db("quote_approvals?owner_id=eq."+u.id+"&order_id=eq."+encodeURIComponent(order)+"&superseded_at=is.null","PATCH",{superseded_at:new Date().toISOString()});return reply({decision:"unpublished"});}
 if(b.action==="publish"){
 let s;try{s=snapshot(b.snapshot)}catch{return reply({error:"Confira os serviços e valores do orçamento."},400)}
 const token=random();const q=await db("rpc/publish_workshop_quote","POST",{p_owner:u.id,p_order:order,p_hash:await hash(token),p_snapshot:s});const row=Array.isArray(q)?q[0]:q;if(!row?.id)throw Error("publish failed");return reply({...slim(row),token});}
 return reply({error:"Ação inválida."},400);
 } catch(e){console.error("workshop quote request failed",e instanceof Error?e.message:"unknown");return reply({error:"Não foi possível concluir. Tente novamente."},500);}
});