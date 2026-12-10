param(
    [Parameter(Mandatory)][int]$ServicePid,
    [Parameter(Mandatory)][int]$ServicePort
)

$ErrorActionPreference = 'Stop'
if (![Environment]::UserInteractive) { exit }

try { $service = [Diagnostics.Process]::GetProcessById($ServicePid) }
catch [ArgumentException] { exit }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$icon = [Drawing.Icon]::new((Join-Path $PSScriptRoot 'service-tray.ico'))
$menu = [Windows.Forms.ContextMenuStrip]::new()
$open = $menu.Items.Add('打开种植角')
$open.add_Click({ [Console]::WriteLine('open') })
$stop = $menu.Items.Add('停止种植服务')
$stop.add_Click({ [Console]::WriteLine('stop') })

$tray = [Windows.Forms.NotifyIcon]::new()
$tray.Icon = $icon
$tray.Text = "窗边番薯种植服务（端口 $ServicePort）"
$tray.ContextMenuStrip = $menu
$tray.add_DoubleClick({ [Console]::WriteLine('open') })

$monitor = [Windows.Forms.Timer]::new()
$monitor.Interval = 750
$monitor.add_Tick({
    if ($service.HasExited) { [Windows.Forms.Application]::ExitThread() }
})

try {
    $tray.Visible = $true
    $monitor.Start()
    [Windows.Forms.Application]::Run()
}
finally {
    $tray.Visible = $false
    $tray.Dispose()
    $monitor.Dispose()
    $menu.Dispose()
    $icon.Dispose()
    $service.Dispose()
}
