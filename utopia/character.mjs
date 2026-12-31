export const MAX_CHARACTER_ROLLS = 100;
export const MAX_NOTE_ITEMS = 1000;
export const MAX_NOTE_TEXT = 20000;
export const MAX_NOTE_TITLE = 120;
const DEFAULT_RISK_BOXES = 5;
export const MAX_RISK_BOXES = 100;
export const ATTRIBUTE_GROUPS = {
  carne: {label:'CARNE', fields:['Atletismo','Combate','Destreza','Fortitude']},
  cranio: {label:'CRÂNIO', fields:['Malandragem','Processamento','Técnica','Tolerância']}
};
export const listDefs={backgrounds:{title:'Antecedentes',singular:'antecedente',fields:[['name','Nome','text'],['description','História e detalhes','textarea']]},skills:{title:'Perícias',singular:'perícia',fields:[['name','Nome','text'],['value','Valor','number'],['description','Aplicação','textarea']]},injuries:{title:'Lesões',singular:'lesão',fields:[['name','Nome','text'],['severity','Gravidade','text'],['description','Efeito e tratamento','textarea']]},abilities:{title:'Habilidades',singular:'habilidade',fields:[['name','Nome','text'],['cost','Custo / ativação','text'],['description','Descrição e efeito','textarea']]},inventory:{title:'Inventário',singular:'item',fields:[['name','Nome','text'],['quantity','Quantidade','number'],['slots','Espaços por unidade','number'],['description','Descrição','textarea']]},implants:{title:'Implantes',singular:'implante',fields:[['name','Nome do implante','text'],['percent','Cibernética (%)','number'],['slot','Ponto de instalação','slot'],['description','Efeito','textarea']]},hacks:{title:'Hacks',singular:'hack',fields:[['name','Nome','text'],['dt','DT','number'],['cost','Custo','text'],['description','Efeito','textarea']]},daemons:{title:'Daemons',singular:'daemon',fields:[['name','Nome','text'],['description','Comportamento e efeito','textarea']]},reputations:{title:'Reputação',singular:'reputação',fields:[['name','Nome da gangue','text'],['value','Reputação','number'],['description','Relação e detalhes','textarea']]}};
export const uid=()=>crypto.randomUUID();
export function fresh(){return {id:uid(),name:'Novo personagem',player:'',level:0,role:'',specialization:'',pv:0,pvMax:0,pe:0,peMax:0,pr:0,prMax:0,peLimit:0,prLimit:0,risk:0,riskMarks:Array(DEFAULT_RISK_BOXES).fill(false),movement:9,capacity:5,inventoryUsed:0,brics:0,implantCurrent:0,implantMax:100,implantBase:0,implantSchema:2,hackDt:0,credibility:0,notes:'',notebook:{folders:[],notes:[]},attributes:Object.fromEntries(Object.entries(ATTRIBUTE_GROUPS).map(([key,{fields}])=>[key,{subs:Object.fromEntries(fields.map(name=>[name,0]))}])),...Object.fromEntries(Object.keys(listDefs).map(k=>[k,[]])),history:[]};}
export const implantRegions=[
 {key:'organs',label:'Órgãos internos',code:'ORG',slots:2,side:'left',hint:'Suporte orgânico'},
 {key:'arms',label:'Membros superiores',code:'SUP',slots:1,side:'left',hint:'Braços e antebraços'},
 {key:'skeleton',label:'Esqueleto',code:'ESQ',slots:1,side:'left',hint:'Estrutura corporal'},
 {key:'hands',label:'Mãos',code:'MAN',slots:1,side:'left',hint:'Interfaces manuais'},
 {key:'neural',label:'Sistema neural',code:'NEU',slots:2,side:'right',hint:'Processamento e conexões'},
 {key:'legs',label:'Membros inferiores',code:'INF',slots:1,side:'right',hint:'Pernas e locomoção'},
 {key:'optics',label:'Ópticas',code:'OPT',slots:1,side:'right',hint:'Sistemas visuais'},
 {key:'skin',label:'Pele',code:'PEL',slots:1,side:'right',hint:'Proteção dérmica'},
 {key:'os',label:'Sistema operacional',code:'SYS',slots:1,side:'center',hint:'Interface principal'},
 {key:'spine',label:'Medula',code:'MED',slots:1,side:'center',hint:'Condução e reflexos'}
];
export const implantSlotDefs=implantRegions.flatMap(r=>Array.from({length:r.slots},(_,i)=>({id:r.key+'-'+(i+1),region:r.key,label:r.label+(r.slots>1?' '+(i+1):''),code:r.code+' / 0'+(i+1)})));
export function clampPercent(v){return Math.max(0,Math.min(100,Math.round(Number(v)||0)))}
export function implantTotal(character){return Math.round((Number(character.implantBase)||0)+character.implants.reduce((sum,row)=>sum+(Number(row.percent)||0),0))}
function migrateImplants(base,raw){const occupied=new Set();for(const item of base.implants){item.percent=clampPercent(item.percent);if(!implantSlotDefs.some(s=>s.id===item.slot)||occupied.has(item.slot))item.slot='';if(item.slot)occupied.add(item.slot)}
 const sum=base.implants.reduce((n,r)=>n+r.percent,0);base.implantBase=raw.implantSchema===2?Math.max(-1000,Math.min(1000,Number(raw.implantBase)||0)):(Number(raw.implantCurrent)||0)-sum;base.implantSchema=2;base.implantCurrent=implantTotal(base);
}

