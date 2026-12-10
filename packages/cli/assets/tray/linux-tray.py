#!/usr/bin/env python3
"""Lightweight Linux system-tray applet for the local TinyCloud Node.

Every action runs the `tinycloud` CLI, which delegates to `tinycloud-node`.
"""

import argparse
import fcntl
import json
import os
import signal
import subprocess
import sys
import threading

try:
    import gi

    gi.require_version("Gtk", "3.0")
    from gi.repository import Gdk, GLib, Gtk  # noqa: E402

    try:
        gi.require_version("AyatanaAppIndicator3", "0.1")
        from gi.repository import AyatanaAppIndicator3 as AppIndicator  # noqa: E402
    except (ValueError, ImportError):
        gi.require_version("AppIndicator3", "0.1")
        from gi.repository import AppIndicator3 as AppIndicator  # noqa: E402
except (ImportError, ValueError) as exc:
    sys.stderr.write(
        "tinycloud tray: GTK 3 and AppIndicator bindings for python3 are required ({}).\n"
        "Debian/Ubuntu: sudo apt install python3-gi gir1.2-ayatanaappindicator3-0.1\n"
        "Fedora: sudo dnf install python3-gobject libayatana-appindicator-gtk3\n"
        "Arch: sudo pacman -S python-gobject libayatana-appindicator\n"
        "Or use `tinycloud node tray --watch` in a terminal.\n".format(exc)
    )
    sys.exit(3)

REFRESH_TIMEOUT_S = 10
ACTION_TIMEOUT_S = 60


