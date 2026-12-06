"""Windows file locking and write-through publication for the desktop journal."""
from __future__ import annotations

import ctypes
import errno
import msvcrt
import os
from base64 import b64encode
from ctypes import wintypes
from pathlib import Path
import stat
import subprocess
from tempfile import NamedTemporaryFile
from threading import Lock


class Overlapped(ctypes.Structure):
    _fields_ = [
        ("internal", ctypes.c_size_t), ("internal_high", ctypes.c_size_t),
        ("offset", wintypes.DWORD), ("offset_high", wintypes.DWORD), ("event", wintypes.HANDLE),
    ]


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
create_file = kernel32.CreateFileW
create_file.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
                        wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
create_file.restype = wintypes.HANDLE
close_handle = kernel32.CloseHandle
close_handle.argtypes = [wintypes.HANDLE]
close_handle.restype = wintypes.BOOL
lock_file = kernel32.LockFileEx
lock_file.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD,
                      wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(Overlapped)]
lock_file.restype = wintypes.BOOL
move_file = kernel32.MoveFileExW
move_file.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD]
move_file.restype = wintypes.BOOL

INVALID_HANDLE = ctypes.c_void_p(-1).value
GENERIC_READ_WRITE = 0xC0000000
SHARE_READ_WRITE_DELETE = 0x00000007
OPEN_ALWAYS = 4
OPEN_REPARSE_POINT = 0x00200000
LOCK_EXCLUSIVE_NOWAIT = 3
MOVE_WRITE_THROUGH = 8
FILE_ALREADY_EXISTS = {80, 183}
FILE_BUSY = {32, 33, 303}
_verified: dict[Path, tuple[int, int]] = {}
_verification_lock = Lock()


def safe_entry(info: os.stat_result, *, directory: bool = False) -> bool:
    if info.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        return False
    return stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1


def _directory_identity(directory: Path) -> tuple[int, int]:
    info = directory.lstat()
    if not safe_entry(info, directory=True):
        raise OSError("usage_persistent_spool_permissions_invalid")
    return info.st_dev, info.st_ino


def ensure_private_root(directory: Path) -> None:
    with _verification_lock:
        try:
            identity = _directory_identity(directory)
            if _verified.get(directory) == identity:
                return
        except FileNotFoundError:
            pass
        _directory_identity(directory.parent)
        system_root = Path(os.environ.get("SystemRoot", ""))
        if not system_root.is_absolute():
            raise OSError("usage_persistent_spool_permissions_invalid")
        # The app and packages are siblings both in the repo and the installed bundle.
        script_path = Path(__file__).resolve().parents[4] / "packages/local-runtime/src/private-windows-journal.ps1"
        command = b64encode(script_path.read_text(encoding="utf-8").encode("utf-16le")).decode("ascii")
        executable = system_root / "System32/WindowsPowerShell/v1.0/powershell.exe"
        subprocess.run([str(executable), "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", command],
                       env={"SystemRoot": str(system_root), "WORKSPACEX_RECEIPT_ACL_PATH": str(directory)},
                       creationflags=subprocess.CREATE_NO_WINDOW, capture_output=True, timeout=10, check=True)
        _verified[directory] = _directory_identity(directory)


def verify_regular_files(*paths: Path) -> None:
    for path in paths:
        try:
            if not safe_entry(path.lstat()):
                raise OSError("usage_persistent_spool_permissions_invalid")
        except FileNotFoundError:
            continue


def open_exclusive_lock(path: Path) -> int:
    """Keep an OS byte lock until the descriptor closes, including after worker exit."""
    name = os.fspath(path)
    handle = create_file(name, GENERIC_READ_WRITE, SHARE_READ_WRITE_DELETE, None, OPEN_ALWAYS, OPEN_REPARSE_POINT, None)
    if handle == INVALID_HANDLE:
        error = ctypes.get_last_error()
        if error in FILE_BUSY:
            raise BlockingIOError(errno.EAGAIN, "usage_inflight_lock_busy", name)
        raise ctypes.WinError(error)
    try:
        if not lock_file(handle, LOCK_EXCLUSIVE_NOWAIT, 0, 1, 0, ctypes.byref(Overlapped())):
            error = ctypes.get_last_error()
            if error in FILE_BUSY:
                raise BlockingIOError(errno.EAGAIN, "usage_inflight_lock_busy", name)
            raise ctypes.WinError(error)
        return msvcrt.open_osfhandle(handle, os.O_RDWR | os.O_BINARY | os.O_NOINHERIT)
    except BaseException:
        close_handle(handle)
        raise


def publish_fault_marker(path: Path, contents: bytes) -> None:
    """Keep the fault marker separate from the database that failed to persist."""
    with NamedTemporaryFile(mode="wb", prefix=".fault-", dir=path.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(contents)
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            stream.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        if not move_file(os.fspath(temporary), os.fspath(path), MOVE_WRITE_THROUGH):
            error = ctypes.get_last_error()
            if error not in FILE_ALREADY_EXISTS or not safe_entry(path.lstat()):
                raise ctypes.WinError(error)
    finally:
        temporary.unlink(missing_ok=True)
