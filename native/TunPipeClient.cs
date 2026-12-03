using System;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;

internal static class TunPipeClient {
    [DllImport("iphlpapi.dll")]
    static extern uint GetBestInterface(uint destination, out uint index);

    static string FindEgress() {
        var candidates = NetworkInterface.GetAllNetworkInterfaces()
            .Where(adapter => adapter.OperationalStatus == OperationalStatus.Up &&
                adapter.NetworkInterfaceType != NetworkInterfaceType.Loopback &&
                adapter.NetworkInterfaceType != NetworkInterfaceType.Tunnel &&
                adapter.Description.IndexOf("Tunnel", StringComparison.OrdinalIgnoreCase) < 0 &&
                adapter.Description.IndexOf("Wintun", StringComparison.OrdinalIgnoreCase) < 0 &&
                !adapter.Name.Equals("Meta", StringComparison.OrdinalIgnoreCase) &&
                !adapter.Name.Equals("Mihomo", StringComparison.OrdinalIgnoreCase))
            .Select(adapter => new { Adapter = adapter, Properties = adapter.GetIPProperties() })
            .ToArray();
        uint index;
        if (GetBestInterface(0x08080808, out index) == 0) {
            var best = candidates.FirstOrDefault(candidate =>
                candidate.Adapter.Supports(NetworkInterfaceComponent.IPv4) &&
                candidate.Properties.GetIPv4Properties().Index == index);
            if (best != null) return best.Adapter.Name;
        }

        // The primary Windows route can point to Meta once TUN is active.
        // Only use an alternate adapter with a real, usable default gateway.
        var fallback = candidates.Select(candidate => new {
            candidate.Adapter,
            Gateways = candidate.Properties.GatewayAddresses.Select(gateway => gateway.Address)
                .Where(address => !IPAddress.IsLoopback(address) &&
                    !IPAddress.Any.Equals(address) && !IPAddress.IPv6Any.Equals(address)).ToArray()
        }).Where(candidate => candidate.Gateways.Length != 0)
          .OrderByDescending(candidate => candidate.Gateways.Any(address => address.AddressFamily == AddressFamily.InterNetwork))
          .ThenByDescending(candidate => candidate.Adapter.Speed)
          .FirstOrDefault();
        return fallback == null ? null : fallback.Adapter.Name;
    }
    static int Main(string[] args) {
        try {
            if (args.Length == 1 && args[0] == "--probe-egress") {
                var name = FindEgress();
                if (String.IsNullOrEmpty(name)) return 3;
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(name);
                return 0;
            }
            if (args.Length != 0) return 2;
            using (var identity = WindowsIdentity.GetCurrent())
            using (var sha = SHA256.Create()) {
                byte[] hash = sha.ComputeHash(Encoding.UTF8.GetBytes(identity.User.Value));
                string pipeName = "ClashDuo.Tun." + BitConverter.ToString(hash, 0, 8).Replace("-", "").ToLowerInvariant();
                // Request individual duplex rights without FILE_CREATE_PIPE_INSTANCE.
                var rights = PipeAccessRights.ReadWrite | PipeAccessRights.Synchronize;
                using (var pipe = new NamedPipeClientStream(".", pipeName, rights,
                    PipeOptions.Asynchronous, TokenImpersonationLevel.Impersonation, HandleInheritability.None)) {
                    pipe.Connect(2000);
                    Console.Error.WriteLine("READY");
                    using (var input = Console.OpenStandardInput())
                    using (var output = Console.OpenStandardOutput()) {
                        var upload = input.CopyToAsync(pipe);
                        var download = pipe.CopyToAsync(output);
                        Task.WhenAny(upload, download).GetAwaiter().GetResult().GetAwaiter().GetResult();
                    }
                }
            }
            return 0;
        } catch (Exception error) {
            Console.Error.WriteLine(error.GetType().Name);
            return 1;
        }
    }
}
