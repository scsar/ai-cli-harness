using System;
using System.Runtime.InteropServices;

namespace Harness
{
    public static class FolderPicker
    {
        private static readonly Guid FileOpenDialog = new Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7");
        private const uint PickFolders = 0x20;
        private const uint ForceFileSystem = 0x40;
        private const uint PathMustExist = 0x800;
        private const uint NoChangeDirectory = 0x8;
        private const uint RequiredOptions = PickFolders | ForceFileSystem | PathMustExist | NoChangeDirectory;
        private const uint FileSystemPath = 0x80058000;
        private const int Cancelled = unchecked((int)0x800704C7);

        public static string Show(IntPtr owner, string title)
        {
            IFileDialog dialog = Create();
            try
            {
                dialog.SetTitle(title);
                int result = dialog.Show(owner);
                if (result == Cancelled) return null;
                Marshal.ThrowExceptionForHR(result);

                IShellItem item;
                dialog.GetResult(out item);
                try
                {
                    IntPtr path;
                    item.GetDisplayName(FileSystemPath, out path);
                    try { return Marshal.PtrToStringUni(path); }
                    finally { Marshal.FreeCoTaskMem(path); }
                }
                finally { Marshal.ReleaseComObject(item); }
            }
            finally { Marshal.ReleaseComObject(dialog); }
        }

        public static bool SupportsFolderMode()
        {
            IFileDialog dialog = Create();
            try
            {
                uint options;
                dialog.GetOptions(out options);
                return (options & RequiredOptions) == RequiredOptions;
            }
            finally { Marshal.ReleaseComObject(dialog); }
        }

        private static IFileDialog Create()
        {
            var dialog = (IFileDialog)Activator.CreateInstance(Type.GetTypeFromCLSID(FileOpenDialog));
            try
            {
                uint options;
                dialog.GetOptions(out options);
                dialog.SetOptions(options | RequiredOptions);
                return dialog;
            }
            catch
            {
                Marshal.ReleaseComObject(dialog);
                throw;
            }
        }

        // Methods are declared in native vtable order through GetResult.
        [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr owner);
            void SetFileTypes(uint count, IntPtr types);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem item);
            void SetFolder(IShellItem item);
            void GetFolder(out IShellItem item);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName(out IntPtr name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void GetResult(out IShellItem item);
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
            void GetParent(out IShellItem item);
            void GetDisplayName(uint type, out IntPtr name);
        }
    }
}
