const server="https://utopia-neural.rogerlocomotivas.chatgpt.site";
const storageKey="utopia:device:v1";
function device(){
  let key=localStorage.getItem(storageKey);
  if(!key){
    key=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
    localStorage.setItem(storageKey,key);
  }
  return localStorage.getItem(storageKey);
}
export async function remote(path,options={}){
  if(!path.startsWith("/api/"))throw Error("Rota desconhecida.");
  const headers=new Headers(options.headers);
  if(!path.startsWith("/api/livro?edicao=")){
    headers.set("X-Utopia-Key",device());
    headers.set("X-Utopia-Name",encodeURIComponent(localStorage.getItem("utopia:nome")||""));
  }
  return fetch(server+path,{...options,headers,credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:options.signal||AbortSignal.timeout(20000)});
}
export async function profile(){
  const msg=document.querySelector("#settings-session");
  const r=await remote("/api/sessao"),{user}=await r.json();
  if(!user)throw Error();
  const linked=user.provider==="linked";
  msg.textContent=linked?"Conta vinculada · "+user.name:"Perfil deste navegador · "+user.name;
  document.querySelector("#profile-name").hidden=linked;
  document.querySelector("#pair").hidden=linked;
  document.querySelector("#unlink").hidden=!linked;
}
export function setupProfile(){
  const show=s=>document.querySelector("#settings-session").textContent=s;
  document.querySelector("#profile-name").onclick=()=>{
    const name=prompt("Seu nome nas próximas mesas",localStorage.getItem("utopia:nome")||"");
    if(!name?.trim())return;
    localStorage.setItem("utopia:nome",name.trim().slice(0,50));profile().catch(()=>show("Nome salvo no navegador."));
  };
  document.querySelector("#pair").onclick=async()=>{
    const code=prompt("No site anterior, entre e abra Configurações › Vincular ao GitHub Pages. Cole aqui o código de uso único. Seu perfil local fica guardado até você desvincular.");
    if(!code)return;
    try{
      const r=await remote("/api/vinculo",{method:"POST",body:JSON.stringify({code:code.trim()}),headers:{"Content-Type":"application/json"}});
      if(!r.ok)return show("Código inválido ou expirado. Gere um novo código.");
      await profile();
    }catch{show("Não foi possível vincular a conta.")}
  };
  document.querySelector("#unlink").onclick=async()=>{
    try{
      const r=await remote("/api/vinculo",{method:"DELETE"});if(!r.ok)throw Error();await profile();
    }catch{show("Falha ao desvincular. Confira a conexão.")}
  };
  profile().catch(()=>show("Perfil offline. As fichas continuam neste navegador."));
}
