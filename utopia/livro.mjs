import {enableDrag,reorder} from "./order.mjs";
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
    const tag=child.tagName==="SPAN" && hasInk(child) ? "MARK" : child.tagName;
    let node=parent;
    if(tags.has(tag) && !(tag==="MARK" && parent.closest("mark"))) {node=make(tag);parent.append(node)}
    for (const c of child.childNodes)add(node,c,depth+1);
  }
  for(const c of src.content.childNodes)add(clean,c,0);
  return clean.innerHTML;
}
// Preserve per-section settings through the existing HTML-only storage contract.
// Only a validated numeric prefix is retained, outside the editable DOM.
const leading=$("#leading");
const lineOptions=new Set(Array.from(leading.options,o=>o.value));
const prefix=/^<!--utopia-lines:([0-9.]+)-->/;
function spacingOf(html){
  const value=prefix.exec(html)?.[1];
  return lineOptions.has(value)?value:"1.75";
}
function packText(html,value){
  return lineOptions.has(value)&&value!=="1.75"?"<!--utopia-lines:"+value+"-->"+html:html;
}
function sectionContent(s,el){
  const value=spacingOf(s.html);
  el.style.setProperty("--leading",value);
  el.style.setProperty("--paragraph-gap",Math.max(0,(Number(value)-1)*1.2).toFixed(2)+"em");
  return s.html.replace(prefix,"");
}
leading.onchange=()=>{
  if(reading||!current())return;
  const s=current();
  s.html=packText(s.html.replace(prefix,""),leading.value);
  sectionContent(s,body);
  changed();
};

