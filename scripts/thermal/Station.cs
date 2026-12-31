// ServeHotels Print Station - .NET Framework 4.8, Windows, no elevated privileges.
// The application makes outbound HTTPS requests only. No local listener, raw
// commands, credential prompts for account PINs, or automatic OS startup.
using System;
using System.Linq;
using System.Drawing;
using System.Drawing.Printing;
using System.Management;
using System.Collections.Generic;
using System.Windows.Forms;
using System.Security.Cryptography;
using System.Text;
using System.IO;
using System.Net;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;

namespace ServeHotels {
  public class Device {
    public string name {get;set;}
    public bool ready {get;set;}
  }
  public class Ticket {
    public Guid id {get;set;}
    public Guid attempt {get;set;}
    public string printer {get;set;}
    public int width {get;set;}
    public string[] lines {get;set;}
  }
  public class Response {
    public bool success {get;set;}
    public string token {get;set;}
    public Ticket job {get;set;}
  }
  public static class Paper {
    public static Device[] Devices() {
      var devices=new List<Device>();
      using(var search=new ManagementObjectSearcher("SELECT Name,PortName,WorkOffline,PrinterStatus,DetectedErrorState,ExtendedPrinterStatus FROM Win32_Printer"))
      using(var rows=search.Get()) {
        foreach(ManagementObject p in rows) using(p) {
          string name=Convert.ToString(p["Name"]);
          string port=Convert.ToString(p["PortName"]);
          if(name.Length==0 || name.Length>180 || Regex.IsMatch(name+" "+port,@"Microsoft Print to PDF|OneNote|XPS Document|^Fax |FILE:|PORTPROMPT:",RegexOptions.IgnoreCase)) continue;
          int state=Convert.ToInt32(p["PrinterStatus"]), error=Convert.ToInt32(p["DetectedErrorState"]);
          int ext=Convert.ToInt32(p["ExtendedPrinterStatus"]);
          bool ready=!Convert.ToBoolean(p["WorkOffline"]) && state!=7 && state!=6 &&
            !new[]{6,7,8,9,11,15,16,17}.Contains(ext) && !new[]{4,6,7,8,9,10,11}.Contains(error);
          devices.Add(new Device{name=name,ready=ready});
        }
      }
      return devices.OrderBy(p=>p.name).Take(64).ToArray();
    }
    // Wrap on measured glyph widths, including long unbroken dish names.
    static IEnumerable<string> Wrap(Graphics g, Font f,string text,float width) {
      string rest=Regex.Replace(text??"", @"[\p{Cc}\p{Cf}]", " ").Trim();
      while(rest.Length>0) {
        int lo=1,hi=rest.Length;
        while(lo<hi) {
          int mid=(hi+lo+1)/2;
          if(g.MeasureString(rest.Substring(0,mid),f).Width<=width)lo=mid;else hi=mid-1;
        }
        if(lo<rest.Length) {
          int space=rest.LastIndexOf(' ',lo);
          if(space>lo/2)lo=space;
          if(lo>1 && Char.IsHighSurrogate(rest[lo-1]))lo--;
        }
        yield return rest.Substring(0,lo);
        rest=rest.Substring(lo).TrimStart();
      }
    }
    public static void Send(Ticket ticket,Action starting,Action<PrintDocument> configure) {
      if(ticket.lines==null||ticket.lines.Length==0||(ticket.width!=58 && ticket.width!=80))throw new ArgumentException();
      using(var doc=new PrintDocument())
      using(var body=new Font("Segoe UI",ticket.width==58?9:10,FontStyle.Bold))
      using(var heading=new Font("Segoe UI",ticket.width==58?11:13,FontStyle.Bold)) {
        doc.PrinterSettings.PrinterName=ticket.printer;
        if(!doc.PrinterSettings.IsValid)throw new InvalidOperationException();
        doc.PrinterSettings.Copies=1;
        doc.PrintController=new StandardPrintController();
        doc.DocumentName="ServeHotels "+ticket.id.ToString("N").Substring(0,10);
        int pageWidth=(int)Math.Round(ticket.width/25.4*100);
        int target=ticket.width==58?182:270;
        doc.DefaultPageSettings.Landscape=false;
        doc.DefaultPageSettings.Margins=new Margins(0,0,0,0);
        doc.DefaultPageSettings.PaperSize=new PaperSize("Thermal",pageWidth,1000);
        if(configure!=null)configure(doc);
        int cursor=0, count=0;
        var lines=new List<KeyValuePair<string,bool>>();
        Action<Graphics,int> layout=(g,width)=>{
          lines.Clear();
          for(int i=0;i<ticket.lines.Length;i++){
            string s=ticket.lines[i];
            bool big=i==0 || s.StartsWith("TOTAL ") || s.StartsWith("CANCEL") || s.StartsWith("STOP ");
            foreach(var part in Wrap(g,big?heading:body,s,width))
              lines.Add(new KeyValuePair<string,bool>(part,big));
          }
        };
        using(var g=doc.PrinterSettings.CreateMeasurementGraphics(doc.DefaultPageSettings)) {
          layout(g,target);
          int height=Math.Min(1100,Math.Max(260,lines.Sum(x=>x.Value?28:22)+80));
          doc.DefaultPageSettings.PaperSize=new PaperSize("Thermal",pageWidth,height);
        }
        doc.PrintPage+=(sender,e)=>{
          var g=e.Graphics;
          int width=Math.Min(target,(int)e.PageSettings.PrintableArea.Width-8);
          if(width<120 || e.PageBounds.Height<120 || ++count>100)throw new InvalidOperationException();
          if(cursor==0)layout(g,width);
          float x=Math.Max(2,(Math.Min(pageWidth,e.PageBounds.Width)-width)/2-e.PageSettings.HardMarginX);
          float y=10;
          float bottom=Math.Min(e.PageBounds.Height,e.PageSettings.PrintableArea.Height)-18;
          while(cursor<lines.Count){
            var l=lines[cursor];
            float advance=l.Value?28:22;
            if(y+advance>bottom)break;
            if(l.Key=="---")g.DrawLine(Pens.Black,x,y+8,x+width,y+8);
            else g.DrawString(l.Key,l.Value?heading:body,Brushes.Black,x,y);
            cursor++;y+=advance;
          }
          e.HasMorePages=cursor<lines.Count;
        };
        starting();
        doc.Print();
        if(count==0 || cursor!=lines.Count)throw new InvalidOperationException();
      }
    }
  }
  public static class Station {
    const string Endpoint="https://atithisarthibackendcode04-production-af89bdd5.up.railway.app/api/thermal/poll";
    static readonly string Store=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ServeHotels","Station.bin");
    public static string Load() {
      if(!File.Exists(Store))return "";
      return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(Store),null,DataProtectionScope.CurrentUser));
    }
    public static void Save(string token){
      if(String.IsNullOrEmpty(token)){if(File.Exists(Store))File.Delete(Store);return;}
      Directory.CreateDirectory(Path.GetDirectoryName(Store));
      File.WriteAllBytes(Store,ProtectedData.Protect(Encoding.UTF8.GetBytes(token),null,DataProtectionScope.CurrentUser));
    }
    public static Response Post(string credential,object data) {
      if(!Regex.IsMatch(credential,@"\A[0-9a-f-]{36}\.\d{1,18}\.[a-z0-9-]{1,120}\.[0-9a-f]{64}\z"))throw new ArgumentException();
      var json=new JavaScriptSerializer();
      var http=(HttpWebRequest)WebRequest.Create(Endpoint);
      http.Method="POST";http.Timeout=15000;http.ReadWriteTimeout=15000;
      http.AllowAutoRedirect=false;
      http.ContentType="application/json";http.Headers["Authorization"]="Station "+credential;
      byte[] bytes=Encoding.UTF8.GetBytes(json.Serialize(data));
      http.ContentLength=bytes.Length;
      using(var body=http.GetRequestStream())body.Write(bytes,0,bytes.Length);
      using(var response=(HttpWebResponse)http.GetResponse())
      using(var reader=new StreamReader(response.GetResponseStream())){
        var result=json.Deserialize<Response>(reader.ReadToEnd());
        if(!result.success)throw new InvalidOperationException();
        return result;
      }
    }
    public static string Submit(Ticket ticket,Device[] printers,Action<Ticket,Action> print) {
      bool started=false;
      if(!printers.Any(p=>p.name==ticket.printer && p.ready))return "failed";
      try{print(ticket,()=>{started=true;});return "spooled";}
      catch{return started?"uncertain":"failed";}
    }
    [STAThread] public static void Main(){
      ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
      Application.EnableVisualStyles();
      Application.Run(new Panel());
    }
  }
  class Panel : Form {
    TextBox code=new TextBox(){UseSystemPasswordChar=true,Width=304,MaxLength=270};
    Button connect=new Button(){Text="Connect",Width=100,Height=34};
    Label status=new Label(){Text="Enter a single-use pairing code.",Width=420,Height=60};
    Label devices=new Label(){Width=420,Height=112};
    Timer timer=new Timer(){Interval=3000};
    string token="";
    object report=null;
    bool working=false;
    public Panel(){
      Text="ServeHotels  |  Print Station";
      StartPosition=FormStartPosition.CenterScreen;
      Font=new Font("Segoe UI",10);BackColor=Color.FromArgb(255,250,244);
      AutoScaleMode=AutoScaleMode.Dpi;
      ClientSize=new Size(478,400);
      var layout=new FlowLayoutPanel(){Dock=DockStyle.Fill,Padding=new Padding(20),AutoScroll=true};
      Controls.Add(layout);
      layout.Controls.Add(new Label(){Text="Kitchen & counter",Width=420,Height=40,Font=new Font("Segoe UI",16,FontStyle.Bold)});
      layout.Controls.Add(new Label(){Text="Owner dashboard  /  Orders  /  Printers",Width=420,Height=34});
      layout.Controls.Add(code);layout.Controls.Add(connect);
      layout.Controls.Add(status);layout.Controls.Add(devices);
      layout.Controls.Add(new Label(){Width=420,Height=62,Text="Keep this window running. Choose only receipt printers in the owner dashboard. Check the paper before retrying."});
      try{token=Station.Load();}catch{status.Text="Pair again using a new code.";}
      connect.Click+=(s,e)=>{
        if(token.Length>0){
          if(MessageBox.Show("Stop on this PC? Also disconnect in Orders / Printers to revoke access.","Stop station",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
          try{Station.Save("");token="";report=null;timer.Stop();status.Text="Station stopped.";Sync();}catch{status.Text="Could not remove local pairing. Disconnect in Orders.";}
        }else Run(code.Text.Trim());
      };
      timer.Tick+=(s,e)=>Run("");
      Shown+=(s,e)=>{Sync();if(token.Length>0)Run("");};
      FormClosing+=(s,e)=>{if(working && e.CloseReason==CloseReason.UserClosing){e.Cancel=true;status.Text="Finishing this request. Try closing again in a moment."; }};
    }
    void Sync(){
      code.Enabled=!working && token.Length==0;connect.Enabled=!working;
      connect.Text=token.Length>0?"Stop":"Connect";
    }
    async void Run(string pairing){
      if(working)return;
      if(token.Length==0 && pairing.Length==0){status.Text="Paste a pairing code first.";return;}
      timer.Stop();working=true;Sync();int delay=3000;code.Clear();
      try{
        if(pairing.Length>0){
          token=await Task.Run(()=>Station.Post(pairing,new{pair=true}).token);
          Station.Save(token);
        }
        var list=await Task.Run(()=>Paper.Devices());
        devices.Text=list.Length==0?"No receipt printer found. Install the driver, then check again.":
          String.Join(Environment.NewLine,list.Take(5).Select(x=>(x.ready?"Ready    ":"Check    ")+x.name));
        var data=new Dictionary<string,object>{{"printers",list}};
        if(report!=null)data["report"]=report;
        var r=await Task.Run(()=>Station.Post(token,data));
        report=null;
        status.Text="Online  /  "+token.Split('.')[2]+"  /  "+DateTime.Now.ToShortTimeString();
        if(r.job!=null){
          var j=r.job;
          var result=await Task.Run(()=>Station.Submit(j,list,(t,a)=>Paper.Send(t,a,null)));
          report=new{id=j.id,attempt=j.attempt,state=result};
          status.Text="Windows queue: "+result+". Check paper output.";
          delay=250;
        }else if(data.ContainsKey("report"))delay=500;
      }catch(WebException e){
        var response=e.Response as HttpWebResponse;
        if(response!=null && response.StatusCode==HttpStatusCode.Unauthorized){
          token="";report=null;status.Text="Code expired or station revoked. Pair again.";
        }else if(response!=null && response.StatusCode==HttpStatusCode.Conflict && report!=null){
          report=null;status.Text="Queue changed. Verify the paper in Orders / Printers.";
        }else {
          status.Text=response!=null && response.StatusCode==HttpStatusCode.Forbidden?"Property access paused. Check the plan and owner.":"Connection interrupted. Retrying automatically.";
          delay=10000;
        }
        if(response!=null)response.Close();
      }catch(ArgumentException){status.Text="Invalid pairing code. Check Orders / Printers.";}
      catch{status.Text="Check Windows printer service, pairing and connection.";delay=10000;}
      finally{working=false;Sync();if(token.Length>0){timer.Interval=delay;timer.Start();}}
    }
  }
}