class TinyCloudTray:
    def __init__(self, cli_bin: str, interval_ms: int) -> None:
        self.cli_bin = cli_bin
        self.interval_ms = interval_ms
        self.current_url = "http://127.0.0.1:8081"
        self.lan_url = None
        self.remote_url = None
        self.logs_dir = None
        self.data_dir = None
        self.update_command = None
        self.autostart_enabled = False
        self._refresh_lock = threading.Lock()
        self._applying = False

        self.indicator = AppIndicator.Indicator.new(
            "tinycloud-local-node",
            "network-server-symbolic",
            AppIndicator.IndicatorCategory.APPLICATION_STATUS,
        )
        self.indicator.set_status(AppIndicator.IndicatorStatus.ACTIVE)

        self.menu = Gtk.Menu()

        self.status_item = self._item("TinyCloud Node: checking...", None, sensitive=False)
        self.storage_item = self._item("Storage Used: --", None, sensitive=False)
        self.connected_item = self._item("Connected: --", None, sensitive=False)
        self.lan_item = self._item("Copy LAN HTTPS URL", lambda _w: self._copy(self.lan_url))
        self.remote_item = self._item("Copy Remote URL", lambda _w: self._copy(self.remote_url))
        self.menu.append(Gtk.SeparatorMenuItem())

        self.start_item = self._item("Start Node", lambda _w: self._run_action(["node", "start"]))
        self.stop_item = self._item("Stop Node", lambda _w: self._run_action(["node", "stop"]))
        self.restart_item = self._item("Restart Node", lambda _w: self._run_action(["node", "restart"]))
        self._item("Copy Node URL", lambda _w: self._copy(self.current_url))
        self.menu.append(Gtk.SeparatorMenuItem())

        self.logs_item = self._item("Open Logs", lambda _w: self._open(self.logs_dir))
        self.data_item = self._item("Open Data Folder", lambda _w: self._open(self.data_dir))
        self._item("Back Up Node Key (copy command)", lambda _w: self._copy("tinycloud node key backup"))
        self.login_item = Gtk.CheckMenuItem(label="Start at Login")
        self.login_item.connect("toggled", self._toggle_login)
        self.menu.append(self.login_item)
        self.update_item = self._item("Update Available...", lambda _w: self._copy(self.update_command))
        self.menu.append(Gtk.SeparatorMenuItem())

        self._item("Quit Tray", lambda _w: Gtk.main_quit())

        self.menu.show_all()
        for hidden in (self.lan_item, self.remote_item, self.logs_item, self.data_item, self.update_item):
            hidden.hide()
        self.indicator.set_menu(self.menu)

        self._refresh_async()
        GLib.timeout_add(self.interval_ms, self._on_tick)

    def _item(self, label, handler, sensitive=True):
        item = Gtk.MenuItem(label=label)
        if handler is not None:
            item.connect("activate", handler)
        item.set_sensitive(sensitive)
        self.menu.append(item)
        return item

    def _copy(self, value) -> None:
        if not value:
            return
        clipboard = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        clipboard.set_text(value, -1)

    def _open(self, path) -> None:
        if not path:
            return
        try:
            subprocess.Popen(["xdg-open", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as exc:
            sys.stderr.write(f"tinycloud tray: could not open {path}: {exc}\n")

    def _toggle_login(self, widget) -> None:
        if self._applying:
            return
        flag = "--install-autostart" if widget.get_active() else "--uninstall-autostart"
        self._run_action(["node", "tray", flag])

    def _on_tick(self) -> bool:
        self._refresh_async()
        return True

    def _run_action(self, subargs) -> None:
        def worker() -> None:
            try:
                proc = subprocess.run(
                    [self.cli_bin, *subargs, "--json"],
                    capture_output=True,
                    text=True,
                    timeout=ACTION_TIMEOUT_S,
                )
                if proc.returncode != 0:
                    sys.stderr.write(
                        f"tinycloud tray: `{' '.join(subargs)}` failed: {(proc.stderr or proc.stdout).strip()}\n"
                    )
            except (OSError, subprocess.TimeoutExpired) as exc:
                sys.stderr.write(f"tinycloud tray: `{' '.join(subargs)}` failed: {exc}\n")
            GLib.idle_add(self._refresh_async)

        threading.Thread(target=worker, daemon=True).start()

    def _refresh_async(self) -> bool:
        # One refresh at a time; a tick that lands mid-refresh is skipped.
        if not self._refresh_lock.acquire(blocking=False):
            return False

        def worker() -> None:
            try:
                proc = subprocess.run(
                    [self.cli_bin, "node", "tray", "--once", "--json"],
                    capture_output=True,
                    text=True,
                    timeout=REFRESH_TIMEOUT_S,
                )
                if proc.returncode != 0 or not proc.stdout.strip():
                    raise RuntimeError((proc.stderr or proc.stdout or f"exit {proc.returncode}").strip())
                data = json.loads(proc.stdout)
                GLib.idle_add(self._apply_snapshot, data)
            except (OSError, subprocess.TimeoutExpired, RuntimeError, ValueError) as exc:
                sys.stderr.write(f"tinycloud tray: refresh failed: {exc}\n")
                GLib.idle_add(self._apply_error)
            finally:
                self._refresh_lock.release()

        threading.Thread(target=worker, daemon=True).start()
        return False

    def _apply_error(self) -> bool:
        self.status_item.set_label("TinyCloud Node: Error (retrying)")
        self.indicator.set_icon_full("dialog-warning-symbolic", "TinyCloud Node Error")
        return False

    def _apply_snapshot(self, data: dict) -> bool:
        state = str(data.get("state", "stopped"))
        self.current_url = str(data.get("url", self.current_url))
        storage = data.get("storage") or {}
        connected = data.get("connected") or {}
        spaces_count = int(connected.get("spacesCount", 0))
        clients_count = max(
            int(connected.get("activeDelegatesCount", 0)), len(connected.get("localProfiles") or [])
        )

        running = state == "running"
        if running:
            self.status_item.set_label(f"TinyCloud Node: Running ({self.current_url})")
            self.indicator.set_icon_full("network-server-symbolic", "TinyCloud Node Running")
        elif state == "not-installed":
            self.status_item.set_label("TinyCloud Node: Not Installed (run tinycloud setup)")
            self.indicator.set_icon_full("network-offline-symbolic", "TinyCloud Node Not Installed")
        else:
            self.status_item.set_label(f"TinyCloud Node: {state.capitalize()}")
            self.indicator.set_icon_full("network-offline-symbolic", "TinyCloud Node Stopped")
        self.start_item.set_sensitive(not running and state != "not-installed")
        self.stop_item.set_sensitive(running or state == "degraded")
        self.restart_item.set_sensitive(running or state == "degraded")

        self.storage_item.set_label(f"Storage Used: {storage.get('formatted', '0 B')}")
        self.connected_item.set_label(f"Connected: {spaces_count} space(s), {clients_count} app/agent(s)")

        remote = data.get("remote") or {}
        link = data.get("link") or {}
        self.lan_url = link.get("localUrl") or remote.get("lanUrl")
        url = remote.get("url") if remote.get("enabled") else None
        self.remote_url = url if isinstance(url, str) and url.startswith("https://") else None
        self.remote_item.set_label("Copy Remote URL" if remote.get("active") else "Copy Remote URL (connecting)")
        self.logs_dir = data.get("logsDir")
        self.data_dir = data.get("dataDir")

        updates = data.get("updates") or {}
        self.update_command = updates.get("command")
        version = updates.get("cliAvailable") or updates.get("nodeAvailable")
        self.update_item.set_label(
            f"Update Available (v{version}): copy command" if version else "Update Available: copy command"
        )

        for item, visible in (
            (self.lan_item, bool(self.lan_url)),
            (self.remote_item, bool(self.remote_url)),
            (self.logs_item, bool(self.logs_dir)),
            (self.data_item, bool(self.data_dir)),
            (self.update_item, bool(self.update_command)),
        ):
            item.show() if visible else item.hide()

        self._applying = True
        self.autostart_enabled = bool(data.get("autostartEnabled"))
        self.login_item.set_active(self.autostart_enabled)
        self._applying = False
        return False


def acquire_single_instance_lock():
    home = os.environ.get("TC_HOME") or os.path.expanduser("~")
    runtime = os.path.join(home, ".tinycloud", "node", "runtime")
    os.makedirs(runtime, mode=0o700, exist_ok=True)
    handle = open(os.path.join(runtime, "tray.lock"), "a+")
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


def main() -> int:
    parser = argparse.ArgumentParser(description="TinyCloud Local Node System Tray")
    parser.add_argument("--cli", default="tinycloud", help="Path to tinycloud CLI binary")
    parser.add_argument("--interval-ms", type=int, default=15000, help="Refresh interval in ms")
    args = parser.parse_args()

    lock = acquire_single_instance_lock()
    if lock is None:
        sys.stderr.write("tinycloud tray: already running\n")
        return 0

    signal.signal(signal.SIGINT, signal.SIG_DFL)
    TinyCloudTray(args.cli, max(1000, args.interval_ms))
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
