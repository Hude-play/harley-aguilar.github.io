import {remote} from "/harley-aguilar.github.io/utopia/gateway.mjs";
import {readRecord,writeRecord,downloadJSON} from "./store.mjs";
const $=q=>document.querySelector(q);
const make=(tag,t="")=>{const el=document.createElement(tag);el.textContent=t;return el};
const body=$("#body"), title=$("#section-title"), menu=$("#modal-body"), modal=$("#dialog"), params=new URLSearchParams(location.search);
const published=params.has("edicao")||params.has("mesa");
const section=(title="")=>({title,id:crypto.randomUUID(),html:""});
const current=()=>book?.sections.find(s=>s.id===active);
const fold=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
const stamp=()=>crypto.randomUUID();
let author,book,active,share,reading=published,revision=0,accountKey="livro:local",localStamp=null,remoteTimer,localTimer;
let change=0,localVersion=0,remoteVersion=0,writing=false,locked=false,localQueue=Promise.resolve(),stale=false;
function info(s){$("#save-state").textContent=s}
function say(s=""){const box=$("#note");box.hidden=!s;box.textContent=s}
function button(text,fn,css=""){
  const b=make("button",text);b.className=css;b.addEventListener("click",fn);return b;
}
function dialog(label,...items){
  $("#modal-title").textContent=label;menu.replaceChildren(...items);
  if(!modal.open)modal.showModal();
}
$("#close").onclick=()=>modal.close();
function safeHTML(s) {
  // Parse into an inert template. Rebuild with fresh elements, no arbitrary
  // attributes, styles, images, event handlers, embeds, or remote URLs.
  const src=make("template");src.innerHTML=s;
  const clean=make("div"), tags=new Set("P DIV B STRONG EM I U S STRIKE BR OL UL LI BLOCKQUOTE H2 H3 HR MARK SUB SUP".split(" "));
  function add(parent,child,depth) {
    if(child.nodeType===3){parent.append(child.data);return}
    if(child.nodeType!==1||["STYLE","SCRIPT","TEMPLATE","SVG","MATH","OBJECT","IFRAME"].includes(child.tagName))return;
    if(depth>40){parent.append(child.textContent);return}
    const tag=child.tagName==="SPAN" && child.style.backgroundColor && !["transparent","rgba(0, 0, 0, 0)"].includes(child.style.backgroundColor) ? "MARK" : child.tagName;
    let node=parent;
    if(tags.has(tag)) {node=make(tag);parent.append(node)}
    for (const c of child.childNodes)add(node,c,depth+1);
  }
  for(const c of src.content.childNodes)add(clean,c,0);
  return clean.innerHTML;
}
function plain(s){const tmp=make("div");tmp.innerHTML=s;return tmp.textContent.trim()}
function parseBook(data) {
  if(typeof data?.title!=="string" || !Array.isArray(data.sections) || !data.sections.length || data.sections.length>200)throw Error("O arquivo deve ter entre 1 e 200 seções.");
  const ids=new Set();
  const chapters=data.chapters??[{id:"00000000-0000-4000-8000-000000000001",title:"Regras gerais"}];
  if(!Array.isArray(chapters)||!chapters.length||chapters.length>200||chapters.some(c=>!c?.title?.trim()||c.title.length>120||!/^[a-f0-9-]{36}$/i.test(c.id))||new Set(chapters.map(c=>c.id)).size!==chapters.length)throw Error("Capítulos inválidos.");
  return sortSections({chapters:chapters.map(({id,title})=>({id,title})),title:data.title.slice(0,120), sections:data.sections.map(s=>{
    if(typeof s?.title!=="string"||typeof s.html!=="string")throw Error("Seção inválida.");
    const id=typeof s.id==="string" && /^[a-f0-9-]{36}$/i.test(s.id) && !ids.has(s.id)?s.id:stamp();
    ids.add(id);
    const chapter=s.chapter??chapters[0].id;if(!chapters.some(c=>c.id===chapter))throw Error("Capítulo inválido.");
    return {id,chapter,title:s.title.slice(0,120),html:safeHTML(s.html)};
  })});
}
async function api(path,body) {
  const r=await remote("/api/livro"+path,{method:body?"PUT":"GET",cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  if(r.status===204)return null;
  const result=await r.json();
  if(!r.ok)throw Object.assign(Error(result.error||"Não foi possível acessar o livro."),{status:r.status});
  return result;
}
function saveLocal(force=false) {
  clearTimeout(localTimer);
  if(published || !book || stale || (!force && localVersion===change))return localQueue;
  const count=change,record={book:structuredClone(book),stamp:stamp(),revision,dirty:!!author && remoteVersion<change};
  localQueue=localQueue.then(async()=>{
    if(stale)return;
    try{
      await writeRecord(accountKey,record,localStamp);
      localStamp=record.stamp;localVersion=count;
      if(count===change && !author)info("Salvo neste navegador");
      if(count===change && author && count>remoteVersion)info("Rascunho local");
    }catch(e){
      if(e?.conflict){stale=true;locked=true;say("Este livro mudou em outra aba. Exporte sua versão antes de recarregar.");info("Versões diferentes")}
      else if(!author || remoteVersion<count){info("Salvamento local indisponível");say("Exporte uma cópia do livro para guardar o texto se a conexão cair.")}
    }
  });
  return localQueue;
}
async function sync(action="save"){
  clearTimeout(remoteTimer);
  if(!author||published||locked)return false;
  if(writing){remoteTimer=setTimeout(()=>sync(),1100);return false}
  if(action==="save" && remoteVersion===change)return true;
  const count=change,snapshot=structuredClone(book);
  writing=true;$("#share").disabled=true;
  try{
    await saveLocal();
    if(locked)return false;
    info("Sincronizando…");
    const result=await api("",{book:snapshot,revision,author,action});
    revision=result.revision;share=result.share;remoteVersion=count;
    await saveLocal(true);
    if(!stale)info(count===change?(action==="publish"?"Salvo para jogadores":"Rascunho salvo"):"Salvando…");
    
    if(action==="unpublish"){modal.close();say("A edição saiu do ar e o link anterior foi desativado.")}
    return true;
  }catch(e){
    if([401,409].includes(e.status))locked=true;
    info("Sincronização pendente");
    say(e.status?e.message:"Sem conexão com a conta. O envio será retomado quando a conexão voltar.");
    return false;
  }finally{
    writing=false;
    $("#share").disabled=$("#save").disabled=locked;
    if(pendingSave){pendingSave=false;queueMicrotask(saveForPlayers)}
    if(count!==change&&!locked)remoteTimer=setTimeout(()=>sync(),1100);
  }
}
function changed(){
  if(published)return;
  change++;info("Salvando rascunho…");if(!locked)say();
  clearTimeout(localTimer);localTimer=setTimeout(saveLocal,180);
  clearTimeout(remoteTimer);
  if(author&&!locked)remoteTimer=setTimeout(()=>sync(),1200);
}
function backup(){downloadJSON({schema:"utopia.rulebook",version:2,book},"utopia-livro.json")}
function sortSections(b){
  const order=new Map(b.chapters.map((c,i)=>[c.id,i]));
  b.sections.sort((a,z)=>order.get(a.chapter)-order.get(z.chapter));
  return b;
}
const chapterFor=s=>book.chapters.find(c=>c.id===s.chapter);
const collapsed=new Set();
function renderList(){
  const term=fold($("#search").value.trim()),list=$("#sections");
  const previous=list.scrollTop;list.replaceChildren();
  for(const [i,c] of book.chapters.entries()){
    const rows=book.sections.filter(s=>s.chapter===c.id);
    const matches=rows.filter(s=>!term||fold(c.title+" "+s.title+" "+plain(s.html)).includes(term));
    if(term&&!matches.length&&!fold(c.title).includes(term))continue;
    const group=make("section"),head=make("div");head.className="chapter";
    const open=!!term||!collapsed.has(c.id);
    const toggle=button("",()=>{if(term){$("#search").value="";collapsed.delete(c.id)}else if(open)collapsed.add(c.id);else collapsed.delete(c.id);renderList()});
    toggle.setAttribute("aria-expanded",String(open));
    toggle.append(make("small","CAP. "+String(i+1).padStart(2,"0")),make("span",c.title));
    head.append(toggle);
    if(!reading){
      const edit=button("•••",()=>editChapter(c));
      edit.setAttribute("aria-label","Organizar capítulo "+c.title);head.append(edit);
    }
    group.append(head);
    if(open){
      for(const s of matches){
        const el=button("",()=>select(s.id),"entry");
        el.append(make("b",String(rows.indexOf(s)+1).padStart(2,"0")),make("span",s.title||"Sem título"));
        if(s.id===active)el.setAttribute("aria-current","page");
        if(term){const t=plain(s.html),p=fold(t).indexOf(term);if(p>=0)el.append(make("small",t.slice(Math.max(0,p-16),p+42)))}
        group.append(el);
      }
      if(!rows.length)group.append(reading?make("small","Sem seções"):button("+ Adicionar seção",()=>addSection(c.id),"entry empty"));
    }
    list.append(group);
  }
  if(!list.children.length)list.append(make("p","Nenhum resultado."));
  list.scrollTop=previous;
  const n=book.sections.length,k=book.chapters.length;
  $("#total").textContent=k+(k===1?" capítulo":" capítulos")+" · "+n+(n===1?" seção":" seções");
}
function addSection(chapter){
  if(book.sections.length>=200)return say("O livro já contém 200 seções.");
  const s={...section(),chapter};book.sections.push(s);sortSections(book);
  $("#search").value="";modal.close();select(s.id);title.focus();changed();
}
function editChapter(c){
  const input=make("input"),label=make("label","Nome do capítulo");
  input.maxLength=120;input.value=c?.title||"";input.placeholder="Ex. Combate";label.append(input);
  const ok=button(c?"Salvar nome":"Criar capítulo",()=>{
    const name=input.value.trim();if(!name)return input.focus();
    if(c)c.title=name;
    else{
      if(book.chapters.length>=200)return say("Limite de 200 capítulos.");
      const id=stamp();book.chapters.push({id,title:name});
      $("#search").value="";modal.close();
      if(book.sections.length<200)return addSection(id);
    }
    modal.close();changed();render();
  },"primary");
  input.onkeydown=e=>{if(e.key==="Enter")ok.click()};
  const items=[label,ok];
  if(c){
    const idx=book.chapters.indexOf(c),rows=book.sections.filter(s=>s.chapter===c.id);
    const move=delta=>{book.chapters.splice(idx,1);book.chapters.splice(idx+delta,0,c);sortSections(book);modal.close();changed();render()};
    const up=button("Subir capítulo",()=>move(-1)),down=button("Descer capítulo",()=>move(1));
    up.disabled=!idx;down.disabled=idx===book.chapters.length-1;
    const del=button("Excluir capítulo",()=>{
      const dest=book.chapters[idx-1]||book.chapters[idx+1];
      dialog("Excluir capítulo?",make("p",rows.length?"As seções serão movidas para “"+dest.title+"”.":"O capítulo está vazio."),button("Cancelar",()=>modal.close()),button("Excluir capítulo",()=>{
        for(const s of rows)s.chapter=dest.id;
        book.chapters.splice(idx,1);collapsed.delete(dest.id);sortSections(book);modal.close();changed();render();
      },"danger"));
    },"danger");
    del.disabled=book.chapters.length===1;
    items.push(button("Adicionar seção",()=>addSection(c.id)),up,down,del);
  }else items.push(make("p","O novo capítulo começa com uma seção em branco."));
  dialog(c?"Organizar capítulo":"Novo capítulo",...items);input.focus();input.select();
}
function moveSection(s){
  const label=make("label","Capítulo da seção"),select=make("select");
  for(const c of book.chapters)select.add(new Option(c.title,c.id,false,c.id===s.chapter));
  label.append(select);
  const move=button("Mover para o capítulo",()=>{
    s.chapter=select.value;book.sections.splice(book.sections.indexOf(s),1);book.sections.push(s);
    sortSections(book);collapsed.delete(s.chapter);modal.close();changed();render();
  },"primary");
  move.disabled=true;select.onchange=()=>move.disabled=select.value===s.chapter;
  return [label,move];
}
function count(){
  const t=body.innerText.trim();
  const n=t?t.split(/\s+/).length:0;
  body.dataset.empty=String(!reading&&!t&&!body.querySelector("li,blockquote,hr,h2,h3"));
  $("#wordcount").textContent=n+(n===1?" palavra":" palavras");
}
function render(){
  const s=current(),idx=book.sections.indexOf(s);
  document.body.classList.toggle("reading",reading);
  document.querySelectorAll("[data-edit]").forEach(el=>el.hidden=reading);
  document.querySelectorAll("[data-private]").forEach(el=>el.hidden=published);
  $("#mine").hidden=!published;$("#read-title").hidden=!reading;
  $("#mode span").textContent=reading?"Editar":"Leitura";
  $("#book-name").textContent=book.title||"Livro de regras";
  document.title=$("#book-name").textContent+" · Utopia";
  $("#edition").textContent=published?"Utopia RPG  /  Edição publicada":reading?"Utopia RPG  /  Leitura":"Utopia RPG  /  Rascunho";
  $("#share").textContent="Compartilhar";
  $("#section-no").textContent=chapterFor(s).title+"  /  Seção "+String(book.sections.filter(t=>t.chapter===s.chapter).indexOf(s)+1).padStart(2,"0");
  title.value=s.title;$("#read-title").textContent=s.title||"Sem título";
  body.contentEditable=String(!reading);
  body.setAttribute("aria-readonly",String(reading));
  body.innerHTML=s.html;
  if(reading&&!body.textContent.trim())body.textContent="Esta seção ainda está vazia.";
  $("#prev").disabled=!idx;$("#next").disabled=idx===book.sections.length-1;
  renderList();count();toolbar();
}
function select(id,scroll=true){
  if(!book.sections.some(s=>s.id===id))return;
  active=id;collapsed.delete(current().chapter);history.replaceState(null,"","#"+id);
  render();
  if(scroll && $(".page").getBoundingClientRect().top<0)$(".page").scrollIntoView({block:"start"});
  const link=$("#sections [aria-current]");
  if(link&&scroll){const list=$("#sections"),a=link.getBoundingClientRect(),b=list.getBoundingClientRect();if(a.top<b.top||a.bottom>b.bottom)list.scrollTop+=a.top-b.top-65;}
}
function update(){
  if(reading)return;
  current().html=safeHTML(body.innerHTML);
  count();changed();
}
body.addEventListener("input",update);
body.addEventListener("paste",event=>{
  if(reading)return;
  event.preventDefault();
  const html=event.clipboardData.getData("text/html");
  if(html)document.execCommand("insertHTML",false,safeHTML(html));
  else document.execCommand("insertText",false,event.clipboardData.getData("text/plain"));
  update();
});
body.addEventListener("drop",e=>e.preventDefault());
title.oninput=()=>{current().title=title.value;renderList();changed()};
title.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();body.focus()}};
function toolbar(){
  const range=getSelection();
  const inside=body.contains(range.anchorNode);
  for(const btn of document.querySelectorAll("[data-f]")){
    if(!["redo","undo","removeFormat"].includes(btn.dataset.f))btn.setAttribute("aria-pressed",String(inside && document.queryCommandState(btn.dataset.f)));
  }
  const elem=range.anchorNode?.nodeType===1?range.anchorNode:range.anchorNode?.parentElement;
  $("#block").value=inside?elem?.closest("h2,h3,blockquote")?.localName||"p":"p";
}
document.addEventListener("selectionchange",toolbar);
function format(action,value) {
  if(reading)return;
  body.focus({preventScroll:true});
  if(action==="hiliteColor")value=document.queryCommandValue("hiliteColor")==="rgb(96, 71, 128)"?"transparent":"#604780";
  document.execCommand(action,false,value);
  update();toolbar();
}
$("#format").onmousedown=e=>{if(e.target.closest("button"))e.preventDefault()};
$("#format").onclick=e=>{const cmd=e.target.closest("[data-f]")?.dataset.f;if(cmd)format(cmd)};
$("#block").onchange=e=>format("formatBlock",e.target.value);
$("#search").oninput=renderList;
$("#search").onkeydown=e=>{if(e.key==="Enter")$("#sections button.entry")?.click()};
$("#prev").onclick=()=>select(book.sections[book.sections.indexOf(current())-1]?.id);
$("#next").onclick=()=>select(book.sections[book.sections.indexOf(current())+1]?.id);
$("#mode").onclick=()=>{reading=!reading;render()};
$("#add").onclick=()=>addSection(current().chapter);
$("#chapter").onclick=()=>editChapter();
$("#organize").onclick=()=>{
  const s=current(),i=book.sections.indexOf(s);
  const move=delta=>{book.sections.splice(i,1);book.sections.splice(i+delta,0,s);changed();modal.close();render()};
  const up=button("Mover para cima",()=>move(-1)),down=button("Mover para baixo",()=>move(1));
  up.disabled=book.sections[i-1]?.chapter!==s.chapter;down.disabled=book.sections[i+1]?.chapter!==s.chapter;
  const dupe=button("Duplicar seção",()=>{
    const copy={...s,id:stamp(),title:(s.title+" (cópia)").slice(0,120)};
    book.sections.splice(i+1,0,copy);modal.close();$("#search").value="";select(copy.id);changed();
  });
  dupe.disabled=book.sections.length>=200;
  const del=button("Excluir seção",()=>dialog("Excluir seção?",make("p","O texto de “"+(s.title||"Sem título")+"” será removido do rascunho."),button("Cancelar",()=>modal.close()),button("Excluir",()=>{
    book.sections.splice(i,1);modal.close();select(book.sections[Math.max(i-1,0)].id);changed();
  },"danger")),"danger");
  del.disabled=book.sections.length<2;
  dialog("Organizar seção",...moveSection(s),up,down,dupe,del);
};
function printBook(){
  modal.close();
  const out=$("#print");out.replaceChildren(make("h1",book.title));
  for(const s of book.sections){
    const page=make("section"),content=make("div");content.className="prose";content.innerHTML=s.html;
    if(book.sections.find(t=>t.chapter===s.chapter)===s)page.append(make("h1",chapterFor(s).title));page.append(make("h2",s.title),content);out.append(page);
  }
  window.print();
}
$("#options").onclick=()=>{
  const items=[button("Imprimir ou salvar em PDF",printBook),button("Exportar livro em JSON",backup)];
  if(!published){
    const name=make("input"),label=make("label","Título do livro");name.value=book.title;name.maxLength=120;label.append(name);
    items.unshift(label,button("Salvar título",()=>{book.title=name.value.trim()||"Livro de regras";modal.close();render();changed()},"primary"));
    items.push(button("Importar livro em JSON",()=>$("#upload").click()));
    if(author)items.push(button("Sincronizar agora",async()=>{modal.close();if(await sync())say("Livro sincronizado.")}));
    if(!author)items.push(make("p","Você está offline. Exporte o livro para preservar uma cópia local."));
  }
  dialog("Opções do livro",...items);
};
$("#upload").onchange=async event=>{
  const file=event.target.files[0];event.target.value="";if(!file||published)return;
  try{
    if(file.size>4000000)throw Error("O arquivo é muito grande.");
    const data=JSON.parse(await file.text());
    if(data.schema!=="utopia.rulebook"||![1,2].includes(data.version))throw Error();
    const imported=parseBook(data.book);
    dialog("Importar livro?",make("p","“"+imported.title+"” vai substituir o rascunho atual. A edição publicada permanece igual."),button("Baixar rascunho atual",backup),button("Substituir rascunho",()=>{
      book=imported;$("#search").value="";select(book.sections[0].id);modal.close();changed();
    },"primary"));
  }catch{dialog("Arquivo inválido",make("p","Escolha um livro JSON exportado do Utopia."))}
};
function sharing(){
  if(!author){
    return dialog("Conexão indisponível",make("p","Exporte este rascunho antes de recarregar. Depois de reconectar, importe o arquivo para enviar aos jogadores."),button("Exportar rascunho",backup));
  }
  const parts=[make("p","Quem tiver o link e os jogadores das suas mesas poderão ler esta edição inteira. O botão Salvar para jogadores e Ctrl+S atualizam a leitura ao vivo. O rascunho automático é privado.")];
  if(share){
    const input=make("input");input.readOnly=true;input.setAttribute("aria-label","Link de leitura");input.value=playerURL();
    const copy=button("Copiar link de leitura",async()=>{try{await navigator.clipboard.writeText(input.value);copy.textContent="Link copiado"}catch{input.select()}});
    parts.push(input,copy);
  }
  if(!share)parts.push(button("Salvar e gerar link",()=>{modal.close();saveForPlayers()},"primary"));
  if(share)parts.push(button("Desativar link",()=>dialog("Retirar do ar?",make("p","O link vai parar de funcionar. Seu rascunho será preservado."),button("Retirar edição do ar",async()=>{modal.close();if(await sync("unpublish"))render()},"danger")),"danger"));
  dialog("Publicação",...parts);
}
const playerURL=()=>{
  const u=new URL(location.href);u.search="";u.hash="";u.searchParams.set("edicao",share);return u.href;
};
let pushing=false,pendingSave=false;
async function saveForPlayers(){
  if(published||locked||pushing)return;
  if(!author){await saveLocal(true);sharing();return}
  if(writing){pendingSave=true;return}
  pushing=true;$("#save").disabled=true;
  try{
    const first=!share;
    if(await sync("publish")){
      $("#share").textContent="Compartilhar";
      say("Livro salvo. Os jogadores com o link ou na sua mesa recebem as alterações automaticamente.");
      if(first)sharing();
    }
  }finally{pushing=false;$("#save").disabled=locked}
}
$("#save").onclick=saveForPlayers;
let lastPublished=0,checking=false,timer;
const sourceKey=params.has("edicao")?"edicao":"mesa";
async function refresh(){
  if(checking||!published)return;
  clearTimeout(timer);
  if(document.hidden)return;
  checking=true;
  try{
    const query=new URLSearchParams({[sourceKey]:params.get(sourceKey),desde:lastPublished});
    const result=await api("?"+query);
    if(result&&result.publishedAt!==lastPublished){
      const next=parseBook(result.book),old=current(),previous=book?.sections.indexOf(old)||0;
      book=next;lastPublished=result.publishedAt;
      const s=current()||book.sections.find(s=>s.id===location.hash.slice(1))||book.sections[Math.min(previous,book.sections.length-1)];
      $("#desk").hidden=false;$("#options").disabled=false;
      const y=scrollY;select(s.id,false);if(old?.id===s.id)window.scrollTo(0,y);
    }
    say();info("Ao vivo · Somente leitura");
  }catch(e){
    if([401,403,404].includes(e.status)){
      $("#desk").hidden=true;$("#options").disabled=true;$("#sections").replaceChildren();
      $("#book-name").textContent="Livro de regras";$("#body").replaceChildren();$("#read-title").textContent="";
      $("#print").replaceChildren();modal.close();lastPublished=0;book=null;
      say(e.message);info("Aguardando publicação");
    }else{info("Reconectando…");say("Conexão interrompida. Tentando atualizar o livro…")}
  }finally{
    checking=false;timer=setTimeout(refresh,lastPublished?1100:3000);
  }
}
window.addEventListener("online",refresh);
document.addEventListener("visibilitychange",refresh);


