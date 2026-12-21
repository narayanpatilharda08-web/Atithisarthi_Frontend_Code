// Static assets retain priority. Only the three dedicated sharing links use
// the existing public tenant resolver. No auth headers, cookies or query IDs travel upstream.
const paths={home:"/",menu:"/menu",rooms:"/rooms"};
const html=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const imageUrl=value=>{
  try{const url=new URL(value);return url.protocol==="https:"&&!url.username&&!url.password?url.href:"";}catch{return "";}
};
const unavailable=()=>new Response("Guest page unavailable",{status:404,headers:{"Cache-Control":"no-store"}});
export default {
  async fetch(request,env){
    const url=new URL(request.url),match=/^\/share\/(home|menu|rooms)\/?$/.exec(url.pathname);
    if(!match)return env.ASSETS.fetch(request);
    if(!["GET","HEAD"].includes(request.method)||url.protocol!=="https:"||
      /^(?:(?:www|admin|api|app|saas)\.)?servehotels\.xyz$/.test(url.hostname))return unavailable();
    const page=match[1],origin=url.origin;
    try{
      const manifest=await env.ASSETS.fetch(new URL("/_release-manifest.json",origin).href);
      if(!manifest.ok)return unavailable();
      const api=(await manifest.json()).config?.apiBaseUrl;
      if(!/^https:\/\/[a-z0-9-]+\.up\.railway\.app\/api$/.test(api))return unavailable();
      const signal=AbortSignal.timeout(6500);
      const read=async path=>{
        // Use manual redirects for the deployed compatibility date. Reject every 3xx via response.ok.
        const response=await fetch(api+path,{redirect:"manual",signal,headers:{Origin:origin,Accept:"application/json"}});
        if(!response.ok)return null;
        return (await response.json()).hotel;
      };
      const tenant=await read("/tenant/resolve?host="+encodeURIComponent(url.hostname));
      if(!tenant?.slug||!/^[a-z0-9-]{1,120}$/.test(tenant.slug))return unavailable();
      const hotel=await read("/public/hotel/"+tenant.slug);
      if(!hotel||hotel.hotel_slug!==tenant.slug||!hotel.hotel_name)return unavailable();
      if(page!=="home"&&hotel.theme?.sections?.[page]===false)return unavailable();
      const fields=hotel.theme?.seo?.[page]||{},destination=origin+paths[page];
      const title=fields.title||({home:hotel.hotel_name,rooms:"Rooms & Suites · "+hotel.hotel_name,menu:hotel.hotel_name+" | Full Menu"})[page];
      const desc=String(fields.description||hotel.footer?.description||hotel.tagline||title).slice(0,320);
      const image=imageUrl(fields.image)||imageUrl(hotel.hero?.backgroundImageUrl)||imageUrl(hotel.branding?.logoUrl);
      const tags={"og:type":"website","og:site_name":hotel.hotel_name,"og:title":title,"og:description":desc,
        "og:url":origin+"/share/"+page,"og:image":image,"twitter:card":image?"summary_large_image":"summary",
        "twitter:title":title,"twitter:description":desc,"twitter:image":image,description:desc,keywords:fields.keywords};
      const meta=Object.entries(tags).filter(([,v])=>v).map(([k,v])=>
        '<meta '+(k.startsWith("og:")?"property":"name")+'="'+k+'" content="'+html(v)+'">').join("\n");
      const body='<!doctype html><html><head><meta charset="utf-8"><title>'+html(title)+'</title>'+meta+
        '<link rel="canonical" href="'+html(destination)+'"><meta name="robots" content="noindex,follow">'+
        '<meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url='+html(destination)+'"></head>'+
        '<body><a href="'+html(destination)+'">'+html(title)+'</a></body></html>';
      return new Response(request.method==="HEAD"?null:body,{headers:{"Content-Type":"text/html; charset=utf-8",
        "Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}});
    }catch{return unavailable();}
  }
};