export function attributeValue(value){
  const numeric=typeof value==='number'||typeof value==='string'?Number(value):0;
  return Number.isFinite(numeric)?Math.max(0,Math.min(1e9,numeric)):0;
}
function restoreAttributeValues(attributes,raw){
  // Keep values from older backups without showing retired fields in the sheet.
  for(const key of ['carne','mente','cromo','cranio']){
    const previous=raw?.[key];
    if(!previous||typeof previous!=='object')continue;
    const stored=Object.fromEntries(Object.entries(previous.subs??{}).map(([name,value])=>[name,attributeValue(value)]));
    const entry=attributes[key]??{subs:{}};
    entry.subs={...entry.subs,...stored};
    if(Number.isFinite(previous.value))entry.value=previous.value;
    if([4,6,8,10,12,20].includes(previous.die))entry.die=previous.die;
    attributes[key]=entry;
  }
  const cranio=attributes.cranio.subs;
  cranio.Malandragem=attributeValue(raw?.cranio?.subs?.Malandragem??raw?.mente?.subs?.Malandragem);
  cranio.Processamento=attributeValue(raw?.cranio?.subs?.Processamento??raw?.cromo?.subs?.Processamento);
  cranio.Técnica=attributeValue(raw?.cranio?.subs?.Técnica??raw?.mente?.subs?.Técnica);
}

function sheetEntryId(value, ids) {
  const id = typeof value === "string" && /^[\da-f-]{36}$/i.test(value) && !ids.has(value) ? value : uid();
  ids.add(id);
  return id;
}

function notebookRows(rows, convert) {
  if (!Array.isArray(rows) || rows.length > MAX_NOTE_ITEMS) throw Error("Lista de anotações inválida");
  const ids = new Set();
  return rows.map(row => {
    if (!row || typeof row !== "object") throw Error("Registro de anotação inválido");
    return convert(row, sheetEntryId(row.id, ids));
  });
}

function normalizeNotebook(raw, legacyText) {
  const title = (value, fallback) => String(value ?? "").trim().slice(0, MAX_NOTE_TITLE) || fallback;
  const folders = notebookRows(raw?.folders ?? [], (row, id) => ({ id, name: title(row.name, "Nova pasta") }));
  const folderIds = new Set(folders.map(folder => folder.id));
  const notes = notebookRows(raw?.notes ?? [], (row, id) => ({
    id,
    title: title(row.title, "Nova anotação"),
    folderId: folderIds.has(row.folderId) ? row.folderId : "",
    text: String(row.text ?? "").slice(0, MAX_NOTE_TEXT),
  }));
  if (!notes.length && legacyText) notes.push({ id: uid(), title: "Notas do personagem", folderId: "", text: legacyText });
  return { folders, notes };
}

export function syncLegacyNotes(character) {
  character.notes = character.notebook.notes[0]?.text ?? "";
}

export function normalize(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.name !== "string") throw Error("Ficha inválida");
  const base = fresh();
  for (const key of Object.keys(base)) {
    if (key === "id") continue;
    const value = raw[key];
    if (typeof base[key] === "number" && value !== undefined) {
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) throw Error("Valor inválido");
      base[key] = value;
    } else if (typeof base[key] === "string") base[key] = String(value ?? base[key]).slice(0, 20000);
  }
  base.id = typeof raw.id === "string" ? raw.id : uid();
  for (const [key, definition] of Object.entries(listDefs)) {
    const rows = raw[key] ?? [];
    if (!Array.isArray(rows) || rows.length > 1000) throw Error("Lista inválida");
    const ids = new Set();
    base[key] = rows.map(row => {
      if (!row || typeof row !== "object") throw Error("Registro inválido");
      const result = { id: sheetEntryId(row.id, ids) };
      for (const [field, , type] of definition.fields) {
        const value = row[field];
        result[field] = type === "number" ? Number(value ?? 0) : String(value ?? "").slice(0, 20000);
        if (type === "number" && (!Number.isFinite(result[field]) || Math.abs(result[field]) > 1e9)) throw Error("Valor inválido");
      }
      return result;
    });
  }
  base.notebook = normalizeNotebook(raw.notebook, base.notes);
  syncLegacyNotes(base);
  restoreAttributeValues(base.attributes, raw.attributes);
  const savedMarks = Array.isArray(raw.riskMarks) ? raw.riskMarks.slice(0, MAX_RISK_BOXES) : null;
  const boxes = savedMarks?.length ?? DEFAULT_RISK_BOXES;
  base.risk = savedMarks ? savedMarks.filter(mark => mark === true).length : Math.max(0, Math.min(boxes, Math.trunc(base.risk)));
  base.riskMarks = Array.from({ length: boxes }, (_, index) => index < base.risk);
  for (const key of ["pv", "pe", "pr", "pvMax", "peMax", "prMax", "capacity", "movement", "implantCurrent", "implantMax"]) {
    base[key] = Math.max(0, base[key]);
  }
  base.inventoryUsed = Math.min(1e9, Math.max(0, raw.inventoryUsed ?? base.inventory.reduce((sum, row) => {
    return sum + Math.max(0, row.quantity) * Math.max(0, row.slots);
  }, 0)));
  migrateImplants(base, raw);
  if (Array.isArray(raw.history)) {
    base.history = raw.history.filter(roll => roll && typeof roll.label === "string" && Number.isFinite(roll.result))
      .slice(0, MAX_CHARACTER_ROLLS).map(roll => ({
        label: roll.label.slice(0, 100),
        result: roll.result,
        time: Number.isFinite(roll.time) && Math.abs(roll.time) <= 8.64e15 ? roll.time : String(roll.time || "").slice(0, 60),
      }));
  }
  return base;
}
