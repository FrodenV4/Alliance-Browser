[Setup]
AppId=AllianceBrowserDesktop
AppName=Alliance
AppVersion={#Version}
DefaultDirName={localappdata}\Programs\AllianceBrowser\Alliance
UsePreviousAppDir=no
UsePreviousTasks=no
DisableDirPage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist\setup
OutputBaseFilename=Engine
SetupIconFile=..\app.ico
UninstallDisplayIcon={app}\Alliance.exe
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=no
RestartApplications=no
AllowCancelDuringInstall=no
[Languages]
Name: russian; MessagesFile: compiler:Languages\Russian.isl
[Tasks]
Name: shortcut; Description: "Ярлык на рабочем столе"
[Files]
Source: "..\dist\Alliance\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "..\node_modules\innosetup\bin\license.txt"; DestDir: "{app}"; DestName: "License-Inno-Setup.txt"; Flags: ignoreversion
[Icons]
Name: "{userprograms}\Alliance"; Filename: "{app}\Alliance.exe"; WorkingDir: "{app}"; AppUserModelID: "Alliance.Browser"
Name: "{userdesktop}\Alliance"; Filename: "{app}\Alliance.exe"; WorkingDir: "{app}"; Tasks: shortcut; Check: not HasLauncher; AppUserModelID: "Alliance.Browser"
Name: "{userdesktop}\Alliance Browser"; Filename: "{app}\Alliance.exe"; WorkingDir: "{app}"; Tasks: shortcut; Check: HasLauncher; AppUserModelID: "Alliance.Browser"
[Code]
function HasLauncher: Boolean;
begin
  Result := FileExists(ExpandConstant('{userdesktop}\Alliance.exe'));
end;
