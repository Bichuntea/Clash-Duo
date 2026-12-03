using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using System.Security.Principal;
using System.Diagnostics;
using System.ComponentModel;
using System.ServiceProcess;
using System.Security.Cryptography;
using System.Text;

internal static class ProxySettings {
  const string KeyPath = @"Software\Microsoft\Windows\CurrentVersion\Internet Settings";
  const string Magic = "LianProxyV1";
  static readonly string[] Names = { "ProxyEnable", "ProxyServer", "ProxyOverride", "AutoConfigURL" };

  [DllImport("wininet.dll", SetLastError = true)]
  static extern bool InternetSetOption(IntPtr handle, int option, IntPtr buffer, int length);

  static RegistryKey Open(bool writable) {
    var key = Registry.CurrentUser.OpenSubKey(KeyPath, writable);
    if (key == null) throw new InvalidOperationException("Windows proxy settings are unavailable");
    return key;
  }

  static void Refresh() {
    InternetSetOption(IntPtr.Zero, 39, IntPtr.Zero, 0); // INTERNET_OPTION_SETTINGS_CHANGED
    InternetSetOption(IntPtr.Zero, 37, IntPtr.Zero, 0); // INTERNET_OPTION_REFRESH
  }

  static bool Exists(RegistryKey key, string name) { return key.GetValueNames().Contains(name); }
  static string Server(RegistryKey key) { return Convert.ToString(key.GetValue("ProxyServer", "")); }
  static bool Enabled(RegistryKey key) { return Convert.ToInt32(key.GetValue("ProxyEnable", 0)) != 0; }
  static string Address(string port) { return "127.0.0.1:" + port; }

  static void Snapshot(string path) {
    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));
    using (var key = Open(false))
    using (var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None))
    using (var writer = new BinaryWriter(stream)) {
      writer.Write(Magic);
      foreach (var name in Names) {
        bool exists = Exists(key, name);
        writer.Write(exists);
        if (exists) {
          writer.Write((int)key.GetValueKind(name));
          writer.Write(Convert.ToString(key.GetValue(name)));
        }
      }
    }
  }

  static void RestoreSnapshot(string path) {
    using (var key = Open(true))
    using (var reader = new BinaryReader(File.OpenRead(path))) {
      if (reader.ReadString() != Magic) throw new InvalidDataException("Invalid proxy snapshot");
      foreach (var name in Names) {
        bool exists = reader.ReadBoolean();
        if (!exists) { if (Exists(key, name)) key.DeleteValue(name); continue; }
        var kind = (RegistryValueKind)reader.ReadInt32();
        string value = reader.ReadString();
        key.SetValue(name, kind == RegistryValueKind.DWord ? (object)Int32.Parse(value) : value, kind);
      }
    }
    Refresh();
  }

  static string Inspect(string port) {
    using (var key = Open(false)) {
      if (Enabled(key) && Server(key) == Address(port)) return "OURS";
      if (Enabled(key) || Exists(key, "AutoConfigURL")) return "CONFLICT";
      return "OFF";
    }
  }

  static int Main(string[] args) {
    try {
      if (args.Length < 2) throw new ArgumentException("Invalid command");
      var command = args[0];
      if(command=="sid"){Console.WriteLine(WindowsIdentity.GetCurrent().User.Value);return 0;}
      if((command=="tun-status"||command=="tun-start")&&args.Length==2){string sid=WindowsIdentity.GetCurrent().User.Value,key;using(var sha=SHA256.Create())key=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(sid)),0,8).Replace("-","").ToLowerInvariant();using(var service=new ServiceController("ClashDuoTun_"+key)){try{var state=service.Status;if(command=="tun-start"&&state!=ServiceControllerStatus.Running){if(state==ServiceControllerStatus.Stopped)service.Start();service.WaitForStatus(ServiceControllerStatus.Running,TimeSpan.FromSeconds(15));}Console.WriteLine(service.Status.ToString().ToUpperInvariant());return 0;}catch(InvalidOperationException){if(command=="tun-status"){Console.WriteLine("MISSING");return 0;}throw;}}}
      if(command=="tun-install"&&args.Length==2){try{var launch=new ProcessStartInfo(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"TunService.exe"),"--install "+WindowsIdentity.GetCurrent().User.Value){UseShellExecute=true,Verb="runas",WindowStyle=ProcessWindowStyle.Hidden};using(var installer=Process.Start(launch)){installer.WaitForExit();return installer.ExitCode;}}catch(Win32Exception error){return error.NativeErrorCode==1223?1223:1;}}
      if (command == "admin" && args.Length == 2) {
        Console.WriteLine(new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator) ? "ADMIN" : "USER");
      } else if (command == "status" && args.Length == 2) {
        Console.WriteLine(Inspect(args[1]));
      } else if (command == "enable" && args.Length == 3) {
        string port = args[1], snapshot = args[2];
        if (File.Exists(snapshot)) throw new InvalidOperationException("Proxy recovery snapshot already exists");
        Snapshot(snapshot);
        try {
          using (var key = Open(true)) {
            key.SetValue("ProxyEnable", 1, RegistryValueKind.DWord);
            key.SetValue("ProxyServer", Address(port), RegistryValueKind.String);
            key.SetValue("ProxyOverride", "", RegistryValueKind.String);
            if (Exists(key, "AutoConfigURL")) key.DeleteValue("AutoConfigURL");
          }
          Refresh();
          Console.WriteLine("ENABLED");
        } catch {
          RestoreSnapshot(snapshot);
          File.Delete(snapshot);
          throw;
        }
      } else if (command == "restore" && args.Length == 3) {
        string port = args[1], snapshot = args[2];
        if (!File.Exists(snapshot)) { Console.WriteLine("NONE"); return 0; }
        if (Inspect(port) == "OURS") {
          using (var key = Open(true)) { key.SetValue("ProxyEnable", 0, RegistryValueKind.DWord); key.SetValue("ProxyServer", "", RegistryValueKind.String); }
          Refresh();
          File.Delete(snapshot);
          Console.WriteLine("RESTORED");
        } else {
          File.Delete(snapshot);
          Console.WriteLine("SKIPPED");
        }
      } else throw new ArgumentException("Invalid command");
      return 0;
    } catch (Exception error) {
      Console.Error.WriteLine(error is InvalidDataException ? "Invalid recovery data" : "Windows proxy operation failed (" + error.GetType().Name + ")");
      return 1;
    }
  }
}
