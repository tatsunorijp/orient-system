import { expect, test } from "vitest";
import { z } from "zod";
import type { Bindings } from "../apps/api/src/env.ts";
import { categoryResponse, categoriesResponse } from "../packages/contracts/catalog.ts";
import { openapi } from "../packages/contracts/openapi.ts";
import { api, db, me, migrate, origin, server } from "./harness.ts";
import { admin, collection, deletion, failure, item, products, query, read, seed, send, staff, state, uuid } from "./categories-fixture.ts";

test("CAT-01/02/06 every role, key and origin on all five real routes", async () => {
  const id = await seed();
  const owner = await staff("owner");
  const user = await staff("user");
  for (const path of [collection, item(id)]) {
    for (const {cookie} of [owner, admin, user]) {
      const res = await send("GET",path,undefined,{cookie});
      expect(res.status).toBe(200);
      expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    }
    await failure(await send("GET",path,undefined,{cookie:""}),401,"UNAUTHENTICATED");
  }
  const before = await state();
  for (const [method,path,body] of [
    ["POST",collection,{name:"New"}],
    ["PATCH",item(id),{name:"Edited",expectedVersion:1}],
    ["DELETE",deletion(id),undefined],
  ] as const) {
    await failure(await send(method,path,body,{cookie:user.cookie,key:null}),403,"FORBIDDEN");
    await failure(await send(method,path,body,{cookie:""}),401,"UNAUTHENTICATED");
    await failure(await send(method,path,body,{from:origin+".invalid"}),403,"CSRF_INVALID");
    for (const key of [null,"", "invalid",uuid()+", "+uuid()]) {
      await failure(await send(method,path,body,{key}),400,key===null?"IDEMPOTENCY_KEY_REQUIRED":"INVALID_IDEMPOTENCY_KEY");
    }
  }
  expect(await state()).toEqual(before);
  const key = uuid();
  const created = await read(await send("POST",collection,{name:"Created"},{cookie:owner.cookie,key}),201);
  expect((await send("PATCH",item(created.id),{expectedVersion:1,name:"Updated"},owner)).status).toBe(200);
  expect((await send("DELETE",deletion(created.id,2),undefined,owner)).status).toBe(204);
  await failure(await send("POST",collection,{name:"Created"},{cookie:user.cookie,key}),403,"FORBIDDEN");
});

test("CAT-03 credentialed preflight grants the key only to the selected category method", async () => {
  const target = item(uuid());
  for (const [path,method,allow] of [
    [collection,"POST",true],[target,"PATCH",true],[target+"?expectedVersion=1","DELETE",true],
    [collection,"GET",false],[collection,"DELETE",false],[target,"GET",false],[target,"POST",false],
    [target,"PUT",false],[item("bad"),"PATCH",false],[me,"PATCH",false],
  ] as const) {
    const preflight = (from: string) => server.getWorker().fetch(api+path,{
      method:"OPTIONS", headers:{origin:from,"Access-Control-Request-Method":method,
        "Access-Control-Request-Headers":"content-type,idempotency-key"},
    });
    const res = await preflight(origin);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(res.headers.get("Access-Control-Allow-Headers")).toBe(allow?"Content-Type,Idempotency-Key":"Content-Type");
    if (allow) expect(res.headers.get("Access-Control-Allow-Methods")).toBe(method);
    const rejected = await preflight(origin+".invalid");
    expect(rejected.status).toBe(403);
    expect(rejected.headers.has("Access-Control-Allow-Origin")).toBe(false);
  }
});

