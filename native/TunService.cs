using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

// The elevated component owns only its pinned Mihomo, a protected runtime file
// and a single authenticated local user's lifetime-bound TUN connection.
// It never executes caller-supplied commands, filenames, installers or binaries.
internal sealed class DuoTunService:ServiceBase {
 const string CoreHash="926bfea2ce48a247d6a7ce4cf641980e416202d5e40fe4ee5c949089ace0e197";
 const string Prefix="ClashDuoTun_";
 readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=8*1024*1024,RecursionLimit=64};
  [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job,int type,IntPtr info,uint size);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [StructLayout(LayoutKind.Sequential)] struct JobBasic {public long ProcessTime,JobTime;public uint Flags;public UIntPtr Min,Max;public uint Count;public UIntPtr Affinity;public uint Priority,Schedule;}
  [StructLayout(LayoutKind.Sequential)] struct JobIo {public ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes;}
  [StructLayout(LayoutKind.Sequential)] struct JobLimits {public JobBasic Basic;public JobIo Io;public UIntPtr ProcessMemory,JobMemory,PeakProcessMemory,PeakJobMemory;}
 IntPtr job;
 string owner,controllerSecret;Thread worker;volatile bool stopping;NamedPipeServerStream pipe;Process core;readonly Queue<string> logLines=new Queue<string>();
 static string RootFor(string sid){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"ClashDuo","TunService","0.4.1",Key(sid));}
 string Root{get{return RootFor(owner);}}
 [DllImport("mscoree.dll",CharSet=CharSet.Unicode)] [return:MarshalAs(UnmanagedType.U1)] static extern bool StrongNameSignatureVerificationEx(string file,[MarshalAs(UnmanagedType.U1)]bool force,[MarshalAs(UnmanagedType.U1)]out bool verified);
 static void VerifyImage(string file){bool verified;byte[] expected=Assembly.GetExecutingAssembly().GetName().GetPublicKeyToken();if(expected.Length==0||!expected.SequenceEqual(AssemblyName.GetAssemblyName(file).GetPublicKeyToken())||!StrongNameSignatureVerificationEx(file,true,out verified)||!verified)throw new InvalidDataException("Installer image identity mismatch");}
 static string Key(string sid){using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(sid)),0,8).Replace("-","").ToLowerInvariant();}
 static string Hash(string path){using(var sha=SHA256.Create())using(var file=File.OpenRead(path))return BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant();}
 internal static string Q(string value){var result=new StringBuilder("\"");int slashes=0;foreach(char character in value){if(character=='\\'){slashes++;continue;}if(character=='\"'){result.Append('\\',slashes*2+1);result.Append(character);}else{result.Append('\\',slashes);result.Append(character);}slashes=0;}result.Append('\\',slashes*2);result.Append('"');return result.ToString();}
 static void Sc(params string[] args){using(var process=Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"sc.exe"),string.Join(" ",args)){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true})){process.StandardOutput.ReadToEnd();process.StandardError.ReadToEnd();process.WaitForExit();if(process.ExitCode!=0)throw new InvalidOperationException("Service configuration failed");}}
 static int Install(string sid){
  if(!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))return 5;
  var user=new SecurityIdentifier(sid);if(!sid.StartsWith("S-1-5-21-"))return 5;
  string source=AppDomain.CurrentDomain.BaseDirectory,sourceCore=Path.Combine(source,"mihomo.exe");if(Hash(sourceCore)!=CoreHash)throw new InvalidDataException("Core checksum mismatch");
  string existingName=Prefix+Key(sid);using(var existing=new ServiceController(existingName)){try{var state=existing.Status;if(state!=ServiceControllerStatus.Running){existing.Start();existing.WaitForStatus(ServiceControllerStatus.Running,TimeSpan.FromSeconds(15));}return 0;}catch(InvalidOperationException){}}
  string installRoot=RootFor(sid);
  Directory.CreateDirectory(installRoot);var security=new DirectorySecurity();security.SetAccessRuleProtection(true,false);security.SetOwner(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null));var inheritance=InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit;
  security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null),FileSystemRights.FullControl,inheritance,PropagationFlags.None,AccessControlType.Allow));
  security.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null),FileSystemRights.FullControl,inheritance,PropagationFlags.None,AccessControlType.Allow));
  security.AddAccessRule(new FileSystemAccessRule(user,FileSystemRights.ReadAndExecute,inheritance,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(installRoot,security);
  string target=Path.Combine(installRoot,"TunService.exe");using(var sourceImage=new FileStream(Process.GetCurrentProcess().MainModule.FileName,FileMode.Open,FileAccess.Read,FileShare.Read))using(var coreImage=new FileStream(sourceCore,FileMode.Open,FileAccess.Read,FileShare.Read)){VerifyImage(Process.GetCurrentProcess().MainModule.FileName);using(var sha=SHA256.Create())if(BitConverter.ToString(sha.ComputeHash(coreImage)).Replace("-","").ToLowerInvariant()!=CoreHash)throw new InvalidDataException("Core checksum mismatch");coreImage.Position=0;using(var destination=File.Create(Path.Combine(installRoot,"mihomo.exe")))coreImage.CopyTo(destination);using(var destination=File.Create(target))sourceImage.CopyTo(destination);VerifyImage(target);if(Hash(Path.Combine(installRoot,"mihomo.exe"))!=CoreHash)throw new InvalidDataException("Installed core checksum mismatch");}
  string name=Prefix+Key(sid),ownerFile=Path.Combine(installRoot,Key(sid)+".owner");File.WriteAllText(ownerFile,sid,Encoding.UTF8);
  using(var controller=new ServiceController(name)){try{var status=controller.Status;if(status==ServiceControllerStatus.Running)return 0;}catch(InvalidOperationException){Sc("create",name,"binPath=",Q(Q(target)+" --service "+sid),"start=","auto","obj=","LocalSystem","DisplayName=",Q("Clash Duo TUN ("+Key(sid)+")"));}}
  // The owning ordinary user may query/start this fixed service, but cannot
  // stop, reconfigure, delete it or change its security descriptor.
  Sc("sdset",name,Q("D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;LCRP;;;"+sid+")"));
  Sc("start",name);return 0;
 }
 static Dictionary<string,object> Map(object value){return value as Dictionary<string,object>;}
 static readonly HashSet<string> TopKeys=new HashSet<string>{"proxies","proxy-groups","rules","sub-rules","dns","ipv6","mode","log-level","mixed-port","bind-address","allow-lan","external-controller","secret","tun","profile","unified-delay","tcp-concurrent"};
 static readonly HashSet<string> ForbiddenKeys=new HashSet<string>(StringComparer.OrdinalIgnoreCase){"external-ui","external-ui-url","external-controller-tls","external-controller-pipe","external-controller-unix","listeners","script","certificate","private-key","ca","geox-url","proxy-providers","rule-providers"};
 static void Inspect(object value,int depth,string context=""){if(depth>48)throw new InvalidDataException("Config nesting limit");var map=Map(value);if(map!=null){foreach(var pair in map){if(ForbiddenKeys.Contains(pair.Key)||(pair.Key=="path"&&context!="ws-opts"&&context!="http-opts"))throw new InvalidDataException("Unsupported file/provider/script option in TUN config");if(pair.Key=="url"){Uri target;if(!Uri.TryCreate(Convert.ToString(pair.Value),UriKind.Absolute,out target)||(target.Scheme!="https"&&target.Scheme!="http"))throw new InvalidDataException("Only HTTP health check URLs are allowed");}Inspect(pair.Value,depth+1,pair.Key);}}else if(value is object[])foreach(var item in (object[])value)Inspect(item,depth+1);}
 internal static Dictionary<string,object> Validate(object input){
  var config=Map(input);if(config==null||config.Keys.Any(key=>!TopKeys.Contains(key)))throw new InvalidDataException("Unsupported TUN configuration fields");Inspect(config,0);
  if(!config.ContainsKey("proxies")||!config.ContainsKey("rules"))throw new InvalidDataException("Missing route");
  if(!config.ContainsKey("secret")||Convert.ToString(config["secret"]).Length<30)throw new InvalidDataException("Invalid controller secret");
  config["mixed-port"]=17890;config["bind-address"]="127.0.0.1";config["allow-lan"]=false;config["external-controller"]="127.0.0.1:17891";
  config["profile"]=new Dictionary<string,object>{{"store-selected",false},{"store-fake-ip",false}};
  config["tun"]=new Dictionary<string,object>{{"enable",true},{"stack","gvisor"},{"auto-route",true},{"strict-route",true},{"auto-detect-interface",true},{"dns-hijack",new[]{"any:53"}}};return config;
 }
 DuoTunService(string sid){owner=sid;ServiceName=Prefix+Key(sid);CanStop=true;}
 protected override void OnStart(string[] args){worker=new Thread(Serve){IsBackground=true};worker.Start();}
 protected override void OnStop(){stopping=true;if(pipe!=null)pipe.Dispose();StopCore();if(worker!=null)worker.Join(4000);}
  void ProtectChild(Process process){job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)return;var limits=new JobLimits();limits.Basic.Flags=0x2000;int size=Marshal.SizeOf(limits);IntPtr memory=Marshal.AllocHGlobal(size);try{Marshal.StructureToPtr(limits,memory,false);if(!SetInformationJobObject(job,9,memory,(uint)size)||!AssignProcessToJobObject(job,process.Handle)){CloseHandle(job);job=IntPtr.Zero;}}finally{Marshal.FreeHGlobal(memory);}}
 void StopCore(){lock(this){if(core==null)return;try{if(!core.HasExited){core.Kill();core.WaitForExit(3000);}}catch{}core.Dispose();core=null;if(job!=IntPtr.Zero){CloseHandle(job);job=IntPtr.Zero;}}}
 void StartCore(object input){
  if(core!=null&&!core.HasExited)throw new InvalidOperationException("TUN is already owned by this connection");var config=Validate(input);string runtime=Path.Combine(Root,"runtime-"+Key(owner));Directory.CreateDirectory(runtime);var runtimeAcl=new DirectorySecurity();runtimeAcl.SetAccessRuleProtection(true,false);var runtimeInheritance=InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit;runtimeAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null),FileSystemRights.FullControl,runtimeInheritance,PropagationFlags.None,AccessControlType.Allow));runtimeAcl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid,null),FileSystemRights.FullControl,runtimeInheritance,PropagationFlags.None,AccessControlType.Allow));Directory.SetAccessControl(runtime,runtimeAcl);
  string corePath=Path.Combine(Root,"mihomo.exe");if(Hash(corePath)!=CoreHash)throw new InvalidDataException("Installed core checksum mismatch");
  controllerSecret=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");config["secret"]=controllerSecret;
  string configPath=Path.Combine(runtime,"active.json");if(File.Exists(configPath))File.Delete(configPath);File.WriteAllText(configPath,json.Serialize(config),new UTF8Encoding(false));
  core=Process.Start(new ProcessStartInfo(corePath,"-f "+Q(configPath)+" -d "+Q(runtime)){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=runtime,RedirectStandardOutput=true,RedirectStandardError=true});core.OutputDataReceived+=(s,e)=>CaptureLog(e.Data);core.ErrorDataReceived+=(s,e)=>CaptureLog(e.Data);core.EnableRaisingEvents=true;core.Exited+=(s,e)=>{try{if(pipe!=null)pipe.Dispose();}catch{}};core.BeginOutputReadLine();core.BeginErrorReadLine();ProtectChild(core);if(job==IntPtr.Zero){StopCore();throw new InvalidOperationException("Cannot supervise privileged core");}
 }
 void CaptureLog(string line){if(line==null)return;lock(logLines){logLines.Enqueue(line.Length>4096?line.Substring(0,4096):line);while(logLines.Count>200)logLines.Dequeue();}}
 internal static bool AllowedController(string method,string path,Dictionary<string,object> body){
  if(method=="GET"&&new[]{"/version","/connections","/rules","/proxies","/proxies/GLOBAL","/configs"}.Contains(path))return body==null;
  if(method=="PATCH"&&path=="/configs")return body!=null&&body.Count==1&&body.ContainsKey("mode")&&new[]{"rule","global","direct"}.Contains(Convert.ToString(body["mode"]));
  if(method=="PUT"&&path.StartsWith("/proxies/")&&!path.Contains("?")&&!path.Contains("#"))return body!=null&&body.Count==1&&body.ContainsKey("name")&&Convert.ToString(body["name"]).Length<=1024;
  if(method=="GET"&&path.StartsWith("/proxies/")&&path.Contains("/delay?")){int query=path.IndexOf('?');string expected="url="+Uri.EscapeDataString("https://cp.cloudflare.com/generate_204")+"&timeout=5000";return body==null&&path.Substring(query+1)==expected;}
  return false;
 }
 object Controller(Dictionary<string,object> request){
  string method=Convert.ToString(request["method"]),path=Convert.ToString(request["path"]);Dictionary<string,object> body=request.ContainsKey("body")?Map(request["body"]):null;
  if(!AllowedController(method,path,body))throw new InvalidDataException("Controller operation denied");
  if(method=="GET"&&path=="/configs")return new{tun=new{enable=core!=null&&!core.HasExited}};
  var web=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:17891"+path);web.Proxy=null;web.Method=method;web.Timeout=7000;web.ReadWriteTimeout=7000;web.Headers["Authorization"]="Bearer "+controllerSecret;
  if(body!=null){byte[] payload=Encoding.UTF8.GetBytes(json.Serialize(body));web.ContentType="application/json";web.ContentLength=payload.Length;using(var stream=web.GetRequestStream())stream.Write(payload,0,payload.Length);}
  using(var response=(HttpWebResponse)web.GetResponse())using(var reader=new StreamReader(response.GetResponseStream())){string content=reader.ReadToEnd();return string.IsNullOrWhiteSpace(content)?new Dictionary<string,object>():json.DeserializeObject(content);}
 }
 static string ReadLine(StreamReader reader){var line=new StringBuilder();int ch;while((ch=reader.Read())!=-1){if(ch=='\n')return line.ToString();if(line.Length>=8*1024*1024)throw new InvalidDataException("Request limit");line.Append((char)ch);}return null;}
 void Serve(){while(!stopping){try{
   var acl=new PipeSecurity();acl.SetAccessRuleProtection(true,false);acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.NetworkSid,null),PipeAccessRights.FullControl,AccessControlType.Deny));acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(owner),PipeAccessRights.ReadWrite,AccessControlType.Allow));acl.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid,null),PipeAccessRights.FullControl,AccessControlType.Allow));
   using(pipe=new NamedPipeServerStream("ClashDuo.Tun."+Key(owner),PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.None,16384,16384,acl)){
    pipe.WaitForConnection();string caller=null;pipe.RunAsClient(()=>caller=WindowsIdentity.GetCurrent().User.Value);if(caller!=owner)throw new UnauthorizedAccessException();
    using(var reader=new StreamReader(pipe,new UTF8Encoding(false),false,16384,true))using(var writer=new StreamWriter(pipe,new UTF8Encoding(false),16384,true){AutoFlush=true}){string line;while(!stopping&&(line=ReadLine(reader))!=null){try{var request=Map(json.DeserializeObject(line));if(request==null||request.Keys.Any(key=>!new[]{"action","config","method","path","body"}.Contains(key)))throw new InvalidDataException("Unsupported request");string action=request.ContainsKey("action")?Convert.ToString(request["action"]):"";
     if(action=="status")writer.WriteLine(json.Serialize(new{ok=true,installed=true,running=core!=null&&!core.HasExited,version="0.4.1"}));
     else if(action=="start"){StartCore(request.ContainsKey("config")?request["config"]:null);writer.WriteLine("{\"ok\":true,\"started\":true}");}
     else if(action=="stop"){StopCore();writer.WriteLine("{\"ok\":true,\"stopped\":true}");}
     else if(action=="controller")writer.WriteLine(json.Serialize(new{ok=true,data=Controller(request)}));
     else if(action=="logs"){string[] lines;lock(logLines){lines=logLines.ToArray();logLines.Clear();}writer.WriteLine(json.Serialize(new{ok=true,lines}));}
     else throw new InvalidDataException("Only status/start/stop are allowed");
    }catch{writer.WriteLine("{\"ok\":false,\"error\":\"TUN request rejected or core failed. Unsupported file/provider options must be removed.\"}");}}}
   }
  }catch{if(!stopping)Thread.Sleep(150);}finally{StopCore();pipe=null;try{string active=Path.Combine(Root,"runtime-"+Key(owner),"active.json");if(File.Exists(active))File.Delete(active);}catch{}}}}
 [STAThread] static int Main(string[] args){try{if(args.Length==2&&args[0]=="--install")return Install(args[1]);if(args.Length==2&&args[0]=="--service"){new SecurityIdentifier(args[1]);ServiceBase.Run(new DuoTunService(args[1]));return 0;}return 2;}catch{return 1;}}
}
