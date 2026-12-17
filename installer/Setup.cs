using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Markup;
using Forms = System.Windows.Forms;

internal static class Setup {
    static Window ui;
    static bool busy, done;
    static string destination;
    static readonly Assembly assembly = Assembly.GetExecutingAssembly();
    const string RegistryKey = @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Uninstall\AllianceBrowserDesktop_is1";
    static T Find<T>(string name) where T : class { return (T)ui.FindName(name); }
    static void Label(string key, string text) { Find<TextBlock>(key).Text=text; }

    [STAThread]
    static void Main() {
        var app=new Application();
        using (var stream=assembly.GetManifestResourceStream("Layout")) ui=(Window)XamlReader.Load(stream);
        var bg=new BitmapImage();
        using (var stream=assembly.GetManifestResourceStream("Sky")) {
            bg.BeginInit();
            bg.CacheOption=BitmapCacheOption.OnLoad;
            bg.StreamSource=stream;
            bg.EndInit();
        }
        Find<Border>("Art").Background=new ImageBrush(bg){Stretch=Stretch.UniformToFill};
        Label("Version","Windows x64    ·    "+assembly.GetName().Version.ToString(3));
        Label("SizeLabel","Потребуется около "+RequiredMB+" МБ свободного места");
        string fallback=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","AllianceBrowser","Alliance");
        var folder=Find<TextBox>("Folder");
        folder.Text=(string)Microsoft.Win32.Registry.GetValue(RegistryKey,"InstallLocation",fallback)??fallback;
        folder.ToolTip=folder.Text;
        folder.TextChanged+=delegate { folder.ToolTip=folder.Text;Label("ErrorMessage",""); };
        Find<Button>("Browse").Click+=delegate {
            using (var picker=new Forms.FolderBrowserDialog()){
                picker.Description="Выберите папку для Alliance";
                if(Directory.Exists(folder.Text))picker.SelectedPath=folder.Text;
                if(picker.ShowDialog()==Forms.DialogResult.OK){
                    string selected=picker.SelectedPath;
                    folder.Text=Path.GetFileName(selected).Equals("Alliance",StringComparison.OrdinalIgnoreCase)||!HasFiles(selected)?selected:Path.Combine(selected,"Alliance");
                    folder.CaretIndex=folder.Text.Length;
                }
            }
        };
        ui.MouseLeftButtonDown+=delegate(object sender, MouseButtonEventArgs e){if(e.ButtonState==MouseButtonState.Pressed && !(e.Source is TextBox))ui.DragMove();};
        ui.Closing+=delegate(object sender,System.ComponentModel.CancelEventArgs e){e.Cancel=busy;};
        Find<Button>("CloseButton").Click+=delegate{ui.Close();};
        Find<Button>("Install").Click+=Install;
        app.Run(ui);
    }

    static bool HasFiles(string path){
        try{return Directory.Exists(path)&&Directory.GetFileSystemEntries(path).Length!=0;}
        catch{return true;}
    }
    static void ValidateFolder(string path){
        if(path.Length<4||path[1]!=':'||path[2]!='\\'||path.IndexOfAny(new char[]{'"','*','?','<','>','|','{','}'})>=0||path.IndexOf(':',2)>=0)
            throw new Exception("Укажите полный путь к папке на локальном диске.");
        destination=Path.GetFullPath(path).TrimEnd('\\');
        if(destination.Length<4||destination.Length>150)throw new Exception("Выберите папку с более коротким путём, вне корня диска.");
        if(HasFiles(destination)&&!(File.Exists(Path.Combine(destination,"Alliance.exe"))&&File.Exists(Path.Combine(destination,@"resources\app\publisher.pem"))))
            throw new Exception("В папке уже есть другие файлы. Выберите пустую папку или добавьте к пути \\Alliance.");
        if(new DriveInfo(Path.GetPathRoot(destination)).AvailableFreeSpace<RequiredMB*1048576L)
            throw new Exception("Недостаточно свободного места на выбранном диске.");
        foreach(var p in Process.GetProcessesByName("Alliance")){
            string filename=null;
            try{filename=p.MainModule.FileName;}catch{}finally{p.Dispose();}
            if(String.Equals(filename,Path.Combine(destination,"Alliance.exe"),StringComparison.OrdinalIgnoreCase))
                throw new Exception("Закройте установленный Alliance и повторите попытку.");
        }
    }

    static void SetBusy(bool value){
        busy=value;
        Find<StackPanel>("ProgressArea").Visibility=value||done?Visibility.Visible:Visibility.Collapsed;
        Find<StackPanel>("Options").Visibility=value||done?Visibility.Collapsed:Visibility.Visible;
        Find<Button>("Install").IsEnabled=!value;
        Find<Button>("CloseButton").IsEnabled=!value;
        Find<ProgressBar>("Progress").IsIndeterminate=value;
        Find<Button>("Install").Content=value?"Установка…":done?"Готово":"Установить";
    }

    static async void Install(object sender,RoutedEventArgs e){
        if(busy)return;
        if(done){ui.Close();return;}
        try{
            ValidateFolder(Find<TextBox>("Folder").Text.Trim());
            bool shortcut=Find<CheckBox>("Shortcut").IsChecked==true;
            Label("ErrorMessage","");
            Label("Description","Файлы уже в установщике. Интернет не требуется.");
            Label("Phase","Подготовка файлов…");
            SetBusy(true);
            await Task.Run(()=>ExtractAndRun(shortcut));
            done=true;
            Label("Heading","Alliance установлен");
            Label("Description","Браузер доступен в меню «Пуск».");
            Label("Phase",destination);
            Find<ProgressBar>("Progress").Value=100;
            SetBusy(false);
            if(Find<CheckBox>("Launch").IsChecked==true){
                Process.Start(new ProcessStartInfo(Path.Combine(destination,"Alliance.exe")){WorkingDirectory=destination,UseShellExecute=false});
                ui.Close();
            }
        }catch(Exception ex){
            SetBusy(false);
            if(!done)Label("Description","Выберите, где будет установлен браузер.");
            Label("ErrorMessage",ex.Message);
        }
    }

    static void ExtractAndRun(bool shortcut){
        string temp=Path.Combine(Path.GetTempPath(),"Alliance-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(temp);
        string engine=Path.Combine(temp,"Engine.exe");
        try{
            using(var input=assembly.GetManifestResourceStream("Engine"))
            using(var output=new FileStream(engine,FileMode.CreateNew,FileAccess.Write,FileShare.None))input.CopyTo(output);
            ui.Dispatcher.Invoke(new Action(()=>Label("Phase","Распаковка браузера и создание ярлыков…")));
            string args="/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /DIR=\""+destination+"\" /TASKS=\""+(shortcut?"shortcut":"!shortcut")+"\"";
            using(var child=Process.Start(new ProcessStartInfo(engine,args){WorkingDirectory=temp,UseShellExecute=false})){
                child.WaitForExit();
                if(child.ExitCode!=0||!File.Exists(Path.Combine(destination,"Alliance.exe")))
                    throw new Exception("Не удалось установить Alliance. Проверьте права на папку и свободное место. Код "+child.ExitCode+".");
            }
        }finally{
            try{File.Delete(engine);Directory.Delete(temp);}catch(IOException){}
        }
    }
    const int RequiredMB=BuildInfo.Size;
}
