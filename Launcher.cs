using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("Alliance")]
[assembly: AssemblyProduct("Alliance")]
internal static class Launcher {
    [STAThread]
    private static void Main() {
        string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "AllianceBrowser", "Alliance");
        string exe = Path.Combine(folder, "Alliance.exe");
        try {
            if (!File.Exists(exe)) throw new FileNotFoundException(exe);
            Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = folder, UseShellExecute = false });
        } catch (Exception e) {
            MessageBox.Show("Не удалось запустить Alliance.\n" + e.Message, "Alliance", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
