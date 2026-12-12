using System;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class WindowsLauncher
{
    private const int LaunchFailure = 2147483646;
    private const uint Synchronize = 0x00100000;
    private const uint ProcessQueryLimitedInformation = 0x1000;
    private const uint DuplicateSameAccess = 2;
    private const uint StartfUseStdHandles = 0x100;
    private const uint ExtendedStartupInfoPresent = 0x00080000;
    private const uint CreateNoWindow = 0x08000000;
    private const uint JobObjectLimitKillOnJobClose = 0x2000;
    private const int JobObjectBasicAccountingInformation = 1;
    private const int JobObjectExtendedLimitInformation = 9;
    private static readonly IntPtr HandleListAttribute = new IntPtr(0x00020002);
    private static readonly IntPtr JobListAttribute = new IntPtr(0x0002000D);
    private const uint WaitObject0 = 0;
    private const uint WaitTimeout = 258;
    private const uint Infinite = 0xFFFFFFFF;
    private const int CleanupTimeoutMs = 500;

    public static int Main(string[] args)
    {
        uint ownerPid;
        if (args.Length < 2 || !uint.TryParse(args[0], NumberStyles.None, CultureInfo.InvariantCulture, out ownerPid))
            return LaunchFailure;

        try
        {
            return Run(ownerPid, args);
        }
        catch (Exception)
        {
            return LaunchFailure;
        }
    }

    private static int Run(uint ownerPid, string[] args)
    {
        IntPtr owner = OpenProcess(Synchronize | ProcessQueryLimitedInformation, false, ownerPid);
        if (owner == IntPtr.Zero)
            return LaunchFailure;

        try
        {
            if (!IsLiveOwner(owner))
                return LaunchFailure;

            IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
            if (job == IntPtr.Zero)
                return LaunchFailure;

            try
            {
                ExtendedLimitInformation limits = new ExtendedLimitInformation();
                limits.BasicLimitInformation.LimitFlags = JobObjectLimitKillOnJobClose;
                if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref limits,
                    (uint)Marshal.SizeOf(typeof(ExtendedLimitInformation))))
                    return LaunchFailure;

                IntPtr provider = Launch(job, owner, args);
                if (provider == IntPtr.Zero)
                    return LaunchFailure;

                try
                {
                    uint code = LaunchFailure;
                    bool exited = WaitForMultipleObjects(2, new IntPtr[] { owner, provider }, false, Infinite) == WaitObject0 + 1
                        && GetExitCodeProcess(provider, out code);
                    bool stopped = StopJob(job);
                    return exited && stopped ? unchecked((int)code) : LaunchFailure;
                }
                finally
                {
                    CloseHandle(provider);
                }
            }
            finally
            {
                CloseHandle(job);
            }
        }
        finally
        {
            CloseHandle(owner);
        }
    }

    private static bool IsLiveOwner(IntPtr owner)
    {
        long ownerCreated, helperCreated, exit, kernel, user;
        // Reject a PID reused by a process created after this launcher.
        return GetProcessTimes(owner, out ownerCreated, out exit, out kernel, out user)
            && GetProcessTimes(GetCurrentProcess(), out helperCreated, out exit, out kernel, out user)
            && ownerCreated < helperCreated
            && WaitForSingleObject(owner, 0) == WaitTimeout;
    }

    private static IntPtr Launch(IntPtr job, IntPtr owner, string[] args)
    {
        IntPtr attributes = IntPtr.Zero;
        IntPtr jobList = IntPtr.Zero;
        IntPtr handleList = IntPtr.Zero;
        IntPtr[] handles = new IntPtr[3];
        bool attributesReady = false;
        IntPtr current = GetCurrentProcess();

        try
        {
            for (int i = 0; i < handles.Length; i++)
            {
                // The Win32 standard handle constants are -10, -11 and -12 for stdin, stdout and stderr.
                IntPtr handle = GetStdHandle(-10 - i);
                if (handle == IntPtr.Zero || handle == new IntPtr(-1)
                    || !DuplicateHandle(current, handle, current, out handles[i], 0, true, DuplicateSameAccess))
                    return IntPtr.Zero;
            }

            IntPtr size = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref size);
            if (size == IntPtr.Zero)
                return IntPtr.Zero;
            attributes = Marshal.AllocHGlobal(size);
            attributesReady = InitializeProcThreadAttributeList(attributes, 2, 0, ref size);
            if (!attributesReady)
                return IntPtr.Zero;

            jobList = Marshal.AllocHGlobal(IntPtr.Size);
            Marshal.WriteIntPtr(jobList, job);
            int handleBytes = IntPtr.Size * handles.Length;
            handleList = Marshal.AllocHGlobal(handleBytes);
            for (int i = 0; i < handles.Length; i++)
                Marshal.WriteIntPtr(handleList, i * IntPtr.Size, handles[i]);

            // Set job membership as part of process creation, before any provider code can run.
            if (!UpdateProcThreadAttribute(attributes, 0, JobListAttribute, jobList, new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero)
                || !UpdateProcThreadAttribute(attributes, 0, HandleListAttribute, handleList, new IntPtr(handleBytes), IntPtr.Zero, IntPtr.Zero))
                return IntPtr.Zero;

            StartupInfoEx startup = new StartupInfoEx();
            startup.Info.Size = (uint)Marshal.SizeOf(typeof(StartupInfoEx));
            startup.Info.Flags = StartfUseStdHandles;
            startup.Info.StdInput = handles[0];
            startup.Info.StdOutput = handles[1];
            startup.Info.StdError = handles[2];
            startup.AttributeList = attributes;
            StringBuilder commandLine = new StringBuilder();
            for (int i = 1; i < args.Length; i++)
            {
                if (i > 1)
                    commandLine.Append(' ');
                AppendArgument(commandLine, args[i]);
            }

            ProcessInformation child;
            if (WaitForSingleObject(owner, 0) != WaitTimeout
                || !CreateProcessW(args[1], commandLine, IntPtr.Zero, IntPtr.Zero, true,
                    ExtendedStartupInfoPresent | CreateNoWindow, IntPtr.Zero, null, ref startup, out child))
                return IntPtr.Zero;

            CloseHandle(child.Thread);
            return child.Process;
        }
        finally
        {
            if (attributesReady)
                DeleteProcThreadAttributeList(attributes);
            Marshal.FreeHGlobal(attributes);
            Marshal.FreeHGlobal(jobList);
            Marshal.FreeHGlobal(handleList);
            foreach (IntPtr handle in handles)
            {
                if (handle != IntPtr.Zero)
                    CloseHandle(handle);
            }
        }
    }

    private static void AppendArgument(StringBuilder commandLine, string argument)
    {
        commandLine.Append('"');
        int backslashes = 0;
        foreach (char character in argument)
        {
            if (character == '\\')
            {
                backslashes++;
                continue;
            }

            commandLine.Append('\\', character == '"' ? backslashes * 2 + 1 : backslashes);
            commandLine.Append(character);
            backslashes = 0;
        }
        commandLine.Append('\\', backslashes * 2);
        commandLine.Append('"');
    }

    private static bool StopJob(IntPtr job)
    {
        if (!TerminateJobObject(job, 1))
            return false;

        Stopwatch wait = Stopwatch.StartNew();
        uint size = (uint)Marshal.SizeOf(typeof(BasicAccountingInformation));
        do
        {
            BasicAccountingInformation accounting;
            if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, out accounting, size, IntPtr.Zero))
                return false;
            if (accounting.ActiveProcesses == 0)
                return true;
            Thread.Sleep(10);
        } while (wait.ElapsedMilliseconds < CleanupTimeoutMs);
        return false;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimitInformation
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IoCounters
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ExtendedLimitInformation
    {
        public BasicLimitInformation BasicLimitInformation;
        public IoCounters IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BasicAccountingInformation
    {
        public long TotalUserTime, TotalKernelTime, ThisPeriodTotalUserTime, ThisPeriodTotalKernelTime;
        public uint TotalPageFaultCount, TotalProcesses, ActiveProcesses, TotalTerminatedProcesses;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo
    {
        public uint Size;
        public IntPtr Reserved, Desktop, Title;
        public uint X, Y, XSize, YSize, XCountChars, YCountChars, FillAttribute, Flags;
        public ushort ShowWindow, Reserved2Size;
        public IntPtr Reserved2, StdInput, StdOutput, StdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfoEx
    {
        public StartupInfo Info;
        public IntPtr AttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr Process, Thread;
        public uint ProcessId, ThreadId;
    }

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    private static extern IntPtr OpenProcess(uint desiredAccess, bool inheritHandle, uint processId);

    [DllImport("kernel32.dll")]
    private static extern bool GetProcessTimes(IntPtr process, out long creation, out long exit, out long kernel, out long user);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern IntPtr CreateJobObjectW(IntPtr attributes, string name);

    [DllImport("kernel32.dll")]
    private static extern bool SetInformationJobObject(IntPtr job, int informationClass,
        ref ExtendedLimitInformation information, uint size);

    [DllImport("kernel32.dll")]
    private static extern bool QueryInformationJobObject(IntPtr job, int informationClass,
        out BasicAccountingInformation information, uint size, IntPtr returnSize);

    [DllImport("kernel32.dll")]
    private static extern bool TerminateJobObject(IntPtr job, uint exitCode);

    [DllImport("kernel32.dll")]
    private static extern IntPtr GetStdHandle(int standardHandle);

    [DllImport("kernel32.dll")]
    private static extern bool DuplicateHandle(IntPtr sourceProcess, IntPtr source, IntPtr targetProcess,
        out IntPtr target, uint desiredAccess, bool inheritHandle, uint options);

    [DllImport("kernel32.dll")]
    private static extern bool InitializeProcThreadAttributeList(IntPtr attributes, int count, uint flags, ref IntPtr size);

    [DllImport("kernel32.dll")]
    private static extern bool UpdateProcThreadAttribute(IntPtr attributes, uint flags, IntPtr attribute,
        IntPtr value, IntPtr size, IntPtr previousValue, IntPtr returnSize);

    [DllImport("kernel32.dll")]
    private static extern void DeleteProcThreadAttributeList(IntPtr attributes);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern bool CreateProcessW(string application, StringBuilder commandLine, IntPtr processAttributes,
        IntPtr threadAttributes, bool inheritHandles, uint flags, IntPtr environment, string directory,
        ref StartupInfoEx startup, out ProcessInformation process);

    [DllImport("kernel32.dll")]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

    [DllImport("kernel32.dll")]
    private static extern uint WaitForMultipleObjects(uint count, [In] IntPtr[] handles, bool waitAll, uint milliseconds);

    [DllImport("kernel32.dll")]
    private static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
}
