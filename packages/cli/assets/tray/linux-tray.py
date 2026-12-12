#!/usr/bin/env python3
"""Lightweight Linux system-tray applet for the local TinyCloud Node."""

import argparse
import json
import signal
import subprocess
import sys
import threading

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, GLib, Gtk  # noqa: E402

try:
    gi.require_version("AyatanaAppIndicator3", "0.1")
    from gi.repository import AyatanaAppIndicator3 as AppIndicator  # noqa: E402
except (ValueError, ImportError):
    gi.require_version("AppIndicator3", "0.1")
    from gi.repository import AppIndicator3 as AppIndicator  # noqa: E402


class TinyCloudTray:
    def __init__(self, cli_bin: str, interval_ms: int) -> None:
        self.cli_bin = cli_bin
        self.interval_ms = interval_ms
        self.current_url = "http://127.0.0.1:8081"

        self.indicator = AppIndicator.Indicator.new(
            "tinycloud-local-node",
            "network-server-symbolic",
            AppIndicator.IndicatorCategory.APPLICATION_STATUS,
        )
        self.indicator.set_status(AppIndicator.IndicatorStatus.ACTIVE)

        self.menu = Gtk.Menu()

        self.status_item = Gtk.MenuItem(label="TinyCloud Node: checking...")
        self.status_item.set_sensitive(False)
        self.menu.append(self.status_item)

        self.storage_item = Gtk.MenuItem(label="Storage: --")
        self.storage_item.set_sensitive(False)
        self.menu.append(self.storage_item)

        self.connected_item = Gtk.MenuItem(label="Connected: --")
        self.connected_item.set_sensitive(False)
        self.menu.append(self.connected_item)

        self.lan_item = Gtk.MenuItem(label="LAN HTTPS: Off")
        self.lan_item.set_sensitive(False)
        self.menu.append(self.lan_item)

        self.remote_item = Gtk.MenuItem(label="Remote: Off")
        self.remote_item.set_sensitive(False)
        self.menu.append(self.remote_item)

        self.renew_link_item = Gtk.MenuItem(label="Link Approval Expires Soon — Renew...")
        self.renew_link_item.set_no_show_all(True)
        self.renew_link_item.connect("activate", lambda _w: self._renew_link_approval())
        self.menu.append(self.renew_link_item)

        self.menu.append(Gtk.SeparatorMenuItem())

        self.start_item = Gtk.MenuItem(label="Start Node")
        self.start_item.connect("activate", lambda _w: self._run_action(["node", "start"]))
        self.menu.append(self.start_item)

        self.stop_item = Gtk.MenuItem(label="Stop Node")
        self.stop_item.connect("activate", lambda _w: self._run_action(["node", "stop"]))
        self.menu.append(self.stop_item)

        self.restart_item = Gtk.MenuItem(label="Restart Node")
        self.restart_item.connect("activate", lambda _w: self._run_action(["node", "restart"]))
        self.menu.append(self.restart_item)

        self.copy_item = Gtk.MenuItem(label="Copy Node URL")
        self.copy_item.connect("activate", self._copy_url)
        self.menu.append(self.copy_item)

        self.menu.append(Gtk.SeparatorMenuItem())

        quit_item = Gtk.MenuItem(label="Quit Tray")
        quit_item.connect("activate", lambda _w: Gtk.main_quit())
        self.menu.append(quit_item)

        self.menu.show_all()
        self.renew_link_item.hide()
        self.indicator.set_menu(self.menu)

        self._refresh_async()
        GLib.timeout_add(self.interval_ms, self._on_tick)

    def _copy_url(self, _widget: object) -> None:
        clipboard = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        clipboard.set_text(self.current_url, -1)

    def _on_tick(self) -> bool:
        self._refresh_async()
        return True

    def _renew_link_approval(self) -> None:
        self.renew_link_item.set_sensitive(False)
        self.renew_link_item.set_label("Waiting for OpenKey approval...")
        self._run_action(["node", "link", "auth", "--renew", "--open"], timeout=960)

    def _run_action(self, subargs: list[str], timeout: int = 20) -> None:
        def worker() -> None:
            try:
                subprocess.run([self.cli_bin, *subargs, "--json"], capture_output=True, timeout=timeout)
            except Exception:
                pass
            finally:
                GLib.idle_add(self._refresh_async)

        threading.Thread(target=worker, daemon=True).start()

    def _refresh_async(self) -> bool:
        def worker() -> None:
            try:
                proc = subprocess.run(
                    [self.cli_bin, "node", "tray", "--once", "--json"],
                    capture_output=True,
                    text=True,
                    timeout=8,
                )
                if proc.returncode == 0 and proc.stdout.strip():
                    data = json.loads(proc.stdout)
                    GLib.idle_add(self._apply_snapshot, data)
            except Exception:
                pass

        threading.Thread(target=worker, daemon=True).start()
        return False

    def _apply_snapshot(self, data: dict) -> bool:
        state = str(data.get("state", "stopped"))
        url = str(data.get("url", self.current_url))
        self.current_url = url
        storage = data.get("storage") or {}
        formatted = str(storage.get("formatted", "0 B"))
        connected = data.get("connected") or {}
        spaces_count = int(connected.get("spacesCount", 0))
        delegates_count = int(connected.get("activeDelegatesCount", 0))
        profiles_count = len(connected.get("localProfiles") or [])
        clients_count = max(delegates_count, profiles_count)

        if state == "running":
            self.status_item.set_label(f"TinyCloud Node: Running ({url})")
            self.indicator.set_icon_full("emblem-default", "TinyCloud Node Running")
            self.start_item.set_sensitive(False)
            self.stop_item.set_sensitive(True)
            self.restart_item.set_sensitive(True)
        else:
            self.status_item.set_label(f"TinyCloud Node: {state.capitalize()}")
            self.indicator.set_icon_full("network-offline-symbolic", "TinyCloud Node Stopped")
            self.start_item.set_sensitive(True)
            self.stop_item.set_sensitive(state == "degraded")
            self.restart_item.set_sensitive(True)

        self.storage_item.set_label(f"Storage Used: {formatted}")
        self.connected_item.set_label(
            f"Connected: {spaces_count} space(s), {clients_count} app/agent(s)"
        )
        remote = data.get("remote") or {}
        link = data.get("link") or {}
        lan_url = link.get("localUrl") or remote.get("lanUrl")
        if lan_url:
            self.lan_item.set_label(f"LAN HTTPS: {lan_url}")
        else:
            self.lan_item.set_label("LAN HTTPS: Off")

        if remote.get("enabled") and remote.get("url"):
            suffix = "" if remote.get("active", True) else " (connecting)"
            self.remote_item.set_label(f"Remote: {remote['url']}{suffix}")
        else:
            self.remote_item.set_label("Remote: Off (127.0.0.1 only)")

        needs_renewal = bool(link.get("needsRenewal", False))
        if needs_renewal:
            delegation_status = link.get("delegationStatus")
            days_remaining = link.get("delegationDaysRemaining")
            if delegation_status == "expired":
                self.renew_link_item.set_label("Link Approval Expired — Renew...")
            elif isinstance(days_remaining, (int, float)) and not isinstance(days_remaining, bool):
                self.renew_link_item.set_label(
                    f"Link Approval Expires Soon ({int(days_remaining)}d) — Renew..."
                )
            else:
                self.renew_link_item.set_label("Link Approval Expires Soon — Renew...")
            self.renew_link_item.set_sensitive(True)
            self.renew_link_item.show()
        else:
            self.renew_link_item.hide()
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="TinyCloud Local Node System Tray")
    parser.add_argument("--cli", default="tinycloud", help="Path to tinycloud CLI binary")
    parser.add_argument("--interval-ms", type=int, default=5000, help="Refresh interval in ms")
    args = parser.parse_args()

    signal.signal(signal.SIGINT, signal.SIG_DFL)
    TinyCloudTray(args.cli, max(1000, args.interval_ms))
    Gtk.main()
    return 0


if __name__ == "__main__":
    sys.exit(main())
