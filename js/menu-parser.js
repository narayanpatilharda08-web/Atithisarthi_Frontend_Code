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
    if(!last||word.y-last.y>Math.max(2,Math.min(last.h,word.h)*0.72)){
      lines.push({y:word.y,h:word.h,words:[word]});
    }else{
      last.words.push(word);
      last.h=Math.max(last.h,word.h);
      last.y+=(word.y-last.y)/last.words.length;
    }
  }
  return lines.map(line=>{
    line.words.sort((a,b)=>a.x-b.x);
    const raw=normalize(line.words.map(x=>x.text).join(" "));
    const text=line.words[0].confidence==null?raw:raw.replace(/(?:\s+[|([]|\s*,)\s*$/u,"").replace(/^\(\s*(?=\p{L}[^)]*$)/u,"");
    return {text,h:line.h,
      uncertain:line.words.some(x=>x.confidence!=null&&x.confidence<65)};
  });
}
export function pageLines(words,width,layout="auto"){
  const left=[],right=[];
  for(const word of words)(word.x+word.w/2<width/2?left:right).push(word);
  const first=bands(left),second=bands(right);
  const priced=line=>{const {label,values}=amounts(line.text);return !!(values.length&&letter.test(label));};
  const split=layout==="two"||layout==="auto"&&first.filter(priced).length>=2&&second.filter(priced).length>=2;
  if(split){
    // A large centred masthead can be cut off at the column boundary.
    for(const [lines,side] of [[first,left],[second,right]]){
      const [head,next]=lines;
      if(next&&head.h>next.h*1.35&&!priced(head)&&priced(next)&&
        side.some(w=>w.confidence!=null&&w.text===head.text&&Math.abs(w.x+w.w/2-width/2)<width*.18))
        lines.shift();
    }
  }
  return split?[first,second]:[bands(words)];
}
function dish(raw,numbered){
  let name=trim(raw.replace(/^\d{1,3}\s*[.)|:]\s*/u,""));
  if(numbered)name=name.replace(/^\d{1,3}\s+(?=\p{L})/u,"");
  let tag="";
  name=name.replace(/(?:^|\s)[([]\s*(veg|non[ -]?veg|egg|v|nv|vegan)\s*[)\]](?=\s|$)/i,(_,type)=>{
    const k=type.toLowerCase();
    tag=k==="v"?"veg":k==="nv"||k.startsWith("non")?"non-veg":k;
    return " ";
  });
  return {name:trim(normalize(name)),tag};
}
// Some PDF text layers pack a whole row of independently priced extras
// into a single text run. Do not split ordinary name | price tables.
function records(line){
  const cells=line.text.split(/\s*\|\s*/u);
  if(cells.length>1&&cells.every(c=>letter.test(amounts(c).label)&&amounts(c).values.length))
    return cells.map(text=>({...line,text}));
  return [line];
}
function fields(text){
  const withoutHours=text.replace(/\s*\|\s*(?:timings?|hours?)\b.*$/i,"");
  const cells=withoutHours.split(/\s*\|\s*/u);
  // Use the first printed name when the next column is a translation.
  const bilingual=/[a-z]/i.test(cells[0])&&/[\u0900-\u0963]/u.test(cells[1]||"")&&!/\d\s*$/.test(cells[1]);
  if(bilingual)cells.splice(1,1);
  return {text:cells.join(" | "),heading:bilingual||text!==withoutHours};
}
function options(label,count){
  const m=label.match(/\(([^()]+)\)\s*$/);
  if(!m||count<2)return null;
  const names=m[1].split(/\s*\/\s*/u);
  return names.length===count&&names.every(x=>letter.test(x)&&x.length<=30)
    ?{base:trim(label.slice(0,m.index)),names}:null;
}
export function extract(pages,layout="auto"){
  const rows=[],unpriced=[],sections=[],warnings=[];
  let category="",portion=[],serial=0;
  for(const [i,page] of pages.entries()){
    if(page.first){category="";portion=[];}
    if(page.ocr&&page.words.length&&page.words.filter(w=>w.confidence>=65).length<page.words.length*.4){
      warnings.push("Page "+(i+1)+" skipped. Text is unclear. Use a sharper, upright close-up without glare.");
      category="";portion=[];continue;
    }
    const start=rows.length,initialCategory=category,initialPortion=portion;
    let columnIndex=0;
    for(const column of pageLines(page.words,page.width,layout)){
      if(columnIndex++){category=initialCategory;portion=initialPortion;}
      const numbered=column.filter(x=>/^\d{1,3}\s+\p{L}/u.test(x.text)&&money.test(x.text)).length>=3;
      let previous=null,lastDishHeight=0;
      for(const line of column.flatMap(records)){
        const entry=fields(line.text);
        const s=trim(entry.text.replace(/^(?:s\.?\s*no\.?|sr\.?\s*no\.?|#)\s+(.+?)\s+(?:price|rate|amount)$/i,"$1"));
        if(!s||skip.test(s)||/^\d+(?:\.\d+)?\s*%\s*(?:gst|tax)\b/i.test(s)||
          (/^[+\d()., /-]+$/.test(s)&&s.replace(/\D/g,"").length>=10))continue;
        const header=s.match(/^(.+?)\s+((?:half\s*[/| -]\s*full|small\s+medium\s+large|regular\s+large))$/iu);
        if(header&&!/^(?:item(?: name)?|dish|particulars|price|quantity)$/i.test(header[1])){
          category=trim(header[1]);portion=sizeNames(header[2]);previous=null;continue;
        }
        const labels=sizeNames(s);
        if(labels.length>=2){portion=labels;continue;}
        if(/^prices?\s+(?:are|include|exclude)\b/i.test(s))continue;
        if(page.ocr&&line.uncertain&&/^\p{L}{1,3}$/u.test(s)&&line.h<lastDishHeight*.4)continue;
        let {label,values}=amounts(entry.text);
        if(!values.length){
          if(letter.test(s)){
            const candidate=dish(s,numbered).name;
            // A small-print description below a priced line is not a new section.
            if(!entry.heading&&lastDishHeight&&(line.h<lastDishHeight*.74||s.split(" ").length>=5&&s.includes(",")||
              /^(?:served with|made with|includes |with |choice of |topped with |[([])/i.test(s))){
              unpriced.push({page:i+1,text:s});
              if(!previous||previous.description)previous=null;
              else previous.description=true;
              continue;
            }
            const short=candidate.length>=2&&candidate.length<=65&&(entry.heading||
              candidate.split(" ").length<=7&&!/[.!?;,]$/.test(line.text)&&!/,.*?,|\d$/.test(s));
            if(short){
              previous={text:candidate,category,portion};
              category=candidate;portion=[];lastDishHeight=0;
              sections.push({page:i+1,text:s});
            }else{
              if(previous&&!previous.description&&s.length>30)previous.description=true;
              else previous=null;
              unpriced.push({page:i+1,text:s});
            }
          }
          continue;
        }
        let inferred=false;
        if(!letter.test(label)&&previous&&(!previous.description||/^(?:rs\.?|₹|inr)\s*\d/i.test(line.text))){
          label=previous.text;category=previous.category;portion=previous.portion;sections.pop();inferred=true;
        }
        previous=null;
        const variants=options(label,values.length);
        if(variants)label=variants.base;
        const {name,tag}=dish(label,numbered);
        if(!letter.test(name)||name.length<2||skip.test(name)){
          unpriced.push({page:i+1,text:s});continue;
        }
        // A number can be part of a name, e.g. Chicken 65. Do not invent sizes.
        if(!variants&&values.length>1&&values.length!==portion.length&&!/\d\s*[|/]\s*\d/.test(s)){
          const last=s.match(money);
          if(last){label=trim(s.slice(0,last.index));values=[values.at(-1)];inferred=true;}
        }
        lastDishHeight=line.h;
        const split=values.length>1,choices=variants?.names||portion;
        if(rows.length+values.length>500)throw Error("More than 500 dishes. Scan fewer pages at a time.");
        values.forEach((price,n)=>{
          const size=split?(values.length===choices.length?choices[n]:"Option "+(n+1)):"";
          const title=(inferred?dish(label,numbered).name:name)+(size?" · "+size:"");
          rows.push({id:++serial,page:i+1,category,name:title,tag,price:price.toFixed(2),source:line.text,
            check:line.uncertain||!category||inferred||!price||price>9999||(split&&values.length!==choices.length)});
        });
      }
    }
    if(rows.length===start)warnings.push("Page "+(i+1)+" had no readable prices. Check the original.");
  }
  return {rows,unpriced,sections,warnings};
}