test("CAT-04/05 strict wire inputs reject duplicates, unsupported media, malformed or oversized JSON and DELETE bodies without effects",async()=>{
  const id = await seed();
  const before = await state();
  const patch = {name:"New",expectedVersion:1};
  for (const q of ["q=", "q=+", "q=%CC%81", "q="+ "a".repeat(1001),"q=x&%71=y","offset=01","offset=1.2","offset=-1","offset=9007199254740992","limit=5","limit=10&limit=25","tenantId=x","status=menu"]) {
    await failure(await send("GET",collection+"?"+q),422,"VALIDATION_ERROR");
  }
  for (const [method,path,body] of [
    ["GET",item("bad")],["GET",item(id)+"?q=x"],
    ["POST",collection+"?offset=0",{name:"New"}],["POST",collection,{name:"New",actor:"admin"}],
    ["POST",collection,{name:"\u0300"}],["POST",collection,{name:"One\nTwo"}],
    ["POST",collection,'{"name":"a","n\\u0061me":"b"}'],
    ["PATCH",item("bad"),patch],["PATCH",item(id)+"?a=1",patch],["PATCH",item(id),{expectedVersion:1}],
    ["PATCH",item(id),{...patch,expectedVersion:"1"}],["PATCH",item(id),{...patch,sortOrder:1}],
    ["PATCH",item(id),'{"name":"n","expectedVersion":2,"expectedVersion":1}'],
    ["DELETE",deletion("bad")],["DELETE",deletion(id)+"&expectedVersion=1"],["DELETE",item(id)],
    ["DELETE",deletion(id)+"&id=x"],["DELETE",deletion(id,0)],["DELETE",deletion(id),{}],["DELETE",deletion(id)," "],
  ] as const) await failure(await send(method,path,body),422,"VALIDATION_ERROR");
  for(const [method,path] of [["POST",collection],["PATCH",item(id)]]){
    await failure(await send(method,path,"{"),400,"INVALID_JSON");
    await failure(await send(method,path,{}, {type:"text/plain"}),415,"UNSUPPORTED_MEDIA_TYPE");
  }
  for(const [method,path] of [["POST",collection],["PATCH",item(id)],["DELETE",deletion(id)]])
    await failure(await send(method,path,"x".repeat(8193)),413,"FILE_TOO_LARGE");
  expect(await state()).toEqual(before);
});

test("CAT-07 bundled Worker responses and wire schemas match the ten published operations", async () => {
  const paths = openapi.paths;
  const list = paths[collection];
  const detail = paths["/api/v1/admin/categories/{id}"];
  expect(Object.values(paths).flatMap(p=>Object.keys(p))).toHaveLength(10);
  expect(Object.keys(list).sort()).toEqual(["get","post"]);
  expect(Object.keys(detail).sort()).toEqual(["delete","get","patch"]);
  for(const op of [list.get,detail.get,list.post,detail.patch,detail.delete]){
    const keyed = op !== list.get && op !== detail.get;
    const header = op.parameters.find(p=>p.name==="Idempotency-Key");
    if(keyed) {
      expect(header).toMatchObject({in:"header",required:true,schema:{format:"uuid"}});
      expect(op.responses).toMatchObject({
        400:{description:expect.stringContaining("INVALID_IDEMPOTENCY_KEY")},
        403:{description:expect.stringContaining("FORBIDDEN")},
        409:{description:expect.stringContaining("IDEMPOTENCY_CONFLICT")},
      });
    } else expect(header).toBeUndefined();
    for(const status of [401,403,422,503]) expect(op.responses).toHaveProperty(String(status));
  }
  expect(list.get.parameters.slice(1).map(p=>p.schema)).toMatchObject([
    {type:"string"},{type:"string",default:"0"},{type:"string",enum:["10","25","50"],default:"25"},
  ]);
  expect(detail.delete.parameters.at(-1)).toMatchObject({name:"expectedVersion",required:true,schema:{type:"string"}});
  expect(detail.delete).not.toHaveProperty("requestBody");
  expect(detail.delete.responses[204]).not.toHaveProperty("content");
  const create = {name:"\t"+"a".repeat(100)+" "};
  const patch = {expectedVersion:1,description:"  New  "};
  for(const [operation,body] of [[list.post,create],[detail.patch,patch]] as const){
    const schema = z.fromJSONSchema(operation.requestBody.content["application/json"].schema);
    expect(schema.safeParse(body).success).toBe(true);
    expect(schema.safeParse({...body,id:uuid()}).success).toBe(false);
  }
  const fetch = (method:string,path:string,body?:unknown) => server.getWorker().fetch(api+path,{
    method, headers:{cookie:admin.cookie,origin,"content-type":"application/json",...(method==="GET"?{}:{"Idempotency-Key":uuid()})},
    body:JSON.stringify(body),
  });
  const checked = async (method:string,path:string,body:unknown,status:number,doc:typeof list.post.responses[201])=>{
    const res=await fetch(method,path,body);
    expect(res.status).toBe(status);
    for(const header of Object.keys(doc.headers)) expect(res.headers.has(header)).toBe(true);
    return z.fromJSONSchema(doc.content["application/json"].schema).parse(await res.json());
  };
  const {data} = categoryResponse.parse(await checked("POST",collection,create,201,list.post.responses[201]));
  await checked("GET",item(data.id),undefined,200,detail.get.responses[200]);
  await checked("GET",collection+"?limit=10",undefined,200,list.get.responses[200]);
  await checked("PATCH",item(data.id),patch,200,detail.patch.responses[200]);
  const removed = await fetch("DELETE",deletion(data.id,2));
  expect(removed.status).toBe(204);
  expect(removed.headers.has("content-type")).toBe(false);
  expect(await removed.text()).toBe("");
});

