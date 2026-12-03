[Setup]
AppId={{0245E024-A18E-41F5-BCF0-2D35603569E8}
AppName=Clash Duo
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}.0
VersionInfoTextVersion={#AppVersion}
VersionInfoProductVersion={#AppVersion}
AppPublisher=Bichuntea
AppPublisherURL=https://github.com/Bichuntea/Clash-Duo
AppSupportURL=https://github.com/Bichuntea/Clash-Duo/issues
AppUpdatesURL=https://github.com/Bichuntea/Clash-Duo/releases
DefaultDirName={localappdata}\Programs\Clash Duo
DefaultGroupName=Clash Duo
DisableProgramGroupPage=yes
AllowNoIcons=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64os
ArchitecturesInstallIn64BitMode=x64os
MinVersion=10.0
SetupArchitecture=x64
SetupIconFile=..\native\ClashDuo.ico
UninstallDisplayIcon={app}\ClashDuo.exe
CloseApplications=no
RestartApplications=no
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "chinesesimp"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[CustomMessages]
chinesesimp.DesktopShortcut=创建桌面快捷方式
chinesesimp.LaunchClashDuo=启动 Clash Duo
chinesesimp.AppRunning=Clash Duo 正在运行。请从系统托盘菜单完全退出后重试。

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopShortcut}"; Flags: unchecked

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Clash Duo"; Filename: "{app}\ClashDuo.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\Clash Duo"; Filename: "{app}\ClashDuo.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\ClashDuo.exe"; Description: "{cm:LaunchClashDuo}"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent unchecked

[Code]
const
  RunKey = 'Software\Microsoft\Windows\CurrentVersion\Run';

function InstalledAppRunning(): Boolean;
var
  InstanceKey: String;
begin
  InstanceKey := UpperCase(Copy(GetSHA256OfString(
    Utf8Encode(LowerCase(AddBackslash(ExpandConstant('{app}'))))), 1, 24));
  Result := CheckForMutexes('Local\ClashDuo_' + InstanceKey);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if InstalledAppRunning() then
    Result := CustomMessage('AppRunning');
end;

function InitializeUninstall(): Boolean;
begin
  Result := not InstalledAppRunning();
  if not Result then
    SuppressibleMsgBox(CustomMessage('AppRunning'), mbError, MB_OK, IDOK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  RunCommand: String;
begin
  if (CurUninstallStep = usPostUninstall) and
     RegQueryStringValue(HKCU, RunKey, 'Clash Duo', RunCommand) and
     (CompareText(RunCommand, '"' + ExpandConstant('{app}\ClashDuo.exe') + '"') = 0) then
    RegDeleteValue(HKCU, RunKey, 'Clash Duo');
end;
