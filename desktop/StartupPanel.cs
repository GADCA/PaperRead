using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal sealed class StartupPanel : Control
{
    private const string StartupText = "正在准备工作区";
    private readonly Bitmap brand;
    private readonly Font wordmark = new Font("Segoe UI", 20, FontStyle.Bold);
    private readonly Font caption = new Font("Segoe UI", 9.75f);
    private readonly Color ink;
    private readonly Color muted;
    private readonly Color track;
    private readonly Color accent;
    private readonly Timer timer = new Timer { Interval = 22 };
    private readonly Stopwatch elapsed = Stopwatch.StartNew();
    private string failure;

    internal StartupPanel()
    {
        Dock = DockStyle.Fill;
        AccessibleName = "PaperThink，" + StartupText;
        AccessibleRole = AccessibleRole.StatusBar;
        SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
        var dark = Equals(Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1), 0);
        BackColor = dark ? Color.FromArgb(21, 25, 32) : Color.FromArgb(248, 249, 251);
        ink = dark ? Color.FromArgb(232, 236, 245) : Color.FromArgb(37, 48, 71);
        muted = dark ? Color.FromArgb(171, 184, 205) : Color.FromArgb(101, 114, 136);
        track = dark ? Color.FromArgb(48, 57, 76) : Color.FromArgb(229, 234, 243);
        accent = dark ? Color.FromArgb(166, 185, 237) : Color.FromArgb(101, 127, 180);
        using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("PaperThink.Brand.png"))
        using (var image = Image.FromStream(source)) brand = new Bitmap(image);
        timer.Tick += delegate { Invalidate(); };
        if (SystemInformation.IsMenuAnimationEnabled) timer.Start();
    }

    internal void ShowFailure(string message)
    {
        failure = message;
        AccessibleName = message;
        timer.Stop();
        Invalidate();
    }

    protected override void OnVisibleChanged(EventArgs args)
    {
        if (!Visible) timer.Stop();
        base.OnVisibleChanged(args);
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        base.OnPaint(args);
        var graphics = args.Graphics;
        var scale = graphics.DpiX / 96f;
        var center = Width / 2f;
        var top = Height / 2f - 87 * scale;
        graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
        graphics.SmoothingMode = SmoothingMode.AntiAlias;
        graphics.DrawImage(brand, center - 44 * scale, top, 88 * scale, 88 * scale);
        TextRenderer.DrawText(graphics, "PaperThink", wordmark, new Rectangle(0, (int)(top + 87 * scale), Width, (int)(35 * scale)), ink,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
        TextRenderer.DrawText(graphics, failure ?? StartupText, caption, new Rectangle((int)(Width * .11), (int)(top + 126 * scale), (int)(Width * .78), (int)(100 * scale)), muted,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.WordBreak);
        if (failure != null) return;

        var progress = timer.Enabled ? (1 - Math.Cos(elapsed.Elapsed.TotalSeconds * Math.PI / 1.5)) / 2 : .5;
        var left = center - 64 * scale;
        var barY = top + 163 * scale;
        var barStart = left + (float)progress * 91 * scale;
        using (var rail = new Pen(track, 3 * scale) { StartCap = LineCap.Round, EndCap = LineCap.Round })
        using (var fill = new Pen(accent, 3 * scale) { StartCap = LineCap.Round, EndCap = LineCap.Round })
        {
            graphics.DrawLine(rail, left, barY, left + 128 * scale, barY);
            graphics.DrawLine(fill, barStart, barY, barStart + 37 * scale, barY);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { timer.Dispose(); brand.Dispose(); caption.Dispose(); wordmark.Dispose(); }
        base.Dispose(disposing);
    }
}
