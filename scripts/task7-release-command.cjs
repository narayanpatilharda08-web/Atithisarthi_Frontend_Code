"use strict";
// Operator-only entry point. Importing/testing this module never publishes.
// A checked release artifact, its exact JSON config and an explicit digest are
// required for both preview and deployment. Source HTML is never uploaded.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),{spawnSync}=require("node:child_process");
const {verifyRelease,validateConfig,PROJECT_ROOT}=require("./build-task7-release.cjs");
const BLOCKED_ASSETS="./.cache/task7e/frontend/EXPLICIT_VERIFIED_RELEASE_REQUIRED";
const fail=code=>Object.assign(new Error(code),{code}),sha=value=>crypto.createHash("sha256").update(value).digest("hex");
function prepare(args,{projectRoot=PROJECT_ROOT}={}){
  const [action,...rest]=args;if(!["deploy","preview"].includes(action))throw fail("TASK7_RELEASE_COMMAND_INVALID");
  const options={};for(const arg of rest){const m=/^--(artifact|config|sha256)=(.+)$/.exec(arg);if(!m||options[m[1]])throw fail("TASK7_RELEASE_COMMAND_INVALID");options[m[1]]=m[2];}
  if(Object.keys(options).length!==3||!/^[a-f0-9]{64}$/.test(options.sha256))throw fail("TASK7_RELEASE_COMMAND_EXPLICIT_INPUTS_REQUIRED");
  const root=fs.realpathSync(projectRoot),verified=verifyRelease(options.artifact,{projectRoot:root}),artifact=path.resolve(root,options.artifact);
  if(verified.artifactSha256!==options.sha256)throw fail("TASK7_RELEASE_COMMAND_DIGEST_MISMATCH");
  const file=path.resolve(root,options.config);if(!file.endsWith(".json")||!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink()||fs.statSync(file).size>65536)throw fail("TASK7_RELEASE_COMMAND_CONFIG_INVALID");
  const bytes=fs.readFileSync(file),config=validateConfig(JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/,""))),manifest=JSON.parse(fs.readFileSync(path.join(artifact,"_release-manifest.json"),"utf8"));
  if(config.schema!=="TASK7_FRONTEND_RELEASE_CONFIG_V2"||sha(bytes)!==manifest.inputConfigSha256||JSON.stringify(config)!==JSON.stringify(manifest.config))throw fail("TASK7_RELEASE_COMMAND_CONFIG_MISMATCH");
  if(action==="deploy"&&config.environment==="synthetic")throw fail("TASK7_RELEASE_COMMAND_SYNTHETIC_DEPLOY_DENIED");
  const wranglerConfig=path.join(root,"wrangler.jsonc"),wrangler=JSON.parse(fs.readFileSync(wranglerConfig,"utf8"));
  if(wrangler.assets?.directory!==BLOCKED_ASSETS||fs.existsSync(path.resolve(root,BLOCKED_ASSETS)))throw fail("TASK7_RELEASE_COMMAND_RAW_ASSET_FENCE_INVALID");
  const cli=path.join(root,"node_modules/wrangler/bin/wrangler.js");if(!fs.existsSync(cli))throw fail("TASK7_RELEASE_COMMAND_WRANGLER_INSTALL_REQUIRED");
  const command=[cli,action==="preview"?"dev":"deploy","--config",wranglerConfig,"--assets",artifact];
  const env={};for(const key of["PATH","Path","SystemRoot","SYSTEMROOT","WINDIR","TEMP","TMP","COMSPEC","PATHEXT","USERPROFILE","APPDATA","LOCALAPPDATA","CLOUDFLARE_API_TOKEN","CLOUDFLARE_ACCOUNT_ID"])if(process.env[key])env[key]=process.env[key];
  Object.assign(env,{WRANGLER_SEND_METRICS:"false",CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:"false",CLOUDFLARE_INCLUDE_PROCESS_ENV:"false"});
  return{root,command,env,verified};
}
function main(args=process.argv.slice(2),{projectRoot=PROJECT_ROOT,run=spawnSync}={}){
  const prepared=prepare(args,{projectRoot});
  // Only this explicit CLI branch can invoke Wrangler. Tests inject a recorder.
  const result=run(process.execPath,prepared.command,{cwd:prepared.root,env:prepared.env,stdio:"inherit"});
  if(result.error||result.signal||result.status!==0)throw fail("TASK7_RELEASE_COMMAND_WRANGLER_FAILED");
  return prepared.verified;
}
if(require.main===module){try{main();}catch(error){console.error(/^TASK7_RELEASE_[A-Z_]+$/.test(error?.code||"")?error.code:"TASK7_RELEASE_COMMAND_FAILED");process.exitCode=1;}}
module.exports={prepare,main,BLOCKED_ASSETS};
