using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32;

internal static class TunUninstall {
    const string Version = "0.4.1";

    static int Main(string[] args) {
        try {
            if (args.Length == 0) return Elevate();
            if (args.Length != 2 || args[0] != "--uninstall") return 2;
            using (var identity = WindowsIdentity.GetCurrent())
                if (!new WindowsPrincipal(identity).IsInRole(WindowsBuiltInRole.Administrator)) return 5;
            return Uninstall(args[1]);
        } catch (Win32Exception error) {
            return error.NativeErrorCode == 1223 ? 1223 : 1;
        } catch (Exception) {
            return 1;
        }
    }

    static int Elevate() {
        using (var identity = WindowsIdentity.GetCurrent()) {
            string sid = identity.User.Value;
            if (!IsOwnerSid(sid)) return 2;
            var launch = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "--uninstall " + sid) {
                UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden
            };
            using (var elevated = Process.Start(launch)) {
                elevated.WaitForExit();
                return elevated.ExitCode;
            }
        }
    }

    static bool IsOwnerSid(string sid) {
        return Regex.IsMatch(sid, @"\AS-1-5-21-\d+-\d+-\d+-\d+\z");
    }

    static int Uninstall(string sid) {
        if (!IsOwnerSid(sid) || new SecurityIdentifier(sid).Value != sid) return 2;
        string key;
        using (var hash = SHA256.Create())
            key = BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(sid)), 0, 8).Replace("-", "").ToLowerInvariant();

        string serviceName = "ClashDuoTun_" + key;
        string parent = Path.GetFullPath(Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "ClashDuo", "TunService", Version));
        string folder = Path.GetFullPath(Path.Combine(parent, key));
        if (!String.Equals(Path.GetDirectoryName(folder), parent, StringComparison.OrdinalIgnoreCase)) return 3;

        bool hasFiles = Directory.Exists(folder);
        if (hasFiles) VerifyInstallationFolder(folder, key, sid);

        using (var serviceConfig = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\" + serviceName)) {
            if (serviceConfig != null) {
                string expected = "\"" + Path.Combine(folder, "TunService.exe") + "\" --service " + sid;
                string actual = Convert.ToString(serviceConfig.GetValue("ImagePath"));
                if (!String.Equals(actual, expected, StringComparison.OrdinalIgnoreCase)) return 3;
                StopService(serviceName);
                DeleteService(serviceName);
            }
        }
        if (hasFiles) {
            try {
                VerifyInstallationFolder(folder, key, sid);
                Directory.Delete(folder, true);
            } catch (IOException) {
                return 4;
            } catch (UnauthorizedAccessException) {
                return 4;
            }
        }
        return 0;
    }

    static void VerifyInstallationFolder(string folder, string key, string sid) {
        for (var parent = new DirectoryInfo(folder); parent != null; parent = parent.Parent)
            RejectReparsePoint(parent.FullName);
        VerifyTree(folder);
        if (File.ReadAllText(Path.Combine(folder, key + ".owner")).Trim() != sid)
            throw new InvalidDataException("Service ownership does not match");
    }

    static void VerifyTree(string folder) {
        foreach (string entry in Directory.EnumerateFileSystemEntries(folder)) {
            FileAttributes attributes = RejectReparsePoint(entry);
            if ((attributes & FileAttributes.Directory) != 0) VerifyTree(entry);
        }
    }

    static FileAttributes RejectReparsePoint(string path) {
        var attributes = File.GetAttributes(path);
        if ((attributes & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException("Unexpected link in service installation");
        return attributes;
    }

    static void StopService(string name) {
        using (var service = new ServiceController(name)) {
            if (service.Status != ServiceControllerStatus.Stopped) {
                if (service.Status != ServiceControllerStatus.StopPending) service.Stop();
                service.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(25));
            }
        }
    }

    static void DeleteService(string name) {
        var launch = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "sc.exe"), "delete " + name) {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true
        };
        using (var command = Process.Start(launch)) {
            command.StandardOutput.ReadToEnd();
            command.StandardError.ReadToEnd();
            command.WaitForExit();
            if (command.ExitCode != 0 && command.ExitCode != 1060 && command.ExitCode != 1072)
                throw new InvalidOperationException("Service removal failed");
        }
    }
}
