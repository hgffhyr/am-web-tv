# 强制刷新 Windows 的 Wi-Fi 扫描缓存
# netsh 只能读缓存，缓存要等系统自己刷；这里直接调 wlanapi.dll 的 WlanScan 让它立刻扫。
# 输出：扫到的网卡数量（-1 = 打不开句柄，-2 = 枚举网卡失败，-9 = 编译失败）
$src = @"
using System;
using System.Runtime.InteropServices;

public class WlanScanUtil {
    [DllImport("wlanapi.dll", SetLastError = true)]
    static extern int WlanOpenHandle(int dwClientVersion, IntPtr pReserved, out int pdwNegotiatedVersion, out IntPtr phClientHandle);

    [DllImport("wlanapi.dll", SetLastError = true)]
    static extern int WlanCloseHandle(IntPtr hClientHandle, IntPtr pReserved);

    [DllImport("wlanapi.dll", SetLastError = true)]
    static extern int WlanEnumInterfaces(IntPtr hClientHandle, IntPtr pReserved, out IntPtr ppInterfaceList);

    [DllImport("wlanapi.dll", SetLastError = true)]
    static extern int WlanScan(IntPtr hClientHandle, ref Guid pInterfaceGuid, IntPtr pDot11Ssid, IntPtr pIeData, IntPtr pReserved);

    [DllImport("wlanapi.dll")]
    static extern void WlanFreeMemory(IntPtr pMemory);

    public static int ScanAll() {
        int neg; IntPtr h;
        if (WlanOpenHandle(2, IntPtr.Zero, out neg, out h) != 0) return -1;
        IntPtr list;
        if (WlanEnumInterfaces(h, IntPtr.Zero, out list) != 0) { WlanCloseHandle(h, IntPtr.Zero); return -2; }
        int n = Marshal.ReadInt32(list);
        // WLAN_INTERFACE_INFO = GUID(16) + WCHAR[256](512) + state(4) = 532 字节
        for (int i = 0; i < n; i++) {
            IntPtr item = IntPtr.Add(list, 8 + i * 532);
            Guid g = (Guid)Marshal.PtrToStructure(item, typeof(Guid));
            WlanScan(h, ref g, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        }
        WlanFreeMemory(list);
        WlanCloseHandle(h, IntPtr.Zero);
        return n;
    }
}
"@
try {
  Add-Type -TypeDefinition $src -Language CSharp -ErrorAction Stop
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  [WlanScanUtil]::ScanAll()
} catch {
  -9
}
