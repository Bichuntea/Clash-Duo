using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Windows.Forms;
internal sealed partial class ProductWindow {
 bool? settingsBusy;string appliedLanguage="";bool languageDirty=true;
 static void SetText(Control control,string text){if(control!=null&&!control.IsDisposed&&control.Text!=text)control.Text=text;}
 void SetTip(Control control,string value){if(control!=null&&!control.IsDisposed&&tips.GetToolTip(control)!=value)tips.SetToolTip(control,value);}
 static void SetMenuText(ToolStripItem item,string value){if(item.Text!=value)item.Text=value;}
 static string UiCatalogSignature(object snapshot){return S(snapshot,"uiRevision");}

 string RuntimeDirectory(){
#if PACKED_RUNTIME
  string data=Environment.GetEnvironmentVariable("LIAN_DATA_DIR");
  if(String.IsNullOrEmpty(data))data=Path.Combine(root,"data");
  data=Path.GetFullPath(data);
  string archive=Path.Combine(root,"runtime.tar.xz");
  string output=Path.Combine(data,"bundled-runtime",BundledRuntime.Archive.Substring(0,16));
  if(ValidRuntime(output))return output;
  if(!HasDigest(archive,BundledRuntime.Archive))
   throw new IOException("便携包中的运行组件不完整，请重新解压。");

  string tar=Path.Combine(Environment.SystemDirectory,"tar.exe");
  if(!File.Exists(tar))throw new IOException("此版本需要 Windows 自带的 tar.exe 来准备运行组件。");
  Directory.CreateDirectory(output);
  string temp=Path.Combine(output,"unpack-"+Guid.NewGuid().ToString("N"));
  Directory.CreateDirectory(temp);
  try{
   string arguments="-xf \""+archive+"\" -C \""+temp+"\" -- node.exe mihomo.exe";
   using(var unpack=Process.Start(new ProcessStartInfo(tar,arguments){UseShellExecute=false,CreateNoWindow=true})){
    if(!unpack.WaitForExit(45000)){
     unpack.Kill();unpack.WaitForExit();
     throw new IOException("准备运行组件超时。");
    }
    if(unpack.ExitCode!=0||!ValidRuntime(temp))throw new IOException("解压或校验运行组件失败。");
   }
   foreach(string name in new[]{"node.exe","mihomo.exe"})
    if(!MoveFileEx(Path.Combine(temp,name),Path.Combine(output,name),0x9))
     throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
  }finally{
   foreach(string name in new[]{"node.exe","mihomo.exe"}){
    string file=Path.Combine(temp,name);
    if(File.Exists(file))File.Delete(file);
   }
   Directory.Delete(temp);
  }
  CompactRuntime(output);
  return output;
#else
  return root;
#endif
 }

#if PACKED_RUNTIME
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern bool MoveFileEx(string source,string target,uint flags);
 static void CompactRuntime(string folder){
  // XPRESS file compression preserves the executable bytes and keeps this cache smaller on NTFS.
  // USB drives and restricted Windows setups can keep the verified files uncompressed.
  string compact=Path.Combine(Environment.SystemDirectory,"compact.exe");
  try{
   if(!File.Exists(compact)||!String.Equals(new DriveInfo(Path.GetPathRoot(folder)).DriveFormat,"NTFS",StringComparison.OrdinalIgnoreCase))return;
   using(var process=Process.Start(new ProcessStartInfo(compact,"/C /EXE:XPRESS4K node.exe mihomo.exe"){
    WorkingDirectory=folder,UseShellExecute=false,CreateNoWindow=true
   })){
    if(process!=null&&!process.WaitForExit(4000)){process.Kill();process.WaitForExit();}
   }
  }catch(System.ComponentModel.Win32Exception){}
  catch(InvalidOperationException){}
  catch(ArgumentException){}
  catch(IOException){}
  catch(UnauthorizedAccessException){}
 }
 static bool ValidRuntime(string folder){
  return HasDigest(Path.Combine(folder,"node.exe"),BundledRuntime.Node)&&
         HasDigest(Path.Combine(folder,"mihomo.exe"),BundledRuntime.Core);
 }
 static bool HasDigest(string path,string expected){
  if(!File.Exists(path))return false;
  using(var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read,128*1024,FileOptions.SequentialScan))
  using(var sha=SHA256.Create())
   return String.Equals(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-",""),expected,StringComparison.OrdinalIgnoreCase);
 }
#endif
}
