param(
  [string]$Action = "get",
  [int]$Level = -1,
  [int]$Mute = -1
)
$ErrorActionPreference = "Stop"
$src = @'
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject { }

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
interface IMMDeviceEnumerator
{
    int NotImpl1();
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("D666063F-1587-4E43-81F1-B948E807363F")]
interface IMMDevice
{
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams,
        [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
interface IAudioEndpointVolume
{
    int _0(); int _1(); int _2();
    int SetMasterVolumeLevel(float level, Guid ctx);
    int SetMasterVolumeLevelScalar(float level, Guid ctx);
    int GetMasterVolumeLevel(out float level);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint ch, float level, Guid ctx);
    int SetChannelVolumeLevelScalar(uint ch, float level, Guid ctx);
    int GetChannelVolumeLevel(uint ch, out float level);
    int GetChannelVolumeLevelScalar(uint ch, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid ctx);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

public class TrayVolume
{
    static IAudioEndpointVolume GetVolume()
    {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(0, 1, out dev);
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        dev.Activate(ref iid, 23, IntPtr.Zero, out o);
        return (IAudioEndpointVolume)o;
    }

    public static string Get()
    {
        var v = GetVolume();
        float level;
        v.GetMasterVolumeLevelScalar(out level);
        bool mute;
        v.GetMute(out mute);
        return "{\"ok\":true,\"level\":" + (int)Math.Round(level * 100) + ",\"mute\":" + (mute ? "true" : "false") + "}";
    }

    public static string Set(int percent)
    {
        var v = GetVolume();
        if (percent < 0) percent = 0;
        if (percent > 100) percent = 100;
        v.SetMasterVolumeLevelScalar(percent / 100f, Guid.Empty);
        if (percent > 0)
        {
            bool mute;
            v.GetMute(out mute);
            if (mute) v.SetMute(false, Guid.Empty);
        }
        return Get();
    }

    public static string Mute(int on)
    {
        var v = GetVolume();
        v.SetMute(on != 0, Guid.Empty);
        return Get();
    }
}
'@

try {
  if (-not ("TrayVolume" -as [type])) {
    Add-Type -TypeDefinition $src -Language CSharp
  }
} catch {
  '{"ok":false,"error":"' + ($_.Exception.Message -replace '"','') + '"}'
  exit 0
}

try {
  switch ($Action) {
    "set"  { [TrayVolume]::Set($Level) }
    "mute" { [TrayVolume]::Mute($Mute) }
    default { [TrayVolume]::Get() }
  }
} catch {
  '{"ok":false,"error":"' + ($_.Exception.Message -replace '"','') + '"}'
}
