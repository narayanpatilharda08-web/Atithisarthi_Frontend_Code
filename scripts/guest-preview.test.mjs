import test from "node:test";
import assert from "node:assert/strict";
import preview from "./guest-preview.mjs";

test("sharing pages use only the exact resolved guest site and escaped saved metadata",async t=>{
  const origin="https://fixture.servehotels.xyz";
  const api="https://example.up.railway.app/api";
  const calls=[];
  const hotel={hotel_slug:"restaurant",hotel_name:"Test cafe",hero:{backgroundImageUrl:"javascript:bad"},
    theme:{seo:{menu:{title:'Menu <test> "fresh"',description:"Seasonal",image:"https://images.example/thumb.jpeg"}},sections:{rooms:false}}};
  const env={ASSETS:{fetch:async u=>typeof u==="string"?Response.json({config:{apiBaseUrl:api}}):new Response("Existing asset")}};
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    calls.push(url);
    assert.equal(options.headers.Origin,origin);
    assert.equal(options.headers.Cookie,undefined);
    assert.equal(options.redirect,"manual");
    return Response.json({hotel:url.includes("/tenant/resolve")?{slug:"restaurant"}:hotel});
  });
  const run=(path,method="GET")=>preview.fetch(new Request(origin+path,{method,headers:{Cookie:"private"}}),env);
  const plain=await run("/staff-orders");
  assert.equal(await plain.text(),"Existing asset");assert.equal(calls.length,0);
  const result=await run("/share/menu?hotel=other");
  assert.equal(result.status,200);
  const body=await result.text();
  assert.deepEqual(calls,[api+"/tenant/resolve?host=fixture.servehotels.xyz",api+"/public/hotel/restaurant"]);
  assert(body.includes("Menu &lt;test&gt; &quot;fresh&quot;"));assert(body.includes('property="og:image" content="https://images.example/thumb.jpeg"'));
  assert(body.includes('content="0;url='+origin+'/menu"'));assert(!body.includes("private"));
  assert(!(await (await run("/share/home")).text()).includes("javascript:"));
  assert.equal((await run("/share/rooms")).status,404);
  assert.equal((await run("/share/home","POST")).status,404);
  assert.equal((await preview.fetch(new Request("https://www.servehotels.xyz/share/home"),env)).status,404);
  hotel.hotel_slug="other";
  assert.equal((await run("/share/home")).status,404);
  globalThis.fetch.mock.mockImplementation(async()=>Response.redirect("https://other.invalid/"));
  assert.equal((await run("/share/home")).status,404);
});
