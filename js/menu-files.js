"use strict";
// Local-only file processing. Never execute worksheet formulas, macros or external references.
const MenuFiles=(()=>{
  const header=["Item Code","Category","Name","Price","Type","Description","Available"];
  const clean=s=>String(s??"").trim();
  const norm=s=>clean(s).normalize("NFKC").toLowerCase().replace(/\s+/gu," ");
  const fail=message=>{throw Error(message);};
  const MB=1024*1024,utf=new TextDecoder("utf-8",{fatal:true});
  const crc=Array.from({length:256},(_,x)=>{
    for(let n=0;n<8;n++)x=(x>>>1)^((x&1)?0xedb88320:0);
    return x;
  });
  // Read only the directory first. Inflate one entry at a time with hard output limits.
  async function archive(file,pictures){
    if(file.size>(pictures?512:5)*MB)fail("File too large. Split into smaller batches.");
    const block=async(a,n)=>new DataView(await file.slice(a,a+n).arrayBuffer());
    const tail=await block(Math.max(0,file.size-65557),65557);
    let pos=tail.byteLength-22;
    while(pos>=0&&tail.getUint32(pos,true)!==0x06054b50)pos--;
    if(pos<0)fail("Invalid ZIP or Excel file.");
    const count=tail.getUint16(pos+10,true),bytes=tail.getUint32(pos+12,true);
    if(count>1500||bytes>2*MB)fail("Too many files in archive.");
    const dir=await block(tail.getUint32(pos+16,true),bytes),entries=new Map();
    let total=0;
    for(let i=0,p=0;i<count;i++){
      const u=n=>dir.getUint16(p+n,true),v=n=>dir.getUint32(p+n,true);
      if(v(0)!==0x02014b50)fail("Invalid archive directory.");
      const path=utf.decode(new Uint8Array(dir.buffer,p+46,u(28))),method=u(10),size=v(24),len=v(20),start=v(42),sum=v(16),flags=u(8);
      p+=46+u(28)+u(30)+u(32);
      if(pictures?(!/\.(png|webp|jpe?g)$/i.test(path)||/(__MACOSX|\/\._)/.test(path)):!/^xl\/(worksheets\/sheet1|sharedStrings|workbook)\.xml$/.test(path))continue;
      if(entries.has(path)||flags&1||![0,8].includes(method))fail("Repeated, encrypted or unsupported file in archive.");
      total+=size;
      if(size>(pictures?5:8)*MB||total>(pictures?512:16)*MB)fail("Archive exceeds the file size limit.");
      entries.set(path,async()=>{
        const h=await block(start,30);
        if(h.getUint32(0,true)!==0x04034b50)fail("Invalid ZIP entry.");
        const from=start+30+h.getUint16(26,true)+h.getUint16(28,true);
        let stream=file.slice(from,from+len).stream();
        if(method===8)stream=stream.pipeThrough(new DecompressionStream("deflate-raw"));
        const reader=stream.getReader(),data=new Uint8Array(size);
        let offset=0,c=-1;
        for(;;){
          const {value,done}=await reader.read();if(done)break;
          if(offset+value.length>size){await reader.cancel();fail("Corrupt archive size.");}
          data.set(value,offset);offset+=value.length;
          for(const byte of value)c=(c>>>8)^crc[(c^byte)&255];
        }
        if(offset!==size||(~c>>>0)!==sum)fail("Damaged file in archive.");
        return data;
      });
    }
    return entries;
  }
  async function excel(file){
    const entries=await archive(file,false);
    const xml=async path=>{
      const read=entries.get("xl/"+path+".xml");if(!read)fail("Use the single-sheet Excel template.");
      const text=utf.decode(await read());
      if(/<!DOCTYPE|<!ENTITY/i.test(text))fail("Unsupported XML in workbook.");
      const root=new DOMParser().parseFromString(text,"application/xml");
      if(root.querySelector("parsererror"))fail("Invalid workbook.");
      return root;
    };
    const all=(doc,name)=>Array.from(doc.getElementsByTagNameNS("*",name));
    if(all(await xml("workbook"),"sheet").length!==1)fail("Upload one worksheet at a time.");
    const text=el=>all(el,"t").map(t=>t.textContent).join("");
    const strings=entries.has("xl/sharedStrings.xml")?all(await xml("sharedStrings"),"si").map(text):[];
    const doc=await xml("worksheets/sheet1");
    if(all(doc,"f").length)fail("This sheet has formulas. Paste values into the template first.");
    return all(doc,"row").map(row=>{
      const cells=[];
      for(const cell of all(row,"c")){
        const ref=cell.getAttribute("r"),kind=cell.getAttribute("t");
        const value=all(cell,"v")[0]?.textContent||"";
        if(!value&&kind!=="inlineStr")continue;
        if(!/^[A-Z]\d+$/.test(ref)||kind==="e")fail("Check the data at "+ref+".");
        const col=ref.charCodeAt(0)-65;
        if(kind==="s"&&!Object.hasOwn(strings,value))fail("Invalid shared string.");
        cells[col]=kind==="inlineStr"?text(cell):kind==="s"?strings[value]:value;
      }
      return cells;
    });
  }
  function csv(text){
    const rows=[];let row=[],field="",quote=false,closed=false;
    const push=()=>{if(row.length>30)fail("Use the menu template columns.");row.push(field);field="";closed=false;};
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quote){
        if(c!=='"')field+=c;
        else if(text[i+1]==='"'){field+=c;i++;}
        else{quote=false;closed=true;}
      }else if(c===",")push();
      else if(c==="\r"||c==="\n"){
        if(c==="\r"&&text[i+1]==="\n")i++;
        push();rows.push(row);row=[];
        if(rows.length>10000)fail("Too many lines.");
      }else if(c==='"'&&!field&&!closed)quote=true;
      else if(closed||c==='"')fail("Check CSV quotation marks on row "+(rows.length+1)+".");
      else field+=c;
    }
    if(quote)fail("Unclosed CSV quotation mark.");
    if(field||row.length||closed){push();rows.push(row);}
    return rows;
  }
  const paise=s=>{
    const v=clean(s);
    if(!/^\d+(\.\d{1,2})?$/.test(v)||Number(v)>10000000)return null;
    return Math.round(Number(v)*100);
  };
  async function sheet(file){
    if(!file||file.size>5*MB||!/\.(csv|xlsx)$/i.test(file.name))fail("Choose a .xlsx or UTF-8 .csv file up to 5 MB.");
    return /\.csv$/i.test(file.name)?csv(utf.decode(await file.arrayBuffer())):await excel(file);
  }
  async function read(file,forPrices=false){
    const rows=await sheet(file);
    const cols=Array.from(rows.shift()||[],norm);
    if(new Set(cols).size!==cols.length||cols.some(x=>!header.map(norm).includes(x))||
      !(forPrices?["item code","price"]:["item code","category","name","price"]).every(k=>cols.includes(k)))
      fail("Use the template column names. Item Code and Price are always required.");
    const records=[];
    rows.forEach((row,i)=>{
      if(!row.some(clean))return;
      if(row.slice(cols.length).some(clean))fail("Missing column heading near row "+(i+2)+".");
      const [code,category,name,price,tag,description,available]=header.map(k=>clean(row[cols.indexOf(norm(k))]));
      records.push({line:i+2,code,category,name,price:paise(price),tag,description,available:norm(available)||"yes"});
    });
    if(!records.length||records.length>500)fail("Choose 1–500 menu rows per import.");
    return records;
  }
  function download(rows,format,name,columns=header){
    const table=[columns,...rows];
    const value=v=>'"'+String(v).replace(/^[\s]*[=+\-@\t\r]/,s=>"'"+s).replaceAll('"','""')+'"';
    const blob=format==="csv"?new Blob(["\ufeff"+table.map(r=>r.map(value).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}):
      StaffReports.tableWorkbook(table);
    const link=document.createElement("a");link.download=name+"."+format;link.href=URL.createObjectURL(blob);
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  async function pictures(files){
    const result=[];
    for(const file of files){
      if(/\.zip$/i.test(file.name)){
        for(const [path,read] of await archive(file,true)){
          const name=path.split(/[\\/]/).pop();
          result.push({name,load:async()=>new File([await read()],name)});
        }
      }else if(/\.(png|webp|jpe?g)$/i.test(file.name)&&file.size<=5*MB)result.push({name:file.name,load:async()=>file});
      else fail("Choose JPEG, PNG or WebP files up to 5 MB each.");
    }
    if(!result.length||result.length>500)fail("Choose 1–500 photos.");
    return result;
  }
  return {read,download,pictures,norm,paise,csv,sheet};
})();
if(typeof module!=="undefined")module.exports=MenuFiles;
