import AppKit
import Foundation

/// Menu bar status and controls for the local TinyCloud node. Every action runs
/// the `tinycloud` CLI, which delegates to `tinycloud-node`.
final class TinyCloudMenuBarDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let cliPath: String
    private var statusItem: NSStatusItem!
    private let menu = NSMenu()

    private let stateItem = NSMenuItem(title: "TinyCloud Node: Checking...", action: nil, keyEquivalent: "")
    private let storageItem = NSMenuItem(title: "Storage Used: --", action: nil, keyEquivalent: "")
    private let connectedItem = NSMenuItem(title: "Connected: --", action: nil, keyEquivalent: "")
    private let lanItem = NSMenuItem(title: "Copy LAN HTTPS URL", action: nil, keyEquivalent: "")
    private let remoteItem = NSMenuItem(title: "Copy Remote URL", action: nil, keyEquivalent: "")
    private let startItem = NSMenuItem(title: "Start Node", action: nil, keyEquivalent: "")
    private let stopItem = NSMenuItem(title: "Stop Node", action: nil, keyEquivalent: "")
    private let restartItem = NSMenuItem(title: "Restart Node", action: nil, keyEquivalent: "")
    private let copyUrlItem = NSMenuItem(title: "Copy Node URL", action: nil, keyEquivalent: "")
    private let openLogsItem = NSMenuItem(title: "Open Logs", action: nil, keyEquivalent: "")
    private let openDataItem = NSMenuItem(title: "Open Data Folder", action: nil, keyEquivalent: "")
    private let backupItem = NSMenuItem(title: "Back Up Node Key...", action: nil, keyEquivalent: "")
    private let loginItem = NSMenuItem(title: "Start at Login", action: nil, keyEquivalent: "")
    private let updateItem = NSMenuItem(title: "Update Available...", action: nil, keyEquivalent: "")

    private var currentUrl = "http://127.0.0.1:8081"
    private var lanUrl: String?
    private var remoteUrl: String?
    private var logsDir: String?
    private var dataDir: String?
    private var updateCommand: String?
    private var autostartEnabled = false
    private var refreshInFlight = false
    private var timer: Timer?

    private static let refreshTimeout: TimeInterval = 10
    private static let actionTimeout: TimeInterval = 60

    init(cliPath: String) {
        self.cliPath = cliPath
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem.button?.toolTip = "TinyCloud Local Node"
        setIcon(state: "checking")

        menu.autoenablesItems = false
        menu.delegate = self

        stateItem.isEnabled = false
        storageItem.isEnabled = false
        connectedItem.isEnabled = false
        [stateItem, storageItem, connectedItem].forEach { menu.addItem($0) }
        bind(lanItem, #selector(copyLanUrl))
        bind(remoteItem, #selector(copyRemoteUrl))
        [lanItem, remoteItem].forEach { $0.isHidden = true; menu.addItem($0) }
        menu.addItem(NSMenuItem.separator())

        bind(startItem, #selector(startNode))
        bind(stopItem, #selector(stopNode))
        bind(restartItem, #selector(restartNode))
        bind(copyUrlItem, #selector(copyUrl))
        [startItem, stopItem, restartItem, copyUrlItem].forEach { menu.addItem($0) }
        menu.addItem(NSMenuItem.separator())

        bind(openLogsItem, #selector(openLogs))
        bind(openDataItem, #selector(openData))
        bind(backupItem, #selector(backupKey))
        bind(loginItem, #selector(toggleLogin))
        bind(updateItem, #selector(showUpdate))
        updateItem.isHidden = true
        openLogsItem.isHidden = true
        openDataItem.isHidden = true
        [openLogsItem, openDataItem, backupItem, loginItem, updateItem].forEach { menu.addItem($0) }
        menu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "Quit Menu Bar", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
        refreshSnapshot()

        let timer = Timer(timeInterval: 15.0, repeats: true) { [weak self] _ in
            self?.refreshSnapshot()
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    func menuWillOpen(_ menu: NSMenu) {
        refreshSnapshot()
    }

    private func bind(_ item: NSMenuItem, _ action: Selector) {
        item.target = self
        item.action = action
    }

    private func setIcon(state: String) {
        guard let button = statusItem.button else { return }
        let symbol: String
        switch state {
        case "running": symbol = "externaldrive.fill.badge.checkmark"
        case "error", "degraded": symbol = "externaldrive.badge.exclamationmark"
        default: symbol = "externaldrive"
        }
        if #available(macOS 11.0, *),
           let image = NSImage(systemSymbolName: symbol, accessibilityDescription: "TinyCloud Node")
            ?? NSImage(systemSymbolName: "externaldrive", accessibilityDescription: "TinyCloud Node") {
            image.isTemplate = true
            button.image = image
            button.title = ""
        } else {
            button.image = nil
            button.title = state == "running" ? "TC ●" : "TC ○"
        }
    }

    /// Run the CLI off the main thread with a hard timeout; `nil` on failure or timeout.
    private func runCli(_ args: [String], timeout: TimeInterval, completion: @escaping (Data?) -> Void) {
        DispatchQueue.global(qos: .utility).async { [cliPath] in
            let process = Process()
            process.executableURL = URL(fileURLWithPath: cliPath)
            process.arguments = args
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = FileHandle.nullDevice
            do {
                try process.run()
            } catch {
                completion(nil)
                return
            }
            let deadline = DispatchWorkItem {
                if process.isRunning { process.terminate() }
            }
            DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + timeout, execute: deadline)
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            process.waitUntilExit()
            deadline.cancel()
            let ok = process.terminationReason == .exit && process.terminationStatus == 0
            completion(ok ? data : nil)
        }
    }

    private func runAction(_ args: [String]) {
        runCli(args, timeout: Self.actionTimeout) { [weak self] _ in
            DispatchQueue.main.async { self?.refreshSnapshot() }
        }
    }

    @objc private func refreshSnapshot() {
        if refreshInFlight { return }
        refreshInFlight = true
        runCli(["node", "tray", "--once", "--json"], timeout: Self.refreshTimeout) { [weak self] data in
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            DispatchQueue.main.async {
                guard let self else { return }
                self.refreshInFlight = false
                if let json {
                    self.apply(json)
                } else {
                    self.showRefreshError()
                }
            }
        }
    }

    private func showRefreshError() {
        setIcon(state: "error")
        stateItem.title = "TinyCloud Node: Error (Click Retry)"
        stateItem.isEnabled = true
        stateItem.target = self
        stateItem.action = #selector(refreshSnapshot)
    }

    private func apply(_ json: [String: Any]) {
        let state = (json["state"] as? String) ?? "stopped"
        currentUrl = (json["url"] as? String) ?? currentUrl
        let running = state == "running"
        setIcon(state: state)

        stateItem.isEnabled = false
        stateItem.action = nil
        switch state {
        case "running": stateItem.title = "TinyCloud Node: Running (\(currentUrl))"
        case "not-installed": stateItem.title = "TinyCloud Node: Not Installed (run tinycloud setup)"
        default: stateItem.title = "TinyCloud Node: \(state.capitalized)"
        }
        startItem.isEnabled = !running && state != "not-installed"
        stopItem.isEnabled = running || state == "degraded"
        restartItem.isEnabled = running || state == "degraded"

        if let storage = json["storage"] as? [String: Any], let formatted = storage["formatted"] as? String {
            storageItem.title = "Storage Used: \(formatted)"
        }
        if let connected = json["connected"] as? [String: Any] {
            let spaces = (connected["spacesCount"] as? Int) ?? 0
            let delegates = (connected["activeDelegatesCount"] as? Int) ?? 0
            let profiles = (connected["localProfiles"] as? [Any])?.count ?? 0
            connectedItem.title = "Connected: \(spaces) space(s), \(max(delegates, profiles)) app/agent(s)"
        }

        let link = json["link"] as? [String: Any]
        let remote = json["remote"] as? [String: Any]
        lanUrl = (link?["localUrl"] as? String) ?? (remote?["lanUrl"] as? String)
        lanItem.isHidden = lanUrl == nil
        lanItem.title = "Copy LAN HTTPS URL"
        lanItem.toolTip = lanUrl

        let remoteEnabled = (remote?["enabled"] as? Bool) ?? false
        remoteUrl = remoteEnabled ? (remote?["url"] as? String).flatMap { $0.hasPrefix("https://") ? $0 : nil } : nil
        remoteItem.isHidden = remoteUrl == nil
        let remoteActive = (remote?["active"] as? Bool) ?? false
        remoteItem.title = remoteActive ? "Copy Remote URL" : "Copy Remote URL (connecting)"
        remoteItem.toolTip = remoteUrl

        logsDir = json["logsDir"] as? String
        dataDir = json["dataDir"] as? String
        openLogsItem.isHidden = logsDir == nil
        openDataItem.isHidden = dataDir == nil
        backupItem.isEnabled = running

        autostartEnabled = (json["autostartEnabled"] as? Bool) ?? false
        loginItem.state = autostartEnabled ? .on : .off

        let updates = json["updates"] as? [String: Any]
        updateCommand = updates?["command"] as? String
        let version = (updates?["cliAvailable"] as? String) ?? (updates?["nodeAvailable"] as? String)
        updateItem.isHidden = updateCommand == nil
        updateItem.title = version.map { "Update Available (v\($0))..." } ?? "Update Available..."
    }

    private func copy(_ value: String?) {
        guard let value else { return }
        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()
        pasteboard.setString(value, forType: .string)
    }

    @objc private func startNode() { runAction(["node", "start", "--json"]) }
    @objc private func stopNode() { runAction(["node", "stop", "--json"]) }
    @objc private func restartNode() { runAction(["node", "restart", "--json"]) }
    @objc private func copyUrl() { copy(currentUrl) }
    @objc private func copyLanUrl() { copy(lanUrl) }
    @objc private func copyRemoteUrl() { copy(remoteUrl) }

    @objc private func openLogs() {
        if let logsDir { NSWorkspace.shared.open(URL(fileURLWithPath: logsDir, isDirectory: true)) }
    }

    @objc private func openData() {
        if let dataDir { NSWorkspace.shared.open(URL(fileURLWithPath: dataDir, isDirectory: true)) }
    }

    @objc private func toggleLogin() {
        let flag = autostartEnabled ? "--uninstall-autostart" : "--install-autostart"
        autostartEnabled.toggle()
        loginItem.state = autostartEnabled ? .on : .off
        runAction(["node", "tray", flag, "--json"])
    }

    @objc private func showUpdate() {
        guard let command = updateCommand else { return }
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = updateItem.title.replacingOccurrences(of: "...", with: "")
        alert.informativeText = "Run this in Terminal to update:\n\n\(command)"
        alert.addButton(withTitle: "Copy Command")
        alert.addButton(withTitle: "Close")
        if alert.runModal() == .alertFirstButtonReturn { copy(command) }
    }

    @objc private func backupKey() {
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSSavePanel()
        panel.title = "Back Up Node Key"
        panel.nameFieldStringValue = "tinycloud-node-key.backup"
        guard panel.runModal() == .OK, let output = panel.url?.path else { return }

        let alert = NSAlert()
        alert.messageText = "Choose a backup passphrase"
        alert.informativeText = "The backup is sealed with this passphrase. Keep both somewhere safe: the node key cannot be recovered without them."
        let stack = NSStackView(frame: NSRect(x: 0, y: 0, width: 260, height: 56))
        stack.orientation = .vertical
        let first = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        first.placeholderString = "Passphrase"
        let second = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        second.placeholderString = "Confirm passphrase"
        stack.addArrangedSubview(first)
        stack.addArrangedSubview(second)
        alert.accessoryView = stack
        alert.addButton(withTitle: "Back Up")
        alert.addButton(withTitle: "Cancel")
        alert.window.initialFirstResponder = first
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        guard !first.stringValue.isEmpty, first.stringValue == second.stringValue else {
            info("Backup not written", "The passphrases were empty or did not match.")
            return
        }

        let passFile = FileManager.default.temporaryDirectory.appendingPathComponent("tc-backup-\(UUID().uuidString)")
        guard FileManager.default.createFile(
            atPath: passFile.path,
            contents: Data(first.stringValue.utf8),
            attributes: [.posixPermissions: 0o600]
        ) else {
            info("Backup not written", "Could not stage the passphrase.")
            return
        }
        runCli(
            ["node", "key", "backup", "--output", output, "--passphrase-file", passFile.path, "--json"],
            timeout: Self.actionTimeout
        ) { [weak self] data in
            try? FileManager.default.removeItem(at: passFile)
            DispatchQueue.main.async {
                if data != nil {
                    self?.info("Node key backed up", output)
                } else {
                    self?.info("Backup failed", "Run `tinycloud node key backup` in Terminal for details.")
                }
            }
        }
    }

    private func info(_ title: String, _ text: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = text
        alert.runModal()
    }

    @objc private func quitApp() {
        timer?.invalidate()
        NSApplication.shared.terminate(nil)
    }
}

/// One menu bar instance per user: hold an exclusive lock for the app's lifetime.
func acquireSingleInstanceLock() -> Bool {
    let env = ProcessInfo.processInfo.environment
    let home = env["TC_HOME"] ?? env["HOME"] ?? NSHomeDirectory()
    let runtime = URL(fileURLWithPath: home).appendingPathComponent(".tinycloud/node/runtime", isDirectory: true)
    try? FileManager.default.createDirectory(at: runtime, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let fd = open(runtime.appendingPathComponent("tray.lock").path, O_CREAT | O_RDWR, 0o600)
    if fd < 0 { return true }
    return flock(fd, LOCK_EX | LOCK_NB) == 0
}

func resolveCliPath() -> String {
    let args = CommandLine.arguments
    if let idx = args.firstIndex(of: "--cli"), idx + 1 < args.count {
        return args[idx + 1]
    }
    for candidate in ["/opt/homebrew/bin/tinycloud", "/usr/local/bin/tinycloud"]
        where FileManager.default.isExecutableFile(atPath: candidate) {
        return candidate
    }
    return "/opt/homebrew/bin/tinycloud"
}

guard acquireSingleInstanceLock() else {
    // Another menu bar instance is already running; exit cleanly (launchd does not relaunch on success).
    exit(0)
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = TinyCloudMenuBarDelegate(cliPath: resolveCliPath())
app.delegate = delegate
app.run()
