"use strict";
// Local artifact construction only. Never loads dotenv, starts the app, contacts
// a provider, deploys, or changes the checked-in HTML/runtime policy.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),{isIP}=require("node:net");
const OWN_SOURCE=path.resolve(__dirname,".."),PROJECT_ROOT=fs.existsSync(path.join(OWN_SOURCE,"../backend"))?path.dirname(OWN_SOURCE):OWN_SOURCE,SCHEMA="TASK7_FRONTEND_RELEASE_CONFIG_V1",PAGE_SCHEMA="TASK7_FRONTEND_RELEASE_CONFIG_V2",MANIFEST="_release-manifest.json";
const PAGES=["admin.html","index.html","kitchen-display.html","menu.html","order-tracking.html","qr-order-status.html","rooms.html","staff-orders.html"];
// admin.html redirects to /saas/. Legacy verification scripts still read these locally.
const RETIRED_ADMIN_ASSETS=new Set(["css/admin.css","css/admin-login-branding.css","js/admin.js","js/admin-login-branding.js"]);
const POLICY_PAGES=new Set(["index.html","menu.html","admin.html","staff-orders.html","order-tracking.html"]);
const ASSET_DIRS=["css","data","img","js","vendor","saas"];
const POLICY_KEYS=["allowOrderWhatsAppFallbackOnSaveFailure","openWhatsAppAfterVerifiedOnlinePayment","roomCombinedCheckoutFrontendEnabled"];
const POLICY_META=["app-allow-order-whatsapp-fallback-on-save-failure","app-open-whatsapp-after-verified-online-payment","app-room-combined-checkout-frontend-enabled"];
const fail=code=>Object.assign(new Error(code),{code});
const hash=value=>crypto.createHash("sha256").update(value).digest("hex");
function exactKeys(value,keys){return value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).sort().join("\0")===[...keys].sort().join("\0");}
function within(base,target){const relative=path.relative(base,target);return!!relative&&!path.isAbsolute(relative)&&relative!==".."&&!relative.startsWith(".."+path.sep);}
function noLinks(base,target){
  if(target!==base&&!within(base,target))throw fail("TASK7_RELEASE_PATH_OUTSIDE_ROOT");
  let current=base;
  for(const name of ["",...path.relative(base,target).split(path.sep).filter(Boolean)]){
    if(name)current=path.join(current,name);
    if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())throw fail("TASK7_RELEASE_SYMLINK_DENIED");
  }
}
function validateConfig(input){
  const perPage=input?.schema===PAGE_SCHEMA;
  if(!exactKeys(input,["schema","environment","backendBaseUrl","apiBaseUrl","contactSheetUrl",perPage?"policiesByPage":"policies"])||![SCHEMA,PAGE_SCHEMA].includes(input.schema)||!["synthetic","test","production"].includes(input.environment))throw fail("TASK7_RELEASE_CONFIG_INVALID");
  if(perPage){
    if(!exactKeys(input.policiesByPage,PAGES)||PAGES.some(page=>!exactKeys(input.policiesByPage[page],POLICY_KEYS)||POLICY_KEYS.some(key=>typeof input.policiesByPage[page][key]!=="boolean"&&input.policiesByPage[page][key]!==""&&input.policiesByPage[page][key]!==null)))throw fail("TASK7_RELEASE_CONFIG_INVALID");
  }else if(!exactKeys(input.policies,POLICY_KEYS)||POLICY_KEYS.some(key=>typeof input.policies[key]!=="boolean"&&input.policies[key]!=="preserve"))throw fail("TASK7_RELEASE_CONFIG_INVALID");
  function url(value,{originOnly=false,empty=false}={}){
    if(empty&&value==="")return null;
    if(typeof value!=="string"||!value||value!==value.trim())throw fail("TASK7_RELEASE_URL_INVALID");
    let parsed;try{parsed=new URL(value);}catch{throw fail("TASK7_RELEASE_URL_INVALID");}
    if(parsed.protocol!=="https:"||parsed.username||parsed.password||parsed.search||parsed.hash||parsed.href!==value+(originOnly?"/":"")||(originOnly&&parsed.origin!==value))throw fail("TASK7_RELEASE_URL_INVALID");
    const synthetic=parsed.hostname==="localhost"||parsed.hostname.endsWith(".localhost")||parsed.hostname==="127.0.0.1"||parsed.hostname==="[::1]"||parsed.hostname.endsWith(".invalid");
    if(isIP(parsed.hostname.replace(/^\[|\]$/g,""))&&!synthetic)throw fail("TASK7_RELEASE_URL_INVALID");
    if((input.environment==="synthetic")!==synthetic)throw fail("TASK7_RELEASE_TARGET_ENVIRONMENT_MISMATCH");
    return parsed;
  }
  url(input.backendBaseUrl,{originOnly:true});
  url(input.apiBaseUrl);
  if(input.apiBaseUrl!==input.backendBaseUrl+"/api")throw fail("TASK7_RELEASE_MIXED_API_TARGET");
  url(input.contactSheetUrl,{empty:true});
  return{schema:input.schema,environment:input.environment,backendBaseUrl:input.backendBaseUrl,apiBaseUrl:input.apiBaseUrl,contactSheetUrl:input.contactSheetUrl,
    ...(perPage?{policiesByPage:Object.fromEntries(PAGES.map(page=>[page,Object.fromEntries(POLICY_KEYS.map(key=>[key,input.policiesByPage[page][key]]))]))}:{policies:Object.fromEntries(POLICY_KEYS.map(key=>[key,input.policies[key]]))})};
}
function replaceMeta(source,name,value,required,preserve=false){
  const pattern=new RegExp(`(<meta\\s+name="${name}"\\s+content=")([^"]*)("\\s*\\/?>)`,"ig");
  const matches=[...source.matchAll(pattern)];
  if(matches.length>1||(required&&matches.length!==1))throw fail("TASK7_RELEASE_META_CONTRACT_INVALID");
  if(!matches.length||preserve)return source;
  const escaped=String(value).replaceAll("&","&amp;").replaceAll('"',"&quot;");
  return source.replace(pattern,(_whole,prefix,_old,suffix)=>prefix+escaped+suffix);
}
// Version local script/style references with their source bytes. Resolve
// exclusively from the reviewed release list, never arbitrary HTML paths.
// Inline only fixed, reviewed release files. verifyRelease reproduces this
// transformation and hashes the actual delivered bytes on both platforms.
function inlineStartup(html, page, root, files) {
  function asset(name) {
    if (!files.includes(name)) throw fail("TASK7_STARTUP_FILE_MISSING");
    const text=fs.readFileSync(path.join(root,name),"utf8");
    if (/<\/(?:script|style)\b/i.test(text)) throw fail("TASK7_UNSAFE_INLINE_ASSET");
    return text;
  }
  function script(name) {
    return '<script data-bundled>'+asset(name)+'</script>';
  }
  if (page==="index.html" && html.includes("<!-- PUBLIC_RUNTIME -->")) {
    // Stream the platform entry and host lookup first. Hotel-only content
    // remains inert on www. Avoid blocking on four more CDN round trips.
    const resources=html.match(/<template id="hotelResources">[\s\S]*?<\/template>/)?.[0];
    if (resources && html.includes('<template id="publicHotelScripts">')) {
      const css=asset("css/style.css").replaceAll('url("../img/', 'url("img/');
      if (/url\(\s*["']?\.\.\//i.test(css)) throw fail("TASK7_UNRESOLVED_STYLE_PATH");
      const styles=resources.replace(/<link rel="stylesheet" href="css\/style\.css\?v=[a-f0-9]{16}" fetchpriority="high" \/>/,
        ()=>"<style>"+css+"</style>");
      if (styles===resources) throw fail("TASK7_STARTUP_FILE_MISSING");
      html=html.replace(resources,"")
        .replace("<!-- PUBLIC_RUNTIME -->",()=>"<!-- PUBLIC_RUNTIME -->\n"+styles)
        .replace(/<link rel="preload" as="(?:script|style)" href="(?:css\/style\.css|js\/(?:main|review-avatar|assistant-action-bridge)\.js)\?v=[a-f0-9]{16}"[^>]*>/g,"")
        .replace(/<script src="js\/(main|review-avatar|assistant-action-bridge)\.js\?v=[a-f0-9]{16}" defer><\/script>/g,
          (_,name)=>script("js/"+name+".js"));
    }
    return html.replace(/<script src="js\/(?:app-config|data-loader)\.js\?v=[a-f0-9]{16}" defer><\/script>/g,"")
      .replace("<!-- PUBLIC_RUNTIME -->",()=>script("js/app-config.js")+script("js/data-loader.js"));
  }
  if (page!=="saas/index.html" || !html.includes("./bootstrap.js?v=")) return html;
  // Inline at the end of the body so the complete DOM exists before startup.
  const modules=["saas/core.js"];
  // Unknown or changed metadata keeps the original packages. Only a reviewed
  // explicit off switch omits a module from this page's startup payload.
  if (!html.includes('<meta name="app-task8-domain-observation-enabled" content="false">')) modules.push("saas/domain-observation.js");
  if (!html.includes('<meta name="app-task8-provider-billing-enabled" content="false">')) modules.push("saas/provider-billing.js");
  const scripts=[...modules,"js/app-config.js","saas/bootstrap.js"].map(script).join("\n")+
    '\n<script>"use strict";if(window.workspaceConfigReady){\n'+asset("saas/workspace.js")+'\n}</script>';
  return html.replace(/<link rel="preload" [^>]+ as="script">/g,"")
    .replace(/<link rel="stylesheet" href="\.\/([a-z-]+\.css)\?v=[a-f0-9]{16}">/g,
      (_,name)=>"<style>"+asset("saas/"+name)+"</style>")
    .replace(/<script src="\.\/[a-z-]+\.js\?v=[a-f0-9]{16}" defer><\/script>/g,"")
    .replace("</body>",()=>scripts+"\n</body>");
}
function stamp(source,page,config,root,files){
  source=source.replace(/\b(src|href)="([^"?#]+\.(?:css|js))"/g,(tag,attr,link)=>{
    if(link.includes(":") || link.startsWith("/"))return tag;
    const name=path.posix.join(path.posix.dirname(page),link);
    if(!files.includes(name))return tag;
    const digest=hash(fs.readFileSync(path.join(root,name))).slice(0,16);
    return attr+'="'+link+'?v='+digest+'"';
  });
  let result=replaceMeta(source,"app-backend-base-url",config.backendBaseUrl,true);
  result=replaceMeta(result,"app-api-base-url",config.apiBaseUrl,true);
  if(config.backendBaseUrl.startsWith("https://")) {
    const origin = new URL(config.backendBaseUrl).origin;
    const publicLink = '<link rel="preconnect" crossorigin href="'+origin+'">';
    if (page === "staff-orders.html") {
      // Branding and the credentialed sign-in use different connection pools.
      // Start both handshakes before the large inline staff stylesheet.
      const loginLink = '<link rel="preconnect" crossorigin="use-credentials" href="'+origin+'">';
      result=result.replace(/<meta charset="UTF-8" \/>/i, tag=>tag+"\n  "+loginLink+"\n  "+publicLink);
    } else {
      result=result.replace("</head>","  "+publicLink+"\n</head>");
    }
  }
  if(page==="saas/index.html")return inlineStartup(result,page,root,files);
  result=replaceMeta(result,"app-contact-sheet-url",config.contactSheetUrl,page==="index.html");
  // A preserve policy still requires the reviewed tag contract, then retains
  // each page's exact value/markup. Blank values must not become false/defaults.
  POLICY_KEYS.forEach((key,index)=>{
    if(config.schema===PAGE_SCHEMA){
      const value=config.policiesByPage[page][key];
      if(value===null){if(new RegExp(`<meta\\s+name="${POLICY_META[index]}"\\s`,"i").test(result))throw fail("TASK7_RELEASE_ABSENT_POLICY_CHANGED");}
      else result=replaceMeta(result,POLICY_META[index],String(value),true);
    }else result=replaceMeta(result,POLICY_META[index],String(config.policies[key]),POLICY_PAGES.has(page),config.policies[key]==="preserve");
  });
  return inlineStartup(result,page,root,files);
}
// Apply these exclusions inside every public asset directory, including data/.
function privateName(name) {
  return name.startsWith(".") ||
    /^(?:node_modules|scripts|tests|dist|coverage|credentials.*|service[-_]?account.*|package(?:-lock)?\.json|Thumbs\.db)$/i.test(name) ||
    /(?:^|\.)(?:env|dev\.vars|map|log|key|pem|pfx|p12|pwd|dump|backup|bak)(?:\.|$)/i.test(name);
}

// A public filename alone is insufficient. Reject server settings copied into
// a public JS/JSON file or a rendered page. Never print the matched value.
function assertPublicContent(name, bytes) {
  if (name !== "_headers" && !/\.(?:html|css|m?js|json|svg|md)$/i.test(name)) return;
  const text = bytes.toString("utf8");
  const serverSetting = /\b(?:SUPABASE_SERVICE_ROLE_KEY|JWT_SECRET|ACCESS_TOKEN_SECRET|REFRESH_TOKEN_HMAC_SECRET|QR_CONTEXT_SIGNING_SECRET|RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|CLOUDFLARE_API_TOKEN|RAILWAY_TOKEN|DATABASE_URL|TENANT_DATABASE_URL|(?:NOTIFICATION_)?SMTP_PASS)\b/i;
  if (serverSetting.test(text) ||
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|postgres(?:ql)?:\/\/|\bsb_secret_[\w-]{20,}/i.test(text)) {
    throw fail("TASK7_RELEASE_PRIVATE_CONTENT");
  }
}
const publicExtension=name=>/\.(?:css|js|json|png|jpg|jpeg|jfif|webp|svg|gif|ico|avif|woff2?|ttf|eot|mp4|webm|pdf)$/i.test(name)||/\.LICENSE\.md$/i.test(name);
function sourceRoot(root){return fs.existsSync(path.join(root,"frontend"))?path.join(root,"frontend"):root;}
function sourceFiles(root){
  const source=sourceRoot(root);noLinks(root,source);
  const rootHtml=fs.readdirSync(source).filter(name=>name.endsWith(".html")).sort();
  if(rootHtml.join("\0")!==PAGES.join("\0"))throw fail("TASK7_RELEASE_PAGE_SCOPE_CHANGED");
  const files=[...PAGES,"_headers"];
  // One reviewed nested control-plane page shares admin.html's runtime metadata.
  // Keep the eight original root page/runtime-policy contracts unchanged.
  if(fs.existsSync(path.join(source,"saas"))){
    const page=path.join(source,"saas/index.html");noLinks(source,page);
    if(!fs.existsSync(page)||!fs.statSync(page).isFile())throw fail("TASK7_RELEASE_SAAS_PAGE_MISSING");
    files.push("saas/index.html");
  }
  function visit(directory){for(const entry of fs.readdirSync(path.join(source,directory),{withFileTypes:true})){
    const relative=path.join(directory,entry.name),absolute=path.join(source,relative);
    if(fs.lstatSync(absolute).isSymbolicLink())throw fail("TASK7_RELEASE_SYMLINK_DENIED");
    if(privateName(entry.name))continue;
    const assetPath=relative.replaceAll("\\","/");
    if (RETIRED_ADMIN_ASSETS.has(assetPath) || /^saas\/staging-signin\.(?:js|css)$/i.test(assetPath)) continue;
    const scanner=/^vendor\/menu-scan-v1\/(?:pdf(?:\.worker)?\.min\.mjs|(?:eng|hin)\.traineddata\.gz|(?:jbig2|openjpeg|qcms_bg)\.wasm|Foxit[A-Za-z]+\.pfb)$/.test(assetPath);
    const station=assetPath==="vendor/ServeHotels-Print-Station.zip";
    if(entry.isDirectory())visit(relative);else if(entry.isFile()&&(publicExtension(entry.name)||scanner||station))files.push(assetPath);
  }}
  for(const directory of ASSET_DIRS){const absolute=path.join(source,directory);if(fs.existsSync(absolute)){noLinks(source,absolute);visit(directory);}}
  for(const relative of files){const absolute=path.join(source,relative);noLinks(source,absolute);if(!fs.statSync(absolute).isFile())throw fail("TASK7_RELEASE_ASSET_NOT_REGULAR");}
  return files.sort();
}
function artifactDigest(files){return hash(files.map(file=>`${file.path}\0${file.outputSha256}\n`).join(""));}
function outputLocation(root,value){
  if(typeof value!=="string"||!value)throw fail("TASK7_RELEASE_OUTPUT_REQUIRED");
  const allowed=path.join(root,".cache/task7e/frontend"),target=path.resolve(root,value);
  if(!within(allowed,target))throw fail("TASK7_RELEASE_OUTPUT_OUTSIDE_AREA");
  noLinks(root,target);return{allowed,target};
}
function walkOutput(root){return fs.readdirSync(root,{withFileTypes:true}).flatMap(entry=>{
  const absolute=path.join(root,entry.name);if(fs.lstatSync(absolute).isSymbolicLink())throw fail("TASK7_RELEASE_SYMLINK_DENIED");
  return entry.isDirectory()?walkOutput(absolute).map(name=>entry.name+"/"+name):[entry.name];
}).sort();}
function buildRelease({configPath,outputPath},{projectRoot=PROJECT_ROOT}={}){
  const root=fs.realpathSync(projectRoot),{allowed,target}=outputLocation(root,outputPath);
  if(fs.existsSync(target))throw fail("TASK7_RELEASE_OUTPUT_ALREADY_EXISTS");
  const inputPath=path.resolve(root,configPath||"");
  if(!configPath||!inputPath.endsWith(".json")||!fs.lstatSync(inputPath).isFile()||fs.lstatSync(inputPath).isSymbolicLink()||fs.statSync(inputPath).size>65536)throw fail("TASK7_RELEASE_CONFIG_FILE_INVALID");
  const inputBytes=fs.readFileSync(inputPath);let input;try{input=JSON.parse(inputBytes.toString("utf8").replace(/^\uFEFF/,""));}catch{throw fail("TASK7_RELEASE_CONFIG_JSON_INVALID");}
  const config=validateConfig(input),files=sourceFiles(root),source=sourceRoot(root);
  fs.mkdirSync(allowed,{recursive:true});noLinks(root,allowed);fs.mkdirSync(path.dirname(target),{recursive:true});noLinks(root,path.dirname(target));
  const lock=target+".lock";let lockFd,staging;
  try{
    lockFd=fs.openSync(lock,"wx");if(fs.existsSync(target))throw fail("TASK7_RELEASE_OUTPUT_ALREADY_EXISTS");
    staging=fs.mkdtempSync(path.join(allowed,".stage-"));const entries=[];
    for(const relative of files){const original=fs.readFileSync(path.join(source,relative));
      const output=(PAGES.includes(relative)||relative==="saas/index.html")?Buffer.from(stamp(original.toString("utf8"),relative,config,source,files)):original;
      assertPublicContent(relative,output);
      const destination=path.join(staging,relative);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,output,{flag:"wx"});
      entries.push({path:relative,sourceBytes:original.length,sourceSha256:hash(original),outputBytes:output.length,outputSha256:hash(output)});
    }
    // Recheck originals after copying, so a concurrent editor cannot be silently
    // represented by a mixture of old and new source bytes.
    for(const entry of entries)if(hash(fs.readFileSync(path.join(source,entry.path)))!==entry.sourceSha256)throw fail("TASK7_RELEASE_SOURCE_CHANGED_DURING_BUILD");
    const manifest={schema:"TASK7_FRONTEND_RELEASE_MANIFEST_V1",scope:"LOCAL_ARTIFACT_ONLY_NO_DEPLOYMENT",builderNode:process.versions.node,builderSha256:hash(fs.readFileSync(__filename)),inputConfigSha256:hash(inputBytes),config,configSha256:hash(JSON.stringify(config)),artifactSha256:artifactDigest(entries),files:entries};
    const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+"\n");
    assertPublicContent(MANIFEST,manifestBytes);
    fs.writeFileSync(path.join(staging,MANIFEST),manifestBytes,{flag:"wx"});
    if(fs.existsSync(target))throw fail("TASK7_RELEASE_OUTPUT_ALREADY_EXISTS");fs.renameSync(staging,target);staging=undefined;
    return verifyRelease(outputPath,{projectRoot:root});
  }finally{
    if(staging){const resolved=path.resolve(staging);if(!within(allowed,resolved))throw fail("TASK7_RELEASE_CLEANUP_PATH_INVALID");noLinks(root,resolved);fs.rmSync(resolved,{recursive:true,force:true});}
    if(lockFd!==undefined){fs.closeSync(lockFd);fs.unlinkSync(lock);}
  }
}
function verifyRelease(outputPath,{projectRoot=PROJECT_ROOT}={}){
  const root=fs.realpathSync(projectRoot),{target}=outputLocation(root,outputPath);noLinks(target,path.join(target,MANIFEST));
  const manifestBytes=fs.readFileSync(path.join(target,MANIFEST));
  assertPublicContent(MANIFEST,manifestBytes);
  const manifest=JSON.parse(manifestBytes.toString("utf8"));
  if(!exactKeys(manifest,["schema","scope","builderNode","builderSha256","inputConfigSha256","config","configSha256","artifactSha256","files"])||manifest.schema!=="TASK7_FRONTEND_RELEASE_MANIFEST_V1"||manifest.scope!=="LOCAL_ARTIFACT_ONLY_NO_DEPLOYMENT"||!Array.isArray(manifest.files)||manifest.builderSha256!==hash(fs.readFileSync(__filename))||!/^\d+\.\d+\.\d+$/.test(manifest.builderNode)||!/^[a-f0-9]{64}$/.test(manifest.inputConfigSha256))throw fail("TASK7_RELEASE_MANIFEST_INVALID");
  const config=validateConfig(manifest.config),expected=sourceFiles(root),names=manifest.files.map(file=>file.path);
  if(names.join("\0")!==expected.join("\0")||walkOutput(target).join("\0")!==[...expected,MANIFEST].sort().join("\0")||manifest.configSha256!==hash(JSON.stringify(config)))throw fail("TASK7_RELEASE_MANIFEST_SCOPE_INVALID");
  for(const entry of manifest.files){
    if(!exactKeys(entry,["path","sourceBytes","sourceSha256","outputBytes","outputSha256"]))throw fail("TASK7_RELEASE_MANIFEST_INVALID");
    const original=fs.readFileSync(path.join(sourceRoot(root),entry.path)),output=fs.readFileSync(path.join(target,entry.path));
    assertPublicContent(entry.path,output);
    const expectedOutput=(PAGES.includes(entry.path)||entry.path==="saas/index.html")?Buffer.from(stamp(original.toString("utf8"),entry.path,config,sourceRoot(root),expected)):original;
    if(entry.sourceBytes!==original.length||entry.sourceSha256!==hash(original)||entry.outputBytes!==output.length||entry.outputSha256!==hash(output)||!output.equals(expectedOutput))throw fail("TASK7_RELEASE_BYTES_MISMATCH");
  }
  if(manifest.artifactSha256!==artifactDigest(manifest.files))throw fail("TASK7_RELEASE_DIGEST_MISMATCH");
  return{schema:manifest.schema,scope:manifest.scope,environment:config.environment,files:manifest.files.length,configSha256:manifest.configSha256,artifactSha256:manifest.artifactSha256,sourceUnchanged:true};
}
function main(args=process.argv.slice(2)){
  const options={};for(const arg of args){const match=/^--(config|out|verify)=(.+)$/.exec(arg);if(!match||options[match[1]])throw fail("TASK7_RELEASE_ARGUMENT_INVALID");options[match[1]]=match[2];}
  let result;if(options.verify){if(Object.keys(options).length!==1)throw fail("TASK7_RELEASE_ARGUMENT_INVALID");result=verifyRelease(options.verify);}
  else{if(!options.config||!options.out||Object.keys(options).length!==2)throw fail("TASK7_RELEASE_ARGUMENT_INVALID");result=buildRelease({configPath:options.config,outputPath:options.out});}
  console.log(JSON.stringify(result));return result;
}
if(require.main===module){try{main();}catch(error){console.error(/^TASK7_RELEASE_[A-Z_]+$/.test(error?.code||"")?error.code:"TASK7_RELEASE_FAILED");process.exitCode=1;}}
module.exports={validateConfig,stamp,buildRelease,verifyRelease,main,sourceRoot,PROJECT_ROOT};
