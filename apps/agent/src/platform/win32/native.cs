using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace DeckNative
{
    public class VolumeResult
    {
        public int level;
        public bool muted;
    }

    public static class Input
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct INPUT
        {
            public uint type;
            public InputUnion U;
        }

        [StructLayout(LayoutKind.Explicit)]
        private struct InputUnion
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
            [FieldOffset(0)] public HARDWAREINPUT hi;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MOUSEINPUT
        {
            public int dx;
            public int dy;
            public uint mouseData;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KEYBDINPUT
        {
            public ushort wVk;
            public ushort wScan;
            public uint dwFlags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct HARDWAREINPUT
        {
            public uint uMsg;
            public ushort wParamL;
            public ushort wParamH;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        private const uint INPUT_KEYBOARD = 1;
        private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const uint KEYEVENTF_UNICODE = 0x0004;
        private const ushort VK_LWIN = 0x5B;

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool LockWorkStation();

        private static INPUT KeyEvent(ushort vk, ushort scan, uint flags)
        {
            INPUT input = new INPUT();
            input.type = INPUT_KEYBOARD;
            input.U = new InputUnion();
            input.U.ki = new KEYBDINPUT
            {
                wVk = vk,
                wScan = scan,
                dwFlags = flags,
                time = 0,
                dwExtraInfo = IntPtr.Zero
            };
            return input;
        }

        public static void SendChord(ushort[] modifiers, ushort key, bool extended)
        {
            List<INPUT> events = new List<INPUT>();

            if (modifiers != null)
            {
                foreach (ushort modifier in modifiers)
                {
                    uint flags = modifier == VK_LWIN ? KEYEVENTF_EXTENDEDKEY : 0;
                    events.Add(KeyEvent(modifier, 0, flags));
                }
            }

            uint keyFlags = extended ? KEYEVENTF_EXTENDEDKEY : 0;
            events.Add(KeyEvent(key, 0, keyFlags));
            events.Add(KeyEvent(key, 0, keyFlags | KEYEVENTF_KEYUP));

            if (modifiers != null)
            {
                for (int i = modifiers.Length - 1; i >= 0; i--)
                {
                    ushort modifier = modifiers[i];
                    uint flags = (modifier == VK_LWIN ? KEYEVENTF_EXTENDEDKEY : 0) | KEYEVENTF_KEYUP;
                    events.Add(KeyEvent(modifier, 0, flags));
                }
            }

            SendInput((uint)events.Count, events.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }

        public static void TypeUnicode(string text)
        {
            if (string.IsNullOrEmpty(text)) return;

            List<INPUT> events = new List<INPUT>();
            foreach (char codeUnit in text)
            {
                events.Add(KeyEvent(0, codeUnit, KEYEVENTF_UNICODE));
                events.Add(KeyEvent(0, codeUnit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
            }
            SendInput((uint)events.Count, events.ToArray(), Marshal.SizeOf(typeof(INPUT)));
        }

        public static double IdleSeconds()
        {
            LASTINPUTINFO info = new LASTINPUTINFO();
            info.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
            if (!GetLastInputInfo(ref info)) return 0;

            uint elapsed = unchecked((uint)(Environment.TickCount - (int)info.dwTime));
            return elapsed / 1000.0;
        }
    }

    public static class Audio
    {
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class MMDeviceEnumerator { }

        [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr ppDevices);
            [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
        }

        [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            [PreserveSig] int GetId(out IntPtr ppId);
            [PreserveSig] int GetState(out int pdwState);
            [PreserveSig] int OpenPropertyStore(int stgmAccess, out IntPtr ppProperties);
        }

        [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioEndpointVolume
        {
            [PreserveSig] int RegisterControlChangeNotify(IntPtr pNotify);
            [PreserveSig] int UnregisterControlChangeNotify(IntPtr pNotify);
            [PreserveSig] int GetChannelCount(out uint pnChannelCount);
            [PreserveSig] int SetMasterVolumeLevel(float fLevelDB, IntPtr pguidEventContext);
            [PreserveSig] int SetMasterVolumeLevelScalar(float fLevel, IntPtr pguidEventContext);
            [PreserveSig] int GetMasterVolumeLevel(out float pfLevelDB);
            [PreserveSig] int GetMasterVolumeLevelScalar(out float pfLevel);
            [PreserveSig] int SetChannelVolumeLevel(uint nChannel, float fLevelDB, IntPtr pguidEventContext);
            [PreserveSig] int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, IntPtr pguidEventContext);
            [PreserveSig] int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
            [PreserveSig] int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
            [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, IntPtr pguidEventContext);
            [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
            [PreserveSig] int GetVolumeStepInfo(out uint pnStep, out uint pnStepCount);
            [PreserveSig] int VolumeStepUp(IntPtr pguidEventContext);
            [PreserveSig] int VolumeStepDown(IntPtr pguidEventContext);
            [PreserveSig] int QueryHardwareSupport(out uint pdwHardwareSupportMask);
            [PreserveSig] int GetVolumeRange(out float minDb, out float maxDb, out float incrementDb);
        }

        private static IAudioEndpointVolume GetEndpointVolume()
        {
            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
            try
            {
                IMMDevice device;
                int hr = enumerator.GetDefaultAudioEndpoint(0, 0, out device);
                if (hr != 0 || device == null)
                    throw new InvalidOperationException("No default render endpoint (HRESULT " + hr + ")");

                try
                {
                    IntPtr devicePointer = Marshal.GetIUnknownForObject(device);
                    try
                    {
                        Guid iid = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
                        IntPtr volumePointer;
                        hr = Marshal.QueryInterface(devicePointer, ref iid, out volumePointer);
                        if (hr != 0 || volumePointer == IntPtr.Zero)
                            throw new InvalidOperationException("IAudioEndpointVolume unavailable (HRESULT " + hr + ")");

                        try
                        {
                            return (IAudioEndpointVolume)Marshal.GetObjectForIUnknown(volumePointer);
                        }
                        finally
                        {
                            Marshal.Release(volumePointer);
                        }
                    }
                    finally
                    {
                        Marshal.Release(devicePointer);
                    }
                }
                finally
                {
                    Marshal.ReleaseComObject(device);
                }
            }
            finally
            {
                Marshal.ReleaseComObject(enumerator);
            }
        }

        public static VolumeResult GetVolume()
        {
            IAudioEndpointVolume volume = GetEndpointVolume();
            try
            {
                float scalar;
                int hr = volume.GetMasterVolumeLevelScalar(out scalar);
                if (hr != 0) throw new InvalidOperationException("GetMasterVolumeLevelScalar failed: " + hr);

                bool muted;
                hr = volume.GetMute(out muted);
                if (hr != 0) throw new InvalidOperationException("GetMute failed: " + hr);

                VolumeResult result = new VolumeResult();
                result.level = (int)Math.Round(scalar * 100f);
                result.muted = muted;
                return result;
            }
            finally
            {
                Marshal.ReleaseComObject(volume);
            }
        }

        public static void SetVolume(int level)
        {
            IAudioEndpointVolume volume = GetEndpointVolume();
            try
            {
                float scalar = Math.Max(0f, Math.Min(100f, level)) / 100f;
                int hr = volume.SetMasterVolumeLevelScalar(scalar, IntPtr.Zero);
                if (hr != 0) throw new InvalidOperationException("SetMasterVolumeLevelScalar failed: " + hr);
            }
            finally
            {
                Marshal.ReleaseComObject(volume);
            }
        }

        public static void StepVolume(int delta)
        {
            SetVolume(GetVolume().level + delta);
        }

        public static void ToggleMute()
        {
            IAudioEndpointVolume volume = GetEndpointVolume();
            try
            {
                bool muted;
                int hr = volume.GetMute(out muted);
                if (hr != 0) throw new InvalidOperationException("GetMute failed: " + hr);

                hr = volume.SetMute(!muted, IntPtr.Zero);
                if (hr != 0) throw new InvalidOperationException("SetMute failed: " + hr);
            }
            finally
            {
                Marshal.ReleaseComObject(volume);
            }
        }
    }
}
