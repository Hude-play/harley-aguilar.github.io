import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const site='https://utopia-neural.rogerlocomotivas.chatgpt.site';
const root=dirname(fileURLToPath(import.meta.url));
const dest=join(root,'public');
const htmlName='index.html';
const files=new Map();
const sheet=[
  'index.html','atlas.css','brand.css','dark.css','dossie.css','ficha.css','fonts.css','rework.css',
  'character.mjs','motion.mjs','notebook.mjs','offline.mjs','role-picker.mjs','settings.mjs','store.mjs','site.webmanifest',
  'assets/capa-ficha.jpg','assets/circuits.svg','assets/exo-2-latin.woff2','assets/exo-2-OFL.txt',
  'assets/human-silhouette.svg','assets/simbolo.svg','assets/utopia-192.png','assets/utopia-512.png',
  ...Array.from({length:8},(_,i)=>'assets/type-'+i+'.ttf'),
  'vendor/anime-5.0.0.min.js','vendor/anime-5.0.0-LICENSE.txt'
];

// Import only the public, anonymous interface. No database connection,
// platform cookies, private source files or server credentials are used.
async function download(name){
  const path=name===htmlName?'/':'/'+name;
  let last;
  for(let i=0;i<3;i++){
    try{
      const res=await fetch(site+path,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(30000)});
      if(res.status!==200)throw Error(name+' HTTP '+res.status);
      const bytes=Buffer.from(await res.arrayBuffer());
      assert(bytes.length>0&&bytes.length<2_000_000,'Tamanho inválido em '+name);
      if(name!==htmlName)assert(!/text\/html/i.test(res.headers.get('content-type')||''),'Conteúdo inválido em '+name);
      return bytes;
    }catch(e){last=e;await new Promise(resolve=>setTimeout(resolve,500*(1+i)))}
  }
  throw last;
}
const set=(name,content)=>files.set(name,Buffer.from(content));
const text=name=>files.get(name).toString('utf8').replace(/\r\n?/g,'\n');
const local=process.argv[2]; // Optional sheet/ directory from the source checkout.
for(let i=0;i<sheet.length;i+=4){
  await Promise.all(sheet.slice(i,i+4).map(async name=>set(name,local?readFileSync(join(local,name)):await download(name))));
}

const source=text(htmlName);
const start=source.indexOf('<svg class="ui-symbols"');
const end=source.indexOf('<script type="module" src="/settings.mjs',start);
assert(start>0&&end>start,'O modelo da ficha mudou.');
const styles=source.slice(0,start).match(/<style>[\s\S]*?<\/style>|<link\b[^>]*rel="stylesheet"[^>]*>/gi);
assert(styles&&styles.length>=6);
const theme=styles.filter(s=>s.startsWith('<style>')||/href="\/?(fonts|atlas|brand|dark|dossie|ficha|rework)\.css/.test(s)).join('\n');
let body=source.slice(start,end).replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi,(_,attrs,code)=>
  code.includes('MAX_RISK_BOXES')&&code.includes('utopia-neural-v1')?'<script type="module">'+code+'</script>':'');