// Paint the prompt without inserting nodes into the text or undo history.
if(globalThis.Highlight&&globalThis.CSS?.highlights){
  const reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const prompts=new Highlight();
  let timer=0,frame=0;
  function paint(){
    frame=0;
    CSS.highlights.delete("utopia-prompt");
    prompts.clear();
    if(!document.hidden&&!reduce.matches){
      const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
      for(let text=walker.nextNode();text;text=walker.nextNode()){
        for(let i=text.data.indexOf(">");i>=0;i=text.data.indexOf(">",i+1)){
          const r=new Range();
          r.setStart(text,i);r.setEnd(text,i+1);prompts.add(r);
        }
      }
    }
    if(!prompts.size){clearInterval(timer);timer=0;return}
    if(!timer)timer=setInterval(()=>{
      if(!CSS.highlights.delete("utopia-prompt"))CSS.highlights.set("utopia-prompt",prompts);
    },530);
  }
  function queue(){if(!frame)frame=requestAnimationFrame(paint)}
  new MutationObserver(queue).observe(body,{childList:true,subtree:true,characterData:true});
  reduce.addEventListener("change",queue);
  document.addEventListener("visibilitychange",queue);
  queue();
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
    return {id,chapter,title:s.title.slice(0,120),html:packText(safeHTML(s.html),spacingOf(s.html))};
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
  $("#move-result").hidden=true;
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
  cancelDrag();
  const term=fold($("#search").value.trim()),list=$("#sections");
  const collapseButton=$("#fold-all");collapseButton.hidden=!!term;collapseButton.textContent=book.chapters.some(c=>!collapsed.has(c.id))?"Recolher":"Expandir";
  const previous=list.scrollTop;list.replaceChildren();
  for(const [i,c] of book.chapters.entries()){
    const rows=book.sections.filter(s=>s.chapter===c.id);
    const matches=rows.filter(s=>!term||fold(c.title+" "+s.title+" "+plain(s.html)).includes(term));
    if(term&&!matches.length&&!fold(c.title).includes(term))continue;
    const group=make("section"),head=make("div");head.className="chapter";group.dataset.group=c.id;
    const open=!!term||!collapsed.has(c.id);
    const toggle=button("",()=>{if(term){$("#search").value="";collapsed.delete(c.id)}else if(open)collapsed.add(c.id);else collapsed.delete(c.id);renderList()});
    toggle.setAttribute("aria-expanded",String(open));
    toggle.append(make("small","CAP. "+String(i+1).padStart(2,"0")),make("span",c.title));
    toggle.className="chapter-name";head.append(toggle);
    if(!reading){
      if(!term)head.append(grip("capítulo",c.title,()=>editChapter(c)));
      const edit=button("•••",()=>editChapter(c),"chapter-more");
      edit.setAttribute("aria-label","Organizar capítulo "+c.title);head.append(edit);
    }
    group.append(head);
    if(open){
      for(const s of matches){
        const el=button("",()=>select(s.id),"entry");
        el.append(make("b",String(rows.indexOf(s)+1).padStart(2,"0")),make("span",s.title||"Sem título"));
        if(s.id===active)el.setAttribute("aria-current","page");
        if(term){const t=plain(s.html),p=fold(t).indexOf(term);if(p>=0)el.append(make("small",t.slice(Math.max(0,p-16),p+42)))}
        const row=cluster("section-row",el);row.dataset.item=s.id;
        if(!reading&&!term)row.append(grip("seção",s.title,()=>organizeSection(s)));
        group.append(row);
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
const icons={
 plus:"M12 5v14M5 12h14", edit:"M4 16 16 4l4 4L8 20H4ZM13 7l4 4",
 trash:"M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
 up:"M5 14l7-7 7 7",down:"M5 10l7 7 7-7",
 copy:"M9 9h11v12H9zM15 6V3H4v12h2",move:"M3 5h7l2 3h9v12H3ZM8 14h8m-3-3 3 3-3 3",
 print:"M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 12h1",
 download:"M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
 upload:"M12 15V3M7 8l5-5 5 5M4 16v4h16v-4",
 sync:"M20 10a8 8 0 0 0-14-3L4 9m0-5v5h5M4 14a8 8 0 0 0 14 3l2-2m0 5v-5h-5"
};
function icon(name){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  const path=document.createElementNS(svg.namespaceURI,"path");
  path.setAttribute("d",icons[name]);svg.append(path);return svg;
}
function command(label,name,fn,disabled=false){
  const b=button(label,fn,"command");b.prepend(icon(name));b.disabled=disabled;return b;
}
function cluster(css,...items){const group=make("div");group.className=css;group.append(...items);return group}
function danger(b){b.prepend(icon("trash"));return cluster("destructive",b)}
function editName(label,value,action,commit){
  const input=make("input"),field=make("label",label);
  input.maxLength=120;input.value=value;input.placeholder=label;field.append(input);
  const save=button(action,()=>{
    const name=input.value.trim();
    if(!name){input.focus();return}
    modal.close();commit(name);
  },"primary");
  input.oninput=()=>save.disabled=!input.value.trim();input.oninput();
  input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)save.click()};
  dialog(label,field,cluster("dialog-buttons",button("Cancelar",()=>modal.close()),save));input.focus();input.select();
}
function grip(type,label,fn){
  const b=button("",fn,"grip");
  b.title="Arrastar "+type+" ou abrir opções";
  b.setAttribute("aria-label","Arrastar "+type+" "+(label||"sem título")+" ou abrir opções");
  b.append(make("i"));return b;
}
function reorderUI(kind,id,target,after,chapter){
  if(reading||$("#search").value.trim())return;
  const before={chapters:book.chapters.map(c=>c.id),sections:book.sections.map(s=>[s.id,s.chapter])};
  if(!reorder(book,kind,id,target,after,chapter))return;
  const moved=(kind==="chapter"?book.chapters:book.sections).find(x=>x.id===id);
  if(moved.chapter)collapsed.delete(moved.chapter);
  changed();renderList();updateNumber();
  const row=kind==="chapter"?"[data-group]":"[data-item]";
  const node=[...$("#sections").querySelectorAll(row)].find(el=>(el.dataset.item||el.dataset.group)===id);
  if(node){
    const list=$("#sections"),bounds=list.getBoundingClientRect(),item=(kind==="chapter"?node.firstChild:node).getBoundingClientRect();
    if(item.top<bounds.top)list.scrollTop+=item.top-bounds.top-6;
    else if(item.bottom>bounds.bottom)list.scrollTop+=item.bottom-bounds.bottom+6;
    node.classList.add("dropped");
  }
  const version=change;
  const toast=$("#move-result");toast.hidden=false;
  toast.replaceChildren(make("span",kind==="chapter"?"Capítulo movido":"Seção movida"),button("Desfazer",()=>{
    toast.hidden=true;if(change!==version)return;
    const index=new Map(book.sections.map(s=>[s.id,s]));
    book.chapters=before.chapters.map(id=>book.chapters.find(c=>c.id===id));
    book.sections=before.sections.map(([id,chapter])=>Object.assign(index.get(id),{chapter}));
    collapsed.delete(current().chapter);changed();renderList();updateNumber();
  }));
  clearTimeout(moveTimer);moveTimer=setTimeout(()=>toast.hidden=true,6000);
}
let moveTimer;
const cancelDrag=enableDrag($("#sections"),reorderUI);
$("#fold-all").onclick=()=>{
  const fold=book.chapters.some(c=>!collapsed.has(c.id));collapsed.clear();
  if(fold)for(const c of book.chapters)collapsed.add(c.id);
  renderList();
};
function updateNumber(){
  const s=current();$("#section-no").textContent=chapterFor(s).title+"  /  Seção "+String(book.sections.filter(t=>t.chapter===s.chapter).indexOf(s)+1).padStart(2,"0");
}
function editChapter(c){
  if(!c)return editName("Novo capítulo","","Criar capítulo",name=>{
    if(book.chapters.length>=200)return say("Limite de 200 capítulos.");
    const id=stamp();book.chapters.push({id,title:name});$("#search").value="";
    if(book.sections.length<200)return addSection(id);
    changed();render();
  });
  const idx=book.chapters.indexOf(c),rows=book.sections.filter(s=>s.chapter===c.id);
  const move=delta=>{modal.close();$("#search").value="";reorderUI("chapter",c.id,book.chapters[idx+delta].id,delta>0)};
  const del=button("Excluir capítulo",()=>{
    const dest=book.chapters[idx-1]||book.chapters[idx+1];
    dialog("Excluir capítulo?",make("p",rows.length?"As seções de “"+c.title+"” serão movidas para “"+dest.title+"”.":"O capítulo “"+c.title+"” está vazio."),cluster("dialog-buttons",button("Cancelar",()=>modal.close()),button("Excluir capítulo",()=>{
      for(const s of rows)s.chapter=dest.id;
      book.chapters.splice(idx,1);collapsed.delete(dest.id);sortSections(book);modal.close();changed();render();
    },"danger")));
  },"danger");
  del.disabled=book.chapters.length===1;
  if(del.disabled)del.title="O livro precisa ter pelo menos um capítulo.";
  dialog("Organizar capítulo",make("p",c.title),
    cluster("commands",command("Renomear capítulo","edit",()=>editName("Nome do capítulo",c.title,"Salvar nome",name=>{c.title=name;changed();render()})),
      command("Adicionar seção","plus",()=>addSection(c.id),book.sections.length>=200)),
    cluster("pair",command("Subir","up",()=>move(-1),idx===0),command("Descer","down",()=>move(1),idx===book.chapters.length-1)),danger(del));
}
function organizeSection(s){
  const i=book.sections.indexOf(s);
  const move=d=>{modal.close();$("#search").value="";reorderUI("section",s.id,book.sections[i+d].id,d>0)};
  const transfer=()=>{
    const label=make("label","Capítulo de destino"),dest=make("select");
    for(const c of book.chapters)if(c.id!==s.chapter)dest.add(new Option(c.title,c.id));
    label.append(dest);
    dialog("Mover seção",label,cluster("dialog-buttons",button("Cancelar",()=>organizeSection(s)),button("Mover seção",()=>{
      modal.close();$("#search").value="";reorderUI("section",s.id,null,true,dest.value);
    },"primary")));
  };
  const del=button("Excluir seção",()=>dialog("Excluir seção?",make("p","“"+(s.title||"Sem título")+"” e o texto desta seção serão removidos do rascunho."),cluster("dialog-buttons",button("Cancelar",()=>modal.close()),button("Excluir seção",()=>{
    book.sections.splice(i,1);modal.close();select(s.id===active?book.sections[Math.max(i-1,0)].id:active);changed();
  },"danger"))),"danger");
  del.disabled=book.sections.length===1;
  dialog("Organizar seção",make("p",s.title||"Sem título"),
    cluster("commands",command("Renomear seção","edit",()=>editName("Nome da seção",s.title,"Salvar nome",name=>{s.title=name;changed();render()})),
      command("Mover para outro capítulo","move",transfer,book.chapters.length===1),
      command("Duplicar seção","copy",()=>{
        const copy={...s,id:stamp(),title:(s.title+" (cópia)").slice(0,120)};
        book.sections.splice(i+1,0,copy);modal.close();$("#search").value="";select(copy.id);changed();
      },book.sections.length>=200)),
    cluster("pair",command("Subir","up",()=>move(-1),book.sections[i-1]?.chapter!==s.chapter),command("Descer","down",()=>move(1),book.sections[i+1]?.chapter!==s.chapter)),danger(del));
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
  updateNumber();
  title.value=s.title;$("#read-title").textContent=s.title||"Sem título";
  body.contentEditable=String(!reading);
  body.setAttribute("aria-readonly",String(reading));
  const text=sectionContent(s,body);
  body.innerHTML=reading?text:forEditing(text);
  leading.value=spacingOf(s.html);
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
  current().html=packText(safeHTML(body.innerHTML),leading.value);
  count();changed();
}
body.addEventListener("input",update);
body.addEventListener("paste",event=>{
  if(reading)return;
  event.preventDefault();
  const html=event.clipboardData.getData("text/html");
  if(html)document.execCommand("insertHTML",false,forEditing(safeHTML(html)));
  else document.execCommand("insertText",false,event.clipboardData.getData("text/plain"));
  update();
});
body.addEventListener("drop",e=>e.preventDefault());
title.oninput=()=>{current().title=title.value;renderList();changed()};
title.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();body.focus()}};
// Stored books use semantic marks. In edit mode use one native background
// span per marked run so the browser can split ranges and keep undo history.
const ink="#604780";
function forEditing(html){
  const template=make("template");template.innerHTML=html;
  for(const mark of template.content.querySelectorAll("mark")){
    const span=make("span");
    span.style.backgroundColor=ink;
    span.append(...mark.childNodes);
    mark.replaceWith(span);
  }
  return template.innerHTML;
}
function highlightedAt(node){
  let el=node?.nodeType===1?node:node?.parentElement;
  while(el&&el!==body){
    if(el.localName==="mark"||hasInk(el))return el;
    el=el.parentElement;
  }
  return null;
}
function hasInk(el){
  const color=el.style?.backgroundColor;
  return color&&color!=="transparent"&&color!=="rgba(0, 0, 0, 0)";
}
// At an empty caret the browser changes the typing style before it creates
// any markup. Track this position until input or selection changes.
let armedCaret;
function sameCaret(range){
  return range.collapsed&&range.startContainer===armedCaret?.node&&range.startOffset===armedCaret.offset;
}
body.addEventListener("input",()=>{armedCaret=null});
function isHighlighted(range){
  if(range.collapsed)return sameCaret(range)||!!highlightedAt(range.startContainer);
  // Ignore incidental spaces at word and paragraph boundaries.
  let marked=false;
  const root=range.commonAncestorContainer;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  for(let n=root.nodeType===3?root:walker.nextNode();n;n=walker.nextNode()){
    if(!range.intersectsNode(n))continue;
    const start=n===range.startContainer?range.startOffset:0;
    const end=n===range.endContainer?range.endOffset:n.length;
    if(!n.data.slice(start,end).trim())continue;
    if(!highlightedAt(n))return false;
    marked=true;
  }
  return marked;
}
function toggleHighlight(){
  const selection=getSelection();
  if(!selection.rangeCount||!body.contains(selection.anchorNode)||!body.contains(selection.focusNode))return;
  const range=selection.getRangeAt(0);
  const remove=isHighlighted(range);
  const mark=range.collapsed&&highlightedAt(range.startContainer);
  if(mark)selection.selectAllChildren(mark);
  armedCaret=range.collapsed&&!remove?{node:range.startContainer,offset:range.startOffset}:null;
  document.execCommand("hiliteColor",false,remove?"transparent":ink);
}

