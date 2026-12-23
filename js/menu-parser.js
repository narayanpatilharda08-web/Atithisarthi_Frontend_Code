// Page coordinates are in the upright image or PDF viewport, in pixels.
const normalize=s=>s.replace(/[०-९]/gu,c=>String(c.charCodeAt(0)-2406))
  .replace(/[\u200b-\u200f\ufeff]/g,"").replace(/\s+/g," ").trim();
const letter=/\p{L}/u;
const money=/(?:^|[\s:|/₹·•…–—-]|\.{2,})(?:(?:rs\.?|inr|₹)\s*)?(\d{1,3}(?:,\d{3})+|\d{1,7})(\.\d{1,2})?\s*(?:\/\s*[-–—]?|(?:rs\.?|inr|₹))?\s*$/iu;
const skip=/^(?:menu|food menu|our menu|menu card|rate card|price list|page\s*\d*|price|prices|item(?: name)?\s+(?:price|rate)|(?:contact|call|phone|mob|tel|gstin|address|www|https?|order now|taxes|timings|open daily|fssai|whatsapp|gst|all prices|extra taxes)\b.*|मेन्यू|मेनू|मूल्य|क्रमांक)$/iu;
const trim=s=>s.replace(/^[*|•▪★✓♦॰:₹\s-]+|[|…•·:₹.\s–—-]+$/gu,"").trim();
const sizes=/^(?:(?:half|full|regular|small|medium|large|quarter|mini|jumbo|single|double|half plate|full plate|छोटी|बड़ी|हाफ|फुल|s|m|l)\s*[/|·-]?\s*){2,4}$/iu;
function amounts(s){
  let label=s;
  const values=[];
  for(let n=0;n<4;n++){
    const part=label.match(money);
    if(!part)break;
    const price=Number(part[1].replaceAll(",","")+(part[2]||""));
    if(!Number.isFinite(price)||price>10000000)break;
    values.unshift(price);
    label=trim(label.slice(0,part.index));
  }
  return {label:trim(label.replace(/\s+(?:Rs\.?|INR)$/i,"")),values};
}
function sizeNames(s){
  const value=trim(s.replace(/^(?:item(?: name)?|particulars|dish|price|quantity)\s+/i,""));
  if(!sizes.test(value))return [];
  return value.match(/(?:half plate|full plate|[\p{L}\p{M}]+)/giu)||[];
}
function bands(words){
  const lines=[];
  for(const word of [...words].sort((a,b)=>a.y-b.y||a.x-b.x)){
    if(!word.text.trim())continue;
    const last=lines.at(-1);
    if(!last||word.y-last.y>Math.max(2,Math.min(last.h,word.h)*0.62)){
      lines.push({y:word.y,h:word.h,words:[word]});
    }else{
      last.words.push(word);
      last.h=Math.max(last.h,word.h);
      last.y+=(word.y-last.y)/last.words.length;
    }
  }
  return lines.map(line=>{
    line.words.sort((a,b)=>a.x-b.x);
    return {text:normalize(line.words.map(x=>x.text).join(" ")),h:line.h,
      uncertain:line.words.some(x=>x.confidence!=null&&x.confidence<65)};
  });
}
export function pageLines(words,width,layout="auto"){
  const left=[],right=[];
  for(const word of words)(word.x+word.w/2<width/2?left:right).push(word);
  const first=bands(left),second=bands(right);
  const priced=line=>{const {label,values}=amounts(line.text);return !!(values.length&&letter.test(label));};
  const split=layout==="two"||layout==="auto"&&first.filter(priced).length>=2&&second.filter(priced).length>=2;
  return split?[first,second]:[bands(words)];
}
function dish(raw){
  let name=trim(raw.replace(/^(?:\d{1,3}\s*[.)|:]|\d{1,3}\s+(?=\p{L}))\s*/u,""));
  let tag="";
  name=name.replace(/(?:^|\s)[([]\s*(veg|non[ -]?veg|egg|v|nv|vegan)\s*[)\]](?=\s|$)/i,(_,type)=>{
    const k=type.toLowerCase();
    tag=k==="v"?"veg":k==="nv"||k.startsWith("non")?"non-veg":k;
    return " ";
  });
  return {name:trim(normalize(name)),tag};
}
export function extract(pages,layout="auto"){
  const rows=[],unpriced=[],sections=[];
  let category="",portion=[],serial=0;
  for(const [i,page] of pages.entries()){
    for(const column of pageLines(page.words,page.width,layout)){
      let previous=null,lastDishHeight=0;
      for(const line of column){
        const s=trim(line.text);
        if(!s||skip.test(s)||/^(?:\+?91[-\s]?)?\d{10}$/.test(s))continue;
        const header=s.match(/^(.+?)\s+((?:half\s*[/| -]\s*full|small\s+medium\s+large|regular\s+large))$/iu);
        if(header&&!/^(?:item(?: name)?|dish|particulars|price|quantity)$/i.test(header[1])){
          category=trim(header[1]);portion=sizeNames(header[2]);previous=null;continue;
        }
        const labels=sizeNames(s);
        if(labels.length>=2){portion=labels;continue;}
        let {label,values}=amounts(line.text);
        if(!values.length){
          if(letter.test(s)){
            const candidate=dish(s).name;
            // A small-print description below a priced line is not a new section.
            if(lastDishHeight&&(line.h<lastDishHeight*0.74||/^(?:served with|made with|includes |with |choice of |topped with |[([])/i.test(s))){
              unpriced.push({page:i+1,text:s});previous=null;continue;
            }
            const short=candidate.length>=2&&candidate.length<=65&&candidate.split(" ").length<=7&&!/[.!?;,]$/.test(line.text);
            if(short){
              previous={text:candidate,category,portion};
              category=candidate;portion=[];lastDishHeight=0;
              sections.push({page:i+1,text:s});
            }else{
              previous=null;unpriced.push({page:i+1,text:s});
            }
          }
          continue;
        }
        let inferred=false;
        if(!letter.test(label)&&previous){
          label=previous.text;category=previous.category;portion=previous.portion;sections.pop();inferred=true;
        }
        previous=null;
        const {name,tag}=dish(label);
        if(!letter.test(name)||name.length<2||skip.test(name)){
          unpriced.push({page:i+1,text:s});continue;
        }
        // A number can be part of a name, e.g. Chicken 65. Do not invent sizes.
        if(values.length>1&&values.length!==portion.length&&!/\d\s*[|/]\s*\d/.test(s)){
          const last=s.match(money);
          if(last){label=trim(s.slice(0,last.index));values=[values.at(-1)];inferred=true;}
        }
        lastDishHeight=line.h;
        const split=values.length>1;
        if(rows.length+values.length>500)throw Error("More than 500 dishes. Scan fewer pages at a time.");
        values.forEach((price,n)=>{
          const size=split?(values.length===portion.length?portion[n]:"Option "+(n+1)):"";
          const title=(inferred?dish(label).name:name)+(size?" · "+size:"");
          rows.push({id:++serial,page:i+1,category,name:title,tag,price:price.toFixed(2),source:line.text,
            check:line.uncertain||!category||inferred||!price||price>9999||(split&&values.length!==portion.length)});
        });
      }
    }
  }
  return {rows,unpriced,sections};
}