test("CAT-08 separate installation and no unrelated catalog endpoints", async()=>{
  const other = server.getWorker<Bindings>("other");
  const {DB} = await other.getEnv();
  await migrate(DB);
  const id = await seed();
  expect(await DB.prepare("SELECT * FROM categories").raw()).toEqual([]);
  const cross = await other.fetch("https://other.example.com"+item(id),{headers:{origin,cookie:admin.cookie}});
  expect(cross.status).toBe(401);
  for(const path of ["/api/v1/public/categories","/api/v1/admin/products","/api/v1/admin/menu","/api/v1/admin/media","/api/v1/admin/test-only"])
    await failure(await send("GET",path),404,"NOT_FOUND");
});

async function list(q?:string, page="") {
  const response = await send("GET",collection+"?"+(q===undefined?"":"q="+encodeURIComponent(q))+page);
  expect(response.status).toBe(200);
  return categoriesResponse.parse(await response.json());
}

test("CAT-09/10/11/14 literal normalized name search excludes descriptions and counts only active assigned products",async()=>{
  expect(await list()).toEqual({data:[],pagination:{offset:0,limit:25,total:0}});
  await failure(await send("GET",item(uuid())),404,"NOT_FOUND");
  const id = await seed("Café  50%_' 茶",900);
  const other = await seed("Meals",100,"Cafe  50%_' 茶");
  const gone = await seed("Cafe old");
  await query("UPDATE categories SET deleted_at=100 WHERE id=?",gone).run();
  await failure(await send("GET",item(gone)),404,"NOT_FOUND");
  const [a,b,c,d,,old] = await products(id,6);
  await products(null,2);
  await db.batch([
    query("INSERT INTO product_menu VALUES (?,1,1),(?,1,0),(?,0,1)",a,b,c),
    query("INSERT INTO product_inventory VALUES (?,1,'kg',0,0),(?,1,'g',1000,0)",b,d),
    query("UPDATE products SET deleted_at=100 WHERE id=?",old),
  ]);
  const row = await read(await send("GET",item(id.toUpperCase())));
  expect(row).toMatchObject({productCount:5,description:null});
  expect((await list()).data.map(p=>p.productCount)).toEqual([5,0]);
  for (const term of [" CAFE ", "CAFE\u0301", "É  5", "茶", "%","_", "'"]){
    expect(await list(term)).toEqual({data:[row],pagination:{offset:0,limit:25,total:1}});
  }
  for(const term of ["e 5","' OR 1=1 --","%_x"]) expect((await list(term)).pagination.total).toBe(0);
  await read(await send("PATCH",item(other),{description:"Tea",expectedVersion:1}));
  await read(await send("PATCH",item(id),{description:"Tea",expectedVersion:1}));
  expect((await list("tea")).pagination.total).toBe(0);
  expect((await list("cafe")).data.map(c=>c.id)).toEqual([id]);
});

test("CAT-12 exact filtered offset pages including empty pages, independent of menu position",async()=>{
  const names = Array.from({length:31},(_,i)=>"Tea "+String(i).padStart(2,"0"));
  await db.batch(names.map((name,i)=>query("INSERT INTO categories(id,name,normalized_name,sort_order,created_at,last_updated_at) VALUES(?,?,?,?,1,1)",uuid(),name,name.toLowerCase(),31-i)));
  await seed("Coffee");
  expect((await list()).data).toHaveLength(25);
  for(const [offset,limit] of [[0,10],[10,10],[25,25],[0,50],[Number.MAX_SAFE_INTEGER,10]]) {
    const result=await list("tea","&offset="+offset+"&limit="+limit);
    expect(result.data.map(c=>c.name)).toEqual(names.slice(offset,offset+limit));
    expect(result.pagination).toEqual({offset,limit,total:31});
  }
});
