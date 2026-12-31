// Local, origin-scoped snapshots. Each write checks the previous version
// inside the same transaction, so an old tab cannot silently replace a newer copy.
let opening;
function database(){
  if(!opening) opening=new Promise((resolve,reject)=>{
    const request=indexedDB.open("utopia-arquivo",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("documents");
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error("Armazenamento bloqueado."));
  });
  return opening;
}
export async function readRecord(key){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const r=db.transaction("documents").objectStore("documents").get(key);
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error);
  });
}
export async function writeRecord(key,data,expected){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("documents","readwrite"), store=tx.objectStore("documents");
    const read=store.get(key);
    let conflict=false;
    read.onsuccess=()=>{
      if(expected!==undefined && (read.result?.stamp??null)!==expected){
        conflict=true;tx.abort();return;
      }
      store.put(data,key);
    };
    tx.oncomplete=()=>resolve(data);
    tx.onabort=()=>reject(conflict?Object.assign(new Error("Arquivo alterado em outra aba."),{conflict:true}):tx.error);
  });
}
export function downloadJSON(payload,filename){
  const file=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
  const a=document.createElement("a");a.href=URL.createObjectURL(file);a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