function toolbar(){
  const range=getSelection();
  const inside=range.rangeCount>0&&body.contains(range.anchorNode)&&body.contains(range.focusNode);
  if(armedCaret&&(!inside||!sameCaret(range.getRangeAt(0))))armedCaret=null;
  for(const btn of document.querySelectorAll("[data-f]")){
    if(btn.dataset.f==="hiliteColor"){
      const on=inside&&isHighlighted(range.getRangeAt(0));
      btn.setAttribute("aria-pressed",String(on));btn.title=on?"Remover realce":"Realçar";
    }else if(!["redo","undo","removeFormat"].includes(btn.dataset.f))btn.setAttribute("aria-pressed",String(inside && document.queryCommandState(btn.dataset.f)));
  }
  const elem=range.anchorNode?.nodeType===1?range.anchorNode:range.anchorNode?.parentElement;
  $("#block").value=inside?elem?.closest("h2,h3,blockquote")?.localName||"p":"p";
}
document.addEventListener("selectionchange",toolbar);
function format(action,value) {
  if(reading)return;
  body.focus({preventScroll:true});
  if(action==="hiliteColor")toggleHighlight();
  else document.execCommand(action,false,value);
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
$("#organize").onclick=()=>organizeSection(current());
function printBook(){
  modal.close();
  const out=$("#print");out.replaceChildren(make("h1",book.title));
  for(const s of book.sections){
    const page=make("section"),content=make("div");content.className="prose";content.innerHTML=sectionContent(s,content);
    if(book.sections.find(t=>t.chapter===s.chapter)===s)page.append(make("h1",chapterFor(s).title));page.append(make("h2",s.title),content);out.append(page);
  }
  window.print();
}
$("#options").onclick=()=>{
  const files=cluster("commands",command("Imprimir ou salvar em PDF","print",printBook),command("Exportar livro em JSON","download",backup));
  const items=[files];
  if(!published){
    items.unshift(cluster("commands",command("Renomear livro","edit",()=>editName("Título do livro",book.title,"Salvar título",name=>{book.title=name;render();changed()}))));
    files.append(command("Importar livro em JSON","upload",()=>$("#upload").click()));
    if(author)items.push(cluster("commands",command("Sincronizar rascunho","sync",async()=>{modal.close();if(await sync())say("Rascunho sincronizado.")})));
    else items.push(make("p","Você está offline. Exporte o livro para preservar uma cópia local."));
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
  if(share)parts.push(danger(button("Desativar link",()=>dialog("Retirar do ar?",make("p","O link vai parar de funcionar. Seu rascunho será preservado."),button("Retirar edição do ar",async()=>{modal.close();if(await sync("unpublish"))render()},"danger")),"danger")));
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
