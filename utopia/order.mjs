// Positions are anchored to IDs so an item never counts as its own neighbour.
export function reorder(book,kind,id,target,after=false,chapter=null){
  const chapters=kind==="chapter",items=chapters?book.chapters:book.sections;
  const source=items.findIndex(x=>x.id===id);
  if(source<0||target===id)return false;
  const item=items[source],anchor=items.find(x=>x.id===target);
  if(!anchor&&(chapters||!book.chapters.some(c=>c.id===chapter)))return false;
  const destination=anchor?.chapter??chapter;
  const old=item.chapter;
  items.splice(source,1);
  const pos=anchor?items.indexOf(anchor)+Number(after):items.length;
  if(!chapters)item.chapter=destination;
  items.splice(pos,0,item);
  const rank=new Map(book.chapters.map((c,i)=>[c.id,i]));
  book.sections.sort((a,b)=>rank.get(a.chapter)-rank.get(b.chapter));
  return source!==items.indexOf(item)||old!==item.chapter;
}

export function enableDrag(list,onMove){
  let drag, frame, mark;
  const indicator=document.createElement("div");
  indicator.className="drag-label";
  indicator.setAttribute("aria-hidden","true");
  function markAt(node,where){
    if(mark&&mark!==node)mark.removeAttribute("data-drop");
    mark=node;
    if(node)node.dataset.drop=where;
  }
  function track(){
    const {x,y,kind}=drag;
    const rect=list.getBoundingClientRect();
    const inBounds=x>=rect.left-12&&x<=rect.right+12&&y>=rect.top-16&&y<=rect.bottom+16;
    indicator.style.transform="translate("+Math.max(5,Math.min(innerWidth-indicator.offsetWidth-6,x+14))+"px,"+Math.max(5,y-53)+"px)";
    drag.to=null;
    if(!inBounds){markAt(null);return}
    const yy=Math.min(rect.bottom-3,Math.max(rect.top+3,y));
    const xx=Math.min(rect.right-12,Math.max(rect.left+8,x));
    const node=document.elementFromPoint(xx,yy);
    let group=node?.closest("[data-group]");
    if(!group||!list.contains(group)){
      const groups=[...list.querySelectorAll("[data-group]")];
      group=groups.find(g=>g.getBoundingClientRect().bottom>=yy)||groups.at(-1);
    }
    if(!group){markAt(null);return}
    const row=kind==="chapter"?group:node.closest("[data-item]");
    if(!row||!group.contains(row)){
      drag.to=[null,true,group.dataset.group];markAt(group.querySelector(".chapter"),"inside");return;
    }
    const id=kind==="chapter"?group.dataset.group:row.dataset.item;
    if(id===drag.id){markAt(null);return}
    const bounds=row.getBoundingClientRect();
    const after=kind==="chapter"?Boolean(drag.row.compareDocumentPosition(group)&Node.DOCUMENT_POSITION_FOLLOWING):yy>=bounds.top+bounds.height/2;
    markAt(row,after?"after":"before");drag.to=[id,after];
  }
  function animate(){
    if(!drag?.active)return;
    const r=list.getBoundingClientRect();
    const edge=Math.min(50,r.height/4);
    if(drag.x>=r.left-12&&drag.x<=r.right+12&&drag.y>=r.top-16&&drag.y<=r.bottom+16){
      const amount=Math.max(0,drag.y-r.bottom+edge)-Math.max(0,r.top+edge-drag.y);
      if(amount){list.scrollTop+=Math.sign(amount)*Math.ceil(Math.abs(amount)/5);track()}
    }
    frame=requestAnimationFrame(animate);
  }
  function end(commit=false){
    if(!drag)return;
    const d=drag;drag=null;
    cancelAnimationFrame(frame);markAt(null);indicator.remove();
    document.body.classList.remove("moving-book");
    d.row.classList.remove("dragging");
    if(list.hasPointerCapture(d.pointer))list.releasePointerCapture(d.pointer);
    if(d.active&&commit&&d.to)onMove(d.kind,d.id,...d.to);
  }
  list.addEventListener("pointerdown",e=>{
    if(drag||!e.isPrimary||e.button!==0)return;
    const grip=e.target.closest(".grip");
    const row=e.target.closest("[data-item]")||e.target.closest("[data-group]");
    if(!row||!row.querySelector(".grip"))return;
    if(!grip&&(e.pointerType!=="mouse"||!e.target.closest(".entry:not(.empty),.chapter-name")))return;
    const kind=row.dataset.item?"section":"chapter";
    drag={row,kind,id:row.dataset.item||row.dataset.group,pointer:e.pointerId,x:e.clientX,y:e.clientY};
  });
  window.addEventListener("pointermove",e=>{
    if(!drag||drag.pointer!==e.pointerId)return;
    if(!drag.active){
      if(Math.hypot(drag.x-e.clientX,drag.y-e.clientY)<6)return;
      drag.active=true;list.setPointerCapture(e.pointerId);
      document.body.classList.add("moving-book");drag.row.classList.add("dragging");
      indicator.textContent=drag.row.querySelector(".chapter-name span,.entry span")?.textContent||"Sem título";
      document.body.append(indicator);frame=requestAnimationFrame(animate);
    }
    e.preventDefault();drag.x=e.clientX;drag.y=e.clientY;track();
  },{passive:false});
  window.addEventListener("pointerup",e=>{if(drag?.pointer===e.pointerId){if(drag.active){drag.x=e.clientX;drag.y=e.clientY;track()}end(true)}});
  for(const type of ["pointercancel","blur","pagehide"])window.addEventListener(type,()=>end());
  list.addEventListener("lostpointercapture",e=>{if(e.target===list&&drag?.pointer===e.pointerId)end()});
  document.addEventListener("keydown",e=>{if(e.key==="Escape")end()});
  list.addEventListener("contextmenu",e=>{if(drag?.active||e.target.closest(".grip"))e.preventDefault()});
  return ()=>end();
}
