using System;
using System.IO;
using ServeHotels;
class Test {
  static void Check(bool ok){if(!ok)throw new Exception("Test failed");}
  static void Main(){
    var list=Paper.Devices();
    Console.WriteLine("Physical print queues visible: "+list.Length);
    var t=new Ticket{printer="TEST",width=58,lines=new[]{"KOT"}};
    var ps=new[]{new Device{name="TEST",ready=false}};
    Check(Station.Submit(t,ps,(a,b)=>{})=="failed");
    ps[0].ready=true;
    Check(Station.Submit(t,ps,(a,b)=>{b();throw new Exception();})=="uncertain");
    Check(Station.Submit(t,ps,(a,b)=>{b();})=="spooled");
    t.printer="Wrong printer";Check(Station.Submit(t,ps,(a,b)=>{})=="failed");
    Console.WriteLine("Disconnected, ambiguous failure, acknowledgement and wrong printer OK");
    foreach(var size in new[]{58,80}){
      t=new Ticket{id=Guid.NewGuid(),attempt=Guid.NewGuid(),printer="Microsoft Print to PDF",width=size,
       lines=new[]{"ADD-ON","KOT-105-02","Table T04","Table QR","NEW ITEMS ONLY","---","2 x Masala Tea","1 x Grilled vegetable sandwich with extra cheese"," > No onion","---","TEST ONLY - DO NOT PREPARE","31/12/2026 11:16 IST"}};
      string path=Path.GetFullPath("Station-"+size+".pdf");
      Paper.Send(t,()=>{},doc=>{doc.PrinterSettings.PrintToFile=true;doc.PrinterSettings.PrintFileName=path;});
      Check(File.Exists(path));
      Console.WriteLine(size+"mm: "+new FileInfo(path).Length+" bytes");
    }
  }
}