body=body
 .replace(/<section aria-labelledby="settings-account-title">[\s\S]*?<\/section>/,'<section aria-labelledby="settings-account-title"><h3 id="settings-account-title">Neste navegador</h3><p>Guarde um backup antes de mudar de dispositivo ou de endereço. O livro e a mesa abrem no UTOPIA online.</p><div class="settings-actions"><a href="'+site+'/">Abrir a central online</a></div></section>')
 .replaceAll('href="/mesa"','href="'+site+'/mesa"').replaceAll('href="/livro"','href="'+site+'/livro"')
 .replace(/^import \{ connect(?:Enemy|Room)Sheet \}.*$/gm,'')
 .replace(/const enemyMode=[\s\S]*?const KEY=/,'const remoteMode=false,sessionMode=false,remoteConnection=null;\nconst KEY=')
 .replace(/async function startRemoteSheet\(\)[\s\S]*?if\(remoteMode\) startRemoteSheet\(\);\nelse /,'')
 .replace(/  if\(sessionMode\)\{\n    sharingRoll=true;[\s\S]*?  \}else\{/,'  {')
 .replace(/  if\(remoteMode\)\{\n    if\(readOnly\)return;[\s\S]*?  const now=performance.now\(\);/,'  const now=performance.now();');
const page='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#100d18"><title>UTOPIA — Central de fichas</title><link rel="icon" href="/assets/simbolo.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/assets/utopia-192.png"><link rel="manifest" href="/site.webmanifest"><script type="module" src="/offline.mjs"></script>'+theme+'</head><body>'+body+'<script type="module" src="/settings.mjs"></script><script type="module" src="/role-picker.mjs"></script></body></html>';
assert(!/\/api\/|connectEnemySheet|startRemoteSheet|\/signin-with|<iframe\b/i.test(page),'Referência online inesperada');
for(const required of ['utopia.collection','backup-all','utopia-neural-v1',site+'/livro',site+'/mesa','/store.mjs'])assert(page.includes(required),'Falta '+required);
set(htmlName,page);
const settings=text('settings.mjs');
assert(settings.includes('document.addEventListener("pointerdown"')&&settings.includes('if (!feedback.hidden)'));
set('settings.mjs',settings.split('\n')[0]+'\n'+settings.slice(settings.indexOf('document.addEventListener("pointerdown"'),settings.indexOf('if (!feedback.hidden)')));
const manifest=JSON.parse(text('site.webmanifest'));
manifest.name='UTOPIA · Fichas';delete manifest.shortcuts;
set('site.webmanifest',JSON.stringify(manifest,null,2)+'\n');

const template=readFileSync(join(root,'offline.js'),'utf8');
const hash=createHash('sha256').update(template);
const paths=sheet.filter(name=>!name.endsWith('.txt')).sort().map(name=>{
  hash.update(name).update(files.get(name));
  return name===htmlName?'/':'/'+name;
});
assert(paths.includes('/')&&paths.every(s=>!s.startsWith('//')&&!s.includes('..')));
set('sw.js',template.replace('__PATHS__',JSON.stringify(paths)).replace('__VERSION__',hash.digest('hex').slice(0,16)));
const inline=Array.from(page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)).filter(([,attrs])=>!/\bsrc\s*=/i.test(attrs));
assert.equal(inline.length,1);
const hashes=inline.map(([,,code])=>"'sha256-"+createHash("sha256").update(code).digest("base64")+"'");
const csp=["default-src 'self'","script-src 'self' "+hashes.join(" "),"style-src 'self' 'unsafe-inline'","img-src 'self' data: blob:","object-src 'none'","base-uri 'none'","frame-ancestors 'none'","worker-src 'self'"].join("; ");
set('_headers',[
  "/*","  Content-Security-Policy: "+csp,"  X-Content-Type-Options: nosniff",
  "  Referrer-Policy: same-origin","  Permissions-Policy: microphone=(), camera=(), geolocation=()",
  "  Cache-Control: no-cache","/*.mjs","  Content-Type: text/javascript; charset=utf-8",
  "/site.webmanifest","  Content-Type: application/manifest+json",""
].join("\n"));
set('_redirects',['mesa','livro','ficha-inimigo','ficha-da-mesa'].map(path=>'/'+path+' '+site+'/'+path+' 302').join('\n')+'\n');
function check(code,name){
  const result=spawnSync(process.execPath,['--check','--input-type=module'],{input:code,encoding:'utf8'});
  assert.equal(result.status,0,'Falha de sintaxe em '+name+': '+result.stderr);
}
check(inline[0][2],htmlName);
for(const [name,buffer] of files){
  if(name.endsWith('.js')||name.endsWith('.mjs'))check(buffer,name);
  const path=join(dest,name);
  mkdirSync(dirname(path),{recursive:true});writeFileSync(path,buffer);
}
console.log('UTOPIA pronto para Pages com '+files.size+' arquivos e '+paths.length+' recursos no cache.');
