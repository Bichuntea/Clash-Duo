using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Collections.Generic;
using System.Web.Script.Serialization;

// Ordinary user process. No proxy settings, credentials or certificate policy changes.
class SubscriptionFetch {
 public sealed class RequiredProxy:IWebProxy {readonly Uri endpoint;public RequiredProxy(Uri endpoint){this.endpoint=endpoint;}public ICredentials Credentials{get;set;}public Uri GetProxy(Uri destination){return endpoint;}public bool IsBypassed(Uri destination){return false;}}
 public static IWebProxy ResolveSystemProxy(IWebProxy resolver,Uri destination){var endpoint=resolver.GetProxy(destination);if(destination.IsLoopback||endpoint==null||endpoint==destination||endpoint.Scheme!="http")throw new NotSupportedException();return new RequiredProxy(endpoint);}
 static void Main(){string selectedMode="direct";var json=new JavaScriptSerializer{MaxJsonLength=4*1024*1024};try{
  ServicePointManager.SecurityProtocol=(SecurityProtocolType)3072;HttpWebRequest.DefaultMaximumResponseHeadersLength=16;
  var input=json.Deserialize<Dictionary<string,object>>(Console.In.ReadToEnd());
  var uri=new Uri((string)input["url"]);if((uri.Scheme!="http"&&uri.Scheme!="https")||uri.UserInfo!="")throw new Exception();
  string mode=(string)input["mode"];selectedMode=mode;
  var handler=new HttpClientHandler{AllowAutoRedirect=false,MaxResponseHeadersLength=16,AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate,UseProxy=mode!="direct"};
  if(mode=="system")handler.Proxy=ResolveSystemProxy(WebRequest.GetSystemWebProxy(),uri);else if(mode!="direct")throw new NotSupportedException();
  using(var client=new HttpClient(handler)){client.Timeout=TimeSpan.FromSeconds(15);using(var request=new HttpRequestMessage(HttpMethod.Get,uri)){request.Headers.ConnectionClose=true;
   foreach(var pair in (Dictionary<string,object>)input["headers"])if(!request.Headers.TryAddWithoutValidation(pair.Key,Convert.ToString(pair.Value)))throw new Exception();
   // ResponseHeadersRead preserves non-2xx status before any error-body buffering.
   using(var response=client.SendAsync(request,HttpCompletionOption.ResponseHeadersRead).GetAwaiter().GetResult()){
    var headers=new Dictionary<string,string>();foreach(string key in new[]{"Content-Type","Location","Subscription-Userinfo","Profile-Title","Content-Disposition"}){IEnumerable<string> values;if(response.Headers.TryGetValues(key,out values)||response.Content.Headers.TryGetValues(key,out values))headers[key]=String.Join(", ",values);}
    byte[] body=new byte[0];if((int)response.StatusCode==200){using(var stream=response.Content.ReadAsStreamAsync().GetAwaiter().GetResult())using(var output=new MemoryStream()){if(stream.CanTimeout)stream.ReadTimeout=15000;var buffer=new byte[16384];int n;while((n=stream.Read(buffer,0,buffer.Length))>0){if(output.Length+n>2*1024*1024)throw new InvalidDataException();output.Write(buffer,0,n);}body=output.ToArray();}}
    Console.Write(json.Serialize(new{status=(int)response.StatusCode,headers,body=Convert.ToBase64String(body)}));
   }
  }}
 }catch(InvalidDataException){Console.Write(json.Serialize(new{error="SUBSCRIPTION_TOO_LARGE"}));}catch{Console.Write(json.Serialize(new{error=selectedMode=="system"?"SUBSCRIPTION_SYSTEM_PROXY_UNAVAILABLE":"SUBSCRIPTION_TRANSPORT"}));}}
}