$("#share").onclick=sharing;
window.addEventListener("online",()=>{if(!locked&&author)sync()});
document.addEventListener("visibilitychange",()=>{if(document.hidden){saveLocal();sync()}});
window.addEventListener("pagehide",()=>saveLocal());
window.addEventListener("beforeunload",event=>{if(!published&&change>localVersion&&change>remoteVersion){event.preventDefault();event.returnValue=true}});
document.addEventListener("keydown",e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="s"&&book&&!published){
    e.preventDefault();saveForPlayers();
  }
});
async function init(){
  try{
    if(published) {
      document.querySelectorAll("[data-private]").forEach(el=>el.hidden=true);$("#mine").hidden=false;
      return refresh();
    }else{
      const session=await remote("/api/sessao",{cache:"no-store"}).then(r=>r.ok?r.json():Promise.reject()).catch(()=>null);
      author=session?.user?.id;
      if(author)accountKey="livro:"+author;
      const local=await readRecord(accountKey).catch(()=>null);localStamp=local?.stamp??null;
      if(author){
        const remote=await api("").catch(()=>null);
        if(!remote&&!local)throw Error("Não foi possível abrir seu rascunho. Tente novamente com conexão.");
        share=remote?.share;
        revision=remote?.revision??local?.revision??0;
        if(local?.dirty||!remote){
          book=parseBook(local.book);
          if(remote && revision!==local.revision){
            locked=true;say("Há um rascunho local e outra versão na conta. Exporte o local antes de abrir a versão online.");
            $("#note").append(button("Abrir versão online",()=>{
              dialog("Usar versão da conta?",button("Exportar cópia local",backup),button("Usar a versão online",()=>{
                book=parseBook(remote.book);locked=false;modal.close();say();select(book.sections[0].id);changed();$("#share").disabled=false;
              }));
            }));
          }else if(local.dirty){change=1;localVersion=1;remoteTimer=setTimeout(()=>sync(),800)}
        }else if(remote.book)book=parseBook(remote.book);
        info(locked?"Conflito de versões":remote?"Rascunho da conta":"Cópia local");
        if(remote?.book&&!local?.dirty&&local?.revision!==remote.revision)await saveLocal(true);
      }else{
        if(local)book=parseBook(local.book);
        $("#login").hidden=true;info("Neste navegador");
        if(!session)say("Sem conexão. Você está no rascunho local deste navegador.");
      }
    }
    book??=parseBook({title:"Livro de regras",sections:["Introdução","Criação de personagem","Testes e perícias","Combate","Equipamentos"].map(section)});
    $("#desk").hidden=false;$("#mode").disabled=$("#options").disabled=false;$("#share").disabled=$("#save").disabled=locked;
    const initial=book.sections.find(s=>s.id===location.hash.slice(1))??book.sections[0];
    select(initial.id,false);
  }catch(e){info("Livro indisponível");say(e.message||"Erro ao abrir o livro.");$("#note").append(button("Tentar de novo",()=>location.reload()))}
}
init();
