"use strict";
// Cloudflare Builds adapter for the existing verified static release workflow.
// `build` only creates local artifacts. Only explicit `deploy` invokes Wrangler.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {buildRelease,verifyRelease,validateConfig,sourceRoot,PROJECT_ROOT}=require("./build-task7-release.cjs");
const command=require("./task7-release-command.cjs");
const AREA=".cache/task7e/frontend",RECEIPT=AREA+"/cloudflare-test-receipt.json",LOCK=AREA+"/.cloudflare-test-release.lock";
const SCHEMA="TASK8_CLOUDFLARE_TEST_RELEASE_V1";
const sha=value=>crypto.createHash("sha256").update(value).digest("hex");
const fail=code=>Object.assign(new Error("TASK8_CF_TEST_"+code),{code:"TASK8_CF_TEST_"+code});
const exact=(value,keys)=>value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).sort().join("\0")===[...keys].sort().join("\0");
function noLinks(root,file){
 const relative=path.relative(root,file);if(path.isAbsolute(relative)||relative===".."||relative.startsWith(".."+path.sep))throw fail("PATH_REJECTED");
 let current=root;for(const name of relative.split(path.sep).filter(Boolean)){current=path.join(current,name);if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())throw fail("PATH_REJECTED");}
}
function readJson(root,file){
 noLinks(root,file);const stat=fs.statSync(file);if(!stat.isFile()||stat.size>65536)throw fail("INPUT_REJECTED");
 const bytes=fs.readFileSync(file);let value;try{value=JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/,""));}catch{throw fail("INPUT_REJECTED");}return{bytes,value};
}
function inputs(root,env){
 const origin=env.TASK8_TEST_BACKEND_URL;
 if(typeof origin!=="string"||!origin||origin!==origin.trim())throw fail("BACKEND_URL_REQUIRED");
 let url;try{url=new URL(origin);}catch{throw fail("BACKEND_URL_REJECTED");}
 if(url.protocol!=="https:"||url.origin!==origin||url.href!==origin+"/"||url.username||url.password||url.search||url.hash||url.port||!/^[-a-z0-9]+\.up\.railway\.app$/.test(url.hostname))throw fail("BACKEND_URL_REJECTED");
 const baseline=readJson(root,path.join(sourceRoot(root),"scripts/release-config.operator-test.json")),reviewed=validateConfig(baseline.value);
 if(reviewed.schema!=="TASK7_FRONTEND_RELEASE_CONFIG_V2"||reviewed.environment!=="test")throw fail("TEST_BASELINE_REQUIRED");
 // Preserve the reviewed per-page rollout values, including blank/absent tags.
 // Neutral checked-in HTML is intentionally stamped from this explicit policy.
 const config=validateConfig({...reviewed,backendBaseUrl:origin,apiBaseUrl:origin+"/api"});
 return{config,baselineSha256:sha(baseline.bytes)};
}
function directory(root){
 let current=root;for(const name of AREA.split("/")){current=path.join(current,name);try{fs.mkdirSync(current);}catch(error){if(error.code!=="EEXIST")throw error;}
  const stat=fs.lstatSync(current);if(!stat.isDirectory()||stat.isSymbolicLink())throw fail("PATH_REJECTED");}
}
function build({projectRoot=PROJECT_ROOT,env=process.env,randomId=()=>crypto.randomBytes(12).toString("hex")}={}){
 const root=fs.realpathSync(projectRoot),input=inputs(root,env),id=randomId();if(!/^[a-f0-9]{24}$/.test(id))throw fail("BUILD_ID_REJECTED");
 directory(root);const lock=path.join(root,LOCK);noLinks(root,lock);let fd;
 try{
  fd=fs.openSync(lock,"wx");
  const artifact=AREA+"/cloudflare-test-"+id,configFile=AREA+"/cloudflare-test-config-"+id+".json";
  const bytes=Buffer.from(JSON.stringify(input.config,null,2)+"\n");
  fs.writeFileSync(path.join(root,configFile),bytes,{flag:"wx"});
  const verified=buildRelease({configPath:configFile,outputPath:artifact},{projectRoot:root});
  const receipt={schema:SCHEMA,environment:"test",backendBaseUrl:input.config.backendBaseUrl,artifact,configFile,
   baselineSha256:input.baselineSha256,configFileSha256:sha(bytes),artifactSha256:verified.artifactSha256,adapterSha256:sha(fs.readFileSync(__filename))};
  const pointer=path.join(root,RECEIPT),temporary=path.join(root,AREA,".cloudflare-test-receipt-"+id+".tmp");
  noLinks(root,pointer);fs.writeFileSync(temporary,JSON.stringify(receipt,null,2)+"\n",{flag:"wx"});fs.renameSync(temporary,pointer);
  return{action:"build",environment:"test",backendBaseUrl:receipt.backendBaseUrl,artifact,artifactSha256:verified.artifactSha256,files:verified.files,sourceUnchanged:true,deploymentPerformed:false};
 }finally{if(fd!==undefined){fs.closeSync(fd);fs.unlinkSync(lock);}}
}
function prepared({projectRoot=PROJECT_ROOT,env=process.env}={}){
 const root=fs.realpathSync(projectRoot),input=inputs(root,env),receipt=readJson(root,path.join(root,RECEIPT)).value;
 if(!exact(receipt,["schema","environment","backendBaseUrl","artifact","configFile","baselineSha256","configFileSha256","artifactSha256","adapterSha256"])||receipt.schema!==SCHEMA||receipt.environment!=="test"||receipt.backendBaseUrl!==input.config.backendBaseUrl||receipt.baselineSha256!==input.baselineSha256||receipt.adapterSha256!==sha(fs.readFileSync(__filename)))throw fail("BUILD_RECEIPT_REJECTED");
 const id=/^\.cache\/task7e\/frontend\/cloudflare-test-([a-f0-9]{24})$/.exec(receipt.artifact)?.[1];
 if(!id||receipt.configFile!==AREA+"/cloudflare-test-config-"+id+".json"||![receipt.baselineSha256,receipt.configFileSha256,receipt.artifactSha256].every(value=>/^[a-f0-9]{64}$/.test(value)))throw fail("BUILD_RECEIPT_REJECTED");
 const config=readJson(root,path.join(root,receipt.configFile));
 if(sha(config.bytes)!==receipt.configFileSha256||JSON.stringify(config.value)!==JSON.stringify(input.config))throw fail("BUILD_CONFIG_CHANGED");
 const verified=verifyRelease(receipt.artifact,{projectRoot:root});if(verified.artifactSha256!==receipt.artifactSha256)throw fail("BUILD_DIGEST_CHANGED");
 return{root,receipt,verified};
}
function deploy(options={}){
 const result=prepared(options),{receipt}=result;
 // The existing command still checks exact bytes/config/digest, the sentinel
 // fence and a local Wrangler installation before it can invoke the CLI.
 const verified=command.main(["deploy","--artifact="+receipt.artifact,"--config="+receipt.configFile,"--sha256="+receipt.artifactSha256],{projectRoot:result.root,...(options.run?{run:options.run}:{})});
 return{action:"deploy",environment:"test",backendBaseUrl:receipt.backendBaseUrl,artifact:receipt.artifact,artifactSha256:verified.artifactSha256};
}
function main(args=process.argv.slice(2),options={}){
 if(args.length!==1||!["build","deploy"].includes(args[0]))throw fail("COMMAND_REJECTED");
 return args[0]==="build"?build(options):deploy(options);
}
if(require.main===module){try{console.log(JSON.stringify(main()));}catch(error){console.error(/^(?:TASK8_CF_TEST|TASK7_RELEASE)_[A-Z_]+$/.test(error?.code||"")?error.code:"TASK8_CF_TEST_RELEASE_FAILED");process.exitCode=1;}}
module.exports={build,prepared,deploy,main,RECEIPT};
